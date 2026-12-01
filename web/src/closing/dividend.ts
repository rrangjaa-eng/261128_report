// 배당 권장액(어림). 배당 총액을 1백만 원씩 늘려 가며 주주마다 늘어나는 개인 세금을 계산하고,
// "늘어난 세금 ÷ 배당 ≤ 15.4%(원천 14% + 지방 1.4%)"인 가장 큰 금액을 권장한다.
// 간이 계산: 본인 기본공제 1,500,000원만 빼고 다른 공제·감면·건강보험료는 넣지 않는다. 세무사 확인 필요 어림값.
import { progressive, rule, type RuleKey } from "./rules";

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
export interface DividendInput { year: number; shareholders: Shareholder[]; distributable: number; cashCap?: number }

const STEP = 1_000_000;
export const PERSONAL = 1_500_000; // 본인 기본공제

/** 근로소득공제(한도 2천만 원). */
export function wageDeduction(gross: number): number {
  const g = Math.max(0, gross);
  let d: number;
  if (g <= 5_000_000) d = g * 0.7;
  else if (g <= 15_000_000) d = 3_500_000 + (g - 5_000_000) * 0.4;
  else if (g <= 45_000_000) d = 7_500_000 + (g - 15_000_000) * 0.15;
  else if (g <= 100_000_000) d = 12_000_000 + (g - 45_000_000) * 0.05;
  else d = 14_750_000 + (g - 100_000_000) * 0.02;
  return Math.round(Math.min(d, 20_000_000));
}

export interface Law { limit: number; withhold: number; grossUp: number; local: number; brackets: [number, number][] }

/** 소득세 + 지방소득세. otherBase = 금융소득 뺀 과세표준, interest = 다른 금융소득, div = 배당. */
export function personTax(law: Law, otherBase: number, interest: number, div: number): number {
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
  return Math.round(t * (1 + law.local));
}

const won = (v: number) => `${Math.round(v).toLocaleString()}원`;

export const LAW_KEYS: RuleKey[] = ["금융소득기준", "배당원천세율", "배당가산율", "지방소득세비율", "소득세율"];
export const lawFor = (year: number): Law => ({
  limit: rule<number>("금융소득기준", year).value,
  withhold: rule<number>("배당원천세율", year).value,
  grossUp: rule<number>("배당가산율", year).value,
  local: rule<number>("지방소득세비율", year).value,
  brackets: rule<[number, number][]>("소득세율", year).value,
});

export function dividendPlan(input: DividendInput) {
  const { year } = input;
  const keys = LAW_KEYS;
  const law = lawFor(year);
  const maxRate = law.withhold * (1 + law.local);

  const assumptions: string[] = [];
  const people = input.shareholders.map((s) => {
    const unknown: string[] = [];
    if (s.wage === null) unknown.push("근로소득");
    if (s.otherFinancial === null) unknown.push("다른 금융소득");
    if (s.otherIncome === null) unknown.push("그 밖의 소득");
    if (unknown.length) assumptions.push(`${s.name}: ${unknown.join("·")} 모름 → 0으로 보고 계산했습니다. 넣으면 권장액이 바뀔 수 있습니다.`);
    const wage = s.wage ?? 0;
    const otherBase = Math.max(0, wage - wageDeduction(wage) + (s.otherIncome ?? 0) - PERSONAL);
    return { s, otherBase, interest: s.otherFinancial ?? 0 };
  });
  const shareSum = input.shareholders.reduce((n, s) => n + s.share, 0);
  if (Math.abs(shareSum - 1) > 1e-6) assumptions.push(`지분율 합이 ${Math.round(shareSum * 1000) / 10}%입니다(100%가 아님). 주주 목록을 확인해 주세요.`);
  assumptions.push("본인 기본공제 1,500,000원만 넣고 다른 공제·감면·건강보험료 추가분은 넣지 않은 간이 계산입니다.");
  for (const k of keys) {
    const r = rule(k, year);
    if (r.status === "확인 필요") assumptions.push(`${k}: ${r.note}`);
  }
  assumptions.push("모든 숫자는 세무사 확인이 필요한 어림값입니다.");

  const at = (total: number) => people.map((p) => {
    const amount = Math.round(total * p.s.share);
    const extraTax = personTax(law, p.otherBase, p.interest, amount) - personTax(law, p.otherBase, p.interest, 0);
    return { name: p.s.name, amount, extraTax, effRate: amount > 0 ? extraTax / amount : 0 };
  });
  /** 이 총액에서 걸리는 이유(없으면 null). */
  const blocked = (total: number): string | null => {
    const rows = at(total);
    for (let k = 0; k < rows.length; k++) {
      const p = people[k]!, r = rows[k]!;
      if (p.s.minor && p.interest + r.amount > law.limit) {
        return `${p.s.name}(미성년자)의 금융소득이 1년 ${won(law.limit)}을 넘게 되어 더 늘리지 않았습니다.`;
      }
      if (r.extraTax > r.amount * maxRate + 1) {
        return `더 늘리면 ${p.s.name}의 금융소득이 ${won(law.limit)}을 넘어 종합과세되고, 늘어나는 세금이 배당의 ${Math.round(maxRate * 1000) / 10}%보다 커집니다.`;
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
    why.push(`권장 배당 ${won(best)}: 주주마다 늘어나는 세금이 배당의 ${Math.round(maxRate * 1000) / 10}%(떼는 세금과 같음) 이하인 가장 큰 금액(1,000,000원 단위)입니다.`);
    if (stop) why.push(stop);
    else if (input.cashCap !== undefined && input.cashCap < input.distributable) why.push(`회사 현금 한도 ${won(input.cashCap)}을 넘지 않게 했습니다.`);
    else why.push(`배당할 수 있는 한도 ${won(input.distributable)}을 넘지 않게 했습니다.`);
  }
  return { recommended: best, perPerson: at(best), why, assumptions };
}
