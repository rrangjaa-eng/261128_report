// 세무조정과 법인세 예상(어림). 장부로 셀 수 있는 것만 넣고, 사람이 판단할 것은 '확인 필요'로 보이기만 한다.
// 모든 결과는 세무사 확인 전 어림값이다.
import type { JournalLine } from "../calc/journal";
import type { ArticleRef } from "./lawcheck";
import type { Statements } from "./statements";
import { groupOf } from "./classify";
import { inGroup, isCode } from "../calc/accounts";
import { corpTax, progressive, rule } from "./rules";

export interface LineRef { date: string; voucher: string; account: string; accountName: string; remark: string; amount: number }
export interface Adjustment {
  id: string; name: string; plain: string;
  amount: number | null; include: boolean; status: "넣음" | "확인 필요";
  why: string; ref: ArticleRef; lines: LineRef[];
}
export interface TaxAnswers {
  /** 중소기업인가(모르면 예로 봄 — 매출 기준은 credits 에서 따로 판정). */
  sme?: boolean | null;
  /** 가지급금이 대표·임직원에게 빌려준 돈인가. */
  officerLoan?: "예" | "아니오" | null;
  /** 앞 해에서 넘어온 결손금(원). */
  carryLoss?: number | null;
}
export interface Scope { yearEnd?: boolean }

const PENALTY = /벌금|과태료|가산세|과징금|범칙금|교통위반|주정차/;
const EXPENSE = new Set(["원가", "판관비", "영업외비용"]);

const ref = (l: JournalLine, amount: number): LineRef =>
  ({ date: l.date, voucher: l.voucher, account: l.account, accountName: l.accountName, remark: l.remark, amount });
const yearLines = (st: Statements, lines: JournalLine[]) =>
  lines.filter((l) => l.date >= `${st.year}0101` && l.date <= st.asOf);
const isExpense = (l: JournalLine) => EXPENSE.has(groupOf(l.account, l.accountName) ?? "");
const byAmount = (a: LineRef, b: LineRef) => b.amount - a.amount;
const tiers = (base: number, brackets: [number, number][]) => {
  let v = 0, lo = 0;
  for (const [hi, r] of brackets) { if (base <= lo) break; v += (Math.min(base, hi) - lo) * r; lo = hi; }
  return v;
};

/** 1년으로 늘리는 배수: 12 ÷ 지난 달 수(달 중간이면 소수 — 12월 2일을 12달로 보면 12월 매출이 통째로 빠진다). */
export const annualFactor = (st: Pick<Statements, "elapsed" | "months">) => { const e = st.elapsed ?? st.months; return e > 0 ? 12 / e : 1; };
/** 연말 어림이면 올해 손익을 12달로 늘리는 배수, 아니면 1. */
export const scaleOf = (st: Statements, s: Scope = {}) => (s.yearEnd ? annualFactor(st) : 1);

export function taxAdjustments(st: Statements, lines: JournalLine[], a: TaxAnswers, scope: Scope = {}): Adjustment[] {
  const f = scaleOf(st, scope);
  const part = scope.yearEnd ? 1 : 1 / annualFactor(st); // 한도를 셀 기간(연의 몇 분의 몇)
  const ys = yearLines(st, lines).filter(isExpense);
  const out: Adjustment[] = [];
  const when = scope.yearEnd ? "연말 어림(지금 속도로 12달)" : `1~${st.months}월 누계`;

  // 1) 기업업무추진비 한도 초과
  const ent = ys.filter((l) => isCode(l.account, "entertain"));
  const entSum = ent.reduce((n, l) => n + l.debit - l.credit, 0) * f;
  const sme = a.sme !== false;
  const basic = rule<number>(sme ? "접대비기본한도_중소" : "접대비기본한도_일반", st.year).value * part;
  const byRevenue = tiers(st.revenue * f, rule<[number, number][]>("접대비수입비율", st.year).value);
  const limit = Math.round(basic + byRevenue);
  const over = Math.max(0, Math.round(entSum - limit));
  out.push({
    id: "entertain", name: "기업업무추진비(접대비) 한도 초과", plain: "접대비는 한도까지만 비용으로 인정돼, 넘는 돈은 이익에 다시 더합니다.",
    amount: over, include: true, status: "넣음",
    why: `${when} 접대비 ${won(entSum)} − 한도 ${won(limit)}(기본 ${won(basic)}${sme ? "·중소기업" : ""} + 매출 기준 ${won(byRevenue)}). 3만 원 넘는 접대비에 법정 증빙이 없으면 한도와 상관없이 비용이 안 되니 따로 확인하세요.`,
    ref: { law: "법인세법", jo: 25 }, lines: ent.map((l) => ref(l, l.debit - l.credit)).sort(byAmount),
  });

  // 2) 벌금·과태료·가산세
  const pen = ys.filter((l) => PENALTY.test(l.remark));   // 벌과금은 계정이 따로 없어 적요 글자로 후보만 찾음(아래 why 에 밝힘)
  const penSum = Math.round(pen.reduce((n, l) => n + l.debit - l.credit, 0) * f);
  out.push({
    id: "penalty", name: "벌금·과태료·가산세", plain: "벌금·과태료·가산세는 세법상 비용이 아니라 이익에 다시 더합니다.",
    amount: penSum, include: true, status: "넣음",
    why: `적요에 벌금·과태료·가산세 등이 든 비용 ${pen.length}줄${f !== 1 ? "(연말 어림은 같은 속도로 늘림)" : ""}. 적요에 그런 말이 없으면 놓칠 수 있습니다.`,
    ref: { law: "법인세법", jo: 21 }, lines: pen.map((l) => ref(l, l.debit - l.credit)).sort(byAmount),
  });

  // 3) 기부금 — 종류별 한도라 세무사 확인
  const don = ys.filter((l) => isCode(l.account, "donation"));
  const donSum = Math.round(don.reduce((n, l) => n + l.debit - l.credit, 0) * f);
  if (don.length) out.push({
    id: "donation", name: "기부금 한도", plain: "기부금은 받는 곳의 종류에 따라 한도가 달라 세무사가 정합니다.",
    amount: donSum, include: false, status: "확인 필요",
    why: `기부금 ${won(donSum)}. 특례·일반·비지정 기부금 구분이 필요해 합계에 넣지 않았습니다.`,
    ref: { law: "법인세법", jo: 24 }, lines: don.map((l) => ref(l, l.debit - l.credit)).sort(byAmount),
  });

  // 4) 가지급금 인정이자 — 기준일 잔액이 기간 내내 있었다고 보는 간이 계산
  if (st.officerLoan > 0) {
    const rate = rule<number>("인정이자율", st.year).value;
    const interest = Math.round(st.officerLoan * rate * part);
    const yes = a.officerLoan === "예", no = a.officerLoan === "아니오";
    const loanLines = yearLines(st, lines).filter((l) => isCode(l.account, "officerLoan"));
    out.push({
      id: "officer-loan", name: "가지급금 인정이자", plain: "대표·직원에게 빌려준 돈엔 이자를 받은 것으로 보고 이익에 더합니다.",
      amount: no ? 0 : interest, include: yes, status: yes || no ? "넣음" : "확인 필요",
      why: no ? "가지급금이 대표·임직원에게 빌려준 돈이 아니라고 답함."
        : `기준일 가지급금 ${won(st.officerLoan)} × 인정이자율 ${(rate * 100).toFixed(1)}% × ${scope.yearEnd ? "12" : st.months}/12달(잔액이 기간 내내 같았다고 본 어림). ${yes ? "" : "대표·임직원에게 빌려준 돈인지 답하면 넣습니다."}`,
      ref: { law: "법인세법 시행규칙", jo: 43 }, lines: loanLines.map((l) => ref(l, l.debit - l.credit)).sort(byAmount),
    });
  }

  // 4-2) 가지급금 관련 지급이자 — 차입금 이자 중 가지급금 비율만큼은 비용이 아님(법인세법 28조). 기준일 잔액 비율로 본 어림.
  //   차입금 = 단기차입금 260·유동성장기부채 264·사채 291·장기차입금 293(가수금 257은 이자를 내는 빚이 아니라 뺌).
  const debt = [...st.balances].filter(([c]) => ["260", "264", "291", "293"].includes(c.slice(0, 3))).reduce((n, [, b]) => n + b.balance, 0);
  if (st.officerLoan > 0 && st.interest > 0 && debt > 0) {
    const yes = a.officerLoan === "예", no = a.officerLoan === "아니오";
    const share = Math.min(1, st.officerLoan / debt);
    const amount = Math.round(st.interest * f * share);
    const intLines = ys.filter((l) => isCode(l.account, "interestExpense"));
    out.push({
      id: "officer-loan-interest", name: "가지급금 관련 지급이자", plain: "회사가 돈을 빌려 이자를 내면서 대표·직원에게 돈을 빌려줬다면, 그 비율만큼의 이자는 비용으로 인정되지 않습니다.",
      amount: no ? 0 : amount, include: yes, status: yes || no ? "넣음" : "확인 필요",
      why: no ? "가지급금이 대표·임직원에게 빌려준 돈이 아니라고 답함."
        : `${when} 이자비용 ${won(st.interest * f)} × 가지급금 ${won(st.officerLoan)} ÷ 차입금 ${won(debt)}(${Math.round(share * 1000) / 10}%, 기준일 잔액 비율로 본 어림 — 실제는 날마다의 잔액으로 계산). ${yes ? "" : "대표·임직원에게 빌려준 돈인지 답하면 넣습니다."}`,
      ref: { law: "법인세법", jo: 28 }, lines: intLines.map((l) => ref(l, l.debit - l.credit)).sort(byAmount),
    });
  }

  // 5) 업무용 승용차 — 승용차인지·운행기록부가 있는지 장부로 알 수 없음
  const hasCar = [...st.balances].some(([c, b]) => isCode(c, "vehicle") && b.balance !== 0);
  if (hasCar) {
    const car = ys.filter((l) => isCode(l.account, "vehicleCost"));
    out.push({
      id: "car", name: "업무용 승용차 비용 한도", plain: "승용차는 운행기록부가 없으면 1대 연 1,500만 원, 감가상각은 연 800만 원까지만 비용입니다.",
      amount: null, include: false, status: "확인 필요",
      why: "장부에 차량운반구가 있습니다. 승용차인지, 운행기록부·업무전용 보험이 있는지 세무사와 확인하세요.",
      ref: { law: "법인세법", jo: 27, sub: 2 }, lines: car.map((l) => ref(l, l.debit - l.credit)).sort(byAmount),
    });
  }
  return out;
}

export interface CreditUse { id: string; amount: number; minTax: boolean }
export interface TaxEstimate {
  yearEnd: boolean; year: number;
  pretax: number; added: number; carryLoss: number; base: number;
  computed: number; credits: number; afterCredits: number; minTaxFloor: number;
  local: number; prepaid: number; payable: number;
  steps: { label: string; amount: number; note: string }[];
}

/**
 * 과세표준 = 세전이익 + 넣은 세무조정 − 이월결손금. 산출세액에서 감면·공제를 빼되,
 * 최저한세 대상(minTax)은 과세표준의 최저한세율 아래로 내리지 않는다. 지방소득세는 결정세액의 10%(어림).
 */
/**
 * 감가상각비: 올해 장부에 넣은 것(기준일까지)과 작년 한 해 합(작년 분개장 차변만 — 손익대체 전표가 대변으로 지우므로, 없으면 null).
 * prevWhy: prev 가 null 인 까닭(화면 안내용).
 */
export interface DepInput { booked: number; prev: number | null; prevWhy?: string }
export function depreciationInput(st: Statements, lines: JournalLine[], prevLines: JournalLine[] | null, prevWhy = "작년 분개장이 없어"): DepInput {
  const dep = (ls: JournalLine[]) => ls.filter((l) => inGroup(l.account, "depreciation"));
  const booked = dep(yearLines(st, lines)).reduce((n, l) => n + l.debit - l.credit, 0);
  return prevLines ? { booked, prev: dep(prevLines).reduce((n, l) => n + l.debit, 0) } : { booked, prev: null, prevWhy };
}

export function estimateTax(st: Statements, adj: Adjustment[], o: Scope & { carryLoss?: number | null; credits?: CreditUse[]; sme?: boolean; dep?: DepInput; badDebt?: number } = {}): TaxEstimate {
  const f = scaleOf(st, o);
  // 감가상각비는 결산 때 한꺼번에 넣는 회사가 많아 '지금 속도로 12달'이 맞지 않는다.
  // 연말 어림에서 작년 금액을 알면 한 해 감가상각비 = max(늘린 값, 작년, 올해 장부) — 늘린 값보다 줄이지는 않는다.
  const depScaled = (o.dep?.booked ?? 0) * f;
  const depAdj = o.yearEnd && o.dep && o.dep.prev !== null ? Math.round(depScaled - Math.max(depScaled, o.dep.booked, o.dep.prev)) : 0;
  // 대손충당금: 결산 때 쌓을 몫을 연말 어림에서만 뺀다(사용자 결정 2026-11-30).
  const badDebt = o.yearEnd ? Math.max(0, Math.round(o.badDebt ?? 0)) : 0;
  const pretax = Math.round(st.pretax * f) + depAdj - badDebt;
  const added = adj.filter((x) => x.include).reduce((n, x) => n + (x.amount ?? 0), 0);
  const sme = o.sme !== false;
  // 이월결손금 공제 한도: 중소기업은 소득의 100%, 그 밖은 80%(법인세법 13조).
  const lossCap = Math.max(0, pretax + added) * (sme ? 1 : 0.8);
  const carryLoss = Math.max(0, Math.min(o.carryLoss ?? 0, Math.floor(lossCap)));
  const base = Math.max(0, pretax + added - carryLoss);
  const computed = corpTax(base, st.year);
  const floor = sme ? Math.round(base * rule<number>("최저한세율", st.year).value)
    : progressive(base, rule<[number, number][]>("최저한세율_일반", st.year).value);
  const cs = o.credits ?? [];
  const sub = cs.filter((c) => c.minTax).reduce((n, c) => n + c.amount, 0);
  const free = cs.filter((c) => !c.minTax).reduce((n, c) => n + c.amount, 0);
  let tax = computed - sub;
  if (sub > 0 && tax < Math.min(floor, computed)) tax = Math.min(floor, computed);
  tax = Math.max(0, Math.round(tax - free));
  // 법인지방소득세는 과세표준에 따로 세율을 매기는 독립세라 법인세 감면·공제가 적용되지 않는다 → 감면 전 산출세액의 10%로 어림.
  const local = Math.round(computed * rule<number>("지방소득세비율", st.year).value);
  const prepaid = Math.max(0, st.prepaidTax);
  const payable = tax + local - prepaid;
  return {
    yearEnd: !!o.yearEnd, year: st.year, pretax, added, carryLoss, base, computed,
    credits: computed - tax, afterCredits: tax, minTaxFloor: floor, local, prepaid, payable,
    steps: [
      ...plRows(st, f),
      { label: "± 감가상각비(결산 때 넣을 것)", amount: depAdj, note: !o.yearEnd ? "장부 그대로" : o.dep?.prev == null ? `${o.dep?.prevWhy ?? "작년 분개장이 없어"} 지금 속도로 늘린 값 그대로` : `한 해 감가상각비를 지금 속도로 늘린 값(${won(depScaled)})과 작년(${won(o.dep.prev)}) 중 큰 쪽으로` },
      { label: "− 대손충당금(결산 때 쌓을 것)", amount: -badDebt + 0, note: o.yearEnd ? "받을 돈 × 1% − 이미 쌓은 것(쌓기로 할 때)" : "장부 그대로" },
      { label: "= 세전이익", amount: pretax, note: o.yearEnd ? `1~${st.months}월 누계 × ${Math.round(f * 1000) / 1000}(12 ÷ 지난 ${Math.round((st.elapsed ?? st.months) * 100) / 100}달)${depAdj || badDebt ? " + 위 두 결산 줄" : ""}` : `1~${st.months}월 누계(법인세 계정 뺌)` },
      { label: "+ 세무조정(넣은 것)", amount: added, note: "'확인 필요'는 넣지 않음" },
      { label: "− 이월결손금", amount: -carryLoss, note: carryLoss ? "입력한 값" : "없음 또는 모름" },
      { label: "= 과세표준", amount: base, note: "" },
      { label: "산출세액", amount: computed, note: `${st.year}년 세율 구간` },
      { label: "− 감면·공제", amount: -(computed - tax), note: sub ? `최저한세(${sme ? "중소기업" : "일반 기업"} ${won(floor)})까지` : "'해당'만" },
      { label: "+ 지방소득세", amount: local, note: "감면·공제 전 산출세액의 10% 어림(지방소득세에는 법인세 감면·공제가 적용되지 않음)" },
      { label: "− 이미 낸 세금(선납세금)", amount: -prepaid, note: "중간예납·이자 원천징수" },
      { label: "= 더 낼 돈", amount: payable, note: payable < 0 ? "돌려받을 돈" : "" },
    ],
  };
}

/** 세전이익까지의 손익 줄(장부 누계 × 배수). 매입은 매출원가·판관비에 들어 있다. */
function plRows(st: Statements, f: number): TaxEstimate["steps"] {
  const r = (n: number) => Math.round(n * f);
  const note = f === 1 ? `1~${st.months}월 장부 누계` : "장부 누계 × 12 ÷ 지난 달 수";
  return [
    { label: "매출", amount: r(st.revenue), note },
    { label: "− 매출원가", amount: -r(st.cogs), note: "외주·제작 등 원가 계정(451~799)" },
    { label: "− 판관비", amount: -r(st.sga), note: "급여·임차료 등(800~900)" },
    { label: "= 영업이익", amount: r(st.operating), note: "" },
    { label: "+ 영업외수익", amount: r(st.nonOpIn), note: "이자수익 등" },
    { label: "− 영업외비용", amount: -r(st.nonOpOut), note: "이자비용·기부금 등(법인세 계정 뺌)" },
  ];
}

export const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
