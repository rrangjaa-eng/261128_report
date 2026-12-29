// 현황 「보고 전 확인표」(사용자 승인 2026-12-25): 대표 주간·월간 보고의 항목마다 이번 숫자 · 지난 보고 · 확인할 것과 달라진 까닭 한 줄.
// 숫자는 보고서가 그리는 바로 그 모델(reportPage.check: 체크·고친 값·지난 기록까지 붙은 것)을 그대로 읽는다. 새 셈·새 판단 없음.
//   확인할 것(need) = 이미 내린 판단(조언·승인 상태·카드 확정 대기·프로젝트 차이·세법 기준)을 그 숫자가 있는 줄에 붙인 것.
//   까닭(why) = 지난 보고 뒤 바뀐 일정·들고 난 금액. 알 수 없는 지난 숫자는 「기록 없음」.
import { sayHtml, say, askWhy, linesOf } from "../calc/how";
import { mdKo } from "../calc/util";
import { cashLowText, openFails } from "../calc/advice";
import { amt, cnt, eokT, signedEokT, wonT } from "../calc/money";
import { josa } from "../calc/str";
import { APPROVAL_TEXT } from "../calc/approval";
import { heldBy, heldFor, type Hold } from "../calc/freshness";
import { gapTotals } from "../calc/profitgap";
import type { PrevEstimate } from "../calc/outlook";
import { gapDone, gapRows, gapWait } from "../summary";
import { gapToJudge } from "../today";
import { invoiceHeld, profitOf, spareCash, sum } from "./derive";
import { payoutsOf, projection, type ViewState } from "./docs";
import { dayLong, esc, md, month } from "./format";
import type { PlanChange } from "./changes";
import type { Advice, Payout, ReportModel, Won } from "./model";

export interface CheckRow { id: string; label: string; note: string; now: Won | null; was: Won | null; /** 지난 값이 금액이 아닐 때(「7곳」) */ wasText?: string; need: string[]; why: string[]; href: string; /** 확인할 것이 서로 다른 곳에 있을 때 할 일마다 갈 곳(두 곳 이상일 때만) */ go?: { label: string; href: string }[]; /** 확인할 것이 없는 행: 그 숫자의 근거 묶음(경영관리 보고, mgmtDocs) */ basis?: string;
  /** 오래됐거나 일부만 받아 이 줄을 판단하지 못한 자료(calc/freshness.ts). 있으면 「이상 없음」이 아니라 「판단 보류」다. */ held?: Hold[] }
export interface ReportCheck { kind: "week" | "month"; title: string; prev: string; rows: CheckRow[]; /** 확정한 보고와 달라진 숫자(월간). 알림일 뿐 확인할 것 수에는 안 셈 */ drift?: string[]; /** 맞지 않은 점검·확인하지 못한 점검 수 */ failed: number; unknown: number }
/** 법인세 줄: 결산 연말 예상(closing 모델). prev = 지난달 연말 어림 기록. */
export interface CheckTax { /** 연말 예상 */ payable: number | null; /** 장부에 확정된 금액(있으면 이것이 기준, 예상은 옆에) */ settled?: number | null; prev: PrevEstimate | null; lawNeeds: number }

/** 보고하는 해의 법인세. 결산 화면은 다른 해를 보고 있을 수 있다(1~5월 작년·올해 고르기): 그 해 것이 없으면 null(모름). */
export function taxOf(c: { taxByYear: { year: number; payable: number; settled?: number | null; lawNeeds: number }[]; outlooks: { year: number; prev: PrevEstimate | null }[] } | null, year: number): CheckTax | null {
  const t = c?.taxByYear.find((x) => x.year === year);
  return t ? { payable: t.payable, ...(t.settled != null ? { settled: t.settled } : {}), prev: c!.outlooks.find((o) => o.year === year)?.prev ?? null, lawNeeds: t.lawNeeds } : null;
}

/** 더 낼 법인세: 장부에 확정됐으면 그 금액, 아니면 연말 예상(사용자 카드 2026-12-29). 확인표와 손익 표가 함께 쓴다. */
export const taxDue = (t: CheckTax | null): number | null => t?.settled ?? t?.payable ?? null;

const own = (ref: string) => `#own/${ref}`;
/** 행을 누르면 갈 곳: 처리할 일이 있으면 그 화면, 없으면 그 보고서 숫자의 근거 묶음(같은 모델이라 달·기준일이 어긋나지 않는다). */
const to = (kind: "week" | "month", basis: string, act?: string | null) => (act ? { href: own(act) } : { href: `#mgmt/${kind}`, basis });
const heldOf = (c: { rows: Pick<CheckRow, "held">[] }): Hold[] => [...new Set(c.rows.flatMap((r) => r.held ?? []))];
/** 노란 줄에 굵게 적는 말: 확인할 것, 자료 때문에 미룬 판단. 비면 확인할 것이 없는 줄. */
export const sayOf = (r: Pick<CheckRow, "need" | "held">): string => linesOf(...r.need, r.held && `판단 보류(${r.held.map((x) => x.name).join("·")} 다시 모으기)`);
/** 확인할 것 수 = 메뉴 배지: 확인할 것이 있는 줄 + 다시 모을 자료(한 자료 때문에 여러 줄이 보류돼도 할 일은 하나). */
export const needCount = (c: { rows: Pick<CheckRow, "need" | "held">[] }): number => c.rows.filter((r) => r.need.length).length + heldOf(c).length;

/** 줄마다 기대는 자료가 보류됐으면 까닭을 지우고 보류로 둔다. 달리 처리할 일이 없으면 자료 수집으로 보낸다. short = 4주 안 잔액이 모자란다고 이미 판단함. */
function withHolds(rows: CheckRow[], m: ReportModel, short = false): CheckRow[] {
  const all = m.holds ?? [], book = () => heldFor(["book"], all);
  const by: Record<string, () => Hold[]> = {
    pay: () => heldFor(["requests"], all), cash: book, in4w: () => heldFor(["book", "plan"], all), out4w: () => heldBy("unplanned-requests", all), low: () => heldFor(["book", "plan", "requests"], all), overdue: () => heldBy("aging", all),
    sales: () => heldBy("invoice", all), gross: book, sga: book, profit: book, tax: book, gap: () => heldBy("gap", all),
  };
  return rows.map((r) => {
    // 일부만 받은 자료로도 「잔액이 모자란다」는 경고는 끄지 않는다(freshness.ts WARNS). 경고가 없을 때 안심시키지만 않는다.
    const held = r.id === "low" && short ? [] : by[r.id]?.() ?? [];
    if (!held.length) return r;
    const { basis: _, ...x } = r;
    return { ...(r.need.length ? r : { ...x, href: "#data/sources" }), why: [], held };
  });
}

/** 갈 곳마다 거기서 하는 일. 조언의 ref 앞 낱말로 찾는다. */
const GO: Record<string, string> = { pay: "출금 고르기", unread: "못 읽은 요청 보기", req: "지급 요청 고르기", ap: "미지급금 보기", fw: "4주 표 보기", flow: "월별 잔액 보기", ar: "연체 목록 보기" };
/** 할 일마다 갈 곳. 하나뿐이면 줄 이름의 링크가 그곳이라 따로 적지 않는다. */
const goOf = (refs: readonly (string | null | undefined)[]): Pick<CheckRow, "go"> => {
  const xs = [...new Map(refs.flatMap((r) => { const label = r && GO[r.split("-")[0]!]; return label ? [[label, { label, href: own(r) }] as const] : []; })).values()];
  return xs.length > 1 ? { go: xs } : {};
};

/** 조언을 그 숫자의 줄에. 「참고」는 확인할 것이 아니다. 여러 건이면 첫 건과 나머지 수. */
function advised(m: ReportModel, mine: (ref: string) => boolean): { need: string[]; refs: string[] } {
  const xs = m.advice.filter((a) => a.level !== "참고" && mine(a.ref));
  return { need: xs.length > 1 && xs.every((x) => x.ref === xs[0]!.ref || /^ar/.test(x.ref)) ? [xs[0]!.text, `그 밖에 ${cnt(xs.length - 1)}건 더 있습니다.`] : xs.map((x) => x.text), refs: xs.map((x) => x.ref) };
}
/** 지난 보고 뒤 바뀐 자금계획 한 건을 문장으로. 현황 확인표와 자금 화면이 함께 쓴다. */
export function changeText(x: PlanChange): string {
  const d = x.after - x.before;
  if (x.early) return `${x.label} ${eokT(x.early)}은 일찍 ${x.kind === "들어옴" ? "들어왔습니다" : "나갔습니다"}.`;
  return `${x.label} ${eokT(Math.abs(d))}이 ${!x.before ? "새로 잡혔습니다" : !x.after ? "빠졌습니다" : d > 0 ? "늘었습니다" : "줄었습니다"}.`;
}
/** 바뀐 일정 여럿을 까닭 칸에: 두 건까지 적고 더 있으면 나머지 건수를 적는다(표마다 따로 자르지 않는다). */
export const changeWhy = (xs: readonly PlanChange[]): string[] => [...xs.slice(0, 2).map(changeText), ...(xs.length > 2 ? [`그 밖에 ${cnt(xs.length - 2)}건이 더 바뀌었습니다.`] : [])];
/** 달라진 까닭을 모를 때만 차이 금액을 적는다. */
export const moved = (now: Won | null, was: Won | null | undefined, than: string): string[] =>
  now == null || was == null ? [] : now === was ? [`${than}${than === "지난달" ? "과" : "와"} 같습니다.`] : [`${than}보다 ${wonT(Math.abs(now - was))} ${now > was ? "늘었습니다" : "줄었습니다"}.`];
const checksOf = (m: ReportModel) => ({ failed: openFails(m.checks).length, unknown: m.checks.filter((c) => c.status === "unknown" && !c.held).length });

/** 관리팀 승인 전인 요청을 내는 출금인지. 현황 확인표와 지급 요청·이체 화면이 함께 읽는다. */
const approvalWait = (m: ReportModel) => { const at = new Map((m.requests ?? []).map((r) => [r.id, r.approval])); return (p: Payout) => !!p.request && at.get(p.request.id) === APPROVAL_TEXT["관리팀 승인 전"]; };
/** 이번 출금으로 고른 것 중 관리팀 승인 전인 요청. */
export const waitingPays = (m: ReportModel, st: ViewState): Payout[] => { const wait = approvalWait(m); return payoutsOf(m, st).filter((p) => p.checked && wait(p)); };
/** 이번 출금 한 건의 요청서 내용과 승인. known = 요청서에서 승인을 읽었는지(요청서가 없거나 자료를 믿을 수 없으면 거짓 → 승인됐다고도 전이라고도 하지 않는다). */
export interface PayInfo { what: string; waiting: boolean; known: boolean }
/** 이번 출금 모두(체크와 상관없이), 체크 열쇠(payouts/keys.ts)마다. */
export function payInfo(m: ReportModel, st: ViewState): Map<string, PayInfo> {
  const wait = approvalWait(m), by = new Map((m.requests ?? []).map((r) => [r.id, r])), ok = !heldFor(["requests"], m.holds ?? []).length;
  return new Map(payoutsOf(m, st).flatMap((p) => {
    if (!p.pick) return [];
    const r = p.request ? by.get(p.request.id) : undefined, known = ok && !!r && r.approval !== APPROVAL_TEXT["모름"];
    return [[p.pick, { what: p.what || r?.what || "", waiting: known && wait(p), known }] as const];
  }));
}

export function weekCheck(m: ReportModel, st: ViewState): ReportCheck {
  const pj = projection(m, st), lw = m.lastWeek, fw = m.fourWeeks, than = "지난 보고";
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const row = (id: string, label: string, note: string, now: Won | null, was: Won | null | undefined, need: string[], why: string[], basis: string, acts: readonly string[] = []): CheckRow =>
    ({ id, label, note, now, was: was ?? null, need, why: why.length ? why : moved(now, was, than), ...to("week", basis, acts[0]), ...goOf(acts) });

  // 이번 출금: 내보내기로 고른 건의 승인 상태와 요청서.
  const wait = waitingPays(m, st);
  const unread = m.unreadRequests ?? [];
  const payNeed = heldFor(["requests"], m.holds ?? []).length ? [] : [
    ...(wait.length ? [`${wait[0]!.client} ${wait.length > 1 ? `외 ${cnt(wait.length - 1)}건, ` : ""}${eokT(sum(wait))}이 아직 관리팀 승인 전입니다.`] : []),
    ...(unread.length ? [`금액을 못 읽은 지급 요청 ${cnt(unread.length)}건이 합계에 없습니다.`] : []),
  ];
  const diff = pays.filter((p) => p.request && p.request.amount !== p.amount).length, none = pays.filter((p) => !p.request && !p.manual).length;
  const payWhy = [...(diff ? [`요청서와 금액이 다른 출금 ${cnt(diff)}건이 있습니다.`] : []), ...(none ? [`요청서 없는 출금 ${cnt(none)}건이 있습니다.`] : [])];

  // 통장 잔액: 지난 보고 기준일 뒤 장부로 들고 난 금액.
  const since = lw?.asOf, moves = since ? (fw.settled ?? []).filter((x) => x.date > since) : [];
  const got = sum(moves.filter((x) => x.kind === "들어옴")), paid = sum(moves.filter((x) => x.kind === "나감"));
  const cashWhy = since && (got || paid) ? [`${md(since)} 뒤 ${eokT(got)}이 들어오고 ${eokT(paid)}이 나갔습니다.`] : [];

  const planWhy = (kind: PlanChange["kind"]) => changeWhy((m.planChanges ?? []).filter((x) => x.kind === kind));
  const in4 = sumOf(pj.weeks, "in"), out4 = sumOf(pj.weeks, "out");
  const plan = advised(m, (r) => r === "ap" || r === "req"), ar = advised(m, (r) => /^ar(-|$)/.test(r)), later = advised(m, (r) => r.startsWith("flow-"));
  // 잔액 부족은 고른 요청·고친 금액까지 든 지금 숫자(pj)로 판단한다. 처음 모델의 조언(m.advice)은 고르기 전 숫자다.
  const known = !fw.noBalance, lowText = known ? cashLowText({ date: pj.low.date.replace(/-/g, ""), balance: pj.low.balance }, m.minCash, m.holds ?? []) : null;
  const spare = !known || m.minCash == null ? null : spareCash(pj.low.balance, m.minCash);
  const over = sum(m.overdue), top = [...m.overdue].sort((a, b) => b.amount - a.amount)[0];
  return {
    kind: "week", title: `주간 보고, ${dayLong(fw.payDate)}까지`, prev: lw?.payDate ? `지난 보고(${md(lw.payDate)})` : "지난 보고", ...checksOf(m),
    rows: withHolds([
      row("pay", `${mdKo(fw.payDate)} 출금`, `${cnt(pays.length)}건`, pj.payTotal, lw?.payTotal, payNeed, payWhy, "w-pay", payNeed.length ? [...(wait.length ? ["pay"] : []), ...(unread.length ? ["unread"] : [])] : []),
      row("cash", "통장 잔액", "", known ? fw.opening : null, lw?.opening, [], cashWhy, "w-open"),
      row("in4w", "4주 동안 들어올 금액", "", in4, lw?.in4w, [], planWhy("들어옴"), "w-weeks"),
      row("out4w", "4주 동안 나갈 금액", "", out4, lw?.out4w, plan.need, planWhy("나감"), "w-weeks", plan.refs),
      row("low", "4주 안 가장 적은 잔액", known ? md(pj.low.date) : "", known ? pj.low.balance : null, lw?.low, [...(lowText ? [lowText] : []), ...later.need], spare == null || lowText ? [] : [`최소 보유현금보다 ${eokT(Math.abs(spare))} ${spare < 0 ? "적습니다" : "많습니다"}.`], "w-weeks", [...(lowText ? ["fw-low"] : []), ...later.refs]),
      row("overdue", "연체 외상매출금", m.overdue.length ? `${cnt(m.overdue.length)}건` : "", over, lw?.overdue, ar.need, !top ? ["예정일이 지난 미수금이 없습니다."] : ar.need.length ? [] : [`가장 큰 곳은 ${top.client} ${eokT(top.amount)}입니다.`], "w-ar", ar.refs),
    ], m, !!lowText),
  };
}
const sumOf = <K extends string>(xs: readonly Record<K, number>[], k: K) => xs.reduce((s, x) => s + x[k], 0);

/** 월간: m 은 월간 보고 모델(focus month). 이익 표와 같은 달·같은 값. */
export function monthCheck(m: ReportModel, tax: CheckTax | null): ReportCheck {
  const ym = m.lastMonth.month, p = m.profit.month, pm = m.prevMonth, than = "지난달";
  const row = (id: string, label: string, note: string, now: Won | null, was: Won | null | undefined, need: string[], why: string[], at: { href: string; basis?: string }, wasText?: string): CheckRow =>
    ({ id, label, note, now, was: was ?? null, ...(wasText ? { wasText } : {}), need, why: why.length || wasText ? why : moved(now, was, than), ...at });

  const profit = profitOf(p), sga = p.sga ?? null, pmSga = pm?.sga ?? null;
  const gross = sga == null ? null : profit + sga;
  // 아직 확정하지 않은 그 달 카드: 원가 프로젝트 것은 매출총이익, 나머지는 판관비를 바꾼다.
  const cards = (m.cardWait ?? []).filter((c) => c.date.slice(0, 7) === ym);
  const cardNeed = (cost: boolean) => { const xs = cards.filter((c) => !!c.cost === cost); return xs.length ? [`카드 ${cnt(xs.length)}건, ${eokT(sum(xs))}이 아직 장부에 없습니다.`] : []; };
  const costCard = cardNeed(true), sgaCard = cardNeed(false);

  // 계산서 미발행: 보고서가 적는 건수·금액과 같은 목록(monthSales.invoicesDue, 판정 calc/unbilled.ts). 「더 끊을 것」으로 답한 것은 보고서에는 세고 여기서는 묻지 않는다.
  const dueAll = invoiceHeld(m) ? [] : m.monthSales.invoicesDue, more = dueAll.filter((x) => x.more).length;
  const inv = dueAll.filter((x) => !x.more).sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0)), big = inv[0];
  const invNeed = big ? [`계산서 미발행 프로젝트가 ${cnt(inv.length)}곳 있습니다${more ? `(더 끊을 것으로 답한 ${cnt(more)}곳 제외)` : ""}.${big.amount ? `\n가장 큰 곳은 ${big.client} ${eokT(big.amount)}입니다.` : ""}`] : [];

  const pg = gapToJudge(m), gaps = gapRows(pg), g = gaps[0], tot = gapTotals(gaps), ended = gapDone(pg), waits = gapWait(pg), left = [ended ? `확인이 끝난 ${cnt(ended)}곳` : "", waits ? `계산서나 팀장 승인을 기다리는 ${cnt(waits)}곳` : ""].filter(Boolean), endedNote = left.length ? [`${left.join("과 ")}은 뺐습니다.`] : [];
  return {
    kind: "month", title: `${month(ym)} 월간 보고`, prev: pm ? `지난달(${month(pm.month)})` : "지난달", ...checksOf(m),
    drift: (m.drift ?? []).map((d) => `${month(d.month)} 보고를 확정한 뒤 숫자가 바뀌었습니다. ${d.items.map((x) => `${x.label}${josa(x.label, "이", "가")} ${eokT(x.was)}에서 ${eokT(x.now)}으로`).join(", ")} 달라졌습니다.`),
    rows: withHolds([
      row("sales", "매출", "", m.monthSales.sales, pm?.sales, invNeed, [], big ? { href: "#today/todo/invoice" } : to("month", "m-sales")),
      row("gross", "매출총이익", "", gross, pm && pmSga != null ? pm.profit + pmSga : null, costCard, [], to("month", "m-pl", costCard.length ? "cardwait" : null)),
      row("sga", "판관비", "", sga, pmSga, sgaCard, [], to("month", "m-pl", sgaCard.length ? "cardwait" : null)),
      row("profit", "영업이익", p.provisional ? "잠정" : "", profit, pm?.profit, [], cards.length ? [`위 카드가 장부에 들어오면 ${eokT(sum(cards))} 줄어듭니다.`] : [], to("month", "m-pl")),
      row("gap", "이익이 다른 프로젝트", pg ? `${cnt(gaps.length)}곳` : "", pg ? tot.bProfit - tot.iProfit : null, null,
        g ? [`${g.name}${josa(g.name, "이", "가")} ${signedEokT(g.diff)}으로 가장 많이 다릅니다${g.why ? `(${g.why})` : ""}.`] : [], pg ? (g || left.length ? endedNote : [pg.rows.length ? "장부와 인트라넷이 모두 같습니다." : "견줄 수 있는 프로젝트가 없습니다."]) : ["인트라넷 프로젝트 목록을 수집하면 나옵니다."], { href: own("gap-rows") }, pm?.gapN == null ? undefined : `${cnt(pm.gapN)}곳`),
      row("tax", "더 낼 법인세", tax?.settled != null ? "장부에 확정" : "연말 예상", taxDue(tax), tax?.prev?.payable, tax?.lawNeeds ? [`세법 기준 ${cnt(tax.lawNeeds)}개를 확인해야 합니다.`] : [], tax ? (tax.settled != null ? [`이 계산의 연말 예상은 ${wonT(tax.payable, "모름")}입니다.`] : []) : [`결산·세금에서 ${ym.slice(0, 4)}년을 고르면 나옵니다.`], { href: tax?.lawNeeds ? "#closing/law" : "#closing/tax" }),
      row("cash", "통장 잔액", `${month(ym)} 말`, m.lastMonth.end, pm?.end, [], [], to("month", "m-flow")),
    ], m),
  };
}

export interface CheckExtra { /** 그 밖의 할 일(#today/todo) 건수 */ other: number; /** 보고서를 만들 수 없는 까닭(gate.ts) */ blocks?: string[]; /** 제출 확정한 날(「12/4」) */ submitted?: string; /** 쓴 자료 */ src?: string; /** 받는 주기를 넘긴 자료(collectPlan.ts lateText). 알리기만 하고 확인할 것 수에는 안 셈 */ late?: string; /** 보고서 옆 좁은 칸: 까닭은 노란 줄에만, 「보고서 열기」 없음 */ side?: boolean }

/** 맞지 않거나 확인하지 못한 점검의 이름과 수. 머리글 문장과 바로 가기가 함께 쓴다. */
const badChecks = (c: ReportCheck): string[] => [c.failed ? `맞지 않은 점검 ${cnt(c.failed)}개` : "", c.unknown ? `확인하지 못한 점검 ${cnt(c.unknown)}개` : ""].filter(Boolean);
/** 확인표 밖에 남은 일을 종류마다 이름과 수로, 저마다 그 화면으로(확인표의 수는 바로 위 문장이 말한다). */
function numsHtml(c: ReportCheck, other: number): string {
  const xs = [...badChecks(c).map((t) => `<a href="#data/checks">${c.kind === "month" ? "지난달 말 자료로 " : ""}${t}</a>`), ...(other ? [`<a href="#today/todo">그 밖의 할 일 ${cnt(other)}건</a>`] : [])];
  return xs.length ? `<p class="ck-nums">${xs.join("")}</p>` : "";
}
/** 머리 한 줄: 확인할 것 수와, 나머지가 정말 맞는지(맞지 않은 점검이 있으면 맞다고 하지 않는다). linked = 그 점검 수를 바로 가기(numsHtml)가 따로 말하는 자리. */
export function lead(c: ReportCheck, x: Pick<CheckExtra, "submitted"> & { linked?: boolean } = {}): string {
  const n = needCount(c), h = heldOf(c), wait = c.rows.filter((r) => r.held).length, bad = badChecks(c).join("와 ");
  const done = x.submitted && `${x.submitted}에 제출했습니다.`, blank = c.rows.filter((r) => r.now == null && !r.held).length;
  if (!n && !bad && !blank) return linesOf(done || "지금 낼 수 있습니다.", "모든 숫자가 장부와 맞습니다.");
  return linesOf(done, n ? `확인할 것 ${cnt(n)}가지가 남았습니다.` : "확인표에는 확인할 것이 없습니다.", ...h.map((x) => x.why), h.length && `그때까지 ${cnt(wait)}줄은 판단하지 않습니다.`,
    bad ? !x.linked && `${bad}가 그 밖의 할 일에 있습니다.` : !h.length && !blank && "나머지는 시스템이 맞춰 봤고 맞습니다.", blank && `아직 모르는 숫자 ${cnt(blank)}개가 있습니다.`);
}

/** 「쓴 자료」 한 줄: 받은 때가 모두 같으면 한 번만. */
export function srcText(core: { label: string; at?: string | null }[], fmt: (iso: string) => string): string {
  if (!core.some((c) => c.at)) return "";
  const at = core.map((c) => (c.at ? fmt(c.at) : "없음"));
  return new Set(at).size === 1 ? `${core.map((c) => c.label).join("·")} 모두 ${at[0]} 수집` : core.map((c, i) => `${c.label} ${at[i]}`).join(", ");
}

export function renderCheck(c: ReportCheck, x: CheckExtra): string {
  const foot = `${(c.drift ?? []).map((d) => `<p class="ck-src">${say(d)}</p>`).join("")}${x.late ? `<p class="ck-src">${esc(x.late)} <a href="#data/sources">자료에서 받기</a></p>` : ""}<p class="ck-src">${x.src ? `쓴 자료: ${esc(x.src)}` : ""}</p>`, nums = numsHtml(c, x.other), said = say(lead(c, { ...x, linked: true }));
  if (x.blocks?.length) return `<div class="ck-box" data-fit-root><header><div><h2>${esc(c.title)}</h2><p>${sayHtml(`아직 만들 수 없습니다. 아래 자료를 받으면 바로 만듭니다.`)}</p>${nums}</div><a class="btn pri" href="#data/sources">자료 수집</a></header><ul class="ck-block">${x.blocks.map((b) => `<li>${say(b)}</li>`).join("")}</ul>${foot}</div>`;
  // 현황(넷째 칸 = 확인할 것과 까닭)과 보고서 옆 칸(확인할 줄 아래에만 한 줄)이 같은 줄을 쓴다.
  // 역할(role)은 휴대폰·옆 칸에서 줄을 격자로 바꿔도 읽어 주는 프로그램이 표로 읽게 한다.
  const rows = c.rows.map((r) => {
    const ask = sayOf(r), said = askWhy(ask, r.why) + (r.go ? `<span class="ck-go">${r.go.map((g) => `<a href="${esc(g.href)}">${g.label}</a>`).join("")}</span>` : "");
    return `<tr role="row"${ask ? ` class="nd"` : ""} data-ck="${r.id}"><td role="cell"><a href="${esc(r.href)}"${r.basis ? ` data-basis="${r.basis}"` : ""}>${esc(r.label)}</a>${r.note ? `<small>${esc(r.note)}</small>` : ""}</td><td role="cell" class="n"><b>${amt(r.now, "모름")}</b></td><td role="cell" class="n pv">${r.wasText ?? amt(r.was, "기록 없음")}</td>${x.side ? (ask ? `<td role="cell" class="say">${said}</td>` : "") : `<td role="cell">${said}</td>`}</tr>`;
  }).join("");
  if (x.side) return `<div class="ck-side"><h2>내기 전에 확인할 것</h2><p>${said}</p>${nums}<table class="rck" role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader">항목</th><th role="columnheader" class="n">이번 숫자</th><th role="columnheader" class="n">${esc(c.prev)}</th></tr></thead><tbody role="rowgroup">${rows}</tbody></table>${foot}</div>`;
  return `<div class="ck-box" data-fit-root><header><div><h2>${esc(c.title)}</h2><p>${said}</p>${nums}</div><a class="btn pri" href="#report/${c.kind}">보고서 열기</a></header><table class="rck" role="table"><thead role="rowgroup"><tr role="row"><th role="columnheader">보고서 항목</th><th role="columnheader" class="n">이번 숫자</th><th role="columnheader" class="n">${esc(c.prev)}</th><th role="columnheader">확인할 것과 달라진 까닭</th></tr></thead><tbody role="rowgroup">${rows}</tbody></table>${foot}</div>`;
}
