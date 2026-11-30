// 내년 예산 초안(어림). 올해 실적을 1년으로 늘린 뒤 성장률·인상률·물가를 곱해 12달로 나눈다.
// 숫자마다 어디서 왔는지(basis)를 적고, 자료가 없어 기본값을 쓴 것은 missing 에 적는다. 세무사 확인 필요 어림값.
import type { Statements } from "./statements";

export interface MonthActual { month: number; revenue: number; cogs: number; sga: number }
export interface BudgetInput {
  st: Statements;
  monthly: MonthActual[];
  growth: number;
  costRate?: number;
  raise: number;
  inflation: number;
  newHires?: { count: number; fromMonth: number; monthlyCost: number };
}
export interface BudgetMonth { month: number; revenue: number; cogs: number; sga: number; profit: number }

const SALARY = /급여|상여|퇴직|임금|수당/;
// 이름이 비어 있을 때만 쓰는 급여 계정 코드(801 임원급여 ~ 806 퇴직급여).
const SALARY_CODES = ["801", "802", "803", "804", "805", "806"];
const pct = (r: number) => `${Math.round(r * 1000) / 10}%`;

export function budgetDraft(i: BudgetInput) {
  const { st } = i;
  const basis: string[] = [], missing: string[] = [];
  const months = st.months > 0 ? st.months : 12;
  const scale = 12 / months;

  // 매출
  const nextRevenue = st.revenue * scale * (1 + i.growth);
  basis.push(`내년 매출 = 올해 ${months}달 매출 ${st.revenue.toLocaleString()}원을 1년으로 늘린 값 × (1 + 성장률 ${pct(i.growth)})`);
  const known = new Map(i.monthly.filter((m) => m.month >= 1 && m.month <= 12).map((m) => [m.month, Math.max(0, m.revenue)]));
  const knownSum = [...known.values()].reduce((a, b) => a + b, 0);
  let weights: number[];
  if (known.size === 0 || knownSum <= 0) {
    weights = Array(12).fill(1 / 12);
    missing.push("올해 달별 매출이 없어 12달에 똑같이 나눴습니다.");
  } else {
    const avg = knownSum / known.size;
    const raw = Array.from({ length: 12 }, (_, k) => known.get(k + 1) ?? avg);
    const sum = raw.reduce((a, b) => a + b, 0);
    weights = raw.map((v) => v / sum);
    basis.push(`달별 매출은 올해 달별 매출 비중으로 나눔${known.size < 12 ? `(실적 없는 ${12 - known.size}달은 실적 달 평균만큼)` : ""}`);
  }

  // 원가율
  let costRate = i.costRate;
  if (costRate !== undefined) basis.push(`매출원가 = 매출 × 목표 원가율 ${pct(costRate)}`);
  else if (st.revenue > 0) {
    costRate = st.cogs / st.revenue;
    basis.push(`매출원가 = 매출 × 올해 실적 원가율 ${pct(costRate)}(원가 ${st.cogs.toLocaleString()} ÷ 매출 ${st.revenue.toLocaleString()})`);
  } else {
    costRate = 0;
    missing.push("올해 매출이 없어 원가율을 알 수 없습니다 — 0으로 두었으니 목표 원가율을 넣어 주세요.");
  }

  // 판관비
  let salary = 0, other = 0;
  for (const [code, x] of st.pl) {
    if (x.group !== "판관비") continue;
    const isSalary = x.name ? SALARY.test(x.name) : SALARY_CODES.some((p) => code.startsWith(p));
    if (isSalary) salary += x.amount; else other += x.amount;
  }
  const sgaYear = salary * scale * (1 + i.raise) + other * scale * (1 + i.inflation);
  basis.push(`판관비 = 올해 실적을 1년으로 늘려 급여·상여·퇴직금 등은 × (1 + 급여 인상률 ${pct(i.raise)}), 나머지는 × (1 + 물가 ${pct(i.inflation)}), 12달에 똑같이 나눔`);
  const h = i.newHires;
  if (h && h.count > 0) basis.push(`새 인원 ${h.count}명 × 한 달 ${h.monthlyCost.toLocaleString()}원을 ${h.fromMonth}월부터 더함`);
  if (st.pl.size === 0) missing.push("올해 손익 자료가 없습니다.");

  const out: BudgetMonth[] = weights.map((w, k) => {
    const month = k + 1;
    const revenue = Math.round(nextRevenue * w);
    const cogs = Math.round(revenue * costRate!);
    const hire = h && h.count > 0 && month >= h.fromMonth ? h.count * h.monthlyCost : 0;
    const sga = Math.round(sgaYear / 12 + hire);
    return { month, revenue, cogs, sga, profit: revenue - cogs - sga };
  });
  const sum = (f: keyof BudgetMonth) => out.reduce((n, m) => n + m[f], 0);
  const total = { revenue: sum("revenue"), cogs: sum("cogs"), sga: sum("sga"), profit: sum("profit") };
  basis.push("모든 숫자는 세무사 확인이 필요한 어림값입니다.");
  return { months: out, total, basis, missing };
}
