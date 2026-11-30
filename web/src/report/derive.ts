// ReportModel 에서 화면이 바로 쓰는 숫자(합계·4주 잔액·수익률)를 만든다. 화면 표시용 작은 계산만.
import type { FourWeeks, Payout, Project, ProfitPeriod, Won } from "./model";

export const sum = (xs: { amount: Won }[]) => xs.reduce((a, x) => a + x.amount, 0);

const DAY = 86_400_000;
const toMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
const toDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export interface WeekRow { from: string; to: string; in: Won; out: Won; end: Won }
export interface Projection { weeks: WeekRow[]; low: { date: string; balance: Won }; payTotal: Won }

/** 4주 잔액. 체크된 금요일 출금만 payDate 에 나가는 것으로 더한다. 가장 낮은 날은 그날 움직임 뒤 잔액 기준. */
export function projectFourWeeks(fw: FourWeeks, payouts: Payout[]): Projection {
  const payTotal = sum(payouts.filter((p) => p.checked));
  const byDay = new Map<string, { in: Won; out: Won }>();
  const add = (d: string, i: Won, o: Won) => { const v = byDay.get(d) ?? { in: 0, out: 0 }; v.in += i; v.out += o; byDay.set(d, v); };
  for (const f of fw.flows) add(f.date, f.in, f.out);
  add(fw.payDate, 0, payTotal);

  let bal = fw.opening;
  let low = { date: fw.weeks[0]?.from ?? fw.payDate, balance: fw.opening };
  const weeks = fw.weeks.map((w) => {
    let i = 0, o = 0;
    for (let t = toMs(w.from); t <= toMs(w.to); t += DAY) {
      const v = byDay.get(toDay(t));
      if (!v) continue;
      i += v.in; o += v.out; bal += v.in - v.out;
      if (bal < low.balance) low = { date: toDay(t), balance: bal };
    }
    return { from: w.from, to: w.to, in: i, out: o, end: bal };
  });
  return { weeks, low, payTotal };
}

/** 수익률(%), 매출이 0 이면 null. */
export const rate = (revenue: Won, cost: Won): number | null => (revenue ? ((revenue - cost) / revenue) * 100 : null);

export interface ProjectRates { plan: number | null; actual: number | null; expected: number | null }
/** 계획 / 지금까지 실제 / 끝났을 때 예상(계획 매출 − 실제 비용 − 앞으로 들 예정 비용). */
export const projectRates = (p: Project): ProjectRates => ({
  plan: rate(p.planRevenue, p.planCost),
  actual: rate(p.actualRevenue, p.actualCost),
  expected: rate(p.planRevenue, p.actualCost + p.scheduledCost),
});

/** 예상 수익률 높은 5개·낮은 5개(낮은 쪽은 낮은 순). 겹치지 않게 자른다. */
export function topBottom(ps: Project[], n = 5): { top: Project[]; bottom: Project[] } {
  const scored = ps.map((p) => ({ p, r: projectRates(p).expected ?? -Infinity })).sort((a, b) => b.r - a.r);
  const top = scored.slice(0, Math.min(n, Math.ceil(scored.length / 2))).map((x) => x.p);
  const bottom = scored.slice(top.length).reverse().slice(0, n).map((x) => x.p);
  return { top, bottom };
}

export const profitOf = (p: ProfitPeriod): Won => p.revenue - p.cost - p.depreciation;
