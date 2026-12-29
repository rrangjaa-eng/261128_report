// 손익·세금 「월별 손익」(사용자 승인 2026-12-25 「메뉴마다 표 한 장」): 대표 월간 보고에 들어가는 달의 손익을 매출에서 당기순이익까지 표 한 장으로.
// 칸 = 보고 달 · 지난달 · 올해 지금까지 · 연말 예상 · 작년 · (재작년 장부가 있으면) 재작년 · 확인할 것과 달라진 까닭. 줄을 누르면 그 줄의 내역이 바로 아래.
// 새 셈·새 판단 없음: 보고 달과 지난달은 월간 보고 모델(rep), 지금까지는 본인 모델(now)의 장부 누계, 세금과 연말 예상은 결산 모델, 확인할 것은 monthCheck(현황 확인표).
// 펼침의 줄 id(r-…)와 값은 모두 now 의 것이다: 주간·연간·경영관리 보고의 링크(#own/<항목>)가 그 숫자를 가리킨다(docs.ts linkToOwn).
import { howTable, howRows, say, askWhy } from "../calc/how";
import { mdSlash } from "../calc/util";
import type { InvoiceRow, PLMonth, PrevYear, ReportModel, Won } from "./model";
import { teamGrossRate } from "./model";
import { teamGp } from "../calc/teamprofit";
import { opProfit } from "../calc/profit";
import { amt, cnt, pct, pctPt, wonT } from "../calc/money";
import { isCost } from "../calc/accounts";
import { INVOICE_DAYS, NOT_DUE_LABEL } from "../calc/unbilled";
import { pairSteps, type Step } from "../closing/corptax";
import type { PriorReturn } from "../closing/credits";
import type { Soon } from "../closing/taxes";
import { byQuarter, esc, month, rateGap } from "./format";
import { pend, table } from "./docs";
import { evBtn, row } from "./ownRow";
import { caret, day, lowerTable, pair, sheetBox, sub, type LowerRow } from "./sheet";
import { monthCheck, moved, needCount, sayOf, taxDue, taxOf, type CheckRow, type CheckTax } from "./readiness";

/** 결산 모델에서 이 화면이 읽는 것(closing/build.ts ClosingModel 의 일부). */
export interface PlClosing {
  st: { year: number };
  now: { steps: Step[]; payable: number }; yearEnd: { steps: Step[]; payable: number };
  prior: PriorReturn | null; /** 재작년 신고서 값(앞 해 결산에 넣어 둔 작년 신고서) */ prior2?: PriorReturn | null;
  taxByYear: { year: number; payable: number; settled?: number | null; lawNeeds: number }[];
  outlooks: NonNullable<Parameters<typeof taxOf>[0]>["outlooks"];
  lawNeeds: number;
  cash: { year: number; Y: { total: number } } | null;
  credit: { grade: { hi: string; lo: string } };
  surplus: { unappropriated: number | null };
  plan: { year: number }; planConfirmed: unknown;
}

/** 값: undefined = 이 칸에는 없는 것(빈칸), null = 모름 */
type Cell = Won | null | undefined;
/** 한 기간의 손익. cost = 매출원가 + 판관비 */
interface Period { revenue: Cell; cost: Cell; sga: Cell; nonOp: Cell; /** 결산 때 넣을 감가상각·대손(비용이라 빼는 금액, 음수) */ adj?: Cell; tax?: Cell; due?: Cell }
export interface PlRow { id: string; label: string; note?: string; kid?: boolean; sum?: boolean; cells: Cell[]; need: string[]; held?: CheckRow["held"]; why: string[]; open?: string }

const minus = (a: Cell, b: Cell): Cell => (a === undefined || b === undefined ? undefined : a === null || b === null ? null : a - b);
const plus = (a: Cell, b: Cell): Cell => (b === undefined ? a : minus(a, b === null ? null : -b));
const nonOpOf = (x: { nonOpIncome?: Won; nonOpExpense?: Won }): Won | null => (x.nonOpIncome == null || x.nonOpExpense == null ? null : x.nonOpIncome - x.nonOpExpense);
const book = (x: { revenue: Won; cost: Won; sga?: Won; nonOpIncome?: Won; nonOpExpense?: Won }): Period => ({ revenue: x.revenue, cost: x.cost, sga: x.sga ?? null, nonOp: nonOpOf(x) });
const UNKNOWN: Period = { revenue: null, cost: null, sga: null, nonOp: null, tax: null, due: null };
const stepOf = (xs: Step[], k: string): Won => xs.find((s) => s.key === k)?.amount ?? 0;

const yearOf = (ym: string): number => +ym.slice(0, 4);
/** 결산이 이 해의 것일 때만 쓴다(1~5월에는 결산 화면이 작년을 보고 있을 수 있다). */
const closingOf = (c: PlClosing | null, year: number): PlClosing | null => (c?.st.year === year ? c : null);

/** 올해 지금까지: 손익은 장부 누계(본인 모델), 결산 조정과 세금은 결산의 「지금까지」. */
function ytdOf(m: ReportModel, c: PlClosing | null): Period {
  return { ...book(m.profit.ytd), ...(c ? { adj: stepOf(c.now.steps, "dep") + stepOf(c.now.steps, "baddebt"), tax: -stepOf(c.now.steps, "taxTotal") } : { tax: null }) };
}
/** 더 낼 법인세만은 결산 화면이 다른 해를 보고 있어도 현황 확인표와 같은 값(taxOf)을 쓴다. */
function yearEndOf(c: PlClosing | null, tax: CheckTax | null): Period {
  if (!c) return { ...UNKNOWN, due: taxDue(tax) };
  const s = (k: string) => stepOf(c.yearEnd.steps, k);
  return { revenue: s("revenue"), cost: -(s("cogs") + s("sga")), sga: -s("sga"), nonOp: s("nonOpIn") + s("nonOpOut"), adj: s("dep") + s("baddebt"), tax: -s("taxTotal"), due: taxDue(tax) };
}
/** 앞 해(작년·재작년): 분개장 한 해 합, 세금은 그해 신고서(결산에 넣은 값)가 있을 때만. */
function pastYearOf(y: PrevYear | null | undefined, p: PriorReturn | null | undefined): Period {
  const tax = p?.total == null || p.local == null ? null : p.total + p.local + (p.nong ?? 0);
  return y ? { ...book(y.full), tax } : { ...UNKNOWN, tax, due: undefined };
}
/** 견주는 앞 해들: 작년은 늘, 재작년은 장부가 있을 때만. 표마다 칸 차례가 이것이다. */
const pastYears = (m: ReportModel, c: PlClosing | null): Period[] => [pastYearOf(m.prevYear, c?.prior), ...(m.prevYear2 ? [pastYearOf(m.prevYear2, c?.prior2)] : [])];

const LINES: { id: string; label: string; note?: string; kid?: boolean; sum?: boolean; of: (p: Period) => Cell }[] = [
  { id: "sales", label: "매출", of: (p) => p.revenue },
  { id: "cogs", label: "매출원가", of: (p) => minus(p.cost, p.sga) },
  { id: "gross", label: "매출총이익", sum: true, of: (p) => minus(p.revenue, minus(p.cost, p.sga)) },
  { id: "sga", label: "판관비", of: (p) => p.sga },
  { id: "op", label: "영업이익", sum: true, of: (p) => minus(p.revenue, p.cost) },
  { id: "nonop", label: "영업외 손익", note: "이자 등", of: (p) => p.nonOp },
  { id: "adj", label: "결산 조정", note: "감가상각비 등", of: (p) => p.adj },
  { id: "pretax", label: "세전 이익", sum: true, of: (p) => pretax(p) },
  { id: "tax", label: "낼 법인세", note: "지방소득세 포함", of: (p) => p.tax },
  { id: "due", label: "더 낼 법인세", kid: true, of: (p) => p.due },
  { id: "net", label: "당기순이익", sum: true, of: (p) => (p.tax === undefined ? undefined : minus(pretax(p), p.tax)) },
];
const pretax = (p: Period): Cell => plus(plus(minus(p.revenue, p.cost), p.nonOp), p.adj);
/** 기간들을 줄로. 결산 조정이 어느 칸에도 없으면 그 줄은 두지 않는다. */
const linesOf = (ps: Period[]) => LINES.map(({ of, ...l }) => ({ ...l, cells: ps.map(of) })).filter((l) => l.id !== "adj" || l.cells.some((v) => v));

/** 보고 달 표의 줄. rep = 월간 보고 모델, now = 본인 모델, c = 결산(없으면 null). */
export function plRows(rep: ReportModel, now: ReportModel, c: PlClosing | null): PlRow[] {
  const year = yearOf(rep.monthSales.month), cy = closingOf(c, year), pm = rep.prevMonth, k = monthCheck(rep, taxOf(c, year));
  const was: Period = pm ? book({ ...pm, revenue: pm.sales, cost: pm.sales - pm.profit }) : { ...UNKNOWN, tax: undefined, due: undefined };
  const rows = linesOf([book(rep.profit.month), was, ytdOf(sameYear(rep, now) ? now : rep, cy), yearEndOf(cy, taxOf(c, year)), ...pastYears(rep, cy)]);
  const ck = (id: string) => k.rows.find((r) => r.id === id)!, gross = ck("gross");
  // 접힌 줄 안에 있어 밖에서는 안 보이는 것: 시산표와 다른 줄, 장부에 없는 지급 요청
  const bad = reconBad(now), late = now.unbooked?.length ?? 0;
  const and = <T extends { why: string[] }>(r: T, t: string | false | 0): T => (t ? { ...r, why: [...r.why, t] } : r);
  const askOf = (id: string, cells: Cell[]): Pick<PlRow, "need" | "held" | "why"> => {
    const take = (r: CheckRow) => ({ need: r.need, ...(r.held ? { held: r.held } : {}), why: r.why });
    if (id === "sales" || id === "sga") return take(ck(id));
    if (id === "op") return and(take(ck("profit")), bad && `시산표와 ${cnt(bad)}줄이 다릅니다.`);
    if (id === "due") return take(ck("tax"));
    // 매출총이익을 흔드는 카드·자료 보류는 매출원가 줄에서 한 번만 말한다.
    if (id === "cogs") return { need: gross.need, ...(gross.held ? { held: gross.held } : {}), why: [...(gross.held ? [] : moved(cells[0] ?? null, cells[1], "지난달")), ...(late ? [`장부에 없는 지급 요청 ${cnt(late)}건은 들어 있지 않습니다.`] : [])] };
    return { need: [], why: id === "gross" && !gross.held ? gross.why : [] };
  };
  const open: Record<string, string> = { sales: "pl-sales", cogs: "pl-cogs", sga: "pl-sga", op: "pl-op", nonop: "pl-nonop", tax: "pl-tax" };
  return rows.map((r) => ({ ...r, ...(r.id === "due" ? { note: `${year + 1}년 3월` } : {}), ...askOf(r.id, r.cells), ...(open[r.id] ? { open: open[r.id]! } : {}) }));
}
const sameYear = (a: ReportModel, b: ReportModel): boolean => yearOf(a.monthSales.month) === yearOf(b.monthSales.month);

// ───────── 내역 ─────────

/** 내역 표의 칸: 보고 달 · (본인 모델의 달이 다르면) 이번 달 · 올해 지금까지. 두 모델의 줄은 열쇠로 합친다. */
interface Sided<T> { key: string; rep?: T; now?: T }
function sided<T>(rep: T[], now: T[], key: (x: T) => string): Sided<T>[] {
  const r = new Map(rep.map((x) => [key(x), x])), seen = new Set(now.map(key));
  return [...now.map((x) => ({ key: key(x), now: x, ...(r.has(key(x)) ? { rep: r.get(key(x))! } : {}) })), ...rep.filter((x) => !seen.has(key(x))).map((x) => ({ key: key(x), rep: x }))];
}
/** 보고하는 해의 칸 이름. 1월에 12월 보고를 볼 때는 「올해」가 작년을 가리키므로 해로 적는다. */
function yearHeads(rep: ReportModel, now: ReportModel): { ytd: string; prev: string; prev2: string } {
  const y = yearOf(rep.monthSales.month);
  return sameYear(rep, now) ? { ytd: "올해 지금까지", prev: "작년", prev2: "재작년" } : { ytd: `${y}년`, prev: `${y - 1}년`, prev2: `${y - 2}년` };
}
function periods(rep: ReportModel, now: ReportModel) {
  const one = rep.monthSales.month === now.monthSales.month, same = sameYear(rep, now), side = same ? "now" as const : "rep" as const;
  const heads = [rep.profit.month.label, ...(one ? [] : [now.profit.month.label]), yearHeads(rep, now).ytd];
  return { heads: heads.map((h) => `${esc(h)}|n`), cols: heads.length,
    vals: <T extends { month: Won; ytd: Won }>(x: Pick<Sided<T>, "rep" | "now">): Won[] => [x.rep?.month ?? 0, ...(one ? [] : [x.now?.month ?? 0]), x[side]?.ytd ?? 0] };
}
const tds = (vs: Won[]) => vs.map((v) => `<td class="n">${amt(v)}</td>`).join("");
const total = (vss: Won[][], n: number): Won[] => Array.from({ length: n }, (_, i) => vss.reduce((a, v) => a + v[i]!, 0));

function trades(rep: ReportModel, now: ReportModel, kind: "sales" | "purchases"): string {
  const p = periods(rep, now), xs = sided(rep.trades[kind], now.trades[kind], (t) => t.id), pre = kind === "sales" ? "sale" : "buy";
  return `<div><h3>거래처별 ${kind === "sales" ? "매출" : "매입"}</h3>${table(["거래처", ...p.heads], xs.map((t) => `<tr id="r-${pre}-${esc(t.key)}"><td>${esc((t.now ?? t.rep)!.client)}</td>${tds(p.vals(t))}</tr>`))}</div>`;
}
function accounts(rep: ReportModel, now: ReportModel, cost: boolean): string {
  const p = periods(rep, now), mine = (m: ReportModel) => m.costAccounts.filter((a) => isCost(a.code) === cost), xs = sided(mine(rep), mine(now), (a) => a.code);
  const body = xs.map((x) => {
    const a = (x.now ?? x.rep)!, r = `acc-${a.code}`, subs = sided(x.rep?.subs ?? [], x.now?.subs ?? [], (s) => s.code);
    const more = subs.length ? `<tr class="ev-row" id="ev-${esc(r)}" hidden><td colspan="${p.cols + 2}"><table class="ev"><thead><tr><th>세목</th>${p.heads.map((h) => `<th class="n">${h.slice(0, -2)}</th>`).join("")}</tr></thead><tbody>${subs.map((s) =>
      `<tr id="r-acc-${esc(s.key)}${s.key === a.code ? "-self" : ""}"><td>${esc(s.key)} ${esc((s.now ?? s.rep)!.name)}</td>${tds(p.vals(s))}</tr>`).join("")}</tbody></table></td></tr>` : "";
    return `<tr id="r-${esc(r)}"><td>${esc(a.name)}<span class="sub">${esc(a.code)}</span></td>${tds(p.vals(x))}<td class="n">${subs.length ? `<button type="button" class="ev-btn" data-ev="${esc(r)}" aria-expanded="false">세목 ${subs.length}</button>` : ""}</td></tr>${more}`;
  });
  return `<div><h3${cost ? ` id="r-cost"` : ""}>${cost ? "매출원가" : "판관비"} 계정별 <span class="meta">${cnt(xs.length)}개</span></h3>${table(["계정과목", ...p.heads, ""], body, `<tr><th>합계</th>${tds(total(xs.map((x) => p.vals(x)), p.cols))}<td></td></tr>`)}</div>`;
}

/** 팀별 실적: 매출·목표·이익(부서 코드)과 부서별 손익. 목표는 프로젝트 화면에서 넣는다. */
function teamSection(m: ReportModel): string {
  type Team = ReportModel["teams"][number];
  const hasT = m.teams.some((t) => t.targetYear);
  // 수익률 달성(사용자 2026-12-11): 목표 수익률을 넣은 팀이 있으면 목표·지금(팀 총이익률)·연말 예상(보통, 올해 전망)·달성.
  const hasR = m.teams.some((t) => t.targetRate != null);
  const yo = (t: Team) => m.outlook?.teams.find((x) => x.id === t.id)?.rate ?? null;
  const hasY = hasR && m.teams.some((t) => yo(t) != null);
  const deptOf = (t: Team) => m.deptPL?.find((x) => x.id === t.id)?.ytd;
  const nowRate = (t: Team) => { const d = deptOf(t); return d ? teamGrossRate(d) : null; };
  const gapOf = (r: number | null, g: number | null | undefined) => (r == null || g == null ? null : r - g);
  const rateCells = (t: Team) => !hasR ? "" : `<td class="n">${pctPt(t.targetRate ?? null)}</td><td class="n">${pctPt(nowRate(t))}<span class="sub">${rateGap(gapOf(nowRate(t), t.targetRate))}</span></td>${hasY ? `<td class="n">${pctPt(yo(t))}</td><td class="n">${rateGap(gapOf(yo(t), t.targetRate))}</td>` : ""}`;
  const head = ["팀", `${esc(m.profit.month.label)} 매출|n`, hasT ? "올해 매출 / 목표|n" : "올해 매출|n", ...(hasT ? ["달성|n"] : []), "올해 비용|n", "올해 이익|n", ...(hasR ? ["목표 수익률|n", "지금 수익률|n", ...(hasY ? ["연말 예상 수익률|n", "연말 달성|n"] : [])] : [])];
  // 올해 비용 = 같은 부서 손익(deptPL)의 원가 + 판관비 → 매출 − 비용 = 이익.
  const costYtd = (t: Team) => { const d = deptOf(t); return d ? d.cost + d.sga : null; };
  const body = m.teams.map((t) =>
    `<tr id="r-team-${esc(t.id)}"><td>${esc(t.name)}</td><td class="n">${amt(t.actualMonth)}</td><td class="n">${amt(t.actualYtd)}${t.targetYear ? `<span class="sub">목표 ${amt(t.targetYear)}</span>` : ""}</td>${hasT ? `<td class="n">${t.targetYear ? `${pct(t.actualYtd / t.targetYear, 0)}` : "—"}</td>` : ""}<td class="n">${amt(costYtd(t), "—")}</td><td class="n">${amt(t.profitYtd, "—")}</td>${rateCells(t)}</tr>`);
  const d = m.deptPL ?? [], s = (f: (x: (typeof d)[number]) => Won) => d.reduce((a, x) => a + f(x), 0);
  const depts = d.length ? `<h3 id="r-o-dept">부서별 손익 <span class="meta">${cnt(d.length)}곳, 올해 지금까지</span></h3>
${howTable([["이익", "매출 − 원가 − 판관비(급여 포함)", "분개장 부서 코드로 나눈 장부 값 그대로"], ["합계", "회사 이익 표와 같음"], ["매출이 없는 부서", "그 비용은 팀에 나누지 않음"], ["팀 총이익", "매출 − 원가 − 프로젝트 코드가 붙은 판관비", "월간 대표 보고 팀 표와 같음"]])}
${table(["부서", "매출|n", "원가 + 판관비|n", "팀 총이익|n", "이익|n"], d.map((x) =>
  `<tr id="r-dept-${esc(x.id)}"><td>${esc(x.name)}${x.team ? "" : `<span class="sub">매출 없는 부서</span>`}</td><td class="n">${amt(x.ytd.revenue)}</td><td class="n">${amt(x.ytd.cost + x.ytd.sga)}<span class="sub">판관비 ${amt(x.ytd.sga)}</span></td><td class="n">${amt(teamGp(x.ytd))}<span class="sub">프로젝트 판관비 ${amt(x.ytd.sgaProject ?? 0)}</span></td><td class="n"><b>${amt(opProfit(x.ytd))}</b></td></tr>`),
  `<tr><th>합계</th><td class="n">${amt(s((x) => x.ytd.revenue))}</td><td class="n">${amt(s((x) => x.ytd.cost + x.ytd.sga))}</td><td class="n">${amt(s((x) => teamGp(x.ytd)))}</td><td class="n">${amt(s((x) => opProfit(x.ytd)))}</td></tr>`)}` : "";
  return `<h3 id="r-o-team">팀별 실적 <span class="meta">팀 목표(매출·수익률)는 <a href="#own/team-goal">프로젝트</a>에서 넣습니다</span></h3>${table(head, body)}${depts}`;
}

const reconBad = (m: ReportModel): number => m.profit.recon?.rows.filter((r) => Math.abs(r.trial - r.report) >= 1).length ?? 0;
/** 위하고 시산표 대조표(올해 누계, 원 단위). */
function reconBlock(m: ReportModel): string {
  const rc = m.profit.recon;
  if (!rc) return `<p class="meta" id="r-recon">위하고 시산표와 대조: 시산표 기준일이 달라(또는 자료가 없어) 맞춰 보지 못했습니다.</p>`;
  const bad = reconBad(m), un = m.profit.unassigned;
  return `<h3 id="r-recon">위하고 시산표와 대조 <span class="meta">${rc.asOf} · ${bad ? `<span class="warn">${cnt(bad)}행 불일치</span>` : "7행 모두 일치"}</span></h3>
${table(["구분(올해 누계)", "위하고 시산표|n", "이 화면|n", "차이|n"], rc.rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="n">${amt(r.trial)}</td><td class="n">${amt(r.report)}</td><td class="n">${Math.abs(r.report - r.trial) < 1 ? "0" : `<b class="bad">${amt(r.report - r.trial)}</b>`}</td></tr>`))}
${howTable(howRows(["맞추는 값", "시산표 계정을 손익 구분(계정코드)으로 더한 값"], ["함께 맞추는 것", "월별 · 부서별 · 거래처별 · 계정과목별 합", "「점검」에서 늘 확인"], !!un && ["프로젝트에 붙지 않은 매출", un.revenue, "회사 합계에만 있음"], !!un && ["프로젝트에 붙지 않은 원가", un.cost, "회사 합계에만 있음"]))}`;
}
/** 장부에 아직 없는 지급 요청(이익에 넣지 않는 참고 목록). */
function unbookedBlock(m: ReportModel): string {
  const ub = m.unbooked ?? [];
  if (!ub.length) return "";
  const s = (xs: typeof ub) => xs.reduce((a, x) => a + x.amount, 0), wait = ub.filter((x) => !x.approved), done = ub.filter((x) => x.approved);
  return `<h3 id="r-unbooked">장부에 아직 없는 지급 요청 ${cnt(ub.length)}건 · ${wonT(s(ub))} <span class="meta">이익 미반영</span></h3>
${howTable([["대표 승인 전", s(wait), `${cnt(wait.length)}건`], ["대표 승인 완료", s(done), `${cnt(done.length)}건`], ["고른 기준", "그 프로젝트의 장부 원가와 미지급금에 같은 금액이 없는 지급 요청", "프로젝트 코드 + 금액"], ["금액", "요청서 그대로(부가세 포함)", "이익과 비용에는 반영하지 않음"], ["계산서가 들어오면", "이 목록에서 빠지고 비용이 그만큼 늘어남"]])}
${table(["등록일", "거래처 · 프로젝트", "승인", "금액(원)|n"], ub.map((x) => `<tr id="r-unb-${esc(x.id)}"><td>${day(x.date, m.asOf)}</td><td>${esc(x.client)}<span class="sub">${esc(x.project)}</span></td><td>${x.approved ? "완료" : "전"}</td><td class="n">${amt(x.amount)}</td></tr>`),
  `<tr><th colspan="3">합계</th><td class="n">${amt(s(ub))}</td></tr>`)}`;
}

/** 계산서 낼 것 한 줄. why = 미발행으로 세지 않은 까닭. */
const invoiceTr = (v: InvoiceRow, ref: string, why = "") =>
  `<tr id="r-inv-${esc(v.id)}"><td>${day(v.date, ref)}</td><td>${esc(v.client)}${why ? `<br><small class="meta">${say(why)}</small>` : ""}${v.billed ? `<br><small class="meta">${say(v.billed.text)}</small>` : ""}</td><td class="n">${v.amount == null ? "견적 없음" : amt(v.amount)}</td></tr>`;
function invoices(m: ReportModel): string {
  const s = m.monthSales, heads = ["일자", "거래처", "금액(원)|n"];
  return `<div><h3 id="r-inv">계산서 낼 것 <span class="meta">${cnt(s.invoicesDue.length)}건</span></h3>
${howTable([["고른 기준", "행사일이 지났는데 장부 매출이 견적보다 적은 진행 중 프로젝트"], ["금액", "인트라넷 견적 − 장부 매출"], ["아래에 따로 둔 것", `팀장 승인으로 정산이 끝났거나, 행사 뒤 ${INVOICE_DAYS}일 안이거나, 계산서가 다른 곳에 들어간 것`]])}
${s.invoicesDue.length ? table(heads, s.invoicesDue.map((v) => invoiceTr(v, m.asOf))) : `<p>없습니다.</p>`}
${s.invoicesOther?.length ? `<h3>미발행으로 세지 않은 것 ${cnt(s.invoicesOther.length)}건</h3>${table(heads, s.invoicesOther.map((v) => invoiceTr(v, m.asOf, NOT_DUE_LABEL[v.why])))}` : ""}</div>`;
}

const two = (a: string, b: string) => `<div class="cs-two">${a}${b}</div>`;
function panels(rep: ReportModel, now: ReportModel, c: PlClosing | null): Record<string, string> {
  const p = now.profit, pm = now.prevMonth, year = yearOf(rep.monthSales.month), cy = closingOf(c, year), lm = now.lastMonth, y = sameYear(rep, now) ? now : rep, h = yearHeads(rep, now);
  const non = (k: "nonOpIncome" | "nonOpExpense", step: string, sign: 1 | -1) => [rep.profit.month[k], y.profit.ytd[k], cy ? sign * stepOf(cy.yearEnd.steps, step) : null, rep.prevYear?.full[k], ...(rep.prevYear2 ? [rep.prevYear2.full[k]] : [])].map((v) => `<td class="n">${amt(v, "모름")}</td>`).join("");
  const taxRows = cy ? pairSteps(cy.now, cy.yearEnd).filter((_, i, xs) => i >= xs.findIndex((r) => r.key === "pretax")) : [];
  const lag = now.extra?.entryLag, bep = now.extra?.breakeven;
  return {
    "pl-sales": `${two(invoices(now), trades(rep, now, "sales"))}${teamSection(now)}`,
    "pl-cogs": `${two(accounts(rep, now, true), trades(rep, now, "purchases"))}${unbookedBlock(now)}`,
    "pl-sga": `${accounts(rep, now, false)}<p class="meta">달마다 계정별로 나란히 보려면 <a href="#results/cost">비용표</a>를 보세요.</p>`,
    "pl-op": two(`<div class="cs-calc">${reconBlock(now)}</div>`, `<div>${bep ? `<div id="r-o-bep">${bep}</div>` : ""}
<h3>숫자의 기준</h3>${howTable(howRows(["모든 숫자", "위하고 장부(원장) 값 그대로", "추정·보정하지 않음"], ["당월·전월", "잠정", "비용은 매입 계산서가 장부에 반영된 만큼이라 아직 들어오는 중"],
      !!pm?.provisional && [`${month(pm.month)} 이익(잠정)`, pm.profit], p.depreciationYear > 0 ? ["올해 감가상각비", p.depreciationYear, `장부에 반영된 금액. ${p.month.label} ${wonT(p.month.depreciation)}`] : ["올해 감가상각비", "아직 장부에 없음", "결산 때 반영"]))}</div>`),
    "pl-nonop": table(["구분", `${esc(rep.profit.month.label)}|n`, `${h.ytd}|n`, "연말 예상|n", `${h.prev}|n`, ...(rep.prevYear2 ? [`${h.prev2}|n`] : [])], [`<tr><td>영업외수익</td>${non("nonOpIncome", "nonOpIn", 1)}</tr>`, `<tr><td>영업외비용</td>${non("nonOpExpense", "nonOpOut", -1)}</tr>`]),
    "pl-tax": taxRows.length ? `<div class="cs-calc"><h3>법인세 계산 <span class="meta"><a href="#closing/tax">결산·세금에서 고치기</a></span></h3>${table(["구분", `${h.ytd}|n`, "연말 예상|n"], taxRows.map((r) => `<tr><td>${esc(r.label)}</td><td class="n">${amt(r.a?.amount, "")}</td><td class="n">${amt(r.b?.amount, "")}</td></tr>`))}</div>`
      : `<p class="meta"><a href="#closing">결산·세금</a>에서 ${year}년을 고르면 나옵니다.</p>`,
    "pl-inout": `<h3 id="r-inout">${month(lm.month)} 입금·출금${pend(lm.complete)}</h3>
${table(["내용", "금액(원)|n", ""], (["in", "out"] as const).flatMap((k) => (k === "in" ? lm.inItems : lm.outItems).map((x) => row(now, `${k}-${x.id}`, `<td>${k === "in" ? "입금" : "출금"} · ${esc(x.label)}</td><td class="n">${amt(x.amount)}</td><td class="n">${evBtn(now, `${k}-${x.id}`)}</td>`, 3))),
  `<tr><th>입금 합계</th><td class="n">${amt(lm.inTotal)}</td><td></td></tr><tr><th>출금 합계</th><td class="n">${amt(lm.outTotal)}</td><td></td></tr>${lm.deposit ? `<tr><th>정기예금 ${lm.deposit > 0 ? "예치" : "해지"}(위 합계에 없음)</th><td class="n">${amt(Math.abs(lm.deposit))}</td><td></td></tr>` : ""}`)}`,
    ...(lag ? { "pl-lag": `<div id="r-o-lag">${lag}</div>` } : {}),
  };
}

// ───────── 표 ─────────

interface Col { head: string; /** 이 칸이 가리키는 기간. 본인 모델의 달·해와 같으면 보고서 링크의 자리(id)가 된다. */ at?: string; tot?: boolean; blank?: string }
/** 보고서 링크(#own/sales·profit-month·profit-ytd)가 닿는 칸: 본인 모델의 그 달·그 해. */
function anchor(now: ReportModel, line: string, at: string | undefined): string {
  const ym = now.monthSales.month, id = line === "sales" && at === ym ? "sales" : line === "op" && at === ym ? "profit-month" : line === "op" && at === ym.slice(0, 4) ? "profit-ytd" : "";
  return id ? ` id="r-${id}"` : "";
}
const nums = (now: ReportModel, r: { id: string; cells: Cell[] }, cols: Col[], ids: (at: string) => boolean) => r.cells.map((v, i) => {
  const c = cols[i]!;
  return `<td class="n${c.tot ? " tot" : ""}"${c.at && ids(c.at) ? anchor(now, r.id, c.at) : ""} data-l="${esc(c.head)}">${v === undefined ? "" : amt(v, c.blank ?? "모름")}</td>`;
}).join("");
const headTr = (cols: Col[], more = "") => `<thead><tr><th>항목(단위: 원)</th>${cols.map((c) => `<th class="n${c.tot ? " tot" : ""}">${esc(c.head)}</th>`).join("")}${more}</tr></thead>`;

const prov = (x: { provisional?: boolean }) => (x.provisional ? " (잠정)" : "");
/** 달마다: cur(이번 달 "YYYY-MM")가 든 분기는 달별로, 나머지는 묶는다. 이번 달은 장부의 마지막 달이 아니라 모델의 달이다(뒤 날짜로 미리 넣은 전표가 있다). 다 끝난 해는 cur 없이 네 분기. */
function quarters(ms: PLMonth[], cur: string | null): { head: string; at?: string; p: Period }[] {
  const add = (xs: PLMonth[]): Period => xs.map(book).reduce((a, b) => ({ revenue: plus(a.revenue, b.revenue), cost: plus(a.cost, b.cost), sga: plus(a.sga, b.sga), nonOp: plus(a.nonOp, b.nonOp) }));
  return byQuarter(ms, (x) => +x.month.slice(5, 7), cur ? +cur.slice(5, 7) : null)
    .map(({ head, q, items, one }) => ({ head: `${one ? head : `${q * 3 + 1}~${q * 3 + 3}월`}${prov({ provisional: items.some((x) => x.provisional) })}`, ...(one ? { at: items[0]!.month } : {}), p: add(items) }));
}
function yearTable(now: ReportModel, parts: { head: string; at?: string; p: Period }[], ends: (Col & { p: Period })[], ids: (at: string) => boolean): string {
  const cols: Col[] = [...parts, ...ends];
  return `<table class="csh csh-y">${headTr(cols)}<tbody>${linesOf([...parts, ...ends].map((x) => x.p)).filter((r) => r.id !== "due" || r.cells.some((v) => v != null)).map((r) =>
    `<tr class="${r.kid ? "kid" : r.sum ? "sum" : ""}" data-row="${r.id}"><td>${esc(r.label)}${sub(r.note)}</td>${nums(now, r, cols, ids)}</tr>`).join("")}</tbody></table>`;
}

function lower(rep: ReportModel, now: ReportModel, c: PlClosing | null, soon: Soon | null, body: Record<string, string>): string {
  const lm = now.lastMonth, none = "결산을 계산하면 나옵니다.", y = c?.st.year;
  const xs: LowerRow[] = [
    { x: "pl-inout", label: "입금·출금", text: `${month(lm.month)}에 ${wonT(lm.inTotal)}이 들어오고 ${wonT(lm.outTotal)}이 나갔습니다.`, body: body["pl-inout"]! },
    ...(body["pl-lag"] ? [{ x: "pl-lag", label: "장부 입력 지연", text: "당월·전월 숫자가 왜 잠정인지, 언제쯤 다 들어오는지 봅니다.", body: body["pl-lag"] }] : []),
    { href: "#closing/pay", label: "세금 내는 날", text: !soon ? none : soon.first ? `다음은 ${mdSlash(soon.first.date)} ${soon.first.label}${soon.first.amount ? ` ${wonT(soon.first.amount)}` : ""}.` : "곧 낼 세금이 없습니다." },
    { href: "#closing/cash", label: "현금흐름", text: c?.cash ? `${c.cash.year}년 통장 잔액이 ${wonT(Math.abs(c.cash.Y.total))} ${c.cash.Y.total >= 0 ? "늘었습니다" : "줄었습니다"}. 이익과 다른 까닭을 봅니다.` : none },
    { href: "#closing/credit", label: "잉여금·배당·신용", text: c ? `${y}년 말 잉여금 ${wonT(c.surplus.unappropriated, "모름")}, 신용등급 ${c.credit.grade.hi} ~ ${c.credit.grade.lo}(추정).` : none },
    { href: "#closing/budget", label: "다음 해 예산", text: c ? `${c.plan.year}년 예산 ${c.planConfirmed ? "확정함" : "초안(확정 전)"}.` : none },
    { href: "#watch", label: "경영 지표", text: "매출·입금, 사람, 비용을 작년과 견줍니다." },
    { href: "#closing/law", label: "세법 기준값", text: !c ? none : c.lawNeeds ? `확인할 기준 ${cnt(c.lawNeeds)}개가 있습니다.` : "모두 확인했습니다." },
  ];
  return lowerTable(xs);
}

/** rep = 지금 낼 월간 보고의 모델, now = 본인 모델(이번 달), c = 결산, soon = 곧 낼 세금(closing/taxes.ts soonOf). */
export function renderPl(rep: ReportModel, now: ReportModel, c: PlClosing | null, soon: Soon | null = null): string {
  const ym = rep.monthSales.month, year = yearOf(ym), rows = plRows(rep, now, c), p = panels(rep, now, c), need = needCount({ rows }), h = yearHeads(rep, now);
  const prevProv = (y: PrevYear | null | undefined) => prov({ provisional: !!y?.months.some((x) => x.provisional) });
  const pastHeads = (m: ReportModel, names: { prev: string; prev2: string }): Col[] => [{ head: `${names.prev}${prevProv(m.prevYear)}`, blank: "기록 없음" }, ...(m.prevYear2 ? [{ head: `${names.prev2}${prevProv(m.prevYear2)}`, blank: "기록 없음" }] : [])];
  const cols: Col[] = [
    { head: `${rep.profit.month.label}${prov(rep.profit.month)}`, at: ym, tot: true },
    { head: rep.prevMonth ? `지난달(${month(rep.prevMonth.month)})` : "지난달", blank: "기록 없음" },
    { head: `${h.ytd}${prov((sameYear(rep, now) ? now : rep).profit.ytd)}`, at: String(year) }, { head: "연말 예상" }, ...pastHeads(rep, h),
  ];
  const here = new Set([ym, ...(sameYear(rep, now) ? [String(year)] : [])]);
  const body = rows.map((r) => {
    const ask = sayOf(r), cls = [r.kid ? "kid" : r.sum ? "sum" : "", ask ? "nd" : ""].filter(Boolean).join(" "), at = `${r.id === "op" ? ` id="r-o-profit"` : ""} data-row="${r.id}"`;
    const head = `<td>${r.open ? caret(esc(r.label), r.open) : esc(r.label)}${sub(r.note)}</td>${nums(now, r, cols, (a) => here.has(a))}<td class="wy">${askWhy(ask, r.why)}</td>`;
    return r.open ? pair(r.open, head, cols.length + 2, p[r.open]!, at, cls) : `<tr class="${cls}"${at}>${head}</tr>`;
  }).join("");
  const ny = yearOf(now.monthSales.month), cn = closingOf(c, ny), past = pastYears(now, cn);
  const thisYear = yearTable(now, quarters(now.plMonths, now.monthSales.month), [{ head: `올해 지금까지${prov(now.profit.ytd)}`, at: String(ny), tot: true, p: ytdOf(now, cn) }, { head: "연말 예상", p: yearEndOf(cn, taxOf(c, ny)) }, ...pastHeads(now, yearHeads(now, now)).map((x, i) => ({ ...x, p: past[i]! }))], (a) => !here.has(a));
  const pastTable = (y: PrevYear, p: Period) => yearTable(now, quarters(y.months, null), [{ head: `${y.year}년${prevProv(y)}`, tot: true, blank: "기록 없음", p }], () => false);
  const lastYear = now.prevYear ? pastTable(now.prevYear, past[0]!) : `<p class="meta">작년 분개장을 수집하면 나옵니다.</p>`;
  const lead = `${need ? `확인할 것 ${cnt(need)}가지가 남았습니다. 노란 줄입니다.` : "확인할 것이 없습니다."}${rep.profit.month.provisional ? `\n${rep.profit.month.label}은 장부 입력이 덜 끝난 잠정 숫자입니다.` : ""}`;
  return sheetBox("r-o-sales", [
    { k: "m", name: `${rep.profit.month.label} 보고`, title: `월간 보고에 들어가는 ${rep.profit.month.label} 손익`, lead, html: `<table class="csh csh-r">${headTr(cols, `<th class="wy">확인할 것과 달라진 까닭</th>`)}<tbody>${body}</tbody></table>` },
    { k: "y", name: `${ny}년 달마다`, title: `${ny}년 달마다 손익`, lead: "이번 분기는 달별로, 나머지는 분기로 묶었습니다. 당월과 전월은 장부 입력이 덜 끝난 잠정 숫자입니다.", html: thisYear },
    { k: "p", name: `${ny - 1}년 달마다`, title: `${ny - 1}년 달마다 손익`, lead: "작년 장부를 분기로 묶었습니다.", html: lastYear },
    ...(now.prevYear2 ? [{ k: "pp", name: `${ny - 2}년 달마다`, title: `${ny - 2}년 달마다 손익`, lead: "재작년 장부를 분기로 묶었습니다.", html: pastTable(now.prevYear2, past[1]!) }] : []),
  ], `<a class="btn pri" href="#report/month">월간 보고 열기</a>`, lower(rep, now, c, soon, p), "profit");
}
