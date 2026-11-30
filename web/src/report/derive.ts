// ReportModel 에서 화면이 바로 쓰는 숫자(합계·4주 잔액·수익률)를 만든다. 화면 표시용 작은 계산만.
import type { FourWeeks, Payout, Project, ProfitPeriod, Won } from "./model";

export const sum = (xs: { amount: Won }[]) => xs.reduce((a, x) => a + x.amount, 0);

const DAY = 86_400_000;
const toMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface WeekRow { from: string; to: string; in: Won; out: Won; end: Won; expIn: Won; expOut: Won; endExp: Won }
/** end·low = 확정분만, endExp·lowExp = 예상까지 넣었을 때. */
export interface Projection { days: { date: string; bal: Won; balExp: Won }[]; weeks: WeekRow[]; low: { date: string; balance: Won }; lowExp: { date: string; balance: Won }; payTotal: Won }

/** 4주 잔액. 체크된 금요일 출금만 payDate 에 나가는 것으로 더한다. 가장 낮은 날은 그날 움직임 뒤 잔액 기준. */
export function projectFourWeeks(fw: FourWeeks, payouts: Payout[]): Projection {
  const payTotal = sum(payouts.filter((p) => p.checked));
  const byDay = new Map<string, { in: Won; out: Won }>();
  const add = (d: string, i: Won, o: Won) => { const v = byDay.get(d) ?? { in: 0, out: 0 }; v.in += i; v.out += o; byDay.set(d, v); };
  for (const f of fw.flows) add(f.date, f.in, f.out);
  add(fw.payDate, 0, payTotal);

  const expDay = new Map<string, { in: Won; out: Won }>();
  // 체크해 금요일 출금에 넣은 지급 요청은 '예상'(req_<요청 id>)에서 뺀다(두 번 세지 않게).
  const taken = new Set(payouts.filter((p) => p.checked).map((p) => `req_${p.id}`));
  for (const e of fw.expected ?? []) {
    if (taken.has(e.id)) continue;
    const v = expDay.get(e.date) ?? { in: 0, out: 0 };
    if (e.kind === "들어옴") v.in += e.amount; else v.out += e.amount;
    expDay.set(e.date, v);
  }

  let bal = fw.opening, balExp = fw.opening;
  const start = fw.weeks[0]?.from ?? fw.payDate;
  let low = { date: start, balance: fw.opening }, lowExp = { ...low };
  const days: Projection["days"] = [];
  const weeks = fw.weeks.map((w) => {
    let i = 0, o = 0, ei = 0, eo = 0;
    for (let t = toMs(w.from); t <= toMs(w.to); t += DAY) {
      const d = toDay(t), v = byDay.get(d), e = expDay.get(d);
      if (v) { i += v.in; o += v.out; bal += v.in - v.out; balExp += v.in - v.out; }
      if (e) { ei += e.in; eo += e.out; balExp += e.in - e.out; }
      if (bal < low.balance) low = { date: d, balance: bal };
      if (balExp < lowExp.balance) lowExp = { date: d, balance: balExp };
      days.push({ date: d, bal, balExp });
    }
    return { from: w.from, to: w.to, in: i, out: o, end: bal, expIn: ei, expOut: eo, endExp: balExp };
  });
  return { days, weeks, low, lowExp, payTotal };
}

/** 수익률(%), 매출이 0 이면 null. */
export const rate = (revenue: Won, cost: Won): number | null => (revenue ? ((revenue - cost) / revenue) * 100 : null);

/** 예산 계산(옛 프로그램 규칙):
 *  남은 예산 = 실행가 − 쓴 돈 − 요청(0 아래면 0, 끝난 프로젝트는 0) → 자금 전망에 '예상' 지출로 따로.
 */
/** 예산(실행가)이 있는 프로젝트인지. 인트라넷에 없거나 실행가가 0이면 예산 비교를 하지 않는다. */
export const hasBudget = (p: Project) => p.planCost > 0;

export function projectBudget(p: Project) {
  const spent = p.actualCost + (p.prior?.cost ?? 0);   // 작년에 쓴 돈도 같은 예산에서 나간 것
  const committed = spent + p.requested;
  return {
    committed,
    remain: p.done ? 0 : Math.max(0, p.planCost - committed),
    // 예산이 없으면 '넘음'이 아니다(예전엔 쓴 돈 전체가 넘은 것으로 잡혔음).
    over: hasBudget(p) ? Math.max(0, committed - p.planCost) : 0,
    /** 장부 원가(올해 + 작년 몫). 프로젝트 원가는 원장으로만 잰다(사용자 원칙 2026-11-30). */
    spent,
  };
}

export interface ProjectRates { plan: number | null; actual: number | null; ledger: number | null }
/** 계획(사전 견적) / 올해 장부 / 장부 전체(작년 몫 포함).
 *  수익률은 원장의 프로젝트 매출·원가로만 낸다. 예상 원가(예산·요청으로 어림한 값)는 쓰지 않는다(사용자 원칙 2026-11-30).
 *  장부 매출이 아직 없으면 null(매출 전). */
export const projectRates = (p: Project): ProjectRates => ({
  plan: rate(p.planRevenue, p.planCost),
  actual: rate(p.actualRevenue, p.actualCost),
  ledger: rate(p.actualRevenue + (p.prior?.revenue ?? 0), p.actualCost + (p.prior?.cost ?? 0)),
});
/** 장부 매출(올해 + 작년 몫). */
export const ledgerRevenue = (p: Project): Won => p.actualRevenue + (p.prior?.revenue ?? 0);

/** 수익률(장부) 높은·낮은 프로젝트. 장부 매출이 없는 프로젝트는 수익률을 못 내 순위에 없다.
 *  장부 매출은 있는데 장부 원가가 0이면 수익률이 100%로 보여 순위에서 빼고 noCost 로 센다. */
export function topBottom(ps: Project[], n = 5): { top: Project[]; bottom: Project[]; noCost: Project[] } {
  const noCost = ps.filter((p) => projectRates(p).ledger != null && projectBudget(p).spent === 0);
  const scored = ps.filter((p) => !noCost.includes(p)).map((p) => ({ p, r: projectRates(p).ledger })).filter((x): x is { p: Project; r: number } => x.r != null).sort((a, b) => b.r - a.r);
  const top = scored.slice(0, Math.min(n, Math.ceil(scored.length / 2))).map((x) => x.p);
  const bottom = scored.slice(top.length).reverse().slice(0, n).map((x) => x.p);
  return { top, bottom, noCost };
}

/** 달마다 예상까지 넣은 달말 잔액(예상은 그 달부터 쌓인다). */
export function withExpected<T extends { end: Won; expIn: Won; expOut: Won }>(ms: T[]): (T & { endExp: Won })[] {
  let acc = 0;
  return ms.map((f) => { acc += f.expIn - f.expOut; return { ...f, endExp: f.end + acc }; });
}

/** 이익 = 영업이익(매출 − 원가 − 판관비, 장부 값 그대로). */
export const profitOf = (p: ProfitPeriod): Won => p.revenue - p.cost - p.depreciation;
/** 세전 이익 = 영업이익 + 영업외수익 − 영업외비용(위하고 손익계산서의 법인세 차감 전 이익). */
export const preTaxOf = (p: ProfitPeriod): Won => profitOf(p) + (p.nonOpIncome ?? 0) - (p.nonOpExpense ?? 0);

/** 대표 주간 '금요일 출금' 표에서 한 줄로 묶는 것: 지급요청서가 없고 같은 자금항목(위하고 자금항목 코드)인 줄이 3건 이상. 자금항목 코드 → 줄. */
export function payGroups<T extends { request: unknown; item?: string }>(pays: T[]): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const p of pays) if (!p.request && p.item) by.set(p.item, [...(by.get(p.item) ?? []), p]);
  return new Map([...by].filter(([, g]) => g.length >= 3));
}
