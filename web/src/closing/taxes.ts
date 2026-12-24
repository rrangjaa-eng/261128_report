// 결산·세금 「세금 납부」 부분: 부가세·원천세(지방소득세)·4대보험·법인세를 한 표로.
// 회계를 잘 모르는 사람이 쓴다(사용자 2026-12-01): 한 줄 결론 → 까닭 → 근거 표 → 할 일과 효과 → 쉬운 뜻 → 세무사 확인할 것 순서.
// 숫자는 장부 그대로(cashflow.ts taxPayments 와 같은 규칙). 어림은 「어림」이라고 적고 계산식을 같이 보인다.
// 옛 프로그램 tax.py(세금 납부 예정표)와 견줌: 납부일·세목·기간·금액·상태·근거 칸을 모두 갖고, 지난 분기 「계산값과 실제 납부」 대조를 더했다.
import { escapeHtmlValue as esc } from "../escape";
import { termShow } from "../termShow";
import type { Captures } from "../localstore";
import { inputsFromCaptures } from "../calc/fromCaptures";
import type { CheckFixes } from "../calc/fixes";
import { normalizeJournal, nowBookDate, type JournalLine } from "../calc/journal";
import { normalizeOpening } from "../calc/ledger";
import { openingByTrade, openingTradeBalances } from "../calc/openingtrade";
import { prevYearJournal } from "../calc/prev";
import { taxPayments, vatBookLines, vatQuarterRaw, vatDue, isVatClosingVoucher, hasCashCredit, type TaxItem } from "../calc/cashflow";
import { inAny, inGroup, isCode } from "../calc/accounts";
import { taxToPay, type TaxDue } from "./schedule";
import { cnt, pctT, wonT } from "../calc/money";
import { personLocalRate, vatDueDate } from "./rules";
import { tradeKey, voucherKey, groupByVoucher } from "../calc/keys";
import { addDays, addMonths, daysBetween, endOfMonth, monthOf, toIso } from "../calc/util";
import { filingCalendar, type Filing } from "./calendar";
import { buildWhtForm, renderWhtForm, WHT_ASK, whtWords, type WhtForm } from "./whtform";
import { openPlan } from "../calc/inflow";
import { planItems } from "../calc/parts";
import { withPlanDirection } from "../calc/plandir";


export type DueState = "오늘 납부" | "낼 것" | "자금계획에 있음" | "어림" | "확인 필요";
export interface DueRow {
  id: string; date: string; kind: "부가세" | "원천세·4대보험" | "법인세"; label: string;
  /** 확정 금액(장부로 정해짐) 또는 어림. 모르면 null. */
  amount: number | null; state: DueState; how: string;
  /** 원천세·4대보험 납부 주기(calc/cashflow.ts TaxItem.cycle 그대로). */
  cycle?: TaxItem["cycle"];
}
/** 「30일 안에 낼 세금」 한 규칙(전수 조사 묶음 6): 오늘부터 30일 안 기한의 안 낸 세금 전부(자금계획에 이미 있는 것도).
 *  결산 요약 글·결산 단계 줄·첫 화면 할 일이 모두 이 줄들만 쓴다. due 줄은 모두 아직 안 낸 것이다(낸 것은 일정에서 빠짐). */
export const SOON_DAYS = 30;
export interface Soon { amount: number; count: number; first: DueRow | null; rows: DueRow[] }
export function soonOf(due: readonly DueRow[], today: string): Soon {
  const to = addDays(today, SOON_DAYS);
  const rows = due.filter((d) => d.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  return { amount: rows.reduce((s, d) => s + (d.amount ?? 0), 0), count: rows.length, first: rows[0] ?? null, rows };
}
export type VatState = "오늘 납부" | "납부액 없음" | "맞음" | "차이" | "납부 전" | "납부 전표 없음" | "환급";
export interface VatRow {
  period: string; due: string;
  /** 장부 계산값(예수금 대변 − 대급금 차변, 앞 예정 분기 환급 뺌, 10원 미만 버림). */
  calc: number;
  /** 분기 뒤 납부·미지급비용으로 옮긴 전표의 부가세예수금 차변 합. 없으면 null. */
  paid: number | null; paidDate: string | null; state: VatState;
}
export interface PayeeRow {
  code: string; name: string; cycle: "매달" | "반기(1·7월)" | "매달(미지급비용으로 옮겨 납부)";
  /** 장부일 예수금(254) 잔액, 미지급비용(262) 잔액. */
  withheld: number; accrued: number;
  lastPaid: { date: string; amount: number } | null;
  /** 미지급비용으로 옮겨 내는 납부처인데 예수금에 남은 잔액(정산 차이일 수 있음). */
  residue: number;
}
export interface TaxAdvice { level: "주의" | "확인" | "참고"; text: string; todo: string }
export interface TaxesModel {
  asOf: string; to: string;
  due: DueRow[]; vat: VatRow[]; payees: PayeeRow[];
  /** 30일 안에 낼 돈(확정 + 어림)과 건수. */
  soon: Soon;
  /** 이번 분기 부가세: 지금까지 넣은 전표로 쌓인 금액, 납부일. 분기가 끝났으면 null. */
  vatNow: { period: string; accrued: number; due: string } | null;
  advice: TaxAdvice[];
  /** 원천세 신고서에 적을 숫자(인사 화면 달별 합계 + 장부). */
  wht: WhtForm;
  /** 신고 일정(앞으로 1년). */
  calendar: Filing[];
}

const STATE: Record<TaxItem["status"], DueState | null> = { added: "낼 것", inPlan: "자금계획에 있음", unknown: "어림", check: "확인 필요", none: null };

/** 납부처 이름 + 기간(「2026년 11월 몫」「2026 하반기 몫」). 계정 이름(예수금·미지급비용)은 계산 방법에만 둔다. */
function whtLabel(i: TaxItem): string {
  const who = i.payee?.name ?? "원천세 등";
  const p = /^\d{6}$/.test(i.period) ? `${i.period.slice(0, 4)}년 ${+i.period.slice(4, 6)}월` : i.period;
  return `${who} ${p}분`;
}

/** 법인세 일정 한 줄(closing/schedule.ts TaxDue 와 같은 모양). */
export type CorpDue = Pick<TaxDue, "id" | "date" | "amount" | "label" | "how" | "paid" | "direction" | "manual" | "overdue">;

// 같은 자료·같은 날·같은 법인세 일정·같은 직접 이은 값이면 한 번만 계산하고 함께 쓴다(2026-12-04 되풀이 계산 고침).
const taxesMemo = new WeakMap<object, Map<string, TaxesModel | null>>();
export function buildTaxes(raw: Captures, today: string, corp: CorpDue[] = [], fixes: CheckFixes | null = null): TaxesModel | null {
  const key = JSON.stringify([today, corp, fixes]);
  let byKey = taxesMemo.get(raw);
  if (!byKey) taxesMemo.set(raw, (byKey = new Map()));
  if (!byKey.has(key)) { if (byKey.size >= 8) byKey.delete(byKey.keys().next().value!); byKey.set(key, taxesOnce(raw, today, corp, fixes)); }
  return byKey.get(key)!;
}
function taxesOnce(raw: Captures, today: string, corp: CorpDue[], fixes: CheckFixes | null): TaxesModel | null {
  const inp = inputsFromCaptures(raw, fixes);
  if (!inp.journalRows.length) return null;
  const lines = normalizeJournal(inp.journalRows).lines;
  const asOf = nowBookDate(lines, inp.trial?.asOf, today, { book: inp.bookDay, trial: inp.trial?.day });
  if (!asOf) return null;
  const prev = prevYearJournal(inp.prevJournalRows ?? null, +asOf.slice(0, 4)).lines ?? [];
  const opening = inp.opening ? normalizeOpening(inp.opening.rows).entries : [];
  const openingAll = openingByTrade(inp.openingAllRows ?? [], prev, inp.openingTrades, inp.prevOpening?.byTrade).rows;
  const plan = openPlan(planItems(withPlanDirection(raw)).items, asOf, { lines, openingRows: openingAll.length ? openingAll : null, prevLines: prev, bookDay: inp.bookDay, planDay: inp.planDay });
  const to = endOfMonth(addMonths(monthOf(addDays(asOf, 1)), 5));
  const tax = taxPayments(lines, plan, asOf, to, opening, openingAll.length ? openingAll : null, prev);

  // ── 낼 세금(앞으로 여섯 달) ──
  const due: DueRow[] = [];
  for (const i of tax.items) {
    const state = STATE[i.status];
    const amount = i.amount ?? i.estimate ?? i.accrued ?? null;
    if (!state || amount === null || amount <= 0) continue;
    due.push({ id: i.id, date: i.due, kind: i.kind === "vat" ? "부가세" : "원천세·4대보험", label: i.kind === "vat" ? `부가세 ${i.period.replace("Q", "년 ")}분기` : whtLabel(i), amount, state, how: i.how ?? "", ...(i.cycle ? { cycle: i.cycle } : {}) });
  }
  for (const c of taxToPay(corp)) if (c.date === today || (c.date > asOf && c.date <= to)) due.push({ id: c.id, date: c.date, kind: "법인세", label: c.label, amount: c.amount, state: c.date === today ? "오늘 납부" : "어림", how: c.how ?? "" });
  due.sort((a, b) => a.date.localeCompare(b.date) || a.label.localeCompare(b.label));

  // ── 지난 분기 부가세: 계산값과 실제 납부 ──
  const all = vatBookLines(lines, prev, asOf).filter((l) => l.date <= asOf);
  const byVoucher = groupByVoucher(all);
  const first = all.reduce((a, l) => (l.date < a ? l.date : a), asOf);
  const vat: VatRow[] = [];
  for (let m = `${first.slice(0, 4)}${String(Math.floor((+first.slice(4, 6) - 1) / 3) * 3 + 1).padStart(2, "0")}`; endOfMonth(addMonths(m, 2)) <= asOf; m = addMonths(m, 3)) {
    const qEnd = endOfMonth(addMonths(m, 2)), q = Math.ceil(+qEnd.slice(4, 6) / 3), dueDay = vatDueDate(addMonths(m, 3));
    if (monthOf(first) > addMonths(m, 1)) continue;   // 자료가 분기 셋째 달부터면 견주지 않는다
    const rawSum = vatQuarterRaw(all, `${m}01`, qEnd).raw;
    const calc = vatDue(rawSum);
    let paid = 0, paidDate: string | null = null;
    for (const l of all) {
      if (l.date <= qEnd || l.date > endOfMonth(addMonths(m, 4)) || !inGroup(l.account, "vatPayable") || l.debit <= 0) continue;
      const v = byVoucher.get(voucherKey(l))!;
      if (isVatClosingVoucher(v)) continue;
      if (!v.some((x) => x.credit > 0 && inAny(x.account, ["cash", "accruedExpense"]))) continue;
      paid += l.debit; paidDate = l.date;
    }
    const state: VatState = calc < 0 ? "환급" : calc === 0 ? "납부액 없음" : paid > 0 ? (Math.abs(paid - calc) <= 10 ? "맞음" : "차이") : dueDay > today ? "납부 전" : dueDay === today ? "오늘 납부" : "납부 전표 없음";
    vat.push({ period: `${qEnd.slice(0, 4)}년 ${q}분기`, due: dueDay, calc, paid: paid > 0 ? paid : null, paidDate, state });
  }

  // ── 납부처별 예수금·미지급비용 ──
  const cur = lines.filter((l) => l.date <= asOf);
  const open = new Map<string, { w: number; a: number }>();
  // 초기이월 → 거래처별 잔액은 calc/openingtrade.ts 한 곳(정상 방향 = 대변 + 이라 부호를 뒤집음).
  const slot = (t: string) => open.get(t) ?? open.set(t, { w: 0, a: 0 }).get(t)!;
  for (const [t, x] of openingTradeBalances(openingAll, (c) => inGroup(c, "withholding")).byTrade) slot(t).w += -x.bal + 0;
  for (const [t, x] of openingTradeBalances(openingAll, (c) => !inGroup(c, "withholding") && isCode(c, "accruedExpense")).byTrade) slot(t).a += -x.bal + 0;
  const cashOut = (l: JournalLine) => hasCashCredit(byVoucher.get(voucherKey(l)) ?? []);
  const codes = [...new Set(cur.filter((l) => inGroup(l.account, "withholding")).map((l) => tradeKey(l.tradeCode)).filter(Boolean))].sort();
  const payees: PayeeRow[] = codes.map((code) => {
    const w = cur.filter((l) => inGroup(l.account, "withholding") && tradeKey(l.tradeCode) === code);
    const a = cur.filter((l) => isCode(l.account, "accruedExpense") && tradeKey(l.tradeCode) === code);
    const item = tax.items.find((i) => i.payee?.code === code);
    const via = !!item?.viaAccrual, half = item?.cycle === "semiannual";
    const pays = [...w, ...(via ? a : [])].filter((l) => l.debit > 0 && cashOut(l)).sort((x, y) => x.date.localeCompare(y.date));
    const lastDate = pays.at(-1)?.date ?? null;
    const withheld = (open.get(code)?.w ?? 0) + w.reduce((s, l) => s + l.credit - l.debit, 0);
    const accrued = via ? (open.get(code)?.a ?? 0) + a.reduce((s, l) => s + l.credit - l.debit, 0) : 0;
    return { code, name: w.find((l) => l.tradeName)?.tradeName ?? code, cycle: via ? "매달(미지급비용으로 옮겨 납부)" : half ? "반기(1·7월)" : "매달", withheld, accrued,
      lastPaid: lastDate ? { date: lastDate, amount: pays.filter((l) => l.date === lastDate).reduce((s, l) => s + l.debit, 0) } : null, residue: via ? withheld : 0 };
  });

  // ── 한눈에·권장 ──
  const soon = soonOf(due, today);
  const vi = tax.items.find((i) => i.kind === "vat" && i.accrued !== undefined);
  const vatNow = vi ? { period: vi.period.replace("Q", "년 ") + "분기", accrued: vi.accrued!, due: vi.due } : null;
  const md = (d: string) => `${+d.slice(4, 6)}월 ${+d.slice(6, 8)}일`;
  const advice: TaxAdvice[] = [];
  if (soon.count) advice.push({ level: "주의", text: `앞으로 ${SOON_DAYS}일 안에 납부할 세금·4대보험이 ${cnt(soon.count)}건 ${wonT(soon.amount)}입니다. 가장 가까운 것은 ${md(soon.first!.date)} ${soon.first!.label} ${wonT(soon.first!.amount ?? 0)}.`, todo: soon.first!.date === today ? "오늘 납부할 금액과 실제 납부 여부를 확인하세요." : "납부일 전날까지 보통예금에 이 금액이 남아 있는지 현황의 자금 전망에서 확인하세요. 늦으면 납부지연 가산세(하루 0.022%)가 붙습니다." });
  if (vatNow) advice.push({ level: "참고", text: `${vatNow.period} 부가세가 지금까지 넣은 전표로 ${wonT(vatNow.accrued)} 쌓였습니다. ${md(vatNow.due)}에 납부합니다.`, todo: "부가세는 고객에게 받아 둔 세금이라 회사 자금이 아닙니다. 예금 잔액에 있어도 이만큼은 납부 재원으로 남겨 두세요. 분기 말까지 매입 세금계산서를 빠짐없이 받으면 납부세액이 줄어듭니다." });
  for (const d of due.filter((x) => x.cycle === "semiannual" && x.date === due.find((y) => y.cycle === "semiannual")!.date)) advice.push({ level: "참고", text: `${d.label}: 6개월 치를 ${md(d.date)}에 한 번에 납부합니다(${d.state === "어림" ? "어림 " : ""}${wonT(d.amount ?? 0)}).`, todo: "매월 원천징수한 금액이 한 번에 납부되므로 해당 월 자금이 빠듯해질 수 있습니다. 자금 전망의 그 달 잔액을 미리 보세요." });
  for (const d of due.filter((x) => x.state === "확인 필요")) advice.push({ level: "확인", text: `${d.label} ${wonT(d.amount ?? 0)}: 동월 자금계획에 이 세금일 수도 있는 지급 행이 있어 전망에 더하지 않았습니다.`, todo: "위하고 자금계획에서 그 행이 이 세금인지 보고, 맞으면 거래처를 납부처로 입력해 주세요. 다음 수집부터 자동으로 이어집니다." });
  for (const v of vat.filter((x) => x.state === "차이")) advice.push({ level: "확인", text: `${v.period} 부가세: 장부 계산값 ${wonT(v.calc)}, 실제 납부 ${wonT(v.paid!)}, 차이 ${wonT(Math.abs(v.paid! - v.calc))}.`, todo: "가산세·수정신고·전자신고 세액공제 때문일 수 있습니다. 세무사에게 신고서의 납부할 세액과 사유를 물어보세요." });
  for (const v of vat.filter((x) => x.state === "오늘 납부")) advice.push({ level: "확인", text: `${v.period} 부가세 ${wonT(v.calc)} 납부 기한은 오늘입니다.`, todo: "납부 여부와 장부 반영 여부를 확인하세요." });
  for (const v of vat.filter((x) => x.state === "납부 전표 없음")) advice.push({ level: "확인", text: `${v.period} 부가세 ${wonT(v.calc)}: 납부일(${md(v.due)})이 지났는데 장부에 납부 전표가 없습니다.`, todo: "실제로 냈다면 전표가 미반영 것입니다. 안 냈다면 바로 내야 가산세가 덜 붙습니다." });
  const res = payees.filter((x) => Math.abs(x.residue) >= 1_000);
  if (res.length) advice.push({ level: "확인", text: `매월 미지급비용으로 대체해 납부하는 납부처 ${cnt(res.length)}곳의 예수금(254)에 잔액이 남아 있습니다: ${res.map((p) => `${p.name} ${wonT(p.residue)}`).join(", ")}.`, todo: "급여 원천징수액과 공단 납부액이 어긋난 채 남은 잔액입니다(보수총액 정산·연말정산 차이 등일 수 있음). 0보다 크면 원천징수액이 더 많고, 작으면 납부액이 더 많은 것입니다. 결산 전에 세무사에게 정리 전표가 필요한지 물어보세요. 자금 전망에는 반영하지 않았습니다." });
  const wht = buildWhtForm(raw, all, asOf, payees.filter((p) => p.cycle === "반기(1·7월)"));
  const calendar = filingCalendar(asOf, payees.some((p) => p.cycle === "반기(1·7월)"));
  return { asOf, to, due, vat, payees, soon, vatNow, advice, wht, calendar };
}

// ── 화면 ──
const day = toIso;

const glossary = (y: number): [string, string][] => [
  ["부가가치세(부가세)", "물건·용역을 팔 때 값의 10%를 고객에게 더 받아 두었다가 나라에 내는 세금. 살 때 낸 10%(매입 세금계산서)는 제외하고 납부합니다. 회사 자금이 아니라 맡아 둔 세금입니다."],
  ["예정·확정 신고", "부가세는 3개월마다 납부합니다. 1~3월·7~9월분은 예정 신고(4월·10월 25일), 4~6월·10~12월분은 확정 신고(7월·1월 25일). 예정 때 환급세액이 생기면 따로 받지 않고 확정 때 납부세액에서 제외합니다."],
  ["원천세", `직원 급여나 프리랜서 사업소득을 줄 때 회사가 소득세를 미리 떼어 두었다가 대신 내는 세금. 소득세의 ${pctT(personLocalRate(y))}인 지방소득세도 같이 떼어 구청에 납부합니다.`],
  ["반기 납부", "직원이 20명 이하인 회사가 승인을 받으면 원천세를 매월이 아니라 6개월 치를 모아 1월 10일·7월 10일에 납부합니다."],
  ["4대보험", "국민연금·건강보험·고용보험·산재보험. 직원 급여에서 뗀분과 회사가 별도 부담분을 합쳐 익월 10일에 공단에 납부합니다."],
  ["예수금", "대신 납부할 금액을 잠시 맡아 둔 것(직원에게서 뗀 세금·보험료). 장부 계정 254."],
  ["미지급비용", "이미 생겼지만 아직 안 낸 비용. 이 회사는 달 말에 4대보험 직원 부담분과 회사 부담분을 여기에 모았다가 익월 10일에 납부합니다. 장부 계정 262."],
  ["납부일이 휴일인 경우", "납부일이 토·일요일이나 공휴일이면 다음 영업일까지 내면 됩니다. 표의 날짜는 그렇게 옮긴 날입니다."],
];
const ASK = [
  "원천세 반기 납부 승인이 내년에도 그대로인지(직원이 20명을 넘으면 매월 납부로 바뀝니다).",
  "부가세 계산값과 실제 납부가 다른 분기의 사유(가산세·수정신고·세액공제).",
  "예수금에 남은 잔액을 결산 때 정리해야 하는지.",
  "법인세·지방소득세 금액은 추정입니다. 3월 신고 전에 세무사가 계산한 금액으로 바꿔 보세요.",
];

const ASKS = [...ASK, ...WHT_ASK];

export function renderTaxes(m: TaxesModel | null): string {
  if (!m) return `<p class="meta">분개장을 수집하면 납부할 세금을 계산합니다.</p>`;
  const y = +m.asOf.slice(0, 4), words = [...glossary(y), ...whtWords(y)];
  const head = m.soon.count
    ? `앞으로 ${SOON_DAYS}일 안에 납부할 세금·4대보험은 <b>${wonT(m.soon.amount, "모름")}</b>(${cnt(m.soon.count)}건)입니다.`
    : `앞으로 ${SOON_DAYS}일 안에 낼 세금 납부는 없습니다.`;
  const dueRow = (d: DueRow) => `<tr data-ft-row><td data-l="납부일" class="c-code">${esc(day(d.date))}</td><td data-l="종류">${esc(d.kind)}</td><td data-l="상태"><span class="tag${d.state === "확인 필요" ? " is-check" : ""}">${esc(termShow(d.state))}</span></td><td class="c-name">${esc(d.label)}<details class="lines"><summary>계산 방법</summary><p class="meta">${esc(d.how)}</p></details></td><td data-l="금액" class="n">${wonT(d.amount, "모름")}</td></tr>`;
  const dueTable = (xs: DueRow[]) => `<div class="ft-stack"><table><thead><tr><th>납부일</th><th>종류</th><th>상태</th><th>무엇</th><th class="n">금액</th></tr></thead><tbody>${xs.map(dueRow).join("")}</tbody><tfoot><tr><td colspan="4">합계 ${cnt(xs.length)}건</td><td class="n">${wonT(xs.reduce((n, d) => n + (d.amount ?? 0), 0), "모름")}</td></tr></tfoot></table></div>`;
  // 두 달 안의 것만 먼저 보이고, 그 뒤는 접어 둔다(매달 같은 줄이 길게 늘어서지 않게).
  const near = m.due.filter((d) => daysBetween(m.asOf, d.date) <= 62), far = m.due.filter((d) => daysBetween(m.asOf, d.date) > 62);
  const vatRows = [...m.vat].reverse().map((v) => `<tr data-ft-row><td data-l="분기" class="c-code">${esc(v.period)}</td><td data-l="납부일">${esc(day(v.due))}</td><td data-l="상태"><span class="tag${v.state === "차이" || v.state === "납부 전표 없음" ? " is-check" : ""}">${esc(termShow(v.state))}</span></td><td data-l="장부 계산값" class="n">${wonT(v.calc, "모름")}</td><td data-l="실제 납부" class="n">${v.paid === null ? "—" : wonT(v.paid, "모름")}${v.paidDate ? `<div class="meta">${esc(day(v.paidDate))}</div>` : ""}</td><td data-l="차이" class="n">${v.paid === null || v.calc <= 0 ? "—" : wonT(v.paid - v.calc, "모름")}</td></tr>`).join("");
  const payRows = m.payees.map((p) => `<tr data-ft-row><td class="c-name">${esc(p.name)}</td><td data-l="납부 주기">${esc(p.cycle.replace(/^매달/, "매월"))}</td><td data-l="예수금 잔액" class="n">${wonT(p.withheld, "모름")}</td><td data-l="미지급비용 잔액" class="n">${p.cycle.startsWith("매달(") ? wonT(p.accrued, "모름") : "—"}</td><td data-l="마지막 납부" class="n">${p.lastPaid ? `${wonT(p.lastPaid.amount, "모름")}<div class="meta">${esc(day(p.lastPaid.date))}</div>` : "—"}</td></tr>`).join("");
  const adv = m.advice.length
    ? `<ul class="tax-advice">${m.advice.map((a) => `<li><span class="tag${a.level === "참고" ? "" : " is-check"}">${a.level}</span> ${esc(a.text)}<div class="meta">할 일: ${esc(a.todo)}</div></li>`).join("")}</ul>`
    : `<p class="meta">지금 따로 챙길 것은 없습니다.</p>`;
  return `<div class="taxpay">
<h3 id="c-pay">납부할 세금 한눈에</h3>
<p class="tax-head">${head}</p>
<p class="meta">${esc(day(m.asOf))} 장부 기준. 「납부 예정」은 장부로 금액이 정해진 것, 「추정」은 기간이 안 끝나 직전 실제로 채운 것입니다. 두 가지 모두 현황의 자금 전망에 들어갑니다.</p>
<h4>할 일과 사유</h4>${adv}
<h3>납부 일정(앞으로 두 달, 그 뒤는 접힘)</h3>
${m.due.length ? `${dueTable(near)}${far.length ? `<details class="lines" data-key="tax-far"><summary>그 뒤 ${cnt(far.length)}건 ${wonT(far.reduce((n, d) => n + (d.amount ?? 0), 0), "모름")} 보기</summary>${dueTable(far)}</details>` : ""}` : `<p class="meta">6개월 안에 납부할 세금이 장부에 없습니다.</p>`}
<h3 id="c-calendar">신고 일정(앞으로 1년)</h3>
${m.calendar.length ? `<p class="tax-head">다음 할 일: <b>${esc(day(m.calendar[0]!.date))}</b>까지 ${esc(m.calendar[0]!.what)} <span class="meta">(${daysBetween(m.asOf, m.calendar[0]!.date)}일 남음)</span></p>
<details class="lines" data-key="tax-calendar"><summary>1년 일정 ${cnt(m.calendar.length)}건 보기</summary><div class="ft-stack"><table><thead><tr><th>기한</th><th>할 일</th><th>누가</th></tr></thead><tbody>${m.calendar.map((f) => `<tr data-ft-row><td data-l="기한" class="c-code">${esc(day(f.date))}</td><td class="c-name">${esc(f.what)}<div class="meta">${esc(f.plain)}</div></td><td data-l="누가">${esc(f.who)}</td></tr>`).join("")}</tbody></table></div>
<p class="meta">12월 결산 회사가 해마다 챙기는 기한입니다. 기한이 휴일이면 다음 영업일로 옮겨 적었습니다. 「세무사」는 세무사가 신고하고 회사는 그날까지 납부 자금을 준비하면 되는 일입니다.</p></details>` : ""}
<h3>지난 부가세: 장부 계산값과 실제 납부</h3>
<p class="meta">계산이 맞는지 보는 표입니다. 계산값 = 분기 부가세예수금(255) 대변 − 부가세대급금(135) 차변, 앞 예정 분기 환급은 제외하고 10원 미만은 버립니다. 차이가 10원 안이면 「맞음」.</p>
${m.vat.length ? `<div class="ft-stack"><table><thead><tr><th>분기</th><th>납부일</th><th>상태</th><th class="n">장부 계산값</th><th class="n">실제 납부</th><th class="n">차이</th></tr></thead><tbody>${vatRows}</tbody></table></div>` : `<p class="meta">완료된 분기가 아직 없습니다.</p>`}
<h3>원천세·4대보험 납부처</h3>
<p class="meta">납부처는 장부의 거래처 코드로 나눕니다(이름으로 짐작하지 않음). 납부 주기는 올해 실제로 낸 달을 보고 정합니다.</p>
${m.payees.length ? `<div class="ft-stack"><table><thead><tr><th>납부처</th><th>납부 주기</th><th class="n">예수금 잔액</th><th class="n">미지급비용 잔액</th><th class="n">마지막 납부</th></tr></thead><tbody>${payRows}</tbody></table></div>` : `<p class="meta">거래처 코드가 붙은 예수금 행이 없습니다.</p>`}
${renderWhtForm(m.wht)}
<details class="lines" data-key="tax-words"><summary>용어 설명 ${cnt(words.length)}개</summary><dl class="tax-words">${words.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl></details>
<details class="lines" data-key="tax-ask"><summary>세무사에게 확인할 것 ${cnt(ASKS.length)}개</summary><ul class="notes">${ASKS.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>
</div>`;
}
