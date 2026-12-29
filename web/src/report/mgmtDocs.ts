// 경영관리 보고(사용자 요청 2026-11-30): 대표 보고 숫자마다 원 단위 근거를 붙인 결재 문서.
// 대표 보고와 같은 모델(본인 확인표 체크 + 대표 보고에서 고친 값)을 쓴다. 대표 보고 항목은 번호가 아니라 이름으로 가리킨다(대표 보고의 항목 수는 자료에 따라 달라짐).
// 합계는 모델의 합계를 옮겨 적지 않고 아래 건별 줄을 더해 다시 낸다. 그 합을 대표 보고에 찍힌 숫자와 항목 코드(ref)로 대조해
// 하나라도 다르면 문서 맨 위에 "어긋남"을 띄우고 인쇄를 막는다(mgmtPage). 줄은 코드 열쇠(거래처코드·전표·요청 번호·프로젝트 코드)로만 잇는다.
import { lowestMonth } from "../calc/lowestMonth";
import type { ExpectedItem, ForecastLine, MonthFlow, Project, ReportModel, TradeRow, Won } from "./model";
import { teamGp } from "../calc/teamprofit";
import { howTable, sayHtml, say, type How } from "../calc/how";
import { payoutsOf, teamName, teamOf, teamMissing, paper, grid, item, sub, n, dot, PAST_NOTE, type ViewState, weekLabel, weekName, pjT, clT, KO, CAT_HOW, periodEnd, unreadNote } from "./docs";
import { expectedCarry, invoiceHeld, takenReqIds, isFridayPlanOut, isRough, payDayIn, planWindow, payGroups, projectFourWeeks, projectRates, shownProjects, spareCash, withExpected, ledgerRevenue, ledgerCost, lowestDay } from "./derive";
import { marginRatio } from "../calc/profit";
import { collectFigures, day, esc, fig, figT, record, md, month, ref, type Figure } from "./format";
import { editId, editValueText, FIELDS, type EditKind, type EditStatus } from "./edits";
import { isoAddDays, isoMonthEnd as monthLast } from "../calc/util";
import { BUDGET_CAT, BUDGET_LEFT_HOW, BUDGET_PAY_MONTHS, SPENT_HOW } from "../calc/budget";
import { earlyWord } from "./changes";
import { amt, cnt, eokT, pct, pctPt, signedAmt, signedWonT, unknownNote, wonT } from "../calc/money";
import { INVOICE_DAYS } from "../calc/unbilled";
import { opProfit } from "../calc/profit";
import { gapSummary, gapTotals } from "../calc/profitgap";

/** 긴 요청 내용은 앞부분만(전문은 인트라넷 지급요청). */
const cut = (t: string, k = 70) => (t.length > k ? `${t.slice(0, k)}…` : t);

export type MgmtScreen = "week" | "month" | "year" | "team";

/** 대표 보고 숫자 하나와 경영관리 보고에서 다시 낸 숫자. */
export interface Recon { ref: string; label: string; ceo: Won; mgmt: Won | null; ok: boolean }

/** 대표 보고에 찍힌 숫자(항목·값)가 경영관리 보고에 같은 항목·같은 값으로 있는지. 0.5원 안이면 같다. */
export function reconcile(ceo: Figure[], mg: Figure[], m?: ReportModel): Recon[] {
  const seen = new Set<string>(), out: Recon[] = [];
  for (const f of ceo) {
    const k = `${f.ref}|${Math.round(f.value)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    const same = mg.filter((g) => g.ref === f.ref);
    const hit = same.find((g) => Math.abs(g.value - f.value) < 0.5);
    // 대표 보고에 이 항목 값이 하나뿐이면, 경영관리 보고의 같은 항목은 모두 그 값이어야 한다(한 곳만 맞고 다른 곳이 틀린 것을 잡음).
    const single = ceo.every((c) => c.ref !== f.ref || Math.abs(c.value - f.value) < 0.5);
    const odd = single ? same.find((g) => Math.abs(g.value - f.value) >= 0.5) : undefined;
    out.push({ ref: f.ref, label: refLabel(f, m), ceo: f.value, mgmt: odd ? odd.value : hit ? hit.value : same[0]?.value ?? null, ok: !!hit && !odd });
  }
  return out;
}

/** 항목 코드 → 사람이 읽는 이름(붙임 1·어긋남 알림). 줄 이름은 모델에서 찾고, 안쪽 부호는 보이지 않는다. */
function refLabel({ ref: r, value }: Figure, md?: ReportModel): string {
  const m = (re: RegExp) => re.exec(r);
  const lm = md?.lastMonth;
  if (r === "pay") return "금요일 출금 합계";
  if (r === "ar") return "연체 외상매출금 합계";
  if (r === "sales") return "매출";
  if (r === "fw-low") return "4주 중 가장 적은 잔액";
  if (r === "inout") return !lm ? "지난달 입금·출금" : `지난달 ${Math.abs(value - lm.inTotal) < 0.5 ? "입금" : "출금"} 합계`;
  if (r === "profit-month") return "이달 이익";
  if (r === "profit-ytd") return "올해 누계 이익";
  if (r === "o-dept") return "팀 이익(올해)";
  if (r === "o-dept-gp") return "팀 총이익(올해)";
  let x;
  if ((x = m(/^fw-w(\d)$/))) { const w = md?.fourWeeks.weeks[+x[1]!]; return `${w ? weekName(w.from) : `${+x[1]! + 1}주째`} 끝 잔액`; }
  if ((x = m(/^flow-(\d{4})-(\d{2})$/))) return `${x[1]}년 ${+x[2]!}월 말 잔액`;
  if ((x = m(/^payg-(.+)$/))) return `출금 묶음(${md?.payouts.find((p) => p.item === x![1])?.itemName ?? "그 밖"})`;
  if ((x = m(/^(pay|req)-(.+)$/))) return `출금 ${(x[1] === "req" ? md?.unplannedRequests : md?.payouts)?.find((p) => p.id === x![2])?.client ?? "그 밖"}`;
  if ((x = m(/^ar-(.+)$/))) return `연체 외상매출금 ${md?.overdue.find((o) => o.id === x![1])?.client ?? "그 밖"}`;
  if (r === "inv") return "계산서 미발행 합계";
  if ((x = m(/^inv-(.+)$/))) return `계산서 ${md?.monthSales.invoicesDue.find((v) => v.id === x![1])?.client ?? "그 밖"}`;
  if ((x = m(/^in-(.+)$/))) return `지난달 입금: ${lm?.inItems.find((i) => i.id === x![1])?.label ?? "그 밖"}`;
  if ((x = m(/^out-(.+)$/))) return `지난달 출금: ${lm?.outItems.find((i) => i.id === x![1])?.label ?? "그 밖"}`;
  if ((x = m(/^team-(.+)$/))) return `팀 실적: ${md?.teams.find((t) => t.id === x![1])?.name ?? "그 밖"}`;
  if ((x = m(/^proj-(.+)$/))) return `프로젝트 ${md?.projects.find((p) => p.id === x![1])?.name ?? "그 밖"}`;
  return "그 밖";
}

// ───────── 공통 ─────────

/** 괘선 표(금액 단위 「원」은 문서 정보에 한 번). 줄마다 같은 회색 보조 글 「자금계획(원 전표 없음)」이 3줄 이상이면 표 아래 ※ 한 줄로. */
const NO_SRC = `<span class="sub">자금계획(원 전표 없음)</span>`;
const g = (cols: string[], rows: string[], foot = "") => {
  const same = rows.filter((r) => r.includes(NO_SRC)).length >= 3;
  const rs = same ? rows.map((r) => r.replace(NO_SRC, "")) : rows;
  return grid(cols, rs.length ? rs : [`<tr><td class="c" colspan="${cols.length}">없음</td></tr>`], foot) + (same ? `<p class="remark">※ 거래처 근거: 자금계획(원 전표 없음).</p>` : "");
};
/** 고친 칸 표시(인쇄에도 나옴: 근거 문서는 원자료와 다른 줄을 밝힌다). */
const edMark = (m: ReportModel, kind: EditKind, key: string | null | undefined, ...fields: string[]) =>
  key && fields.some((f) => m.edited?.has(editId(kind, key, f))) ? ` <span class="mg-ed">(고침)</span>` : "";
/** 근거 전표 줄 합이 금액과 다르면 눈에 띄게(같으면 아래 목록 줄 수만). */
const evCheck = (lines: { amount: Won }[] | undefined, amount: Won) => {
  if (!lines?.length) return `<span class="sub">근거 전표 없음</span>`;
  const s = lines.reduce((a, l) => a + l.amount, 0);
  return Math.abs(s - amount) < 0.5 ? "" : `<span class="sub warn">전표 ${cnt(lines.length)}줄 합 ${amt(s)}(다름)</span>`;
};
/** 근거 전표 줄 목록(접어 둠. 인쇄에는 줄 수만 나옴). */
function evList(m: ReportModel, r: string): string {
  const ls = m.evidence[r];
  if (!ls?.length) return "";
  return `<details class="mg-ev"><summary>근거 전표 ${cnt(ls.length)}줄</summary><table class="grid mg-evt"><thead><tr><th>날짜</th><th>전표</th><th>계정</th><th>거래처</th><th>적요</th><th class="n">금액</th></tr></thead><tbody>${ls.map((l) => `<tr><td class="nowrap">${l.date ? md(l.date) : ""}</td><td>${esc(l.no)}</td><td>${esc(l.account)}</td><td>${esc(l.client)}</td><td>${esc(l.memo)}</td><td class="n">${amt(l.amount)}</td></tr>`).join("")}</tbody></table></details>`;
}
const sumOf = (xs: { amount: Won }[]) => xs.reduce((a, x) => a + x.amount, 0);

/** 자금 줄 하나(4주·6개월 근거). */
interface CashRow { date: string; kind: "들어옴" | "나감"; label: string; src: string; amount: Won }

interface CashSpan { from: string; to: string; in: Won; out: Won; end: Won; lines: { row: CashRow; bal: Won | null }[] }
const byDate = (a: CashRow, b: CashRow) => a.date.localeCompare(b.date) || (a.kind === b.kind ? 0 : a.kind === "들어옴" ? -1 : 1);
/** 기간(구간)마다 건별 줄. 입금·출금은 건별 줄 합, 끝 잔액은 앞 구간 끝 + 입금 − 출금(건별 줄로 대표 보고 숫자를 대조한다).
 *  그날 끝 잔액(그날 마지막 줄에만)은 balOn 에서: 4주는 대표 보고와 같은 projectFourWeeks 한 벌, 달마다는 runCash. */
function listCash(opening: Won, rows: CashRow[], spans: { from: string; to: string }[], balOn: (d: string) => Won): CashSpan[] {
  const sorted = [...rows].sort(byDate);
  let end = opening;
  return spans.map((s) => {
    const rs = sorted.filter((r) => r.date >= s.from && r.date <= s.to);
    const i = sumOf(rs.filter((r) => r.kind === "들어옴")), o = sumOf(rs.filter((r) => r.kind === "나감"));
    end += i - o;
    return { ...s, in: i, out: o, end, lines: rs.map((row, k) => ({ row, bal: rs[k + 1]?.date === row.date ? null : balOn(row.date) })) };
  });
}

/** 달마다(6개월 근거): 날짜 순 입출금 줄로 그날 끝 잔액과 가장 적은 날을 낸다. */
function runCash(opening: Won, rows: CashRow[], spans: { from: string; to: string }[]) {
  const delta = new Map<string, Won>();
  for (const r of rows) delta.set(r.date, (delta.get(r.date) ?? 0) + (r.kind === "들어옴" ? r.amount : -r.amount));
  const from = spans[0]?.from ?? "", to = spans.at(-1)?.to ?? "";
  const bal = new Map<string, Won>();
  if (from && !delta.has(from)) delta.set(from, 0);   // 가장 적은 날은 그날 끝 잔액끼리 견준다(대표 보고와 같은 뜻): 첫날도 하루로
  let b = opening, low: { date: string; balance: Won } | null = null;
  for (const d of [...delta.keys()].sort()) {
    if (d < from || d > to) continue;
    b += delta.get(d)!; bal.set(d, b);
    if (!low || b < low.balance) low = { date: d, balance: b };
  }
  return { spans: listCash(opening, rows, spans, (d) => bal.get(d)!), low };
}

function cashTable(sp: CashSpan, head: string, endRef: string | null, open = false): string {
  const rows = sp.lines.map(({ row, bal }) => `<tr><td class="nowrap">${md(row.date)}</td><td>${row.kind === "들어옴" ? "입금 예정" : "출금 예정"}</td><td class="raw">${esc(row.label)}<span class="sub">${esc(row.src)}</span></td>${n(row.kind === "들어옴" ? amt(row.amount) : "")}${n(row.kind === "나감" ? amt(row.amount) : "")}${n(bal == null ? "" : amt(bal))}</tr>`);
  const endCell = endRef ? fig(endRef, sp.end) : amt(sp.end);
  return `<details class="mg-fold"${open ? " open" : ""}><summary><span>${head}</span><span class="mg-sum">들어올 ${amt(sp.in)} · 나갈 ${amt(sp.out)} · 끝 잔액 ${amt(sp.end)}</span></summary>${g(["날짜", "구분", "내용", "입금 예정|n", "출금 예정|n", "그날 끝 잔액|n"], rows, `<tr><th colspan="3">${cnt(sp.lines.length)}건 · 끝 잔액</th>${n(amt(sp.in))}${n(amt(sp.out))}${n(endCell)}</tr>`)}</details>`;
}

// ───────── 근거 묶음(사용자 2026-12-17) ─────────
// 대표 보고 숫자마다 근거를 「묶음」 하나(번호 1-가 …)로 낸다. 묶음은 문서 안 자리(id="mgb-…"), 대조 숫자(refs), 한 줄 요약(sum),
// 화면에만 보이는 설명(say·asks, .no-print 라 인쇄에 안 나옴), 줄 하나만 골라 인쇄할 건별 줄(rows)을 갖는다.
// 목차·고른 것만 인쇄(mgmtPick·reportPage)는 이 목록만 쓴다. 근거 숫자는 아래 표를 그리며 낸 그 값이라 다시 계산하지 않는다.

export interface BasisRow { key: string; label: string; amount: Won }
export interface Basis {
  /** 이 묶음의 본문(현황 확인표에서 서랍에 보일 때). */
  html: string;
  id: string; no: string; item: string; title: string; refs: string[]; sum: string; say: string; asks: [string, string][]; rows: BasisRow[];
}
interface BasisText { sum: string; say: string; asks?: [string, string][] }

let built: Basis[] | null = null;   // finish() 안에서만 모은다
let curItem = { no: 0, title: "" };
let cur: Basis | null = null;

/** 설명 글의 읽기 쉬운 금액: 4억 4,770만원 · 0원. */
const plain = (h: string) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const ask = (q: string, a: string): [string, string] => [q, a];

/** 항목(1. 2. …). 안의 묶음 번호(1-가)는 이 항목 번호를 쓴다. */
function itm(no: number, title: string, body: () => string): string {
  curItem = { no, title };
  return item(no, title, body());
}

/** 근거 묶음 하나. body 안의 대조 숫자(fig)가 refs, pick() 줄이 rows. 설명(text)은 body 를 그린 뒤 그 합계·건수로 만든다. */
function basis(idx: number, id: string, title: string, body: () => string, text: (b: Basis) => BasisText): string {
  const b: Basis = { id, no: `${curItem.no}-${KO[idx]}`, item: `${curItem.no}. ${plain(curItem.title)}`, title: plain(title), refs: [], html: "", sum: "", say: "", asks: [], rows: [] };
  const up = cur;
  cur = b;
  let out: string;
  try {
    const r = collectFigures(body);
    out = r.out;
    for (const f of r.figs) record(f.ref, f.value);   // 문서 전체 대조에도 그대로
    b.refs = [...new Set(r.figs.map((f) => f.ref))];
  } finally { cur = up; }
  Object.assign(b, { asks: [], ...text(b) });
  built?.push(b);
  const asks = b.asks.length ? `<dl class="mg-asks">${b.asks.map(([q, a]) => `<dt>물으시면 「${q}」</dt><dd>${sayHtml(a)}</dd>`).join("")}</dl>` : "";
  b.html = `<aside class="mg-say no-print"><p class="mg-say-h">대표님께 이렇게 설명</p><p>${sayHtml(b.say)}</p>${asks}</aside>${out}`;
  return `<section class="mg-basis" id="mgb-${id}" data-basis="${id}">${sub(idx, title, b.html)}</section>`;
}
/** 근거 묶음 하나만(현황 확인표 행 → 오른쪽 서랍). 문서에 그린 그대로. */
export function basisHtml(doc: MgmtDoc, id: string): { title: string; html: string } | null {
  const b = doc.bases.find((x) => x.id === id);
  return b ? { title: b.title, html: b.html } : null;
}

/** 건별 줄 하나를 골라 인쇄할 수 있게(<tr 뒤에 붙인다). 열쇠 = 묶음 id + 줄 열쇠(코드). */
function pick(key: string, label: string, amount: Won): string {
  if (!cur) return "";
  const k = `${cur.id}:${key}`;
  cur.rows.push({ key: k, label: plain(label), amount });
  return ` data-pick="${esc(k)}"`;
}

/** 건별 줄의 계산 방법: 좁은 칸에 끼지 않게 그 줄 바로 아래 온 너비 줄에 둔다. 고른 것만 인쇄할 때는 앞 줄을 따른다(CSS .mg-how). */
/** 표 밑 풀이. 이 문서는 본인이 보므로 긴 것은 문장마다 한 줄. */
const remark = (s: string): string => `<p class="remark">${sayHtml(`※ ${s}`)}</p>`;
const howLine = (h: How | undefined, cols: number): string => (h?.length ? `<tr class="mg-how"><td colspan="${cols}">${howTable(h)}</td></tr>` : "");

const biggest = <T extends { amount: Won }>(xs: T[]) => xs.reduce<T | undefined>((a, x) => (!a || x.amount > a.amount ? x : a), undefined);

// ───────── 주간 ─────────

function weekPay(m: ReportModel, st: ViewState): string {
  const all = payoutsOf(m, st);
  const pays = all.filter((p) => p.checked), left = all.filter((p) => !p.checked);
  const isReq = (id: string) => m.unplannedRequests.some((x) => x.id === id);
  const payRef = (id: string) => (isReq(id) ? `req-${id}` : `pay-${id}`);
  const row = (p: (typeof all)[number], i: number, withFig: boolean) => {
    const q = p.request, pr = p.project !== undefined ? p.project : q?.project ?? null;
    const req = isReq(p.id);
    const [kind, key]: [EditKind, string | null | undefined] = req ? ["req", p.id] : ["pay", p.key];
    const what = p.what !== undefined ? p.what : q ? [q.item, q.detail].filter(Boolean).join(" · ") : "";
    const src = req ? `지급요청 ${esc(p.id)}` : p.key ? `자금계획 ${esc(p.key.replace(/^plan:/, "").split("|")[0]!)}` : "자금계획(원 전표 없음)";
    const qcell = q ? `${esc(q.requester)} ${md(q.date)}<span class="sub">요청 ${amt(q.amount)}${q.amount !== p.amount ? " <b>금액 다름</b>" : ""}</span>` : `<b>요청서 없음</b>`;
    const pname = pr ? m.projects.find((x) => x.id === pr.code)?.name ?? pr.name : "";
    const proj = pr ? `${pjT(esc(pname), pname)}<span class="sub">${esc(pr.code)}</span>` : "";
    return `<tr${pick(p.id, `${esc(p.client)}${pname ? ` · ${esc(pname)}` : ""}`, p.amount)}><td class="c">${i + 1}</td><td class="cl">${clT(ref(payRef(p.id), esc(p.client)), p.client)}<span class="sub">${src}</span></td><td class="pj">${proj}${edMark(m, kind, key, "project")}</td><td class="raw">${esc(cut(what))}${edMark(m, kind, key, "what")}</td><td>${qcell}</td>${n((withFig ? fig(payRef(p.id), p.amount) : amt(p.amount)) + edMark(m, kind, key, "amount", "drop"))}</tr>`;
  };
  const cols = ["번호", "거래처·근거", "프로젝트", "내용", "지급요청서", "금액|n"];
  const total = sumOf(pays);
  const groups = [...payGroups(pays)];
  const noReq = pays.filter((p) => !p.request).length;
  const groupNote = () => groups.length ? remark(`대표 보고에서 한 줄로 묶은 것(지급요청서 없고 같은 자금항목 3건 이상): ${groups.map(([k, gs]) => `${esc(gs[0]!.itemName || k)} ${cnt(gs.length)}건 ${(record(`payg-${k}`, sumOf(gs)), amt(sumOf(gs)))}`).join(" · ")}`) : "";
  return basis(0, "w-pay", `대표 보고에 넣은 출금 ${cnt(pays.length)}건`, () => g(cols, pays.map((p, i) => row(p, i, true)), `<tr><th colspan="5">합계 ${cnt(pays.length)}건${unreadNote(m)}</th>${n(fig("pay", total))}</tr>`) +
      remark("근거: 자금계획은 위하고 비고의 원 전표(거래처코드-날짜번호), 지급요청은 인트라넷 요청 번호로 이음. 지급요청서는 자금계획 줄과 짝지은 요청.") + groupNote(),
    () => {
      const big = biggest(pays);
      return { sum: `${cnt(pays.length)}건 ${wonT(total)}`,
        say: `이번 ${day(m.fourWeeks.payDate)} 출금은 <b>${cnt(pays.length)}건, ${eokT(total)}</b>입니다. 위하고 자금계획에 이날 지급으로 잡힌 건과, 자금 화면에서 체크한 인트라넷 지급요청을 더했습니다.${big ? `\n가장 큰 건은 ${esc(big.client)} ${eokT(big.amount)}입니다.` : ""}`,
        asks: [ask("이 건은 무엇 때문에 나가나요?", "「내용」 칸이 지급 내용, 「지급요청서」 칸이 요청자·요청일입니다. 원문은 인트라넷 지급요청에서 같은 요청 번호로 찾습니다."),
          ...(noReq ? [ask("요청서 없음은 무엇인가요?", `자금계획에는 있지만 짝지은 인트라넷 지급요청서가 없는 ${cnt(noReq)}건입니다. 「거래처·근거」 칸의 자금계획 번호(거래처코드-날짜번호)로 위하고 전표를 찾습니다.`)] : [])] };
    }) +
    (left.length ? basis(1, "w-pay-left", `넣지 않은 것 ${cnt(left.length)}건(합계에 없음)`, () => g(cols, left.map((p, i) => row(p, i, false)), `<tr><th colspan="5">합계에 넣지 않음</th>${n(amt(sumOf(left)))}</tr>`) +
      remark("자금계획에 없던 요청 중 자금 화면에서 체크하지 않은 것과, 대표 보고에서 뺀 출금."),
    () => ({ sum: `${cnt(left.length)}건 ${wonT(sumOf(left))}(합계에 없음)`,
      say: `이번 출금 합계에 넣지 않은 ${cnt(left.length)}건(${eokT(sumOf(left))})입니다. 자금계획에 없던 인트라넷 지급요청 중 자금 화면에서 체크하지 않은 것과, 대표 보고에서 뺀 출금입니다.`,
      asks: [ask("이것도 이번 주에 나가나요?", "체크하지 않은 요청은 이번 금요일 합계에 없습니다. 내보내려면 자금 화면에서 체크하면 대표 보고와 이 근거가 함께 바뀝니다.")] })) : "");
}


/** 프로젝트 남은 예산으로 어림한 예상 출금(사용자 2026-12-17 질문 「프로젝트 예산으로 계산한 예상 출금액은 볼 수 없나」).
 *  계산은 calc/budget.ts 가 한 번 하고, 여기서는 그 예상 줄(날짜·금액·계산식 how)을 프로젝트마다 묶어 보인다. 잔액에는 넣지 않는 어림값. */
function budgetBasis(m: ReportModel, idx: number, id: string, xs: ExpectedItem[], span: string): string {
  // 지난 보고: 예상 출금은 지금 자료라 그때 것을 다시 내지 않는다(fromCalc expectedAll 을 비움). 「없다」로 읽히지 않게 그 까닭을 말한다.
  if (m.past) return basis(idx, id, "프로젝트 남은 예산 예상 출금", () => `<p class="plain">${PAST_NOTE}</p>`,
    () => ({ sum: "지난 보고", say: "지난 보고라 프로젝트 남은 예산 예상 출금은 다시 내지 않습니다(그때의 예산·지급 요청이 남아 있지 않음)." }));
  const list = xs.filter((e) => e.cat === BUDGET_CAT).sort((a, b) => a.date.localeCompare(b.date));
  const by = new Map<string, ExpectedItem[]>();
  for (const e of list) { const c = e.project?.code ?? e.id; (by.get(c) ?? by.set(c, []).get(c)!).push(e); }
  const groups = [...by].map(([code, es]) => ({ code, es, amount: sumOf(es), name: es[0]!.project?.name ?? es[0]!.label }))
    .sort((a, b) => b.amount - a.amount);
  const total = sumOf(list);
  return basis(idx, id, `프로젝트 남은 예산 예상 출금(어림, 잔액에 넣지 않음) ${cnt(groups.length)}개`, () =>
    g(["프로젝트", "나갈 날", "금액|n"], groups.map((x) =>
      `<tr${pick(x.code, `${esc(x.code)} ${esc(x.name)}`, x.amount)}><td class="pj">${pjT(esc(x.name), x.name)}<span class="sub">${esc(x.code)}</span></td><td>${x.es.map((e) => `<span class="nowrap">${md(e.date)} ${amt(e.amount)}</span>`).join(" · ")}</td>${n(amt(x.amount))}</tr>${howLine(x.es[0]!.how, 3)}`),
      groups.length ? `<tr><th colspan="2">합계 ${cnt(groups.length)}개 · ${cnt(list.length)}번</th>${n(amt(total))}</tr>` : "") +
    remark(`${span}. 어림값이라 잔액·대표 보고 합계에는 넣지 않음.`) + howTable([...CAT_HOW[BUDGET_CAT]!, ["연결", "프로젝트 코드로 인트라넷 예산과 장부 원가를 이음"]]),
  () => {
    const big = groups[0];
    return { sum: `${cnt(groups.length)}개 ${wonT(total)}`,
      say: groups.length
        ? `${span} 프로젝트 남은 예산에서 나갈 것으로 어림한 원가는 <b>${cnt(groups.length)}개 프로젝트, ${eokT(total)}</b>입니다. 남은 예산 = ${BUDGET_LEFT_HOW}이고, 부가세를 더했습니다. 쓴 금액은 ${SPENT_HOW}입니다.${big ? `\n가장 큰 곳은 ${esc(big.code)} ${esc(big.name)} ${eokT(big.amount)}입니다.` : ""} 어림값이라 잔액에는 넣지 않았습니다.`
        : `${span} 프로젝트 남은 예산에서 나갈 것으로 어림한 원가는 없습니다. 정산이 끝났거나(팀장·관리팀 승인) 남은 예산이 0인 프로젝트는 넣지 않습니다.`,
      asks: [ask("예산은 무엇인가요?", "인트라넷 실행가와 사전견적 × 원가율 중 큰 쪽입니다. 실행가는 나중에 채워지는 경우가 있어 둘 중 큰 값을 씁니다."),
        ask("언제 나가나요?", `「나갈 날」 칸입니다. 행사가 있는 달의 ${cnt(BUDGET_PAY_MONTHS)}달 뒤, 그 달 마지막 금요일로 잡았습니다. 이미 지난 날이면 남은 금요일로 옮깁니다. 줄 바로 아래에 식을 적었습니다.`),
        ask("예산을 넘으면요?", "예산은 어림값이라 넘는지 따지지 않습니다. 남은 예산이 0 이하면 예상 출금도 없습니다.")] };
  });
}

function weekCash(m: ReportModel, st: ViewState): string {
  const fw = m.fourWeeks;
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const payTotal = sumOf(pays);
  const parts: string[] = [];
  // 가. 출발 잔액 = 계좌 합
  const acc = sumOf(m.accounts.map((a) => ({ amount: a.balance })));
  parts.push(basis(0, "w-open", "오늘 잔액(출발)", () => m.accounts.length
    ? g(["계좌", "잔액|n"], m.accounts.map((a) => `<tr><td>${esc(a.name)}<span class="sub">${esc(a.id)}</span></td>${n(amt(a.balance))}</tr>`), `<tr><th>계좌 합계</th>${n(amt(acc))}</tr>`) +
      (Math.abs(acc - fw.opening) < 0.5 ? remark(`출발 잔액 ${wonT(fw.opening)} = 계좌 합계.`) : remark(`<span class="warn">출발 잔액 ${wonT(fw.opening)}이 계좌 합계와 ${wonT(fw.opening - acc)} 다름.</span>`))
    : `<p class="plain">${sayHtml(`예금 종류별 잔액 없음(시산표가 없음). 출발 잔액 ${wonT(fw.opening)}.`)}</p>`,
  () => ({ sum: `${wonT(fw.opening)}`,
    say: `4주 자금은 오늘 회사 통장 잔액 합계 <b>${eokT(fw.opening)}</b>에서 시작합니다.${m.accounts.length ? `\n계좌 ${cnt(m.accounts.length)}개 잔액을 더한 값이고, 통장 사이 이체는 합계에 영향이 없습니다.` : ""}`,
    asks: [ask("어디 잔액인가요?", "장부(위하고 시산표)의 예금 종류별 잔액입니다. 정기예금은 따로 둡니다.")] })));
  // 나. 날짜별 자금계획 + 금요일 출금
  const rows: CashRow[] = fw.plan
    ? fw.plan.filter((p) => !isFridayPlanOut(fw, p)).map((p) => ({ date: p.date, kind: p.kind, label: p.label, src: `자금계획 ${p.key.replace(/^t:/, "거래처 ").replace(/^item:/, "항목 ")}`, amount: p.amount }))
    : fw.flows.flatMap((f) => [...(f.in ? [{ date: f.date, kind: "들어옴" as const, label: "자금계획 입금(건별 없음)", src: "", amount: f.in }] : []), ...(f.out ? [{ date: f.date, kind: "나감" as const, label: "자금계획 출금(건별 없음)", src: "", amount: f.out }] : [])]);
  // 자금계획 건별 합이 대표 보고가 쓴 날짜별 합과 같은지(같은 원자료에서 나왔으니 다르면 계산 오류)
  const flowGap = fw.plan ? fw.flows.filter((f) => {
    const rs = rows.filter((r) => r.date === f.date);
    return Math.abs(sumOf(rs.filter((r) => r.kind === "들어옴")) - f.in) > 0.5 || Math.abs(sumOf(rs.filter((r) => r.kind === "나감")) - f.out) > 0.5;
  }) : [];
  if (payTotal) rows.push({ date: payDayIn(fw), kind: "나감", label: `${day(fw.payDate)} 출금 ${cnt(pays.length)}건${unreadNote(m)}`, src: "1항 합계", amount: payTotal });
  // 확실한 예상(지급 요청·고정 지출·세금 등)은 확정에 넣는다(사용자 2026-12-04). 체크해 금요일 출금에 넣은 요청은 뺀다.
  const taken = takenReqIds(pays);
  for (const e of fw.expected) if (!taken.has(e.id) && !isRough(e)) rows.push({ date: e.date, kind: e.kind, label: e.label, src: e.cat ?? "예상", amount: e.amount });
  // 그날 끝 잔액·가장 적은 날은 대표 보고 4주 표와 같은 한 벌(projectFourWeeks). 주 합·끝 잔액은 위 건별 줄을 더해 대표 보고와 대조.
  const pj = projectFourWeeks(fw, payoutsOf(m, st)), dayBal = new Map(pj.days.map((d) => [d.date, d.bal]));
  const r = { spans: listCash(fw.opening, rows, fw.weeks, (d) => dayBal.get(d) ?? NaN), low: pj.low };
  const tbl = () => r.spans.map((s, i) => cashTable(s, `${weekName(s.from)} (${md(s.from)}~${md(s.to)})`, `fw-w${i}`, i === 0)).join("");   // 묶음 안에서 그려야 대조 숫자가 묶음에 든다
  // 다·라. 어림 예상(잔액에 넣지 않음): 프로젝트 남은 예산은 프로젝트마다, 그 밖(미수 입금 등)은 건별
  const roughAll = fw.expected.filter((e) => !taken.has(e.id) && isRough(e));
  const exp: CashRow[] = roughAll.map((e) => ({ date: e.date, kind: e.kind, label: e.label, src: "예상", amount: e.amount }));
  const lowE = pj.lowExp;
  const lowV = r.low.balance;   // 대표 보고는 확정분(그래프·표와 같은 값, 사용자 2026-12-04)
  parts.push(basis(1, "w-weeks", "날짜별 입금·출금 예정(자금계획 + 확실한 예상)", () => tbl() +
    remark(`4주 중 가장 적은 잔액: ${md(r.low.date)} ${wonT(r.low.balance)}.${exp.length ? `\n예상까지 넣으면 ${md(lowE.date)} ${wonT(lowE.balance)}.` : ""}\n대표 보고 금액 ${figT("fw-low", lowV)}.${m.minCash ? `\n최소 보유현금 ${wonT(m.minCash)}.` : ""}` +
      (flowGap.length ? `<br><span class="warn">자금계획 건별 합이 날짜별 합과 다른 날 ${cnt(flowGap.length)}일: ${flowGap.slice(0, 5).map((f) => md(f.date)).join(", ")}.</span>` : "")),
  () => ({ sum: `가장 적은 잔액 ${md(r.low.date)} ${wonT(lowV)}`,
    say: `앞으로 4주 동안 위하고 자금계획의 입금·출금 예정과 확실한 예상(지급 요청·고정 지출·카드 대금·세금 등)을 날짜순으로 더했습니다. 잔액이 가장 적은 날은 <b>${md(r.low.date)}, ${eokT(lowV)}</b>입니다.${m.minCash ? `\n최소 보유현금 ${eokT(m.minCash)}${spareCash(lowV, m.minCash) < 0 ? "보다 적습니다" : "보다 많습니다"}.` : ""}${exp.length ? `\n어림 예상까지 넣으면 ${md(lowE.date)} ${eokT(lowE.balance)}입니다.` : ""}`,
    asks: [ask("주마다 끝 잔액은요?", "주마다 펼친 표의 맨 아래 「끝 잔액」입니다. 대표 보고 4주 표와 같은 값입니다."),
      ask("어림 예상은 왜 따로인가요?", "프로젝트 남은 예산·미수 입금은 날짜·금액이 어림값이라 잔액에 넣지 않고 아래 묶음에 따로 적었습니다.")] })));
  parts.push(budgetBasis(m, 2, "w-budget", roughAll, "4주 안"));
  const other = roughAll.filter((e) => e.cat !== BUDGET_CAT).sort((a, b) => a.date.localeCompare(b.date));
  if (other.length) {
    const oin = sumOf(other.filter((e) => e.kind === "들어옴")), oout = sumOf(other.filter((e) => e.kind === "나감"));
    parts.push(basis(3, "w-rough", `그 밖 어림 예상(미수 입금 등, 잔액에 넣지 않음) ${cnt(other.length)}건`, () =>
      g(["날짜", "구분", "내용", "금액|n"], other.map((e) => `<tr${pick(e.id, esc(e.label), e.amount)}><td class="nowrap">${md(e.date)}</td><td>${e.kind === "들어옴" ? "입금 예정" : "출금 예정"}</td><td>${esc(e.label)}</td>${n(amt(e.amount))}</tr>${howLine(e.how, 4)}`),
        `<tr><th colspan="3">들어올 ${amt(oin)} · 나갈</th>${n(amt(oout))}</tr>`),
    () => ({ sum: `${cnt(other.length)}건 들어올 ${wonT(oin)} · 나갈 ${wonT(oout)}`,
      say: `자금계획에 아직 없어 어림으로 잡은 입금 ${eokT(oin)}${oout ? `, 출금 ${eokT(oout)}` : ""}입니다. 주로 계산서를 낸 뒤 아직 안 들어온 외상매출금이고, 날짜는 그 거래처가 입금해 온 날 수로 어림했습니다. 잔액에는 넣지 않았습니다.`,
      asks: [ask("확실히 들어오나요?", "아직 자금계획에 잡히지 않은 것이라 어림입니다. 자금계획에 날짜가 잡히면 위 날짜별 표로 옮겨 갑니다.")] })));
  }
  if (m.planChanges?.length) parts.push(basis(4, "w-changes", `지난주 보고보다 바뀐 일정 ${cnt(m.planChanges.length)}건`, () =>
    g(["구분", "내용", "지난주|n", "지금|n", "잔액에|n"], m.planChanges!.map((x) => `<tr${pick(`${x.kind}|${x.key}`, esc(x.label), x.diff)}><td>${x.kind === "들어옴" ? "입금 예정" : "출금 예정"}</td><td>${esc(x.label)}${earlyWord(x) ? ` ${earlyWord(x)}` : ""}</td>${n(amt(x.before))}${n(amt(x.after))}${n(signedAmt(x.diff))}</tr>`)),
  () => {
    const net = m.planChanges!.reduce((a, x) => a + x.diff, 0);
    return { sum: `${cnt(m.planChanges!.length)}건 잔액에 ${signedWonT(net)}`,
      say: `지난주 대표 보고 때와 견주어 날짜나 금액이 바뀐 자금계획 ${cnt(m.planChanges!.length)}건입니다. 모두 합쳐 4주 잔액이 ${eokT(Math.abs(net))} ${net >= 0 ? "늘었습니다" : "줄었습니다"}.`,
      asks: [ask("「일찍 들어옴·나감」은요?", "예정일 전에 이미 입금·출금되어 남은 예정이 0이 된 건입니다.")] };
  }));
  return parts.join("");
}

function receivables(m: ReportModel, pre: string): string {
  const od = m.overdue;
  const a = basis(0, `${pre}-ar`, `입금 예정일이 지난 외상매출금 ${cnt(od.length)}건`, () => g(["거래처", "입금 예정일", "지난 날|n", "근거", "금액|n"], od.map((r) =>
    `<tr${pick(r.id, esc(r.client), r.amount)}><td class="cl">${clT(ref(`ar-${r.id}`, esc(r.client)), r.client)}<span class="sub">${esc(r.key ?? r.id)}</span></td><td class="nowrap">${dot(r.dueDate)}</td>${n(`${cnt(r.daysLate)}일`)}<td>${evCheck(m.evidence[`ar-${r.id}`], r.amount)}${evList(m, `ar-${r.id}`)}</td>${n(fig(`ar-${r.id}`, r.amount) + edMark(m, "ar", r.key, "amount", "drop"))}</tr>`),
    `<tr><th colspan="4">합계 ${cnt(od.length)}건</th>${n(fig("ar", sumOf(od)))}</tr>`) +
    remark("입금 예정일: 자금계획 입금 예정일, 없으면 그 거래처가 지금까지 입금해 온 평균 날수로 어림한 날. 근거 전표는 매출(외상) 전표, 일부 받은 것은 받은 만큼 뺀 줄."),
  () => {
    const old = od.reduce<(typeof od)[number] | undefined>((x, r) => (!x || r.daysLate > x.daysLate ? r : x), undefined);
    return { sum: `${cnt(od.length)}건 ${wonT(sumOf(od))}`,
      say: od.length ? `입금 예정일이 지났는데 아직 들어오지 않은 외상매출금은 <b>${cnt(od.length)}건, ${eokT(sumOf(od))}</b>입니다.${old ? `\n가장 오래된 건은 ${esc(old.client)} ${eokT(old.amount)}로 ${cnt(old.daysLate)}일 지났습니다.` : ""}` : "입금 예정일이 지난 외상매출금은 없습니다.",
      asks: [ask("입금 예정일은 어떻게 정했나요?", "자금계획의 입금 예정일입니다. 자금계획에 없으면 그 거래처가 지금까지 입금해 온 평균 날 수로 어림했습니다."),
        ask("근거는요?", "줄마다 「근거 전표」를 펼치면 매출(외상) 전표가 나옵니다. 일부 받은 건은 받은 만큼 뺀 금액입니다.")] };
  });
  const held = invoiceHeld(m), inv = held ? [] : m.monthSales.invoicesDue;
  const invT = inv.reduce((s, v) => s + (v.amount ?? 0), 0);
  const b = basis(1, `${pre}-inv`, held ? "계산서 미발행 판단 보류" : `계산서 미발행 ${cnt(inv.length)}건`, () => held ? `<p>기대는 자료가 보류라 세지 않았습니다(${esc(held)}).</p>` : g(["프로젝트", "계산서 낼 날", "안 낸 금액|n"], inv.map((v) =>
    `<tr${pick(v.id, esc(v.client), v.amount ?? 0)}><td class="cl">${clT(ref(`inv-${v.id}`, esc(v.client)), v.client)}</td><td class="nowrap">${dot(v.date)}${edMark(m, "inv", v.id, "date")}</td>${n((v.amount == null ? "견적 없음" : fig(`inv-${v.id}`, v.amount)) + edMark(m, "inv", v.id, "amount", "drop"))}</tr>`),
    inv.length ? `<tr><th colspan="2">합계 ${cnt(inv.length)}건</th>${n(fig("inv", invT))}</tr>` : "") +
    remark(`행사 뒤 ${INVOICE_DAYS}일이 넘었는데 장부 매출이 견적보다 적은 프로젝트. 금액은 인트라넷 견적 − 장부 매출. 팀장 승인으로 정산이 끝났거나, 계산서가 다른 코드로 들어가 있거나, 견적을 확인할 것은 뺌.`),
  () => held ? { sum: "판단 보류", say: `계산서 미발행은 세지 않았습니다(${esc(held)}).`, asks: [] } : ({ sum: `${cnt(inv.length)}건 ${wonT(invT)}`,
    say: inv.length ? `행사 뒤 ${INVOICE_DAYS}일이 넘었는데 장부 매출이 견적보다 적은 프로젝트가 <b>${cnt(inv.length)}건, ${eokT(invT)}</b>입니다. 계산서를 내야 매출과 입금 일정이 잡힙니다.` : `행사 뒤 ${INVOICE_DAYS}일이 넘도록 계산서를 내지 않은 것으로 보이는 프로젝트는 없습니다.`,
    asks: [ask("금액은 확정인가요?", "인트라넷 견적에서 장부 매출을 뺀 금액이라 실제로 낼 계산서와 다를 수 있습니다.")] }));
  return a + b;
}

/** 큰 15곳만 줄로, 나머지는 한 줄로 더한다(표 합 = 회사 전체). */
function topTrades(ts: TradeRow[]): TradeRow[] {
  const rest = ts.slice(15);
  return rest.length ? [...ts.slice(0, 15), { id: "rest", client: `그 밖 ${cnt(rest.length)}곳`, month: rest.reduce((s, t) => s + t.month, 0), ytd: rest.reduce((s, t) => s + t.ytd, 0) }] : ts;
}
/** 매출 근거: 거래처별(분개장 매출 계정). 합 = 대표 보고 매출. */
function salesBasis(m: ReportModel, idx: number, id: string): string {
  const rows = topTrades(m.trades.sales).filter((t) => t.month);
  const total = rows.reduce((s, t) => s + t.month, 0);
  const s = m.monthSales;
  return basis(idx, id, `${month(s.month)} 매출 거래처별${s.complete ? "" : "(마감 전)"}`, () => g(["거래처", "매출|n"], rows.map((t) => `<tr${pick(t.id, esc(t.client), t.month)}><td class="cl">${clT(esc(t.client), t.client)}<span class="sub">${esc(t.id)}</span></td>${n(amt(t.month))}</tr>`),
    `<tr><th>합계 ${cnt(rows.length)}곳</th>${n(fig("sales", total))}</tr>`) +
    remark("분개장 매출 계정을 거래처코드로 묶음(15곳 밖은 한 줄)."),
  () => {
    const big = biggest(rows.map((t) => ({ ...t, amount: t.month })));
    return { sum: `${cnt(rows.length)}곳 ${wonT(total)}`,
      say: `${month(s.month)} 매출은 <b>${eokT(total)}</b>이고 거래처 ${cnt(rows.length)}곳에서 나왔습니다.${big ? `\n가장 큰 곳은 ${esc(big.client)} ${eokT(big.amount)}입니다.` : ""}${s.complete ? "" : "\n이달은 아직 마감 전이라 더 늘 수 있습니다."}`,
      asks: [ask("매출 기준은요?", "장부(분개장) 매출 계정에 잡힌 금액입니다. 입금 여부와는 따로입니다.")] };
  });
}

// ───────── 월간 ─────────

function monthInOut(m: ReportModel): string {
  const lm = m.lastMonth;
  const inS = lm.inTotal, outS = lm.outTotal, dep = lm.deposit ?? 0, end = lm.end, start = lm.start;   // 합계·월초·월말은 모델 값(fromCalc 한 번)
  const items = (xs: typeof lm.inItems, pre: "in" | "out") => xs.map((x) =>
    `<tr${pick(x.id, esc(x.label), x.amount)}><td>${ref(`${pre}-${x.id}`, esc(x.label))}</td><td>${evCheck(m.evidence[`${pre}-${x.id}`], x.amount)}${evList(m, `${pre}-${x.id}`)}</td>${n(fig(`${pre}-${x.id}`, x.amount))}</tr>`);
  const side = (xs: typeof lm.inItems, word: string, total: Won) => (): BasisText => {
    const big = biggest(xs);
    return { sum: `${cnt(xs.length)}줄 ${wonT(total)}`,
      say: `${month(lm.month)} ${word} ${eokT(total)}을 거래처(상대 계정)별 ${cnt(xs.length)}줄로 묶었습니다.${big ? `\n가장 큰 줄은 ${esc(big.label)} ${eokT(big.amount)}입니다.` : ""}`,
      asks: [ask("전표로 볼 수 있나요?", "줄마다 「근거 전표 N줄」을 펼치면 장부 전표(날짜·전표 번호·계정·적요)가 나옵니다. 「근거 전표 줄까지」를 켜고 인쇄하면 전표 줄도 나옵니다.")] };
  };
  return basis(0, "m-flow", `${month(lm.month)} 자금 수지${lm.complete ? "" : "(마감 전)"}`, () => g(["월초 잔액|n", "입금|n", "출금|n", "정기예금 예치(−해지)|n", "월말 잔액|n"],
      [`<tr>${n(amt(start))}${n(fig("inout", inS))}${n(fig("inout", outS))}${n(amt(dep))}${n(fig(`flow-${lm.month}`, end))}</tr>`]) +
      remark("월말 잔액: 분개장 현금·예금 계정 잔액. 월초 잔액 = 월말 − 입금 + 출금 + 정기예금 예치액. 계좌 간 이체는 뺌."),
    () => ({ sum: `입금 ${wonT(inS)} · 출금 ${wonT(outS)} · 월말 ${wonT(end)}`,
      say: `${month(lm.month)} 한 달 동안 <b>입금 ${eokT(inS)}, 출금 ${eokT(outS)}</b>이었고 월말 잔액은 ${eokT(end)}입니다. 통장 사이 이체는 입금·출금에서 뺐습니다.${dep ? `\n정기예금 예치 ${eokT(dep)}은 출금이 아니라 따로 적었습니다.` : ""}${lm.complete ? "" : "\n아직 마감 전이라 바뀔 수 있습니다."}`,
      asks: [ask("월초 잔액은요?", "월말 잔액 − 입금 + 출금 + 정기예금 예치로 거꾸로 낸 값입니다.")] })) +
    basis(1, "m-in", `입금 ${cnt(lm.inItems.length)}줄`, () => g(["거래처(상대 계정)", "근거", "금액|n"], items(lm.inItems, "in"), `<tr><th colspan="2">합계</th>${n(amt(inS))}</tr>`), side(lm.inItems, "입금", inS)) +
    basis(2, "m-out", `출금 ${cnt(lm.outItems.length)}줄`, () => g(["거래처(상대 계정)", "근거", "금액|n"], items(lm.outItems, "out"), `<tr><th colspan="2">합계</th>${n(amt(outS))}</tr>`), side(lm.outItems, "출금", outS));
}

const src = (l: ForecastLine) => `${l.source}${l.source === "자금계획" ? ` ${l.key.replace(/^t:/, "거래처 ").replace(/^item:/, "항목 ")}` : ""}`;

/** 앞으로 달마다: 6개월 전망 입출금 건별을 오늘 잔액부터 더해 월말 잔액을 다시 낸다. */
function monthsBasis(m: ReportModel, ms: MonthFlow[], title: string, idx: number, id: string, lowRef: "day" | "month" | null): string {
  const y = m.asOf.slice(0, 4);
  const span = ms.length ? `${month(ms[0]!.month, y)}~${month(ms.at(-1)!.month, y)}` : "";
  const asks = [ask("달마다 월말 잔액은 어떻게 냈나요?", "오늘 잔액에서 시작해 자금계획 입금·출금 줄과 만기 상환 예정 대출·세금 등 확실한 예상을 날짜순으로 더했습니다. 달마다 펼치면 건별 줄과 그날 끝 잔액이 나옵니다."),
    ask("프로젝트 남은 예산은요?", "어림값이라 월말 잔액에 넣지 않고 아래 「프로젝트 남은 예산 예상 출금」 묶음에 프로젝트마다 적었습니다.")];
  if (!ms.length) return basis(idx, id, title, () => `<p class="plain">자금계획 없음.</p>`, () => ({ sum: "자금계획 없음", say: "이 기간에는 위하고 자금계획이 없어 달마다 잔액을 내지 않았습니다." }));
  const fl = m.forecastLines;
  if (!fl) return basis(idx, id, title, () => `<p class="plain warn">건별 자료가 없어 근거를 다시 낼 수 없음.</p>`, () => ({ sum: "건별 자료 없음", say: "자금계획 건별 자료가 없어 달마다 잔액의 근거를 다시 낼 수 없습니다. 자료 수집에서 자금계획을 다시 받으면 나옵니다." }));
  const rows: CashRow[] = fl.map((l) => ({ date: l.date, kind: l.kind, label: l.label, src: src(l), amount: l.amount }));
  // 확실한 예상(지급 요청·고정 지출·세금 등)은 확정에 넣는다(사용자 2026-12-04, 대표 보고와 같게).
  for (const e of m.expectedAll ?? []) if (!isRough(e)) rows.push({ date: e.date, kind: e.kind, label: e.label, src: e.cat ?? "예상", amount: e.amount });
  // 처음부터 보일 마지막 달까지 돌려야 뒤 달 잔액이 맞는다. 보일 달만 고른다.
  const all = m.sixMonths.filter((f) => f.month <= ms.at(-1)!.month).map((f) => ({ from: `${f.month}-01`, to: monthLast(f.month) }));
  const first = isoAddDays(m.asOf, 1);
  if (all[0]) all[0].from = first;
  const r = runCash(m.fourWeeks.opening, rows, all);
  const want = new Set(ms.map((f) => f.month));
  const shown = r.spans.filter((s) => want.has(s.to.slice(0, 7)));
  const tbl = () => shown.map((s) => cashTable(s, `${month(s.to.slice(0, 7), y)}`, `flow-${s.to.slice(0, 7)}`)).join("");
  // 대표 보고와 같은 달 합인지(같은 원자료) 확인
  const gap = shown.filter((s) => { const f = m.sixMonths.find((x) => x.month === s.to.slice(0, 7)); return !f || Math.abs(f.in - s.in) > 0.5 || Math.abs(f.out - s.out) > 0.5; });
  const ends = shown.map((s) => ({ month: s.to.slice(0, 7), end: s.end }));
  const lowM = lowestMonth(ends, "end");
  // 대표 월간은 날짜별 최저일(사용자 카드 2026-12-25), 대표 연간은 월말 잔액이 가장 적은 달. 둘 다 확정 잔액(사용자 2026-12-04)
  const low = () => {
    if (!lowRef || !lowM) return "";
    const ceo = lowRef === "day" ? lowestDay(m) : null, lowD = ceo && r.low;   // 금액은 건별 줄로 다시 낸 값, 대표 보고 값과 대조
    const day = lowD ? remark(`3개월 가운데 잔액이 가장 적은 날: ${dot(lowD.date)} ${wonT(lowD.balance)}(대표 보고의 「3개월 최저 잔액」).${lowD.date === ceo.date && Math.abs(lowD.balance - ceo.balance) < 0.5 ? "" : `<br><span class="warn">대표 보고는 ${dot(ceo.date)} ${wonT(ceo.balance)}으로 다름.</span>`}`) : "";
    // 보일 달보다 앞 달(예: 내년 달만 볼 때 올해 12월)에 쌓인 예상도 이어 받는다(대표 보고와 같게).
    const ex = withExpected(ms.map((f) => ({ month: f.month, end: ends.find((e) => e.month === f.month)?.end ?? f.end, expIn: f.expIn, expOut: f.expOut })), expectedCarry(m.sixMonths, ms[0]?.month));
    const hasExp = ex.some((f) => f.endExp !== f.end);
    const lowE = hasExp ? lowestMonth(ex, "endExp") : null;
    return day + remark(`월말 잔액이 가장 적은 달: ${month(lowM.month, y)} 말 ${wonT(lowM.end)}.${lowE ? `\n예상 입출금까지 넣으면 ${month(lowE.month, y)} 말 ${wonT(lowE.endExp)}.` : ""}\n대표 보고 금액 ${figT(`flow-${lowM.month}`, lowM.end)}.`);
  };
  const expRows = ms.filter((f) => f.expIn || f.expOut).map((f) => `<tr><td>${month(f.month, y)}</td>${n(amt(f.expIn))}${n(amt(f.expOut))}</tr>`);
  return basis(idx, id, title, () => tbl() + low() +
    (expRows.length ? g(["달", "예상 입금|n", "예상 출금|n"], expRows) + remark("예상: 어림잡은 프로젝트 남은 예산·미수 입금. 잔액에는 넣지 않음.") : "") +
    remark(`출발: 오늘(${dot(m.asOf)}) 잔액 ${wonT(m.fourWeeks.opening)}. 자금계획 줄 + 자금계획에 없는 만기 상환 예정 대출·세금(그 밖의 대출은 만기에 연장).` +
      (gap.length ? `<br><span class="warn">대표 보고 달별 합과 다른 달: ${gap.map((s) => month(s.to.slice(0, 7), y)).join(", ")}.</span>` : "")),
  () => ({ sum: lowM ? `가장 적은 달 ${month(lowM.month, y)} 말 ${wonT(lowM.end)}` : `${cnt(shown.length)}달`,
    say: `오늘 잔액 ${eokT(m.fourWeeks.opening)}에서 시작해 ${span}의 월말 잔액을 냈습니다.\n더한 것은 자금계획 입금·출금 예정과 만기 상환 예정 대출·세금 등 확실한 예상입니다.${lowM ? `\n월말 잔액이 가장 적은 달은 <b>${month(lowM.month, y)}, ${eokT(lowM.end)}</b>입니다.` : ""}`,
    asks }));
}

/** 회사 손익 근거: 매출 거래처 합 − 비용 계정과목 합 = 이익. */
function profitBasis(m: ReportModel, idx: number, id: string, withMonth: boolean): string {
  const p = m.profit;
  const revM = m.trades.sales.reduce((s, t) => s + t.month, 0), revY = m.trades.sales.reduce((s, t) => s + t.ytd, 0);
  const costM = m.costAccounts.reduce((s, a) => s + a.month, 0), costY = m.costAccounts.reduce((s, a) => s + a.ytd, 0);
  const cols = ["계정과목", ...(withMonth ? [`${esc(p.month.label)}|n`] : []), `${esc(p.ytd.label)}|n`];
  const cell = (mo: Won, yt: Won) => (withMonth ? n(amt(mo)) : "") + n(amt(yt));
  const acc = () => m.costAccounts.map((a) => `<tr${pick(a.code, esc(a.name), a.ytd)}><td>${esc(a.name)}<span class="sub">${esc(a.code)}</span></td>${cell(a.month, a.ytd)}</tr>`);
  const depNote = `감가상각비: 장부 ${wonT(p.ytd.depreciation)}(올해), 이달 ${wonT(p.month.depreciation)} — 위 비용 계정에 들어 있음.`;
  return basis(idx, id, "회사 손익(매출 − 비용 = 이익)", () => g(cols, [
    `<tr class="subtotal"><td>매출(거래처 합)</td>${cell(revM, revY)}</tr>`, ...acc(),
    `<tr class="subtotal"><td>비용 합계(원가 + 판관비)</td>${cell(costM, costY)}</tr>`],
    `<tr><th>이익</th>${withMonth ? n(fig("profit-month", revM - costM)) : ""}${n(fig("profit-ytd", revY - costY))}</tr>`) +
    remark(`매출은 분개장 매출 계정(거래처코드별), 비용은 원가(451~799)·판관비(801~900) 계정. 영업외 손익은 넣지 않음. ${depNote}` +
      (Math.abs(revY - p.ytd.revenue) > 0.5 || Math.abs(costY - p.ytd.cost) > 0.5 ? `<br><span class="warn">대표 보고 손익(매출 ${amt(p.ytd.revenue)}, 비용 ${amt(p.ytd.cost)})과 다름.</span>` : "")),
  () => {
    const big = biggest(m.costAccounts.map((a) => ({ ...a, amount: a.ytd })));
    return { sum: `${withMonth ? `이달 ${wonT(revM - costM)} · ` : ""}올해 ${wonT(revY - costY)}`,
      say: `${withMonth ? `${esc(p.month.label)} 이익은 <b>${eokT(revM - costM)}</b>(매출 ${eokT(revM)} − 비용 ${eokT(costM)})입니다.\n` : ""}${esc(p.ytd.label)} 이익은 <b>${eokT(revY - costY)}</b>(매출 ${eokT(revY)} − 비용 ${eokT(costY)})입니다. 비용은 원가와 판관비 계정을 모두 더한 것이고 영업외 손익은 넣지 않았습니다.${big ? `\n올해 가장 큰 비용 계정은 ${esc(big.name)} ${eokT(big.amount)}입니다.` : ""}`,
      asks: [ask("감가상각비는요?", `비용 계정 안에 들어 있습니다(올해 ${eokT(p.ytd.depreciation)}).`), ask("기준은요?", "위하고 분개장 그대로이고 위하고 결산자료와 원 단위로 같습니다.")] };
  });
}

/** 팀(부서 코드)별 매출·원가·판관비·이익. 팀 실적·팀 이익 근거. */
function teamBasis(m: ReportModel, idx: number, id: string, withMonth: boolean, only?: string): string {
  const d = (m.deptPL ?? []).filter((x) => !only || x.id === only);
  const tid = new Set(m.teams.map((t) => t.id));
  const profitTeams = new Set(m.teams.filter((t) => t.profitYtd != null).map((t) => t.id));
  const rows = () => d.map((x) => {
    const pY = opProfit(x.ytd), pM = opProfit(x.month);
    const isT = tid.has(x.id);
    const revM = isT ? fig(`team-${x.id}`, x.month.revenue) : amt(x.month.revenue), revY = isT ? fig(`team-${x.id}`, x.ytd.revenue) : amt(x.ytd.revenue);
    // 팀 총이익(월간 대표 보고 팀 표) = 매출 − 원가 − 프로젝트 코드가 붙은 판관비
    const spY = x.ytd.sgaProject ?? 0, gY = teamGp(x.ytd);
    return `<tr${pick(x.id, esc(x.name), pY)}><td>${esc(x.name)}<span class="sub">부서 ${esc(x.id)}</span></td>${withMonth ? n(revM) : ""}${n(revY)}${n(amt(x.ytd.cost))}${n(amt(spY))}${n(profitTeams.has(x.id) ? fig("o-dept-gp", gY) : amt(gY))}${n(amt(x.ytd.sga - spY))}${n(only || profitTeams.has(x.id) ? fig("o-dept", pY) : amt(pY))}${withMonth ? n(only ? fig("o-dept", pM) : amt(pM)) : ""}</tr>`;
  });
  const unk = only ? null : m.teams.find((t) => t.id === "unknown");
  const unkRow = () => (unk ? [`<tr><td>팀 모름<span class="sub">부서 코드 없는 매출</span></td>${withMonth ? n(fig("team-unknown", unk.actualMonth)) : ""}${n(fig("team-unknown", unk.actualYtd))}${n("")}${n("")}${n("")}${n("")}${n("")}${withMonth ? n("") : ""}</tr>`] : []);
  const cols = ["부서", ...(withMonth ? [`${month(m.monthSales.month)} 매출|n`] : []), "올해 매출|n", "올해 원가|n", "프로젝트 판관비|n", "팀 총이익|n", "그 밖 판관비|n", "올해 이익|n", ...(withMonth ? [`${month(m.monthSales.month)} 이익|n`] : [])];
  const tg = m.teams.filter((t) => t.targetYear && (!only || t.id === only));
  const ds = d.filter((x) => tid.has(x.id));
  return basis(idx, id, "팀(분개장 부서 코드)별 손익", () => g(cols, [...rows(), ...unkRow()]) +
    remark("팀 = 분개장 부서 코드. 프로젝트 판관비 = 판관비 중 프로젝트 코드가 붙은 줄. 팀 총이익 = 매출 − 원가 − 프로젝트 판관비(대표 월간 보고 팀 표). 그 밖 판관비(급여 포함)까지 빼면 올해 이익. 매출 없는 부서(경영관리 등) 비용은 팀에 나누지 않음." +
      (tg.length ? `\n연 목표(본인이 넣은 한 해 목표): ${tg.map((t) => `${esc(t.name)} ${wonT(t.targetYear)}`).join(", ")}.` : "")),
  () => ({ sum: `${cnt(ds.length)}팀 올해 매출 ${wonT(ds.reduce((a, x) => a + x.ytd.revenue, 0))}`,
    say: `팀 실적은 장부(분개장)의 부서 코드로 나눴습니다. ${ds.map((x) => `${esc(x.name)} 올해 매출 ${eokT(x.ytd.revenue)}, 팀 총이익 ${eokT(teamGp(x.ytd))}`).join(" · ")}.`,
    asks: [ask("팀 총이익은 무엇인가요?", "매출 − 원가 − 프로젝트 코드가 붙은 판관비입니다. 대표 월간 보고 팀 표와 같은 값입니다."),
      ask("급여는요?", "프로젝트 코드가 없는 판관비(급여 포함)는 「그 밖 판관비」로 따로 빼고, 다 빼면 「올해 이익」입니다.")] }));
}

// ───────── 연간 ─────────

function yearPL(m: ReportModel): string {
  const p = m.profit;
  // 달별 비용(plMonths.cost)은 원가 + 판관비로 감가상각비가 이미 들어 있다(장부 값 그대로). 이익에서 따로 다시 빼지 않는다.
  const rows = () => m.plMonths.map((x) => `<tr${pick(x.month, month(x.month), x.revenue - x.cost)}><td>${month(x.month)}</td>${n(amt(x.revenue))}${n(amt(x.cost))}${n(amt(x.revenue - x.cost))}</tr>`);
  const rev = m.plMonths.reduce((s, x) => s + x.revenue, 0), cost = m.plMonths.reduce((s, x) => s + x.cost, 0);
  return basis(0, "y-plm", "월별 손익", () => g(["달", "매출|n", "비용(원가 + 판관비)|n", "이익|n"], rows(),
    `<tr><th>합계</th>${n(amt(rev))}${n(amt(cost))}${n(fig("profit-ytd", rev - cost))}</tr><tr><th>그중 감가상각비(올해)</th>${n("")}${n(amt(p.ytd.depreciation))}${n("")}</tr>`) +
    remark("분개장 달별 매출·원가·판관비(감가상각비 포함). 이익 = 매출 합 − 비용 합."),
  () => {
    const best = biggest(m.plMonths.map((x) => ({ month: x.month, amount: x.revenue - x.cost })));
    return { sum: `${cnt(m.plMonths.length)}달 이익 ${wonT(rev - cost)}`,
      say: `올해 ${cnt(m.plMonths.length)}달 동안 매출 ${eokT(rev)}, 비용 ${eokT(cost)}로 이익은 <b>${eokT(rev - cost)}</b>입니다.${best ? `\n이익이 가장 큰 달은 ${month(best.month)}(${eokT(best.amount)})입니다.` : ""}`,
      asks: [ask("달마다 이익이 들쭉날쭉한 이유는요?", "행사가 끝난 달에 매출과 원가가 몰려 잡히기 때문입니다. 달별 줄을 고르면 그 달만 인쇄할 수 있습니다.")] };
  });
}

function yearPast(m: ReportModel): string {
  const y = m.asOf.slice(0, 4);
  const rows = () => m.yearMonths.map((f) => `<tr${pick(f.month, month(f.month, y), f.end)}><td>${month(f.month, y)}${f.complete ? "" : "*"}</td>${n(amt(f.in))}${n(amt(f.out))}${n(amt(f.deposit ?? 0))}${n(m.sixMonths.some((s) => s.month === f.month) ? amt(f.end) : fig(`flow-${f.month}`, f.end))}</tr>`);
  const inS = m.yearMonths.reduce((a, f) => a + f.in, 0), outS = m.yearMonths.reduce((a, f) => a + f.out, 0);
  return basis(0, "y-past", `${y}년 지난 달(장부)`, () => g(["달", "입금|n", "출금|n", "정기예금 예치|n", "월말 잔액|n"], rows()) +
    remark("분개장 현금·예금 계정. 월말 잔액 = 오늘 잔액에서 그 뒤 움직임을 거꾸로 뺀 값. * 마감 전."),
  () => ({ sum: `${cnt(m.yearMonths.length)}달 입금 ${wonT(inS)} · 출금 ${wonT(outS)}`,
    say: `올해 지난 달은 장부(분개장) 현금·예금 계정 그대로입니다. ${cnt(m.yearMonths.length)}달 동안 입금 ${eokT(inS)}, 출금 ${eokT(outS)}이었습니다. 통장 사이 이체는 뺐습니다.`,
    asks: [ask("월말 잔액은 어떻게 냈나요?", "오늘 잔액에서 그 뒤 입금·출금을 거꾸로 빼서 냈습니다. * 표시는 아직 마감 전인 달입니다.")] }));
}

function projectsAll(m: ReportModel, ps: Project[], idx: number, id: string, title: string): string {
  const rows = () => ps.map((p) => {
    const r = projectRates(p);
    return `<tr${pick(p.id, `${esc(p.id)} ${esc(p.name)}`, ledgerRevenue(p))}><td class="pj">${pjT(ref(`proj-${p.id}`, esc(p.name)), p.name)}${edMark(m, "proj", p.id, "name", "teamId")}<span class="sub">${esc(p.id)} · ${esc(teamName(m, p.teamId) || "팀 모름")} · ${esc(p.client)}</span>${evList(m, `proj-${p.id}`)}</td>${n(fig(`proj-${p.id}`, p.planRevenue) + edMark(m, "proj", p.id, "planRevenue"))}${n(amt(p.planCost) + edMark(m, "proj", p.id, "planCost"))}${n(amt(ledgerRevenue(p)))}${n(amt(ledgerCost(p)))}${n(`${amt(p.requested)}${unknownNote(p.requestUnknown ?? 0)}`)}${n(pctPt(r.ledger))}<td>${p.done ? "끝남" : "진행"}${edMark(m, "proj", p.id, "done")}</td></tr>`;
  });
  const rev = ps.reduce((s, p) => s + ledgerRevenue(p), 0), cost = ps.reduce((s, p) => s + ledgerCost(p), 0);
  return basis(idx, id, title, () => g(["프로젝트", "계약 금액|n", "실행가|n", "매출(장부)|n", "원가(장부)|n", "요청|n", "수익률(장부)|n", "상태"], rows(),
    `<tr><th>합계 ${cnt(ps.length)}개</th>${n(amt(ps.reduce((s, p) => s + p.planRevenue, 0)))}${n(amt(ps.reduce((s, p) => s + p.planCost, 0)))}${n(amt(rev))}${n(amt(cost))}${n(`${amt(ps.reduce((s, p) => s + p.requested, 0))}${unknownNote(ps.reduce((s, p) => s + (p.requestUnknown ?? 0), 0))}`)}<td colspan="2"></td></tr>`) +
    remark("계약 금액·실행가: 인트라넷 프로젝트(코드). 매출·원가: 분개장 프로젝트 코드 줄(해 넘긴 것은 재작년·작년 몫 포함). 요청: 장부에 아직 없는 지급 요청. 수익률 = (장부 매출 − 장부 원가) ÷ 장부 매출, 장부 매출이 없거나 장부 원가가 0원 이하면 —."),
  () => ({ sum: `${cnt(ps.length)}개 장부 매출 ${wonT(rev)}`,
    say: `프로젝트 ${cnt(ps.length)}개의 장부 매출은 ${eokT(rev)}, 장부 원가는 ${eokT(cost)}입니다${rev ? `(수익률 ${pct(marginRatio(rev, cost))})` : ""}. 계약 금액·실행가는 인트라넷, 매출·원가는 장부의 프로젝트 코드 줄입니다. 특정 프로젝트를 물으시면 그 줄만 골라 인쇄할 수 있습니다.`,
    asks: [ask("수익률은 어떻게 냈나요?", "(장부 매출 − 장부 원가) ÷ 장부 매출입니다. 장부 매출이 아직 없거나 장부 원가가 0원 이하면 —로 둡니다."),
      ask("「요청」 칸은요?", "인트라넷 지급요청 중 장부에 아직 없는 금액입니다. 앞으로 원가로 잡힐 몫입니다.")] }));
}

/** 프로젝트 이익 차이(인트라넷 ↔ 장부) 원인별(예전 CEO_REPORT 경영관리 칸: 번호·프로젝트·승인 단계·인트라넷 이익·장부 이익·차이(장부−인트라넷), 밑줄 까닭).
 *  장부가 기준이고 인트라넷 이익은 대어 보는 값만. 원인별 금액 합 = 수익 금액 차이(줄을 더해 다시 냄).
 *  only: 이 프로젝트 id 만(팀장 보고 근거). 대표 보고에는 없는 숫자라 대조(fig)에 넣지 않는다. */
function profitGapBasis(m: ReportModel, idx: number, id: string, only?: Set<string>): string {
  const gp = m.profitGap;
  if (!gp) return "";
  const rows = gp.rows.filter((r) => !only || only.has(r.id)), diffRows = rows.filter((r) => r.diff);
  const sum1 = gapSummary(diffRows);   // 원인별(고른 프로젝트만이라 모델의 summary 를 다시 셈, 셈은 calc/profitgap 한 곳)
  const { iProfit: sI, bProfit: sB } = gapTotals(rows), dt = gapTotals(diffRows), total = dt.diff;
  const t1 = g(["원인", "프로젝트|n", "수익 금액 차이|n", "장부 정리 뒤"], sum1.map((c) => `<tr><td>${esc(c.name)}<span class="sub">${esc(c.todo)}</span></td>${n(String(c.n))}${n(signedAmt(c.amount))}<td>${esc(c.stays)}</td></tr>`),
    `<tr><th>합계 = 장부 이익 − 인트라넷 이익</th>${n(String(diffRows.length))}${n(signedAmt(sum1.reduce((a, c) => a + c.amount, 0)))}<td></td></tr>`);
  return basis(idx, id, "인트라넷 이익과 장부 이익의 수익 금액 차이(원인별)", () => {
    const t2 = g(["번호", "프로젝트", "승인 단계", "인트라넷 이익|n", "장부 이익|n", "수익 금액 차이(장부−인트라넷)|n"], diffRows.map((r) =>
      `<tr${pick(r.id, `${esc(r.code)} ${esc(r.name)}`, r.diff)}><td>${esc(r.code)}</td><td>${esc(r.name)}<span class="sub">견적 ${amt(r.quote)} − 실행가 ${amt(r.budget)} / 장부 매출 ${amt(r.revenue)} − 원가 ${amt(r.cost)}</span><span class="sub">까닭: ${esc(r.parts.map((p) => `${p.name} ${signedAmt(p.amount)}`).join(" · "))}</span>${r.note ? `<span class="sub">${esc(r.note)}</span>` : ""}</td><td>${esc(r.approval)}</td>${n(amt(r.iProfit))}${n(amt(r.bProfit))}${n(signedAmt(r.diff))}</tr>`),
      `<tr><th colspan="3">합계 ${cnt(diffRows.length)}개</th>${n(amt(dt.iProfit))}${n(amt(dt.bProfit))}${n(signedAmt(total))}</tr>`);
    return t1 +
      remark(`인트라넷 이익 = 견적금액(없으면 사전견적) − 실행가, 장부 이익 = 프로젝트 코드가 붙은 장부 매출 − 장부 원가(재작년·작년 몫 포함), 수익 금액 차이 = 장부 이익 − 인트라넷 이익. 견준 프로젝트 ${cnt(rows.length)}개: 인트라넷 이익 ${wonT(sI)}, 장부 이익 ${wonT(sB)}.${!only && gp.excluded.n ? `\n관리팀 승인까지 끝난 ${cnt(gp.excluded.n)}개는 정산이 끝나 뺌.` : ""} 기준은 장부이고 인트라넷 이익은 대어 보는 값만. 원인별 금액을 더하면 차이와 같음(한 프로젝트에 원인이 여럿이면 금액을 나눔). 지급요청은 같은 프로젝트 코드·금액의 원가·판관비 전표가 없는 것만 ÷1.1로 넣음.` +
        (!only && (gp.unassigned.cost || gp.unassigned.revenue) ? `\n프로젝트 코드가 없는 장부 원가 ${wonT(gp.unassigned.cost)}·매출 ${wonT(gp.unassigned.revenue)}은 프로젝트에 나누지 않음.` : "") +
        (!only && gp.uncompared.length ? `\n견적 없음·인트라넷에 없음·행사 시작 전·장부에 전표 없음으로 견주지 않은 프로젝트 ${cnt(gp.uncompared.length)}개.` : "")) +
      (diffRows.length ? t2 + remark("차이 큰 순. 까닭 줄의 금액을 인트라넷 이익에 더하면 장부 이익.") : "");
  },
  () => {
    const top = [...sum1].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))[0];
    return { sum: `${cnt(diffRows.length)}개 차이 ${signedWonT(total)}`,
      say: `프로젝트 ${cnt(rows.length)}개의 인트라넷 이익(견적 − 실행가)은 ${eokT(sI)}, 장부 이익(장부 매출 − 장부 원가)은 ${eokT(sB)}입니다. 차이가 있는 프로젝트는 ${cnt(diffRows.length)}개${top ? `이고 가장 큰 원인은 「${esc(top.name)}」(${cnt(top.n)}개, ${signedWonT(top.amount)})` : ""}입니다. 기준은 장부이고 인트라넷 이익은 견주어 보는 값입니다.`,
      asks: [ask("차이는 손해라는 뜻인가요?", "아닙니다. 아직 장부에 원가·매출이 다 들어오지 않았거나 실행가가 덜 채워진 경우가 대부분입니다. 원인별 표의 「장부 정리 뒤」 칸이 정리 뒤 남을지 여부입니다.")] };
  });
}
// ───────── 붙임 ─────────

/** 줄 이름 옆에 적을 번호: 사람이 쓰는 프로젝트 번호·지급요청 번호만. 자금계획·전표 열쇠는 안쪽 값이라 적지 않는다. */
const editCode = (e: EditStatus["edit"]) => (e.kind === "proj" || e.kind === "inv" ? e.key : e.kind === "req" ? `지급요청 ${e.key}` : "");
function editsAnnex(m: ReportModel, all: EditStatus[]): string {
  const st = all.filter((x) => x.state !== "자료에 없음"), gone = all.length - st.length;
  const left = gone ? remark(`자료에서 빠져 쓰지 않는 고침 ${cnt(gone)}건은 싣지 않음.`) : "";
  if (!st.length) return `<p class="plain">대표 보고에서 고친 것 없음.</p>${left}`;
  const show = (x: EditStatus, v: unknown) => editValueText(m, x.edit.kind, x.edit.field, v, amt);
  // 금액만 숫자 칸(오른쪽·한 줄). 이름·글 값은 글 칸 — 숫자 칸(nowrap)에 긴 이름이 들어가면 인쇄에서 표가 종이 밖으로 나감.
  const cell = (x: EditStatus, v: unknown) => FIELDS[x.edit.kind].fields.find((f) => f.field === x.edit.field)?.type === "won" ? n(show(x, v)) : `<td class="raw">${show(x, v)}</td>`;
  return g(["줄", "칸", "원래 값", "고친 값", "상태"], st.map((x) => `<tr><td>${FIELDS[x.edit.kind].title}<span class="sub">${esc(x.label)}${editCode(x.edit) && !x.label.includes(x.edit.key) ? ` · ${esc(editCode(x.edit))}` : ""}</span></td><td>${FIELDS[x.edit.kind].fields.find((f) => f.field === x.edit.field)?.label ?? esc(x.edit.field)}</td>${cell(x, x.edit.orig)}${cell(x, x.edit.value)}<td>${x.state}</td></tr>`)) +
    remark("원자료(위하고·인트라넷)는 그대로 두고 대표 보고에만 쓴 값. 위 근거 표의 (고침) 줄.") + left;
}

function reconAnnex(rec: Recon[]): string {
  const bad = rec.filter((r) => !r.ok);
  return g(["항목", "대표 보고|n", "경영관리 보고|n", "결과"], [...bad, ...rec.filter((r) => r.ok)].map((r) =>
    `<tr${r.ok ? "" : ` class="strong"`}><td>${esc(r.label)}</td>${n(amt(r.ceo))}${n(r.mgmt == null ? "근거 없음" : amt(r.mgmt))}<td>${r.ok ? "일치" : "<b>어긋남</b>"}</td></tr>`)) +
    remark("대표 보고에서 누를 수 있는 숫자를 모두 원 단위로 대조. 경영관리 보고 숫자는 위 건별 줄을 더해 다시 낸 값.");
}

function missingAnnex(m: ReportModel, missing: string[]): string {
  return (missing.length ? `<ol class="mg-list">${missing.map((t) => `<li>${say(t)}</li>`).join("")}</ol>` : `<p class="plain">빠진 것 없음.</p>`) +
    remark(`기준일(장부 마지막 날) ${dot(m.asOf)} 계산은 위하고 분개장·시산표·자금계획·인트라넷 프로젝트·지급요청을 그대로 씀.`);
}

// ───────── 문서 ─────────

export interface MgmtCtx { ceo: Figure[]; edits: EditStatus[]; missing: string[]; teamId?: string }
export interface MgmtDoc { html: string; rec: Recon[]; bases: Basis[] }

/** 대표 보고 질문 한 줄 = 항목: 대표 보고 금액 | 근거 합계 | 일치. */
const KEYS: Record<MgmtScreen, [string, string][]> = {
  week: [["pay", "1. 금요일 출금"], ["fw-low", "2. 4주 중 가장 적은 잔액"], ["ar", "3. 연체 외상매출금"], ["inv", "3. 계산서 미발행"], ["sales", "4. 이번 달 매출"]],
  month: [["inout", "1. 지난달 입금·출금"], ["profit-month", "2. 이달 이익"], ["profit-ytd", "2. 누계 이익"], ["sales", "2. 이달 매출"], ["ar", "3. 입금 예정일이 지난 외상매출금"]],
  year: [["profit-ytd", "1. 올해 이익"]],
  team: [],
};

function gist(screen: MgmtScreen, rec: Recon[], m: ReportModel): string {
  const bad = rec.filter((r) => !r.ok);
  const head = rec.length
    ? bad.length ? `<p class="gist-line mg-bad">${sayHtml(`<b>대표 보고 숫자 ${cnt(rec.length)}개 중 ${cnt(bad.length)}개가 근거와 어긋남.</b> 붙임 1에서 확인. 고치기 전에는 인쇄하지 않음.`)}</p>`
      : `<p class="gist-line">붙임 1의 대표 보고 숫자 ${cnt(rec.length)}개를 모두 아래 근거 합계와 원 단위로 대조했고 <b>모두 일치</b>합니다.</p>`
    : `<p class="gist-line">대조할 대표 보고 숫자가 없음.</p>`;
  const rows = KEYS[screen].flatMap(([k, label]) => rec.filter((r) => r.ref === k).map((r) => `<tr${r.ok ? "" : ` class="strong"`}><td>${k === "inout" ? `1. ${r.label}` : label}</td>${n(amt(r.ceo))}${n(r.mgmt == null ? "근거 없음" : amt(r.mgmt))}<td>${r.ok ? "일치" : "<b>어긋남</b>"}</td></tr>`));
  return head + (rows.length ? g(["대표 보고 항목", "대표 보고|n", "근거 합계|n", "대조"], rows) : "");
}

function finish(screen: MgmtScreen, m: ReportModel, ctx: MgmtCtx, o: { kind: string; title: string; period: string; body: () => string }): MgmtDoc {
  const bases: Basis[] = [];
  const up = built;
  built = bases;
  let body: string, figs: Figure[];
  try { ({ out: body, figs } = collectFigures(o.body)); } finally { built = up; }
  const rec = reconcile(ctx.ceo, figs, m);
  const html = paper({ m, cls: "mgdoc", kind: o.kind, title: o.title, period: o.period, unit: "원",
    gist: gist(screen, rec, m), body, pending: false,
    attach: [{ title: "대표 보고 숫자 대조표", body: reconAnnex(rec) }, { title: "대표 보고에서 고친 것", body: editsAnnex(m, ctx.edits) }, { title: "계산에 빠진 것", body: missingAnnex(m, ctx.missing) }] });
  return { html, rec, bases };
}

/** 앞으로 몇 달의 어림 예상 줄(보일 달만). */
const expectedIn = (m: ReportModel, ms: MonthFlow[]) => { const want = new Set(ms.map((f) => f.month)); return (m.expectedAll ?? []).filter((e) => want.has(e.date.slice(0, 7))); };

export function renderMgmtWeek(m: ReportModel, st: ViewState, ctx: MgmtCtx): MgmtDoc {
  const end = m.fourWeeks.weeks.at(-1)?.to ?? m.fourWeeks.payDate;
  return finish("week", m, ctx, { kind: "경영-주간", title: `${m.fourWeeks.weeks[0] ? `${weekLabel(m.fourWeeks.weeks[0].from)} ` : ""}주간 경영관리 보고(대표 보고 근거)`, period: `${dot(m.fourWeeks.weeks[0]?.from ?? m.asOf)} ~ ${dot(end)} (4주)`,
    body: () => itm(1, `${day(m.fourWeeks.payDate)} 출금`, () => weekPay(m, st)) + itm(2, "향후 4주 자금", () => weekCash(m, st)) + itm(3, "외상매출금", () => receivables(m, "w")) + itm(4, "이번 달 매출", () => salesBasis(m, 0, "w-sales")) });
}

export function renderMgmtMonth(m: ReportModel, ctx: MgmtCtx): MgmtDoc {
  const lm = m.lastMonth, y = lm.month.slice(0, 4);   // 보고 달의 해(1월에 여는 12월 보고, 코덱스 검토 보고 M03)
  const win = m.past ? [] : planWindow(m);
  const title = "앞으로 3개월(자금계획 건별)";
  return finish("month", m, ctx, { kind: "경영-월간", title: `${y}년 ${month(lm.month)} 경영관리 보고(대표 보고 근거)`, period: `${dot(`${lm.month}-01`)} ~ ${dot(periodEnd(lm.month, m.asOf))}`,
    body: () => itm(1, "자금", () => monthInOut(m) +
        (m.past ? basis(3, "m-next", title, () => `<p class="plain">${PAST_NOTE}</p>`, () => ({ sum: "지난 보고", say: "지난 보고라 앞으로 3개월 자금은 다시 내지 않습니다(그때의 자금계획이 남아 있지 않음)." }))
          : monthsBasis(m, win, title, 3, "m-next", "day")) +
        budgetBasis(m, 4, "m-budget", expectedIn(m, win), win.length ? `${month(win[0]!.month, y)}~${month(win.at(-1)!.month, y)}` : "앞으로 3개월")) +
      itm(2, "이익", () => profitBasis(m, 0, "m-pl", true) + salesBasis(m, 1, "m-sales") + teamBasis(m, 2, "m-team", true)) +
      itm(3, "외상매출금", () => receivables(m, "m")) });
}

export function renderMgmtYear(m: ReportModel, ctx: MgmtCtx): MgmtDoc {
  const y = m.asOf.slice(0, 4);
  const rest = m.sixMonths.filter((f) => f.month.startsWith(y));
  const span = [...rest, ...m.nextYear];
  return finish("year", m, ctx, { kind: "경영-연간", title: `${y}년 연간 경영관리 보고(대표 보고 근거)`, period: `${dot(`${y}-01-01`)} ~ ${dot(m.asOf)}`,
    body: () => itm(1, "실적", () => yearPL(m) + profitBasis(m, 1, "y-pl", true) + teamBasis(m, 2, "y-team", false)) +
      itm(2, "자금", () => yearPast(m) + (rest.length ? monthsBasis(m, rest, `${y}년 남은 달(자금계획 건별)`, 1, "y-rest", null) : "") + monthsBasis(m, m.nextYear, "내년(자금계획 건별)", 2, "y-next", "month") +
        budgetBasis(m, 3, "y-budget", expectedIn(m, span), span.length ? `${month(span[0]!.month, y)}~${month(span.at(-1)!.month, y)}` : "앞으로")) +
      itm(3, "프로젝트 이익", () => projectsAll(m, shownProjects(m.projects), 0, "y-proj", `프로젝트 전체 ${cnt(shownProjects(m.projects).length)}개`) + profitGapBasis(m, 1, "y-gap")) +
      itm(4, "외상매출금(대표 보고 「외상매출금 및 차입금 현황」)", () => receivables(m, "y")) });
}

export function renderMgmtTeam(m: ReportModel, teamId: string, ctx: MgmtCtx): MgmtDoc {
  const t = teamOf(m, teamId);
  if (!t) return { html: teamMissing(m, teamId), rec: [], bases: [] };
  const ps = shownProjects(m.projects).filter((p) => p.teamId === t.id);
  return finish("team", m, ctx, { kind: `경영-팀`, title: `${t.name} ${month(m.monthSales.month)} 경영관리 보고(팀장 보고 근거)`, period: `${dot(`${m.monthSales.month}-01`)} ~ ${dot(m.asOf)}`,
    body: () => itm(1, "팀 실적", () => t.id === "unknown"
        ? basis(0, "t-team", "부서 코드 없는 매출", () => g(["구분", "매출|n"], [`<tr><td>${month(m.monthSales.month)}</td>${n(fig(`team-${t.id}`, t.actualMonth))}</tr>`, `<tr><td>올해 누계</td>${n(fig(`team-${t.id}`, t.actualYtd))}</tr>`]),
          () => ({ sum: `올해 ${wonT(t.actualYtd)}`, say: `장부 매출 중 부서 코드가 붙지 않은 몫입니다. ${month(m.monthSales.month)} ${eokT(t.actualMonth)}, 올해 누계 ${eokT(t.actualYtd)}입니다.`,
            asks: [ask("왜 팀이 없나요?", "분개장 매출 줄에 부서 코드가 비어 있어서입니다. 위하고에서 부서 코드를 넣으면 그 팀으로 옮겨 갑니다.")] }))
        : teamBasis(m, 0, "t-team", true, t.id)) +
      itm(2, "프로젝트", () => projectsAll(m, ps, 0, "t-proj", `${t.name} 프로젝트 ${cnt(ps.length)}개`) + profitGapBasis(m, 1, "t-gap", new Set(ps.map((p) => p.id)))) });
}
