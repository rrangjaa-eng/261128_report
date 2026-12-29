// 내년 예산(순서 6): 팀(부서 코드)별 성장률·늘릴 인원으로 12달 예산을 만들고, 확정한 예산을 그해 장부 실적과 견준다.
//   · 올해 1년치 = 올해 연말 전망(결산 모델 outlook 과 같은 값: 넣은 그해 장부 전부 + 확보한 남은 몫 예상). 12달로 늘리지 않는다(사용자 카드 2026-12-18).
//     팀 = 넣은 그해 장부(부서 코드, teamProfit) + 그 팀 프로젝트의 남은 매출·원가(calc/outlook teamYearEnd). 팀은 코드로만 잇는다.
//   · 팀 총이익 = 매출 − 원가 − 프로젝트 코드가 붙은 판관비(대표 월간 팀 표와 같은 기준). 총이익률은 팀 목표 수익률(있으면) 또는 올해 연말 전망 총이익률.
//   · 그 밖의 판관비 = 급여(801~806·808) × (1 + 급여 인상률) + 나머지(프로젝트 코드 붙은 것 뺌) × (1 + 물가). 늘릴 인원은 입사 달부터 1명당 급여를 더한다.
//   · 모두 어림값. 숫자마다 계산식·쓴 자료·기간을 basis 에 적는다.
import { howRows, type How } from "../calc/how";
import { inAny, SALARY } from "../calc/accounts";
import { plRows, profitRatio } from "../calc/profit";
import { teamRemain, teamYearEnd } from "../calc/outlook";
import type { JournalLine } from "../calc/journal";
import { isTeam, sgaKind, teamGp, teamProfit, teamSplit } from "../calc/teamprofit";
import { goalRateOf } from "../calc/targets";
import { cnt, pctT, wonT } from "../calc/money";
import { staffPayOf } from "./headcount";


export interface TeamPlan {
  code: string; name: string;
  /** 올해 지금까지 장부 매출·팀 총이익. */
  actualRevenue: number; actualGp: number;
  /** 올해 연말 전망 매출·팀 총이익(확정 + 확보). */
  baseRevenue: number; baseGp: number;
  growth: number; growthSet: boolean;
  rate: number; rateFrom: "팀 목표 수익률" | "올해 실적" | "모름";
  revenue: number; gp: number;
  hires: number; hireMonth: number;
  monthly: { revenue: number; gp: number }[];
}
/** 팀 표에서 팀이 아닌 몫을 모은 줄의 이름(예산·비교·서류가 함께 쓴다). */
export const NO_TEAM = "팀을 모르거나 매출 없는 부서";
/** 팀이 아닌 몫(부서가 여럿이거나 없는 프로젝트의 남은 몫, 부서 없는 장부 줄). 팀에는 안 넣고 회사 금액에는 넣어,
 *  올해 예상이 회사 연말 전망(법인세 예상)과 같게 한다. 남은 매출이 있는 프로젝트만 회사 성장률과 총이익률(팀 전체 → 그 프로젝트들 → 모름)로 추정하고,
 *  부서 없는 장부 금액과 매출 없는 프로젝트의 원가는 올해 금액 그대로 둔다(비율에 묻혀 사라지지 않게). */
export interface NoTeamPlan { projects: number; actualRevenue: number; baseRevenue: number; baseGp: number; rate: number; rateFrom: "팀 전체" | "올해 실적" | "모름"; revenue: number; gp: number; monthly: { revenue: number; gp: number }[] }
export interface PlanMonth { month: number; revenue: number; gp: number; salary: number; other: number; profit: number }
export interface BudgetPlan {
  /** 예산 해(올해 + 1). */
  year: number; baseYear: number;
  /** 올해 실적을 센 마지막 달(to 의 달) — 화면의 「1~N월」. */
  bookedMonths: number;
  teams: TeamPlan[]; noTeam: NoTeamPlan | null; months: PlanMonth[];
  total: { revenue: number; gp: number; salary: number; other: number; profit: number };
  /** 올해 연말 전망(견주기용). */
  base: { revenue: number; gp: number; salary: number; other: number; profit: number };
  perHead: number | null;
  basis: How; missing: string[];
  /** 안 적어 0%로 계산한 기준(확정하기 전에 묻는다). */
  unset: string[];
}

export interface BudgetInput {
  /** 올해 분개장(결산 대체 전표를 뺀 것). */
  lines: JournalLine[]; baseYear: number;
  /** 끝난 달 말일(YYYYMMDD) — 달별 비중·1명당 급여는 이날까지로. */
  basis: string;
  /** 올해 실적을 센 마지막 날(결산 연말 어림의 확정과 같은 날, 넣은 전표 전부). 비우면 basis. */
  to?: string;
  answers: Record<string, unknown>;
  /** 팀 목표(teamTargets[예산 해]): "<팀 id>:rate" = 목표 수익률(%). 팀 id 는 본인 확인표와 같은 d<부서 코드>. */
  targets?: Record<string, unknown> | null;
  /** 결산 연말 어림의 남은 달 예상(closing/remaining.ts, 올해 전망과 같은 값). 없으면 장부 그대로. */
  remain?: { projects: readonly { code: string; revenue: number; cost: number }[]; sgaByAccount: readonly { code: string; amount: number }[] } | null;
  /** 프로젝트 코드 → 부서 코드(장부 프로젝트 결과 teamCode). */
  teamOf?: (code: string) => string | null;
}

/** 본인 확인표 팀 목표의 팀 id(calc/targets.ts). */
export { teamIdOf as teamId } from "../calc/targets";
const numAns = (a: Record<string, unknown>, k: string) => (typeof a[k] === "number" && Number.isFinite(a[k] as number) ? (a[k] as number) : null);

/** 한 해 금액을 비중대로 달마다 원 단위로. 앞에서부터 쌓은 금액을 반올림해 빼므로 열두 달의 합이 한 해 금액과 꼭 같다(문제 분석 6-7). */
function byMonths(total: number, weights: readonly number[]): number[] {
  const whole = Math.round(total);
  let cum = 0, put = 0;
  return weights.map((w, k) => { cum += w; const upto = k === weights.length - 1 ? whole : Math.round(whole * cum), v = upto - put; put = upto; return v; });
}

export function budgetPlan(i: BudgetInput): BudgetPlan {
  const Y = i.baseYear, from = `${Y}0101`, to = i.to && i.to > i.basis ? i.to : i.basis;
  const closed = Math.max(1, Math.min(12, Number(i.basis.slice(4, 6))));
  const missing: string[] = [];
  const A = i.answers;
  const raise = (numAns(A, "bg_raise") ?? 0) / 100, infl = (numAns(A, "bg_inflation") ?? 0) / 100, growthAll = numAns(A, "bg_growth");
  const rm = i.remain ?? { projects: [], sgaByAccount: [] };

  // 달별 매출 비중(회사 전체): 실적 없는 달은 실적 달 평균만큼.
  const byMonth = Array(12).fill(0) as number[];
  let salary = 0, other = 0;
  // 팀(매출 있는 부서)의 총이익에 들어가는 프로젝트 코드 붙은 판관비만 급여·기타에서 뺀다. 매출 없는 부서·부서 없는 것은 급여·기타에 남긴다.
  const tp = teamProfit(i.lines, from, to);
  const teamCodes = new Set(tp.depts.filter(isTeam).map((d) => d.code));
  for (const x of plRows(i.lines)) {
    if (x.date < from || x.date > to) continue;
    const l = x.line, v = x.v;
    if (x.sec === "매출") { byMonth[Number(x.date.slice(4, 6)) - 1]! += v; continue; }
    if (x.sec !== "판관비") continue;
    // 프로젝트 코드가 붙은 판관비(급여 포함)는 팀 총이익에서 이미 뺐다(teamProfit sgaProject) → 급여·기타에 다시 넣지 않는다(코덱스 검토 M08).
    const k = sgaKind(l, teamCodes.has(l.deptCode ?? ""));
    if (k === "labor") salary += v; else if (k === "expense") other += v;   // project = 팀 총이익 쪽
  }
  // 남은 판관비(결산 연말 어림, 감가상각비 뺌)는 결산이 이미 나눈 계정 그대로(경영 살핌 계정별 연말 예상과 같은 값). 여기서 비율로 다시 나누지 않는다.
  let remSalary = 0, remOther = 0;
  for (const a of rm.sgaByAccount) if (inAny(a.code, SALARY)) remSalary += a.amount; else remOther += a.amount;
  const known = byMonth.slice(0, closed).filter((v) => v > 0);
  const avg = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0;
  let weights: number[];
  if (!known.length) { weights = Array(12).fill(1 / 12); missing.push("올해 월별 매출이 없어 12개월에 똑같이 나눴습니다."); }
  else {
    const raw = byMonth.map((v, k) => (k < closed && v > 0 ? v : avg));
    const sum = raw.reduce((a, b) => a + b, 0);
    weights = raw.map((v) => v / sum);
  }

  // 팀(부서 코드)별
  // 1명당 급여 = 마감 달 직원 인건비(STAFF_WAGE 802~805) ÷ 그 달 직원 수 — 직원 수 세기 한 곳(headcount.ts).
  const lastYm = `${Y}${String(closed).padStart(2, "0")}`, sp = staffPayOf(i.lines, `${lastYm}01`, i.basis);
  const lastHeads = sp.count(lastYm), lastWage = sp.wage(lastYm);
  const perHead = sp.perHead(lastYm);
  const teams: TeamPlan[] = [];
  let noGrowth = 0, noRate = 0, hireCost = Array(12).fill(0) as number[], hiresAsked = 0;
  for (const d of tp.depts) {
    if (!isTeam(d)) continue;
    const gpNow = teamGp(d);
    const end = teamYearEnd({ revenue: d.revenue, gp: gpNow }, teamRemain(rm.projects, (c) => i.teamOf?.(c) === d.code));
    const own = numAns(A, `bg_g_${d.code}`);
    const g = own ?? growthAll;
    if (g === null) noGrowth++;
    const target = d.code ? goalRateOf(i.targets, d.code) : null;
    // 원가가 아직 없는 팀은 총이익률을 모름(calc/profit 이익률 판정 하나: 100%로 읽히지 않게) → 0%로 세고 「모름」으로 알린다.
    const actualRate = profitRatio(end.revenue, end.gp);
    const rateFrom: TeamPlan["rateFrom"] = target !== null ? "팀 목표 수익률" : actualRate !== null ? "올해 실적" : "모름";
    if (rateFrom === "모름") noRate++;
    const rate = target !== null ? target / 100 : actualRate ?? 0;
    const baseRevenue = end.revenue, revenue = Math.round(baseRevenue * (1 + (g ?? 0) / 100));
    const hires = Math.max(0, Math.floor(numAns(A, `bg_h_${d.code}`) ?? 0));
    const hm = numAns(A, `bg_hm_${d.code}`);
    const hireMonth = hm !== null && hm >= 1 && hm <= 12 ? Math.floor(hm) : 1;
    if (hires > 0) { hiresAsked += hires; if (perHead !== null) for (let k = hireMonth - 1; k < 12; k++) hireCost[k]! += hires * perHead * (1 + raise); }
    const gpBy = byMonths(revenue * rate, weights), monthly = byMonths(revenue, weights).map((r, k) => ({ revenue: r, gp: gpBy[k]! }));
    teams.push({ code: d.code, name: d.name, actualRevenue: d.revenue, actualGp: gpNow, baseRevenue, baseGp: end.gp, growth: g ?? 0, growthSet: g !== null, rate,
      rateFrom, revenue, gp: monthly.reduce((n, x) => n + x.gp, 0), hires, hireMonth, monthly });
  }
  if (!teams.length) missing.push("올해 매출이 있는 부서가 없습니다.");
  const left = rm.projects.filter((p) => (p.revenue || p.cost) && !teams.some((t) => t.code === i.teamOf?.(p.code)));
  const loose = tp.depts.filter((d) => !isTeam(d)), leftSum = teamRemain(left, () => true);
  // 팀이 아닌 부서의 프로젝트 코드 붙은 판관비는 위에서 급여·기타로 셌다(teamSplit·sgaKind 한 규칙).
  const booked = { revenue: loose.reduce((n, d) => n + d.revenue, 0), gp: loose.reduce((n, d) => n + teamSplit(d, false).gp, 0) };
  const noEnd = teamYearEnd(booked, leftSum);
  const teamBase = { revenue: teams.reduce((n, t) => n + t.baseRevenue, 0), gp: teams.reduce((n, t) => n + t.baseGp, 0) };
  let noTeam: NoTeamPlan | null = null;
  if (Math.abs(noEnd.revenue) >= 1 || Math.abs(noEnd.gp) >= 1) {
    const sold = teamYearEnd({ revenue: 0, gp: 0 }, teamRemain(left.filter((p) => p.revenue > 0), () => true));   // 남은 매출이 있는 프로젝트. 나머지는 올해 금액 그대로
    const all = profitRatio(teamBase.revenue, teamBase.gp), own = profitRatio(sold.revenue, sold.gp), rate = all ?? own ?? 0;
    const grown = sold.revenue * (1 + (growthAll ?? 0) / 100), revenue = Math.round(noEnd.revenue - sold.revenue + grown), year = noEnd.gp - sold.gp + grown * rate;
    const gpBy = byMonths(year, weights), monthly = byMonths(revenue, weights).map((r, k) => ({ revenue: r, gp: gpBy[k]! }));
    noTeam = { projects: left.length, actualRevenue: booked.revenue, baseRevenue: noEnd.revenue, baseGp: noEnd.gp, rate, rateFrom: all !== null ? "팀 전체" : own !== null ? "올해 실적" : "모름", revenue, gp: monthly.reduce((n, x) => n + x.gp, 0), monthly };
    if (left.length) missing.push(`팀을 모르는 프로젝트 ${cnt(left.length)}곳(장부 부서가 없거나 올해 매출 없는 부서)의 남은 매출과 원가는 「${NO_TEAM}」 줄로 따로 넣었습니다.`);
    if (Math.abs(booked.revenue) >= 1 || Math.abs(booked.gp) >= 1) missing.push(`부서가 없는 장부 원가와 매출 없는 부서의 원가(매출 ${wonT(booked.revenue)}, 총이익 ${wonT(booked.gp)})는 「${NO_TEAM}」 줄에 올해 금액 그대로 넣었습니다.`);
    if (sold.revenue && noTeam.rateFrom === "모름") missing.push(`「${NO_TEAM}」 줄은 올해 총이익률을 알 수 없는 상태(원가가 아직 없음)라 프로젝트 매출의 총이익을 0원으로 셌습니다.`);
  }
  const parts = noTeam ? [...teams, noTeam] : teams;
  if (noRate) missing.push(`올해 총이익률을 알 수 없는 팀 ${cnt(noRate)}곳(장부 원가가 아직 없음)은 총이익 예산을 0원으로 셌습니다. 팀 목표 수익률을 넣으면 그 값을 씁니다.`);
  if (noGrowth) missing.push(`성장률을 반영하지 않은 팀 ${cnt(noGrowth)}곳은 0%(올해와 같음)로 셌습니다.`);
  if (hiresAsked) {
    if (perHead === null) missing.push(`늘릴 인원 ${cnt(hiresAsked)}명의 급여를 넣지 못했습니다 — ${Y}년 ${closed}월 급여 전표에 사원 코드가 없어 1명당 급여를 알 수 없습니다.`);
  }
  if (numAns(A, "bg_raise") === null || numAns(A, "bg_inflation") === null) missing.push("급여 인상률·물가 상승률을 반영하지 않은 항목은 0%로 셌습니다.");

  const unset = [noGrowth > 0 && "팀 매출 성장률", numAns(A, "bg_raise") === null && "급여 인상률", numAns(A, "bg_inflation") === null && "물가 상승률"].filter((x): x is string => !!x);

  const salaryEnd = salary + remSalary, otherEnd = other + remOther;
  const salaryYear = salaryEnd * (1 + raise), otherYear = otherEnd * (1 + infl);
  const even = Array<number>(12).fill(1 / 12), salBy = byMonths(salaryYear, even), othBy = byMonths(otherYear, even);
  const months: PlanMonth[] = weights.map((_, k) => {
    const revenue = parts.reduce((n, t) => n + t.monthly[k]!.revenue, 0), gp = parts.reduce((n, t) => n + t.monthly[k]!.gp, 0);
    const sal = salBy[k]! + Math.round(hireCost[k]!), oth = othBy[k]!;
    return { month: k + 1, revenue, gp, salary: sal, other: oth, profit: gp - sal - oth };
  });
  const sum = (f: keyof Omit<PlanMonth, "month">) => months.reduce((n, m) => n + m[f], 0);
  const baseRev = teamBase.revenue + (noTeam?.baseRevenue ?? 0), baseGp = teamBase.gp + (noTeam?.baseGp ?? 0);
  // 계산에 사용한 기준: 줄마다 이름·금액·근거(calc/how).
  const basis = howRows(
    ["올해 1년치", "올해 연말 전망", `${Y}년 1~${Number(to.slice(4, 6))}월에 장부에 넣은 전표 전부 + 남은 몫 예상. 12달로 늘리지 않습니다.`],
    ["남은 몫 예상", "인트라넷에 등록된 프로젝트의 남은 매출·원가와 남은 판관비"],
    !!known.length && ["월별 매출", "올해 월별 매출 비중으로 나눔", closed < 12 ? `남은 ${cnt(12 - closed)}달은 실적 달 평균만큼` : ""],
    ["팀 매출 예산", "올해 연말 전망 매출 × (1 + 팀 성장률)", "팀 성장률이 비면 회사 성장률"],
    ["팀 총이익", "매출 × 총이익률", "본인 확인표에 반영한 팀 목표 수익률, 없으면 올해 연말 전망 총이익률"],
    !!noTeam && [NO_TEAM, `프로젝트의 남은 매출은 회사 성장률과 ${noTeam.rateFrom === "올해 실적" ? "그 프로젝트들의" : "팀 전체의"} 올해 총이익률로, 부서 없는 장부 금액은 올해 그대로`, `올해 매출 ${wonT(noTeam.baseRevenue)}, 총이익 ${wonT(noTeam.baseGp)}`],
    ["올해 연말 전망 총이익률", "(매출 − 원가 − 프로젝트 코드가 붙은 판관비) ÷ 매출"],
    ["올해 급여·상여·퇴직급여", salary, "계정 801~806·808. 프로젝트 코드가 붙은 것은 팀 총이익에서 뺐으므로 제외"],
    ["+ 급여의 남은 달 몫", remSalary],
    raise !== 0 && ["+ 급여 인상 몫", salaryEnd * raise, `위 두 금액의 ${pctT(raise)}`],
    hiresAsked > 0 && perHead !== null && ["+ 늘릴 인원", hireCost.reduce((n, x) => n + x, 0), `${cnt(hiresAsked)}명, 입사 달부터 1명당 한 달 ${wonT(perHead * (1 + raise))}`],
    ["= 급여 예산", sum("salary"), `12개월에 똑같이 나누고 달마다 원 단위로 맞춤${hiresAsked > 0 && perHead !== null ? ". 늘릴 인원은 입사 달부터" : ""}`],
    hiresAsked > 0 && perHead !== null && ["1명당 한 달 급여", perHead * (1 + raise), `${Y}년 ${closed}월 직원 급여 ${wonT(lastWage)} ÷ ${cnt(lastHeads)}명 × (1 + 급여 인상률)`],
    ["올해 기타 판관비", other, "팀 총이익에 넣지 않은 나머지. 매출 없는 부서의 프로젝트 코드 붙은 것 포함"],
    ["+ 기타 판관비의 남은 달 몫", remOther, "감가상각비는 장부에 반영된 금액"],
    infl !== 0 && ["+ 물가 상승 몫", otherEnd * infl, `위 두 금액의 ${pctT(infl)}`],
    ["= 기타 판관비 예산", sum("other"), "12개월에 똑같이 나누고 달마다 원 단위로 맞춤"],
    ["영업이익", "팀 총이익 − 급여 − 기타 판관비", "영업외 손익과 법인세는 반영하지 않았습니다. 모두 추정값입니다."]);
  return {
    year: Y + 1, baseYear: Y, bookedMonths: Number(to.slice(4, 6)), teams, noTeam, months, perHead,
    total: { revenue: sum("revenue"), gp: sum("gp"), salary: sum("salary"), other: sum("other"), profit: sum("profit") },
    base: { revenue: baseRev, gp: baseGp, salary: salaryEnd, other: otherEnd, profit: baseGp - salaryEnd - otherEnd },
    basis, missing, unset,
  };
}

// ── 확정과 실적 비교 ──
export interface ConfirmedBudget {
  year: number; at: string;
  teams: { code: string; name: string; monthly: { revenue: number; gp: number }[] }[];
  months: PlanMonth[];
}
export type BudgetStore = Record<string, ConfirmedBudget>;
/** 비운 성장률·인상률. 직접 정한 0%와 갈라 보인다. */
export const NO_SET = "안 적음(0%로 계산)";
export const BUDGET_KEY = "closing-budget";

/** 확정하기 전에 물을 글: 안 적어 0%로 계산한 것. 모두 적었으면 빈 글. */
export const confirmAsk = (p: BudgetPlan): string => (p.unset.length ? `안 적은 값이 있어 0%로 계산했습니다: ${p.unset.join(", ")}.\n이대로 ${p.year}년 예산으로 확정할까요?` : "");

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
  /** 팀별 누계 매출·팀 총이익. 확정 뒤 새로 생긴 부서는 예산 0. 회사 합계에서 팀 합을 뺀 몫이 있으면 맨 끝에 NO_TEAM 줄(예산·실적 모두) → 줄을 더하면 회사 합계. */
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
      const k = sgaKind(l, budgetTeams.has(l.deptCode ?? ""));   // 예산 팀의 프로젝트 코드 붙은 판관비(급여 포함)는 팀 총이익 쪽(예산과 같은 기준)
      if (k === "project") a.gp -= v; else if (k === "labor") a.salary += v; else a.other += v;
    }
  }
  const B = c.months.slice(0, upto), Ac = act.slice(0, upto);
  const sb = (f: keyof Omit<PlanMonth, "month">) => B.reduce((n, m) => n + m[f], 0);
  const sa = (f: "revenue" | "gp" | "salary" | "other") => Ac.reduce((n, m) => n + m[f], 0);
  const profitOf = (a: (typeof act)[number]) => a.gp - a.salary - a.other;
  const tp = teamProfit(lines, `${c.year}0101`, basis);
  const codes = new Map<string, string>(c.teams.map((t) => [t.code, t.name]));
  for (const d of tp.depts) if (isTeam(d) && !codes.has(d.code)) codes.set(d.code, d.name);
  const teams = [...codes].map(([code, name]) => {
    const b = c.teams.find((t) => t.code === code)?.monthly.slice(0, upto) ?? [], d = tp.depts.find((x) => x.code === code);
    // 프로젝트 코드 붙은 판관비는 위 회사 실적과 같이 예산에 있는 팀만 총이익에서 뺀다(teamSplit).
    return { code, name, revenue: row("매출", b.reduce((n, x) => n + x.revenue, 0), d?.revenue ?? 0), gp: row("팀 총이익", b.reduce((n, x) => n + x.gp, 0), d ? teamSplit(d, budgetTeams.has(code)).gp : 0) };
  });
  const rest = (k: "revenue" | "gp", label: string) => row(label, sb(k) - teams.reduce((n, t) => n + t[k].budget, 0), sa(k) - teams.reduce((n, t) => n + t[k].actual, 0));
  const none = { code: "none", name: NO_TEAM, revenue: rest("revenue", "매출"), gp: rest("gp", "팀 총이익") };
  if ([none.revenue, none.gp].some((r) => Math.abs(r.budget) >= 1 || Math.abs(r.actual) >= 1)) teams.push(none);
  return {
    year: c.year, at: c.at, uptoMonth: upto, teams,
    company: [row("매출", sb("revenue"), sa("revenue")), row("팀 총이익", sb("gp"), sa("gp")), row("급여", sb("salary"), sa("salary")),
      row("기타 판관비", sb("other"), sa("other")), row("영업이익", sb("profit"), Ac.reduce((n, a) => n + profitOf(a), 0))],
    monthly: B.map((m, k) => ({ month: m.month, revenue: row("매출", m.revenue, Ac[k]!.revenue), profit: row("영업이익", m.profit, profitOf(Ac[k]!)) })),
  };
}
