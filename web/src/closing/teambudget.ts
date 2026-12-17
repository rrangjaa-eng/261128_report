// 내년 예산(순서 6): 팀(부서 코드)별 성장률·늘릴 인원으로 12달 예산을 만들고, 확정한 예산을 그해 장부 실적과 견준다.
//   · 올해 실적 = 끝난 달까지 장부(부서 코드로 나눔, teamProfit). 1년으로 늘린 뒤 팀 성장률을 곱한다. 팀은 코드로만 잇는다.
//   · 팀 총이익 = 매출 − 원가 − 프로젝트 코드가 붙은 판관비(대표 월간 팀 표와 같은 기준). 총이익률은 팀 목표 수익률(있으면) 또는 올해 실적률.
//   · 그 밖의 판관비 = 급여(801~806) × (1 + 급여 인상률) + 나머지(프로젝트 코드 붙은 것 뺌) × (1 + 물가). 늘릴 인원은 입사 달부터 1명당 급여를 더한다.
//   · 모두 어림값. 숫자마다 계산식·쓴 자료·기간을 basis 에 적는다.
import { inAny, SALARY, STAFF_WAGE } from "../calc/accounts";
import { plRows } from "../calc/profit";
import type { JournalLine } from "../calc/journal";
import { teamProfit } from "../calc/teamprofit";
import { goalRateOf } from "../calc/targets";
import { wonT } from "../calc/money";
import { staffPayOf, staffCount, hasNameless } from "./headcount";

const pctText = (r: number) => `${Math.round(r * 1000) / 10}%`;
const W = (n: number | null | undefined) => wonT(n);

export interface TeamPlan {
  code: string; name: string;
  /** 올해 끝난 달까지 장부 매출·팀 총이익. */
  actualRevenue: number; actualGp: number;
  /** 1년으로 늘린 올해 매출. */
  baseRevenue: number;
  growth: number; growthSet: boolean;
  rate: number; rateFrom: "팀 목표 수익률" | "올해 실적";
  revenue: number; gp: number;
  hires: number; hireMonth: number;
  monthly: { revenue: number; gp: number }[];
}
export interface PlanMonth { month: number; revenue: number; gp: number; salary: number; other: number; profit: number }
export interface BudgetPlan {
  /** 예산 해(올해 + 1). */
  year: number; baseYear: number; closedMonths: number;
  teams: TeamPlan[]; months: PlanMonth[];
  total: { revenue: number; gp: number; salary: number; other: number; profit: number };
  /** 올해를 1년으로 늘린 값(견주기용). */
  base: { revenue: number; gp: number; salary: number; other: number; profit: number };
  perHead: number | null;
  basis: string[]; missing: string[];
}

export interface BudgetInput {
  /** 올해 분개장(결산 대체 전표를 뺀 것). */
  lines: JournalLine[]; baseYear: number;
  /** 끝난 마지막 날(YYYYMMDD) — 그날까지의 장부만 쓴다. */
  basis: string;
  answers: Record<string, unknown>;
  /** 팀 목표(teamTargets[예산 해]): "<팀 id>:rate" = 목표 수익률(%). 팀 id 는 본인 확인표와 같은 d<부서 코드>. */
  targets?: Record<string, unknown> | null;
}

/** 본인 확인표 팀 목표의 팀 id(calc/targets.ts). */
export { teamIdOf as teamId } from "../calc/targets";
const numAns = (a: Record<string, unknown>, k: string) => (typeof a[k] === "number" && Number.isFinite(a[k] as number) ? (a[k] as number) : null);

export function budgetPlan(i: BudgetInput): BudgetPlan {
  const Y = i.baseYear, from = `${Y}0101`, to = i.basis;
  const closed = Math.max(1, Math.min(12, Number(to.slice(4, 6))));
  const scale = 12 / closed;
  const basis: string[] = [], missing: string[] = [];
  const A = i.answers;
  const raise = (numAns(A, "bg_raise") ?? 0) / 100, infl = (numAns(A, "bg_inflation") ?? 0) / 100, growthAll = numAns(A, "bg_growth");
  basis.push(`올해 실적 = ${Y}년 1~${closed}월 장부(마감 월까지). 12 ÷ ${closed}달을 곱해 1년으로 늘렸습니다.`);

  // 달별 매출 비중(회사 전체): 실적 없는 달은 실적 달 평균만큼.
  const byMonth = Array(12).fill(0) as number[];
  let salary = 0, other = 0;
  // 팀(매출 있는 부서)의 총이익에 들어가는 프로젝트 코드 붙은 판관비만 급여·기타에서 뺀다. 매출 없는 부서·부서 없는 것은 급여·기타에 남긴다.
  const tp = teamProfit(i.lines, from, to);
  const teamCodes = new Set(tp.depts.filter((d) => d.revenue > 0).map((d) => d.code));
  for (const x of plRows(i.lines)) {
    if (x.date < from || x.date > to) continue;
    const l = x.line, v = x.v;
    if (x.sec === "매출") { byMonth[Number(x.date.slice(4, 6)) - 1]! += v; continue; }
    if (x.sec !== "판관비") continue;
    // 프로젝트 코드가 붙은 판관비(급여 포함)는 팀 총이익에서 이미 뺐다(teamProfit sgaProject) → 급여·기타에 다시 넣지 않는다(코덱스 검토 M08).
    if ((l.wehagoProject || l.projectCode) && teamCodes.has(l.deptCode ?? "")) { /* 팀 총이익 쪽 */ }
    else if (inAny(l.account, SALARY)) salary += v;
    else other += v;
  }
  const known = byMonth.slice(0, closed).filter((v) => v > 0);
  const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
  let weights: number[];
  if (!known.length) { weights = Array(12).fill(1 / 12); missing.push("올해 월별 매출이 없어 12개월에 똑같이 나눴습니다."); }
  else {
    const raw = byMonth.map((v, k) => (k < closed && v > 0 ? v : avg));
    const sum = raw.reduce((a, b) => a + b, 0);
    weights = raw.map((v) => v / sum);
    basis.push(`월별 매출은 올해 월별 매출 비중으로 나눴습니다${closed < 12 ? `(남은 ${12 - closed}달은 실적 달 평균만큼)` : ""}.`);
  }

  // 팀(부서 코드)별
  // 1명당 급여 = 마감 달 직원 인건비(STAFF_WAGE 802~805) ÷ 그 달 직원 수 — 직원 수 세기 한 곳(headcount.ts).
  const lastYm = `${Y}${String(closed).padStart(2, "0")}`, sp = staffPayOf(i.lines, STAFF_WAGE, `${lastYm}01`, `${lastYm}31`);
  const lastHeads = staffCount(sp, lastYm);
  const lastWage = [...(sp.byMonth.get(lastYm)?.values() ?? [])].reduce((n, e) => n + [...e.values()].reduce((a, v) => a + Math.max(0, v), 0), 0);
  const perHead = lastHeads && !hasNameless(sp, lastYm) ? lastWage / lastHeads : null;
  const teams: TeamPlan[] = [];
  let noGrowth = 0, hireCost = Array(12).fill(0) as number[], hiresAsked = 0;
  for (const d of tp.depts) {
    if (!(d.revenue > 0)) continue;
    const gpNow = d.revenue - d.cost - d.sgaProject;
    const own = numAns(A, `bg_g_${d.code}`);
    const g = own ?? growthAll;
    if (g === null) noGrowth++;
    const target = d.code ? goalRateOf(i.targets, d.code) : null;
    const rate = target !== null ? target / 100 : gpNow / d.revenue;
    const baseRevenue = d.revenue * scale, revenue = Math.round(baseRevenue * (1 + (g ?? 0) / 100));
    const hires = Math.max(0, Math.floor(numAns(A, `bg_h_${d.code}`) ?? 0));
    const hm = numAns(A, `bg_hm_${d.code}`);
    const hireMonth = hm !== null && hm >= 1 && hm <= 12 ? Math.floor(hm) : 1;
    if (hires > 0) { hiresAsked += hires; if (perHead !== null) for (let k = hireMonth - 1; k < 12; k++) hireCost[k]! += hires * perHead * (1 + raise); }
    const monthly = weights.map((w) => { const r = Math.round(revenue * w); return { revenue: r, gp: Math.round(r * rate) }; });
    teams.push({ code: d.code, name: d.name, actualRevenue: d.revenue, actualGp: gpNow, baseRevenue, growth: g ?? 0, growthSet: g !== null, rate,
      rateFrom: target !== null ? "팀 목표 수익률" : "올해 실적", revenue, gp: monthly.reduce((n, x) => n + x.gp, 0), hires, hireMonth, monthly });
  }
  if (!teams.length) missing.push("올해 매출이 있는 부서가 없습니다.");
  if (noGrowth) missing.push(`성장률을 반영하지 않은 팀 ${noGrowth}곳은 0%(올해와 같음)로 셌습니다.`);
  basis.push("팀 매출 예산 = 올해 매출(1년으로 늘림) × (1 + 팀 성장률). 팀 성장률이 비면 회사 성장률을 사용합니다.");
  basis.push("팀 총이익 = 매출 × 총이익률. 총이익률은 본인 확인표에 반영한 팀 목표 수익률이 있으면 그 값, 없으면 올해 실적률((매출 − 원가 − 프로젝트 코드가 붙은 판관비) ÷ 매출)입니다.");
  basis.push(`급여 = 올해 급여·상여·퇴직급여(계정 801~806, 프로젝트 코드가 붙은 것은 팀 총이익에서 뺐으므로 제외) ${W(salary)}을 연환산해 × (1 + 급여 인상률 ${pctText(raise)}), 12개월에 똑같이 나눔.`);
  basis.push(`기타 판관비 = 팀 총이익에 넣지 않은 나머지 판관비(매출 없는 부서의 프로젝트 코드 붙은 것 포함) ${W(other)}을 연환산해 × (1 + 물가 ${pctText(infl)}), 12개월에 똑같이 나눔(감가상각비는 장부에 반영된 금액).`);
  if (hiresAsked) {
    if (perHead !== null) basis.push(`늘릴 인원 ${hiresAsked}명은 입사 달부터 1명당 한 달 ${W(perHead * (1 + raise))}(${Y}년 ${closed}월 직원 급여 ${W(lastWage)} ÷ ${lastHeads}명 × (1 + 급여 인상률))을 더했습니다.`);
    else missing.push(`늘릴 인원 ${hiresAsked}명의 급여를 넣지 못했습니다 — ${Y}년 ${closed}월 급여 전표에 사원 코드가 없어 1명당 급여를 알 수 없습니다.`);
  }
  if (numAns(A, "bg_raise") === null || numAns(A, "bg_inflation") === null) missing.push("급여 인상률·물가 상승률을 반영하지 않은 항목은 0%로 셌습니다.");

  const salaryYear = salary * scale * (1 + raise), otherYear = other * scale * (1 + infl);
  const months: PlanMonth[] = weights.map((_, k) => {
    const revenue = teams.reduce((n, t) => n + t.monthly[k]!.revenue, 0), gp = teams.reduce((n, t) => n + t.monthly[k]!.gp, 0);
    const sal = Math.round(salaryYear / 12 + hireCost[k]!), oth = Math.round(otherYear / 12);
    return { month: k + 1, revenue, gp, salary: sal, other: oth, profit: gp - sal - oth };
  });
  const sum = (f: keyof Omit<PlanMonth, "month">) => months.reduce((n, m) => n + m[f], 0);
  const baseRev = teams.reduce((n, t) => n + t.baseRevenue, 0), baseGp = teams.reduce((n, t) => n + t.actualGp * scale, 0);
  basis.push("영업이익 = 팀 총이익 − 급여 − 기타 판관비. 영업외 손익과 법인세는 반영하지 않았습니다. 모두 추정값입니다.");
  return {
    year: Y + 1, baseYear: Y, closedMonths: closed, teams, months, perHead,
    total: { revenue: sum("revenue"), gp: sum("gp"), salary: sum("salary"), other: sum("other"), profit: sum("profit") },
    base: { revenue: baseRev, gp: baseGp, salary: salary * scale, other: other * scale, profit: baseGp - salary * scale - other * scale },
    basis, missing,
  };
}

// ── 확정과 실적 비교 ──
export interface ConfirmedBudget {
  year: number; at: string;
  teams: { code: string; name: string; monthly: { revenue: number; gp: number }[] }[];
  months: PlanMonth[];
}
export type BudgetStore = Record<string, ConfirmedBudget>;
export const BUDGET_KEY = "closing-budget";

export const confirmBudget = (p: BudgetPlan, today: string): ConfirmedBudget =>
  ({ year: p.year, at: today, teams: p.teams.map((t) => ({ code: t.code, name: t.name, monthly: t.monthly })), months: p.months });

export function readBudgetStore(v: unknown): BudgetStore {
  const out: BudgetStore = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const c = x as Partial<ConfirmedBudget> | null;
    if (c && typeof c.year === "number" && Array.isArray(c.months) && c.months.length === 12 && Array.isArray(c.teams)) out[k] = c as ConfirmedBudget;
  }
  return out;
}

export interface CompareRow { label: string; budget: number; actual: number; diff: number; ratio: number | null }
export interface BudgetCompare {
  year: number; at: string; uptoMonth: number;
  /** 회사 전체 누계(1~uptoMonth): 매출·팀 총이익·급여·그 밖의 판관비·영업이익. */
  company: CompareRow[];
  /** 달마다 매출·영업이익. */
  monthly: { month: number; revenue: CompareRow; profit: CompareRow }[];
  /** 팀별 누계 매출·팀 총이익. 확정 뒤 새로 생긴 부서는 예산 0. */
  teams: { code: string; name: string; revenue: CompareRow; gp: CompareRow }[];
}
const row = (label: string, budget: number, actual: number): CompareRow => ({ label, budget, actual, diff: actual - budget, ratio: budget ? actual / budget : null });

/** 확정한 예산을 그해 장부(끝난 달 basis 까지)와 견준다. 끝난 달이 없으면 null. */
export function compareBudget(c: ConfirmedBudget, lines: JournalLine[], basis: string): BudgetCompare | null {
  if (!basis.startsWith(String(c.year))) return null;
  const upto = Number(basis.slice(4, 6));
  if (!(upto >= 1)) return null;
  const act = Array.from({ length: 12 }, () => ({ revenue: 0, gp: 0, salary: 0, other: 0 }));
  const budgetTeams = new Set(c.teams.map((t) => t.code));
  for (const x of plRows(lines)) {
    if (!x.date.startsWith(String(c.year)) || x.date > basis) continue;
    const a = act[Number(x.date.slice(4, 6)) - 1]!;
    const l = x.line, sec = x.sec, v = x.v;
    if (sec === "매출") { a.revenue += v; a.gp += v; continue; }
    if (sec === "원가") a.gp -= v;
    else if (sec === "판관비") {
      if ((l.wehagoProject || l.projectCode) && budgetTeams.has(l.deptCode ?? "")) a.gp -= v;   // 예산 팀의 프로젝트 코드 붙은 판관비(급여 포함)는 팀 총이익 쪽(예산과 같은 기준)
      else if (inAny(l.account, SALARY)) a.salary += v;
      else a.other += v;
    }
  }
  const B = c.months.slice(0, upto), Ac = act.slice(0, upto);
  const sb = (f: keyof Omit<PlanMonth, "month">) => B.reduce((n, m) => n + m[f], 0);
  const sa = (f: "revenue" | "gp" | "salary" | "other") => Ac.reduce((n, m) => n + m[f], 0);
  const profitOf = (a: (typeof act)[number]) => a.gp - a.salary - a.other;
  const tp = teamProfit(lines, `${c.year}0101`, basis);
  const codes = new Map<string, string>(c.teams.map((t) => [t.code, t.name]));
  for (const d of tp.depts) if (d.revenue > 0 && !codes.has(d.code)) codes.set(d.code, d.name);
  return {
    year: c.year, at: c.at, uptoMonth: upto,
    company: [row("매출", sb("revenue"), sa("revenue")), row("팀 총이익", sb("gp"), sa("gp")), row("급여", sb("salary"), sa("salary")),
      row("기타 판관비", sb("other"), sa("other")), row("영업이익", sb("profit"), Ac.reduce((n, a) => n + profitOf(a), 0))],
    monthly: B.map((m, k) => ({ month: m.month, revenue: row("매출", m.revenue, Ac[k]!.revenue), profit: row("영업이익", m.profit, profitOf(Ac[k]!)) })),
    teams: [...codes].map(([code, name]) => {
      const b = c.teams.find((t) => t.code === code)?.monthly.slice(0, upto) ?? [], d = tp.depts.find((x) => x.code === code);
      return { code, name, revenue: row("매출", b.reduce((n, x) => n + x.revenue, 0), d?.revenue ?? 0), gp: row("팀 총이익", b.reduce((n, x) => n + x.gp, 0), d ? d.revenue - d.cost - d.sgaProject : 0) };
    }),
  };
}
