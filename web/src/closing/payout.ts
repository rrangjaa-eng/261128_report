// 배당과 급여(상여) 비교(어림). 사용자 요청 2026-12-01: 근로소득이 있는 주주의 근로소득세와 배당소득세를 모두 계산해 더 이익인 쪽을 권한다.
// 같은 회사 돈(세전 이익 B)을 주주에게 줄 때 길마다 회사 법인세·주주 소득세·건강보험료를 다 빼고 주주 손에 남는 돈을 견준다.
//  배당: B 에 법인세(지방소득세 포함)를 내고 남은 돈을 지분율대로 나눔 → 주주 배당소득세(2천만 원 넘으면 종합과세·배당가산·배당세액공제).
//  급여: B 가 회사 비용이 되어 법인세가 없음 → 회사 급여를 받는 주주에게만 줌 → 근로소득세(근로소득공제·근로소득세액공제)와 건강보험료(회사·본인).
// 간이 계산: 본인 기본공제만, 국민연금·고용보험·다른 공제는 넣지 않음. 세무사 확인 필요 어림값.
import { corpTax, progressive, rule, type RuleKey } from "./rules";
import { LAW_KEYS, healthExtra, healthFor, lawFor, personTax, wageDeduction, byYear, type Law, type Shareholder } from "./dividend";
import { wonT } from "../calc/money";

export interface PayoutInput {
  year: number; shareholders: Shareholder[];
  /** 법인세 과세표준(연말 어림). 급여로 주면 이만큼에서 줄어든다. */
  corpBase: number;
  /** 견줄 배당 총액(실제로 할 현금배당, 비우면 권장액). */
  dividend: number;
  /** 배당 가능 한도(추정). */
  distributable: number;
}
export interface PayoutPerson { name: string; dividend: number; bonus: number; tax: number; insurance: number; net: number }
export interface PayoutScenario {
  key: "div" | "wage" | "mix"; label: string;
  /** 급여로 주는 몫(0~1). */
  wageShare: number;
  /** 회사가 내는 법인세·지방소득세. */
  corpTax: number;
  /** 회사가 내는 건강보험료(급여에 붙는 회사 몫). */
  companyIns: number;
  /** 주주가 받는 돈(세금 떼기 전): 배당·급여. */
  dividend: number; bonus: number;
  /** 주주가 내는 소득세·지방소득세, 건강보험료. */
  personTax: number; personIns: number;
  /** 세금·보험료 합. */
  cost: number;
  /** 주주 손에 남는 돈. */
  net: number;
  people: PayoutPerson[];
}
export type PayoutVerdict = "배당" | "급여(상여)" | "나눠서" | "보류";
export interface PayoutCompare {
  verdict: PayoutVerdict; headline: string; why: string[];
  /** 견준 회사 돈(세전). */
  budget: number;
  scenarios: PayoutScenario[]; best: PayoutScenario["key"] | null;
  /** 회사에 남길 때: 법인세만 내고 회사에 남는 돈. */
  hold: { corpTax: number; kept: number } | null;
  todo: string[]; assumptions: string[];
}

const STEP = 1_000_000;
const won = (n: number | null | undefined) => wonT(n);
const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

/** 근로소득세액공제(소득세법 59조): 근로소득 산출세액 130만 원까지 55%, 넘는 몫 30%, 총급여별 한도. */
/** 근로소득세액공제 표(소득세법 제59조): 산출세액 기준선·공제율, 총급여 구간별 한도 [구간 상한, 시작 한도, 줄이는 비율, 최소 한도]. 조문 대조는 tablelaw.ts. */
/** 해별 근로소득세액공제 표. 해마다 세법 기준표(rules.ts 근로소득세액공제)의 해와 같이 더한다(연도 넘어갈 때 점검 #27). */
export const WAGE_CREDIT_YEARS: Record<number, { split: number; low: number; base: number; high: number; caps: readonly [number, number, number, number][] }> = {
  2026: {
    split: 1_300_000, low: 0.55, base: 715_000, high: 0.3,
    caps: [[33_000_000, 740_000, 0, 740_000], [70_000_000, 740_000, 0.008, 660_000], [120_000_000, 660_000, 0.5, 500_000], [Infinity, 500_000, 0.5, 200_000]],
  },
};
export function wageCredit(gross: number, wageTax: number, year: number): number {
  const t = byYear(WAGE_CREDIT_YEARS, year);
  const c = wageTax <= t.split ? wageTax * t.low : t.base + (wageTax - t.split) * t.high;
  let lo = 0, cap = 0;
  for (const [hi, start, cut, floor] of t.caps) { if (gross <= hi) { cap = Math.max(floor, start - (gross - lo) * cut); break; } lo = hi; }
  return Math.round(Math.max(0, Math.min(c, cap)));
}

/** 한 사람의 한 해 소득세 + 지방소득세(근로·그 밖의 소득·금융소득 모두). */
export function personTotalTax(law: Law, s: { wage: number; otherIncome: number; interest: number }, div: number): number {
  const wageIncome = s.wage - wageDeduction(s.wage, law.year);
  const income = wageIncome + s.otherIncome;
  const otherBase = Math.max(0, income - law.personal);
  // 근로소득 산출세액 = 금융소득 뺀 과세표준의 세액 × 근로소득 몫(간이)
  const wageTax = income > 0 ? progressive(otherBase, law.brackets) * (wageIncome / income) : 0;
  const credit = Math.round(wageCredit(s.wage, wageTax, law.year) * (1 + law.local));
  return Math.max(0, personTax(law, otherBase, s.interest, div) - credit);
}

export function payoutCompare(input: PayoutInput): PayoutCompare {
  const { year } = input;
  const law = lawFor(year);
  const health = rule<number>("건강보험료율", year).value * (1 + rule<number>("장기요양보험료비율", year).value); // 회사·본인 합
  const half = health / 2;
  const hl = healthFor(year);
  const none = (headline: string, why: string[], todo: string[] = []): PayoutCompare =>
    ({ verdict: "보류", headline, why, budget: 0, scenarios: [], best: null, hold: null, todo, assumptions: [] });

  const unknown = input.shareholders.filter((s) => s.wage === null).map((s) => s.name);
  if (unknown.length) {
    return none("보류: 회사 급여를 모르는 주주가 있어 배당과 급여를 비교하지 못했습니다.",
      [`${unknown.join(", ")}의 회사 급여 칸이 비어 있습니다. 급여가 얼마인지에 따라 세율이 달라져 어느 쪽이 이익인지가 바뀝니다.`],
      ["아래 주주 칸에서 「회사 급여」를 고른 뒤 저장하세요(안 받으면 「받지 않음」)."]);
  }
  let amount = input.dividend;
  const notes: string[] = [];
  if (!(amount > 0)) {
    amount = Math.floor(Math.min(input.distributable, 10 * STEP) / STEP) * STEP;
    if (amount > 0) notes.push(`권장 배당이 0원이라 ${won(amount)}을 준다고 보고 비교했습니다. 「실제로 할 현금배당」을 반영하면 그 금액으로 비교합니다.`);
  }
  if (!(amount > 0)) return none("보류: 배당 가능 금액이 없어 비교하지 않았습니다.", ["배당 가능 한도(추정)가 1,000,000원보다 작습니다."]);

  const base = Math.max(0, input.corpBase);
  const corpRate = 1 + law.local;
  /** 과세표준이 hi 에서 lo 로 줄 때 덜 내는 법인세·지방소득세. */
  const slice = (lo: number, hi: number) => Math.round((corpTax(Math.max(0, hi), year) - corpTax(Math.max(0, lo), year)) * corpRate);
  // 배당 amount 를 주려면 필요한 세전 회사 돈 B: B − 법인세(B) = amount
  let B = amount;
  for (let i = 0; i < 40; i++) B = amount + slice(base - B, base);
  B = Math.round(B);

  const people = input.shareholders.map((s) => ({ s, wage: s.wage ?? 0, otherIncome: s.otherIncome ?? 0, interest: s.otherFinancial ?? 0 }));
  const earners = people.filter((p) => p.wage > 0);
  const earnerShare = earners.reduce((n, p) => n + p.s.share, 0);
  /** 직장가입자의 보수 외 소득(금융·그 밖의 소득)이 기준을 넘는 몫에 붙는 건강보험료. */
  const extraHealth = (p: (typeof people)[number], div: number) => healthExtra(hl, p, div);

  const at = (f: number, key: PayoutScenario["key"], label: string): PayoutScenario => {
    const Bs = Math.round(B * f), Bd = B - Bs;
    const bonusTotal = Math.round(Bs / (1 + half));
    const companyIns = Bs - bonusTotal;
    const ct = slice(base - B, base - Bs); // 급여로 준 몫은 비용이 되어 과세표준에서 빠짐
    const D = Bd - ct;
    const rows = people.map((p): PayoutPerson => {
      const dividend = Math.round(D * p.s.share);
      const bonus = p.wage > 0 && earnerShare > 0 ? Math.round(bonusTotal * (p.s.share / earnerShare)) : 0;
      const tax = personTotalTax(law, { ...p, wage: p.wage + bonus }, dividend) - personTotalTax(law, p, 0);
      const insurance = Math.round(bonus * half + extraHealth(p, dividend) - extraHealth(p, 0));
      return { name: p.s.name, dividend, bonus, tax, insurance, net: dividend + bonus - tax - insurance };
    });
    const sum = (k: keyof Omit<PayoutPerson, "name">) => rows.reduce((n, r) => n + r[k], 0);
    const net = sum("net");
    return { key, label, wageShare: f, corpTax: ct, companyIns, dividend: sum("dividend"), bonus: sum("bonus"),
      personTax: sum("tax"), personIns: sum("insurance"), cost: B - net, net, people: rows };
  };

  const div = at(0, "div", "모두 배당");
  const blank = input.shareholders.filter((s) => s.otherFinancial === null || s.otherIncome === null).map((s) => s.name);
  if (blank.length) notes.push(`${blank.join(", ")}: 다른 금융소득·기타 소득을 알 수 없어 0으로 보고 계산했습니다. 반영하면 결과가 바뀔 수 있습니다.`);
  const assumptions = [
    ...notes,
    `견준 회사 지출액 ${won(B)} = 배당 ${won(amount)} + 그 이익에 붙는 법인세·지방소득세 ${won(B - amount)}(과세표준 연말 추정 ${won(base)}의 맨 위 구간).`,
    "급여(상여)는 회사 급여를 받는 주주에게만 그 사람들 지분 비율대로 준다고 보았습니다. 배당은 모든 주주에게 지분율대로 갑니다.",
    `건강보험료는 ${pct(health)}(장기요양 포함, 회사·본인 반씩)로 셌고, 국민연금·고용보험은 반영하지 않았습니다(국민연금은 상한이 있고 나중에 연금으로 돌려받음).`,
    `소득세는 본인 기본공제 ${won(law.personal)}과 근로소득공제·근로소득세액공제만 반영한 간이 계산입니다. 부양가족·카드·보험 같은 다른 공제는 반영하지 않았습니다.`,
    "법인세는 감면·공제와 최저한세를 반영하지 않고 세율 구간만으로 셌습니다.",
    "회사 급여를 받지 않는 주주의 건강보험료(지역가입자·피부양자 자격)는 반영하지 않았습니다.",
  ];
  const keys: RuleKey[] = [...LAW_KEYS, "법인세율", "근로소득공제", "근로소득세액공제", "건강보험료율", "장기요양보험료비율", "보수외소득기준"];
  for (const k of keys) {
    const r = rule(k, year);
    if (r.status === "확인 필요") assumptions.push(`${k}: ${r.note}`);
  }
  assumptions.push("모든 숫자는 세무사 확인이 필요한 추정값입니다.");
  const hold = { corpTax: B - amount, kept: amount };
  const askFirst = "급여(상여)로 줄 때는 임원 상여가 정관·주주총회에서 정한 임원 보수 한도와 지급 기준 안에 있어야 회사 비용으로 인정됩니다. 주기 전에 세무사에게 확인하세요.";

  if (!earners.length) {
    return { verdict: "배당", headline: `권장: 배당. 회사 급여를 받는 주주가 없어 급여(상여)로는 줄 수 없습니다.`,
      why: [`배당 ${won(amount)}을 주면 세금을 다 내고 주주 손에 ${won(div.net)}이 남습니다(회사 법인세 ${won(div.corpTax)}, 주주 소득세 ${won(div.personTax)}).`],
      budget: B, scenarios: [div], best: "div", hold, todo: ["배당은 정기 주주총회에서 정합니다. 금액은 위 「실제로 할 현금배당」에 입력해 두세요."], assumptions };
  }
  const wage = at(1, "wage", "모두 급여(상여)");
  let mix: PayoutScenario | null = null;
  for (let i = 1; i < 10; i++) {
    const s = at(i / 10, "mix", `급여 ${i * 10}% + 배당 ${100 - i * 10}%`);
    if (!mix || s.net > mix.net) mix = s;
  }
  const pure = wage.net > div.net ? wage : div, other = pure === wage ? div : wage;
  // 섞는 쪽이 회사 돈의 1%(적어도 100,000원) 넘게 더 남을 때만 섞기를 권한다(어림 계산이라 작은 차이는 단순한 쪽).
  const mixGain = mix ? mix.net - pure.net : 0;
  const best = mix && mixGain > Math.max(100_000, B * 0.01) ? mix : pure;
  const verdict: PayoutVerdict = best.key === "div" ? "배당" : best.key === "wage" ? "급여(상여)" : "나눠서";
  const gap = best.net - (best === mix ? pure.net : other.net);
  const name = (s: PayoutScenario) => (s.key === "div" ? "배당" : s.key === "wage" ? "급여(상여)" : s.label);
  const headline = `권장: ${best.key === "mix" ? `나눠서 주기(${best.label})` : name(best)}. 같은 회사 지출액 ${won(B)}을 줄 때 주주 손에 ${won(best.net)}이 남아 ${best === mix ? name(pure) : name(other)}보다 ${won(gap)} 더 남습니다.`;
  const line = (s: PayoutScenario) => `${s.label}: 회사 법인세 ${won(s.corpTax)} + 주주 소득세 ${won(s.personTax)} + 건강보험료 ${won(s.companyIns + s.personIns)} = 세금·보험료 ${won(s.cost)}(${pct(s.cost / B)}), 주주 손에 ${won(s.net)}.`;
  const why = [line(div), line(wage), ...(best === mix ? [line(mix!)] : [])];
  if (best.key !== "wage") why.push("배당은 회사가 법인세를 먼저 내지만 주주가 내는 세금이 낮고, 급여는 법인세가 없는 대신 이미 받는 급여 위에 얹혀 높은 세율이 붙습니다.");
  else why.push("급여는 회사 비용이 되어 법인세가 줄고, 주주의 소득세율이 아직 낮아 배당보다 세금이 적습니다.");
  if (mix && best !== mix && mixGain > 0) why.push(`${mix.label}로 나누면 ${won(mixGain)} 더 남지만, 차이가 회사 지출액의 1%보다 작아 단순한 쪽을 권했습니다.`);
  if (people.length > earners.length && best.key !== "div") why.push(`급여는 회사 급여를 받는 주주(${earners.map((p) => p.s.name).join(", ")})에게만 갑니다. 다른 주주는 수령액이 줄어드니 주주끼리 먼저 정해야 합니다.`);
  why.push(`회사에 그대로 남기면 법인세 ${won(hold.corpTax)}만 내고 ${won(hold.kept)}이 회사에 쌓입니다. 지금 세금은 가장 적지만 주주 수령액은 없고, 나중에 꺼낼 때 다시 세금이 붙습니다.`);
  const todo = best.key === "div"
    ? ["배당은 정기 주주총회에서 정합니다. 금액은 「실제로 할 현금배당」에 입력해 두세요."]
    : [askFirst, ...(best.key === "mix" ? ["배당 몫은 정기 주주총회에서 정합니다."] : []), "급여(상여)는 결산일(12월 31일) 전에 주거나 줄 것이 정해져 장부에 들어가야 올해 비용이 됩니다."];
  return { verdict, headline, why, budget: B, scenarios: [div, wage, ...(best === mix ? [mix!] : [])], best: best.key, hold, todo, assumptions };
}
