// 배당 권장액(어림). 배당 총액을 1백만 원씩 늘려 가며 주주마다 늘어나는 개인 세금과 건강보험료를 계산하고,
// "늘어난 세금·건강보험료 ÷ 배당 ≤ 배당에서 떼는 세금 비율(dividendLineRate: 원천 소득세율 × (1 + 개인지방소득세 비율))"인 가장 큰 금액을 권장한다(옛 ceo_report/dividend.py plan 과 같은 규칙).
// 건강보험료: 회사 급여를 받는 주주(직장가입자)의 보수 외 소득(금융·그 밖의 소득)이 기준을 넘는 몫에 붙는 소득월액보험료(장기요양 포함, 본인이 다 냄).
// 배당 총액별 세금표(옛 plan 의 table): 권장액, +1천만, +3천만, 2배(한도 안)에서 주주마다 세금·건강보험료.
// 간이 계산: 본인 기본공제(기준표 「기본공제」)만 빼고 다른 공제·감면은 넣지 않는다. 세무사 확인 필요 어림값.
import { lawYear, localOf, personLocalRate, tenWon, progressive, rule, RULE_KEYS, type RuleKey } from "./rules";
import { pctT, wonT } from "../calc/money";

export interface Shareholder {
  name: string;
  /** 지분율 0~1. */
  share: number;
  minor: boolean;
  /** 1년 근로소득(총급여). 모르면 null. */
  wage: number | null;
  /** 배당 말고 다른 금융소득(이자 등, 1년). 모르면 null. */
  otherFinancial: number | null;
  /** 그 밖의 종합소득금액(사업·임대 등, 1년). 모르면 null. */
  otherIncome: number | null;
}
/** 배당 지급일(YYYYMMDD): 적은 지급 예정일. 비었거나 결산하는 해보다 앞이면 다음 해 4월 30일. 배당에 쓸 현금과 주주 세금이 같은 날을 쓴다. */
export const dividendPay = (year: number, pay?: string): string => { const d = (pay ?? "").replace(/\D/g, ""); return d.length === 8 && Number(d.slice(0, 4)) >= year ? d : `${year + 1}0430`; };
/** 배당을 지급하는 해. 주주의 세금과 건강보험료는 이 해의 세법으로 센다(한도와 이익준비금은 결산하는 해). */
export const dividendPayYear = (year: number, pay?: string): number => Number(dividendPay(year, pay).slice(0, 4));
/** year = 지급하는 해. */
export interface DividendInput { year: number; shareholders: Shareholder[]; distributable: number; cashCap?: number }

/** 배당 금액을 고르는 단위(100만 원). 배당 계산·급여 비교·배당 조언이 모두 이것을 쓴다. */
export const DIV_STEP = 1_000_000;
const STEP = DIV_STEP;

/** 근로소득공제(한도 2천만 원). */
/** 근로소득공제 표(소득세법 제47조): [총급여 상한, 그 구간 공제율, 앞 구간까지 공제액]. 조문 대조는 tablelaw.ts. */
/** 해별 근로소득공제 표. 해마다 세법 기준표(rules.ts 근로소득공제)의 해와 같이 더한다(연도 넘어갈 때 점검 #27). */
const WAGE_DED_2026: { table: readonly [number, number, number][]; cap: number } = {
  table: [[5_000_000, 0.7, 0], [15_000_000, 0.4, 3_500_000], [45_000_000, 0.15, 7_500_000], [100_000_000, 0.05, 12_000_000], [Infinity, 0.02, 14_750_000]],
  cap: 20_000_000,
};
/** 2027년: 소득세법 제22151호(2026-12-22 공포)에 47조 개정 없음. */
export const WAGE_DED_YEARS: Record<number, typeof WAGE_DED_2026> = { 2026: WAGE_DED_2026, 2027: WAGE_DED_2026 };
/** 그해에 쓸 표: 고르는 해는 세법 기준표와 같은 lawYear(rules.ts). */
export function byYear<T>(t: Record<number, T>, year: number): T {
  return t[lawYear(Object.keys(t).map(Number), year)]!;
}
export function wageDeduction(gross: number, year: number): number {
  const { table, cap } = byYear(WAGE_DED_YEARS, year);
  const g = Math.max(0, gross);
  let lo = 0, d = 0;
  for (const [hi, rate, base] of table) { if (g <= hi) { d = base + (g - lo) * rate; break; } lo = hi; }
  return Math.round(Math.min(d, cap));
}

export interface Law { /** 세법 해 */ year: number; limit: number; withhold: number; grossUp: number; local: number; brackets: [number, number][]; /** 본인 기본공제 */ personal: number }

/** 소득세 + 지방소득세. otherBase = 금융소득 뺀 과세표준, interest = 다른 금융소득, div = 배당. */
/** 한 사람의 소득세 산출세액(공제·지방소득세 앞, 끝수 버리기 전). 끝수는 낼 세금(withLocal)에서 한 번만 버린다. */
export function personIncomeTax(law: Law, otherBase: number, interest: number, div: number): number {
  const F = interest + div;
  const basic = (b: number) => progressive(b, law.brackets);
  let t: number;
  if (F <= law.limit) t = basic(otherBase) + F * law.withhold;
  else {
    const excess = F - law.limit;
    const g = Math.min(div, excess) * law.grossUp; // 2천만은 이자부터 채우고, 넘는 배당에만 가산
    const general = law.limit * law.withhold + basic(otherBase + excess + g);
    const compare = F * law.withhold + basic(otherBase);
    const credit = general > compare ? Math.min(g, general - compare) : 0; // 배당세액공제
    t = Math.max(general, compare) - credit;
  }
  return t;
}
/** 낼 소득세(공제 뒤, 10원 아래 버림 — rules.ts tenWon) + 개인지방소득세(그 소득세 × 비율, localOf). */
export const withLocal = (law: Law, incomeTax: number) => { const it = tenWon(Math.max(0, incomeTax)); return it + localOf(it, law.local); };
/** 한 사람의 소득세 + 지방소득세. */
export const personTax = (law: Law, otherBase: number, interest: number, div: number) => withLocal(law, personIncomeTax(law, otherBase, interest, div));


/** 직장가입자 보수 외 소득 건강보험료: 기준, 요율(건강보험료율 × (1 + 장기요양 비율), 본인이 다 냄). */
export interface HealthLaw { limit: number; rate: number }
export const HEALTH_KEYS: RuleKey[] = ["건강보험료율", "장기요양보험료비율", "보수외소득기준"];
export const healthFor = (year: number): HealthLaw => ({
  limit: rule<number>("보수외소득기준", year).value,
  rate: rule<number>("건강보험료율", year).value * (1 + rule<number>("장기요양보험료비율", year).value),
});
/** 회사 급여를 받는 사람(직장가입자)의 보수 외 소득(다른 금융소득 + 그 밖의 소득 + 배당)이 기준을 넘는 몫 × 요율. 급여가 없으면 0(지역가입자·피부양자는 셈하지 않음). */
export function healthExtra(h: HealthLaw, p: { wage: number; interest: number; otherIncome: number }, div: number): number {
  return p.wage > 0 ? Math.max(0, p.interest + p.otherIncome + div - h.limit) * h.rate : 0;
}

export const LAW_KEYS: RuleKey[] = ["금융소득기준", "배당원천세율", "배당가산율", "개인지방소득세비율", "소득세율", "기본공제"];
/** 주주의 세금과 건강보험료를 셀 때 쓰는 기준 모두: 지급하는 해의 값을 쓴다. */
export const HOLDER_KEYS: RuleKey[] = [...LAW_KEYS, "근로소득공제", "근로소득세액공제", ...HEALTH_KEYS];
/** 결산 하나에 쓰는 세법 기준과 그 값의 해. 주주 세금 기준은 지급하는 해, 나머지는 결산하는 해. 개인지방소득세 비율은 원천세에도 써서 두 해 모두. 「세법 기준」 화면·확인할 수·조문 대조가 함께 쓴다. */
export const lawUses = (year: number, payYear = year): { key: RuleKey; year: number }[] => [
  ...RULE_KEYS.filter((k) => payYear === year || k === "개인지방소득세비율" || !HOLDER_KEYS.includes(k)).map((key) => ({ key, year })),
  ...(payYear === year ? [] : HOLDER_KEYS.map((key) => ({ key, year: payYear })))];
/** 배당에서 떼는 세금 비율(배당 원천 소득세율 × (1 + 개인지방소득세 비율)). 배당 권장의 「세율 선」과 그 글은 모두 이 값. */
export const dividendLineRate = (year: number) => rule<number>("배당원천세율", year).value * (1 + personLocalRate(year));
export const lawFor = (year: number): Law => ({
  year,
  limit: rule<number>("금융소득기준", year).value,
  withhold: rule<number>("배당원천세율", year).value,
  grossUp: rule<number>("배당가산율", year).value,
  local: personLocalRate(year),
  brackets: rule<[number, number][]>("소득세율", year).value,
  personal: rule<number>("기본공제", year).value,
});

/** 배당 총액을 지분대로 나누고 주주마다 늘어나는 세금·건강보험료를 셈한다. 모르는 소득은 0으로 본다. */
export function dividendSplit(year: number, shareholders: DividendInput["shareholders"]): (total: number) => DividendPerson[] {
  const law = lawFor(year), hl = healthFor(year);
  const people = shareholders.map((s) => {
    const wage = s.wage ?? 0, interest = s.otherFinancial ?? 0, otherIncome = s.otherIncome ?? 0;
    return { s, interest, otherBase: Math.max(0, wage - wageDeduction(wage, law.year) + otherIncome - law.personal), hp: { wage, interest, otherIncome } };
  });
  return (total) => people.map((p) => {
    const amount = Math.round(total * p.s.share);
    const tax = personTax(law, p.otherBase, p.interest, amount) - personTax(law, p.otherBase, p.interest, 0);
    const health = Math.round(healthExtra(hl, p.hp, amount) - healthExtra(hl, p.hp, 0));
    const extraTax = tax + health;
    return { name: p.s.name, amount, tax, health, extraTax, effRate: amount > 0 ? extraTax / amount : 0 };
  });
}

export function dividendPlan(input: DividendInput) {
  const { year } = input;
  const keys = LAW_KEYS;
  const law = lawFor(year);
  const hl = healthFor(year);
  const maxRate = dividendLineRate(year);

  const assumptions: string[] = [];
  for (const s of input.shareholders) {
    const unknown: string[] = [];
    if (s.wage === null) unknown.push("근로소득");
    if (s.otherFinancial === null) unknown.push("다른 금융소득");
    if (s.otherIncome === null) unknown.push("기타 소득");
    if (unknown.length) assumptions.push(`${s.name}: ${unknown.join("·")} 미확인 → 0으로 보고 계산했습니다. 반영하면 권장액이 바뀔 수 있습니다.`);
  }
  const shareSum = input.shareholders.reduce((n, s) => n + s.share, 0);
  if (Math.abs(shareSum - 1) > 1e-6) assumptions.push(`지분율 합이 ${pctT(shareSum)}입니다(100%가 아님). 주주 목록을 확인해 주세요.`);
  assumptions.push(`본인 기본공제 ${wonT(law.personal)}만 넣고 다른 공제·감면은 반영하지 않은 간이 계산입니다.`);
  assumptions.push(`건강보험료: 회사 급여를 받는 주주는 배당·이자·기타 소득 합이 1년 ${wonT(hl.limit)}을 넘는 금액에 ${pctT(hl.rate, 2)}(건강보험료율 + 장기요양, 본인이 다 냄)를 더 납부합니다. 회사 급여를 받지 않는 주주(지역가입자·피부양자)의 건강보험료는 반영하지 않았습니다.`);
  for (const k of [...keys, ...HEALTH_KEYS]) {
    const r = rule(k, year);
    if (r.status === "확인 필요") assumptions.push(`${k}: ${r.note}`);
  }
  assumptions.push("모든 숫자는 세무사 확인이 필요한 추정값입니다.");

  const at = dividendSplit(year, input.shareholders);
  /** 이 총액에서 걸리는 이유(없으면 null). */
  const blocked = (total: number): string | null => {
    const rows = at(total);
    for (let k = 0; k < rows.length; k++) {
      const p = input.shareholders[k]!, r = rows[k]!;
      if (p.minor && (p.otherFinancial ?? 0) + r.amount > law.limit) {
        return `${p.name}(미성년자)의 금융소득이 1년 ${wonT(law.limit)}을 넘게 되어 더 늘리지 않았습니다.`;
      }
      if (r.extraTax > r.amount * maxRate + 1) {
        if (r.tax <= r.amount * maxRate + 1) return `더 늘리면 ${p.name}의 배당·이자·기타 소득이 1년 ${wonT(hl.limit)}을 넘어 건강보험료가 더 붙고, 늘어나는 세금·건강보험료가 배당의 ${pctT(maxRate)}보다 커집니다.`;
        return `더 늘리면 ${p.name}의 금융소득이 ${wonT(law.limit)}을 넘어 종합과세되고${r.health > 0 ? "(건강보험료도 더 붙음)" : ""}, 늘어나는 세금이 배당의 ${pctT(maxRate)}보다 커집니다.`;
      }
    }
    return null;
  };

  const cap = Math.min(input.distributable, input.cashCap ?? Number.POSITIVE_INFINITY);
  let best = 0, stop: string | null = null;
  for (let t = STEP; t <= cap; t += STEP) {
    const b = blocked(t);
    if (b) { stop = b; break; }
    best = t;
  }
  const why: string[] = [];
  if (input.distributable <= 0) why.push("배당할 수 있는 한도(배당가능이익)가 없어 배당을 권하지 않습니다.");
  else {
    why.push(`권장 배당 ${wonT(best)}: 주주마다 늘어나는 세금·건강보험료가 배당의 ${pctT(maxRate)}(떼는 세금과 같음) 이하인 가장 큰 금액(1,000,000원 단위)입니다.`);
    if (stop) why.push(stop);
    else if (input.cashCap !== undefined && input.cashCap < input.distributable) why.push(`회사 현금 한도 ${wonT(input.cashCap)}을 넘지 않게 했습니다.`);
    else why.push(`배당할 수 있는 한도 ${wonT(input.distributable)}을 넘지 않게 했습니다.`);
  }
  // 배당 총액별 세금표(옛 plan 의 table 과 같은 금액): 권장액, +1천만, +3천만, 2배. 권장액이 0이면 1천만·3천만·5천만. 한도 안의 것만.
  const lv = best > 0 ? [best, best + 10 * STEP, best + 30 * STEP, best * 2] : [10 * STEP, 30 * STEP, 50 * STEP];
  const levels = [...new Set(lv)].filter((x) => x > 0 && x <= cap).sort((a, b) => a - b);
  const table: DividendLevel[] = levels.map((total) => {
    const rows = at(total);
    const tax = rows.reduce((n, r) => n + r.tax, 0), health = rows.reduce((n, r) => n + r.health, 0);
    return { total, tax, health, cost: tax + health, net: total - tax - health, rate: total > 0 ? (tax + health) / total : 0, best: total === best, rows };
  });
  return { recommended: best, perPerson: at(best), why, assumptions, table, lineRate: maxRate };
}

/** 한 주주: 배당, 늘어나는 소득세·지방소득세(tax), 건강보험료(health), 둘의 합(extraTax)과 배당 대비 비율. */
export interface DividendPerson { name: string; amount: number; tax: number; health: number; extraTax: number; effRate: number }
/** 배당 총액 한 줄: 세금·건강보험료 합, 주주 손에 남는 돈, 비율, 권장액인가, 주주별. */
export interface DividendLevel { total: number; tax: number; health: number; cost: number; net: number; rate: number; best: boolean; rows: DividendPerson[] }
