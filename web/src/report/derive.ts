// ReportModel 에서 화면이 바로 쓰는 숫자(합계·4주 잔액·수익률)를 만든다. 화면 표시용 작은 계산만.
import type { FourWeeks, MonthFlow, Payout, Project, ProfitPeriod, ReportModel, Won } from "./model";
import { lowestMonth } from "../calc/lowestMonth";
import { isoAddDays } from "../calc/util";
import { heldBy } from "../calc/freshness";
import { BUDGET_CAT, budgetLeft, budgetOfParts } from "../calc/budget";
import { UNEVEN_CAT } from "../calc/recurring";
import { marginPct, noProjectCost, profitRatio, projectMarginPct } from "../calc/profit";

/** 「30일 넘게 연체」 = 31일째부터(30일째는 빼기, 사용자 카드 2026-12-17). 대표 보고·본인 확인표·경과 구간이 이것 하나. */
export const LATE_DAYS = 30;
export const isLongLate = (r: { daysLate: number }): boolean => r.daysLate > LATE_DAYS;

export const sum = (xs: { amount: Won }[]) => xs.reduce((a, x) => a + x.amount, 0);


/** 어림잡은 예상(사용자 2026-12-04): 프로젝트 남은 예산·자금계획에 없는 미수 입금·예정일 지난 자금계획 입금·석 달 금액이 크게 다른 지출(4-4, 2026-12-29). 잔액에 넣지 않고 「예상까지」로만.
 *  나머지 예상(지급 요청·고정 지출·카드 대금·세금·차입금 상환·직접 넣은 예정 출금·예정일 지난 자금계획 출금)은 확실한 것이라 확정 잔액에 넣는다. */
export const ROUGH_CATS = [BUDGET_CAT, UNEVEN_CAT, "자금계획에 없는 미수"];
export const isRough = (e: { cat?: string; kind?: string; direction?: string }) =>
  ROUGH_CATS.includes(e.cat ?? "") || (e.cat === "예정일 지난 자금계획" && (e.kind === "들어옴" || e.direction === "in"));
export interface WeekRow { from: string; to: string; in: Won; out: Won; end: Won; expIn: Won; expOut: Won; endExp: Won }
/** 최소 보유현금보다 얼마나 남나(음수 = 부족). 정하지 않았으면(null) 0원과 견준다. 4주 판단은 확정분(low)으로 한다. */
export const spareCash = (low: Won, minCash: Won | null | undefined): Won => low - (minCash ?? 0);
/** end·low = 확정(자금계획 + 확실한 예상), endExp·lowExp = 어림 예상까지 넣었을 때. */
export interface Projection { days: { date: string; bal: Won; balExp: Won }[]; weeks: WeekRow[]; low: { date: string; balance: Won }; lowExp: { date: string; balance: Won }; payTotal: Won }

/** 금요일 출금이 4주 잔액에서 빠지는 날. 금요일 당일(지급일 = 장부일)이면 4주 첫날(장부일 잔액에는 아직 없음, 사용자 카드 2026-12-17).
 *  4주 표(projectFourWeeks)·자금 화면·주 서랍 건별 줄(proofs weekRows)·경영관리 4주 근거(mgmtDocs)가 모두 이 날을 쓴다. */
const fourWeekStart = (fw: Pick<FourWeeks, "payDate" | "weeks">): string => fw.weeks[0]?.from ?? fw.payDate;
/** 계획 없는 지급 요청의 예상 출금 id(budget 「req:요청」을 fromCalc rid 로 바꾼 꼴). 체크해 금요일 출금에 넣은 요청을 예상에서 빼는 열쇠는 이것 하나(중복 계산 묶음 12). */
export const reqExpId = (reqId: string) => `req_${reqId}`;
export const isReqExp = (e: { id: string }) => e.id.startsWith("req_");
/** 체크해 금요일 출금에 넣은 요청 → 예상에서 뺄 id. */
export const takenReqIds = (ps: readonly { id: string; checked?: boolean }[]) => new Set(ps.filter((p) => p.checked).map((p) => reqExpId(p.id)));
export const payDayIn = (fw: Pick<FourWeeks, "payDate" | "weeks">): string => {
  const start = fourWeekStart(fw);
  return fw.payDate < start ? start : fw.payDate;
};
/** 금요일 출금(payouts)으로 갈음해 4주 건별 줄에서 빼는 자금계획 줄: 그날 「나감」만(입금은 그대로). 주 서랍·크게 움직이는 것·경영관리 근거가 함께 씀. */
export const isFridayPlanOut = (fw: Pick<FourWeeks, "payDate">, p: { kind: string; date: string }): boolean => p.kind === "나감" && p.date === fw.payDate;

/** 4주 잔액. 체크된 금요일 출금만 payDayIn 날에 나가는 것으로 더한다. 가장 낮은 날은 그날 움직임 뒤 잔액 기준. */
export function projectFourWeeks(fw: FourWeeks, payouts: Payout[]): Projection {
  const payTotal = sum(payouts.filter((p) => p.checked));
  const byDay = new Map<string, { in: Won; out: Won }>();
  const add = (d: string, i: Won, o: Won) => { const v = byDay.get(d) ?? { in: 0, out: 0 }; v.in += i; v.out += o; byDay.set(d, v); };
  for (const f of fw.flows) add(f.date, f.in, f.out);
  add(payDayIn(fw), 0, payTotal);

  const expDay = new Map<string, { in: Won; out: Won }>();
  // 체크해 금요일 출금에 넣은 지급 요청은 '예상'(req_<요청 id>)에서 뺀다(두 번 세지 않게).
  const taken = takenReqIds(payouts);
  for (const e of fw.expected ?? []) {
    if (taken.has(e.id)) continue;
    // 확실한 예상은 확정(자금계획과 같은 줄)에 더한다.
    if (!isRough(e)) { add(e.date, e.kind === "들어옴" ? e.amount : 0, e.kind === "들어옴" ? 0 : e.amount); continue; }
    const v = expDay.get(e.date) ?? { in: 0, out: 0 };
    if (e.kind === "들어옴") v.in += e.amount; else v.out += e.amount;
    expDay.set(e.date, v);
  }

  let bal = fw.opening, balExp = fw.openingExp ?? fw.opening;
  const start = fourWeekStart(fw);
  let low = { date: start, balance: fw.opening }, lowExp = { date: start, balance: balExp };
  const days: Projection["days"] = [];
  const weeks = fw.weeks.map((w) => {
    let i = 0, o = 0, ei = 0, eo = 0;
    for (let d = w.from; d <= w.to; d = isoAddDays(d, 1)) {
      const v = byDay.get(d), e = expDay.get(d);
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


/** 예산 계산: 남은 예산 = 예산(max(실행가, 사전견적 × 원가율)) − 쓴 돈 − 요청(식은 `calc/budget.ts` budgetLeft 한 곳). 보고에서는 0 아래면 0, 끝난 프로젝트는 0. */
/** 예산(실행가)이 있는 프로젝트인지. 예산은 앞으로 나갈 돈을 어림잡는 값일 뿐이라 넘어도 문제로 보지 않는다(2026-12-01 사용자). */
export const hasBudget = (p: Project) => budgetOf(p) > 0;
/** 화면·보고서에 보이는 프로젝트: 인트라넷 팀장 승인 전 프로젝트는 뺀다(사용자 2026-12-02). 장부 대조(selfaudit)는 전체를 쓴다. */
export const shownProjects = (ps: Project[]): Project[] => ps.filter((p) => !p.leadPending);
/** 예산 = max(실행가, 사전견적 × 원가율)(사용자 2026-12-04). 실행가는 쓸 때마다 늘어 미리 보는 예산으로 모자라다. */
export const budgetOf = (p: Project): Won => budgetOfParts(p.planCost, p.estBudget ?? null) ?? 0;

export function projectBudget(p: Project) {
  const spent = ledgerCost(p);   // 「원가(장부)」 칸: 장부 원가(올해 + 재작년·작년 몫). 프로젝트 원가는 원장으로만 잰다(사용자 원칙 2026-11-30).
  const used = p.budgetSpent ?? spent;   // 남은 예산에 쓴 돈: 계산이 센 오늘까지 장부 원가 + 프로젝트 코드가 붙은 판관비 + 미대체 선급금
  const left = budgetLeft(budgetOf(p), used, p.requested, !!p.requestUnknown);
  return {
    committed: used + p.requested,
    /** 끝난 프로젝트는 0, 금액 못 읽은 요청이 있으면 모름(null), 넘어도 문제로 보지 않으므로 0 아래는 0. */
    remain: p.done || p.leadDone ? 0 : left === null ? null : Math.max(0, left),
    spent,
  };
}

export interface ProjectRates { plan: number | null; actual: number | null; ledger: number | null }
/** 계획(사전 견적) / 올해 장부 / 장부 전체(재작년·작년 몫 포함).
 *  수익률은 원장의 프로젝트 매출·원가로만 낸다. 예상 원가(예산·요청으로 어림한 값)는 쓰지 않는다(사용자 원칙 2026-11-30).
 *  장부 매출이 아직 없거나(매출 전) 장부 원가가 0원 이하면 null. */
export const projectRates = (p: Project): ProjectRates => ({
  plan: marginPct(p.planRevenue, p.planCost),
  actual: projectMarginPct(p.actualRevenue, p.actualCost),
  ledger: projectMarginPct(ledgerRevenue(p), ledgerCost(p)),
});
/** 장부 매출(올해 + 재작년·작년 몫). 프로젝트 전체 매출은 이것 하나로. */
export function ledgerRevenue(p: Project): Won { return p.actualRevenue + (p.prior?.revenue ?? 0); }
/** 장부 원가(올해 + 재작년·작년 몫). */
export function ledgerCost(p: Project): Won { return p.actualCost + (p.prior?.cost ?? 0); }

export interface SizeBand { min: Won; max: Won; n: number; revenue: Won; profit: Won; rate: number | null; loss: number }
/** 프로젝트 규모별 수익률(경영 살핌 운영 효율 가): 끝난 프로젝트(done) 가운데 장부 매출 > 0 을 매출 작은 순으로 건수가 같게 넷(적으면 건수만큼)으로 나눔.
 *  나누는 금액 기준을 정하지 않는다(자료로 나눔). 장부 원가가 아직 없는 것(isNoCost)은 빼고 noCost 로 센다. 수익률 = 이익 합 ÷ 매출 합(비율, 0.2 = 20%). smallWorse = 가장 작은 묶음 수익률이 전체보다 낮음. */
export function projectSizeBands(ps: readonly Project[]): { bands: SizeBand[]; total: SizeBand | null; smallWorse: boolean; noCost: number } {
  const done = ps.filter((p) => p.done && ledgerRevenue(p) > 0), noCost = done.filter(isNoCost).length;
  const xs = done.filter((p) => !isNoCost(p)).map((p) => ({ r: ledgerRevenue(p), c: ledgerCost(p) })).sort((a, b) => a.r - b.r);
  const band = (g: { r: number; c: number }[]): SizeBand => {
    const revenue = g.reduce((n, x) => n + x.r, 0), profit = g.reduce((n, x) => n + x.r - x.c, 0);
    return { min: g[0]!.r, max: g[g.length - 1]!.r, n: g.length, revenue, profit, rate: profitRatio(revenue, profit), loss: g.filter((x) => x.r < x.c).length };
  };
  const k = Math.min(4, xs.length);
  const bands = Array.from({ length: k }, (_, j) => band(xs.slice(Math.floor((j * xs.length) / k), Math.floor(((j + 1) * xs.length) / k))));
  const total = xs.length ? band(xs) : null;
  return { bands, total, noCost, smallWorse: !!(total && bands.length > 1 && bands[0]!.rate !== null && total.rate !== null && bands[0]!.rate < total.rate - 1e-9) };
}

export interface TeamCostRate {
  /** 인트라넷: 끝난 프로젝트 가운데 사전견적·실행가가 둘 다 있는 것. rate = 실행가 합 ÷ 사전견적 합. */
  plan: { n: number; quote: Won; exec: Won; rate: number | null };
  /** 장부: 끝난 프로젝트 가운데 장부 매출 > 0, 장부 원가 없는 것(isNoCost) 뺌. rate = 장부 원가 합 ÷ 장부 매출 합. */
  ledger: { n: number; revenue: Won; cost: Won; rate: number | null };
}
/** 팀별 견적 대비 실행가율·장부 원가율(경영 살핌 운영 효율 다). 두 비율은 각각 셈하고 프로젝트끼리 잇지 않는다(사용자 2026-12-02 원가 비교 방식).
 *  끝난 프로젝트 = done(규모별 수익률과 같은 범위). 팀은 처음 나온 순. noCost = 장부 원가가 없어 원가율에서 뺀 끝난 프로젝트 수. */
export function teamCostRates(ps: readonly Project[]): { teams: (TeamCostRate & { teamId: string })[]; total: TeamCostRate; noCost: number } {
  const blank = (): TeamCostRate => ({ plan: { n: 0, quote: 0, exec: 0, rate: null }, ledger: { n: 0, revenue: 0, cost: 0, rate: null } });
  const by = new Map<string, TeamCostRate>(), total = blank();
  let noCost = 0;
  for (const p of ps) {
    if (!p.done) continue;
    const plan = p.planRevenue > 0 && p.planCost > 0, ledger = ledgerRevenue(p) > 0 && !isNoCost(p);
    if (ledgerRevenue(p) > 0 && isNoCost(p)) noCost++;
    if (!plan && !ledger) continue;
    const t = by.get(p.teamId) ?? by.set(p.teamId, blank()).get(p.teamId)!;
    for (const x of [t, total]) {
      if (plan) { x.plan.n++; x.plan.quote += p.planRevenue; x.plan.exec += p.planCost; }
      if (ledger) { x.ledger.n++; x.ledger.revenue += ledgerRevenue(p); x.ledger.cost += ledgerCost(p); }
    }
  }
  const fin = (x: TeamCostRate): TeamCostRate => ({ plan: { ...x.plan, rate: x.plan.quote ? x.plan.exec / x.plan.quote : null }, ledger: { ...x.ledger, rate: x.ledger.revenue ? x.ledger.cost / x.ledger.revenue : null } });
  return { teams: [...by].map(([teamId, x]) => ({ teamId, ...fin(x) })), total: fin(total), noCost };
}

/** 수익률(장부) 높은·낮은 프로젝트. 장부 매출이 없는 프로젝트는 수익률을 못 내 순위에 없다.
 *  장부 매출은 있는데 장부 원가가 0원 이하면 수익률이 100% 이상으로 보여 순위에서 빼고 noCost 로 센다. */
/** 장부 매출은 있는데 장부 원가(쓴 금액)가 0원 이하(calc/profit noProjectCost): 순위·규모별 수익률·팀 원가율에서 빼고 따로 센다. */
export const isNoCost = (p: Project): boolean => ledgerRevenue(p) !== 0 && noProjectCost(ledgerCost(p));
export function topBottom(ps: Project[], n = 5): { top: Project[]; bottom: Project[]; noCost: Project[] } {
  const noCost = ps.filter(isNoCost);
  const scored = ps.filter((p) => !noCost.includes(p)).map((p) => ({ p, r: projectRates(p).ledger })).filter((x): x is { p: Project; r: number } => x.r != null).sort((a, b) => b.r - a.r);
  const top = scored.slice(0, Math.min(n, Math.ceil(scored.length / 2))).map((x) => x.p);
  const bottom = scored.slice(top.length).reverse().slice(0, n).map((x) => x.p);
  return { top, bottom, noCost };
}

/** 장부 이익(장부 매출 − 장부 원가, 재작년·작년 몫 포함). */
export const ledgerProfit = (p: Project): Won => ledgerRevenue(p) - ledgerCost(p);
/** 이익 금액(장부) 큰·작은 프로젝트. 수익률 순은 몇십만 원짜리가 위에 올라 회사 이익과 동떨어진다(2026-12-01 검토).
 *  장부 매출이 없는 프로젝트는 순위에 없다. 장부 매출은 있는데 장부 원가가 0원 이하면 이익이 매출 이상이라 빼고 noCost 로 센다. */
export function topBottomProfit(ps: Project[], n = 5): { top: Project[]; bottom: Project[]; noCost: Project[] } {
  const noCost = ps.filter(isNoCost);
  const scored = ps.filter((p) => !noCost.includes(p) && projectRates(p).ledger != null).sort((a, b) => ledgerProfit(b) - ledgerProfit(a));
  const top = scored.slice(0, Math.min(n, Math.ceil(scored.length / 2)));
  const bottom = scored.slice(top.length).reverse().slice(0, n);
  return { top, bottom, noCost };
}

/** 달마다 예상까지 넣은 달말 잔액(예상은 그 달부터 쌓인다). */
/** carry: 이 목록보다 앞 달에 이미 쌓인 예상 순액(목록을 잘라 쓸 때. 예: 내년 달만 볼 때 올해 12월 예상). */
export function withExpected<T extends { end: Won; expIn: Won; expOut: Won }>(ms: T[], carry: Won = 0): (T & { endExp: Won })[] {
  let acc = carry;
  return ms.map((f) => { acc += f.expIn - f.expOut; return { ...f, endExp: f.end + acc }; });
}

/** 기준일이 든 달: 장부에 든 입출금과 앞으로의 계획을 더한 한 달. 장부에 입금이 있으면 「계획 없음」이 아니다. */
export function withBooked(plan: MonthFlow, booked: Pick<MonthFlow, "in" | "out">): MonthFlow {
  const { noIn, ...f } = plan, x = { ...f, in: booked.in + f.in, out: booked.out + f.out };
  return noIn && !x.in ? { ...x, noIn } : x;
}

/** "2026-12" + k달 → "2027-03" */
export const addMonthsIso = (ym: string, k: number) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(5, 7) - 1 + k; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
/** 월간 보고의 앞으로 자금: 이번 달부터 자금계획을 받는 3개월 뒤 달까지(사용자 2026-12-04). */
export const planWindow = <T extends { month: string }>(m: { asOf: string; sixMonths: T[] }): T[] => m.sixMonths.filter((f) => f.month <= addMonthsIso(m.asOf.slice(0, 7), 3));
/** 월간 보고 「3개월 최저 잔액」: 장부일 다음 날 ~ 자금계획을 받는 마지막 달 말일 가운데 확정 잔액이 가장 낮은 날(월말이 아니라 날짜별, 사용자 카드 2026-12-25).
 *  총괄 표·잔액 흐름 막대·경영관리 근거가 이것 하나를 쓴다. 앞날 자료가 없거나 통장 잔액을 모르면 null. */
export function lowestDay(m: Pick<ReportModel, "asOf" | "sixMonths" | "cashDays" | "fourWeeks">): { date: string; balance: Won } | null {
  const last = planWindow(m).at(-1)?.month;
  if (!last || m.fourWeeks.noBalance) return null;
  const ds = m.cashDays.filter((d) => d.date > m.asOf && d.date.slice(0, 7) <= last);
  const low = lowestMonth(ds, "bal");
  return low && { date: low.date, balance: low.bal };
}
/** 달 목록(six)에서 first 달보다 앞 달에 쌓인 예상 순액. 내년 달만 잘라 볼 때 올해 남은 달의 예상을 이어 받게 한다
 *  (실제 2026-12-01: 12월 예상 순지급이 빠져 연간 보고의 내년 잔액이 월간 보고보다 많았음). */
export const expectedCarry = (six: { month: string; expIn: Won; expOut: Won }[], first: string | undefined): Won =>
  first ? six.filter((f) => f.month < first).reduce((a, f) => a + f.expIn - f.expOut, 0) : 0;

/** 이익 = 영업이익(매출 − 원가 − 판관비, 장부 값 그대로). */
export const profitOf = (p: ProfitPeriod): Won => p.revenue - p.cost;   // cost 에 감가상각비가 들어 있음(「비용」 뜻 하나, 전수 조사 묶음 7)
/** 세전 이익 = 영업이익 + 영업외수익 − 영업외비용(위하고 손익계산서의 법인세 차감 전 이익). */
export const preTaxOf = (p: ProfitPeriod): Won => profitOf(p) + (p.nonOpIncome ?? 0) - (p.nonOpExpense ?? 0);

/** 대표 주간 '금요일 출금' 표에서 한 줄로 묶는 것: 지급요청서가 없고 같은 자금항목(위하고 자금항목 코드)인 줄이 3건 이상. 자금항목 코드 → 줄. */
export function payGroups<T extends { request: unknown; item?: string }>(pays: T[]): Map<string, T[]> {
  const by = new Map<string, T[]>();
  for (const p of pays) if (!p.request && p.item) by.set(p.item, [...(by.get(p.item) ?? []), p]);
  return new Map([...by].filter(([, g]) => g.length >= 3));
}

/** 결산의 배당 판단·유동성이 쓰는 자금 전망: 예상 입출금까지 넣은 가장 낮은 달말 잔액, 오늘 잔액과 곧 나갈 금액. 사이트(main.ts)와 실제 자료 점검(selfaudit)이 함께 쓴다. */
export function closingForecast(m: Pick<ReportModel, "sixMonths" | "soon"> | null | undefined) {
  const low = lowestMonth(withExpected(m?.sixMonths ?? []), "endExp");
  return { low: low ? { month: low.month, balance: low.endExp } : null, soon: m?.soon ?? null };
}

/** 계산서 미발행을 판단하지 않는 까닭(기대는 자료가 보류). 비면 센다. 첫 화면도 같은 판정(calc/freshness.ts)으로 줄을 내지 않는다. */
export const invoiceHeld = (m: Pick<ReportModel, "holds">): string => heldBy("invoice", m.holds ?? []).map((h) => `${h.name} ${h.state}`).join(", ");
