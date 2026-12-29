// 세무조정과 법인세 예상(어림). 장부로 셀 수 있는 것만 넣고, 사람이 판단할 것은 '확인 필요'로 보이기만 한다.
// 모든 결과는 세무사 확인 전 어림값이다.
import { asIs } from "./yearwords";
import { toIso as iso } from "../calc/util";
import type { JournalLine } from "../calc/journal";
import { opProfitCogs, plValue } from "../calc/profit";
import type { ArticleRef } from "./lawcheck";
import type { Statements } from "./statements";
import { groupOf } from "./classify";
import { inAny, isCode, LOANS } from "../calc/accounts";
import { carDepCap, corpLocalRate, corpTax, localTax, payWon, progressive, rule } from "./rules";
import { bookedDepreciation, monthsIn, straightIn, type DepChoice, type DepSource } from "./fixedassets";
import { cogsHow, sgaHow, type Remaining } from "./remaining";
import { cnt, eokExact, pctT, wonT } from "../calc/money";

export interface LineRef { date: string; voucher: string; account: string; accountName: string; remark: string; amount: number }
/** 차이 성격: 그해로 끝나는 차이(사외유출) · 뒤 해에 반대로 돌아오는 차이(유보). */
export type Nature = "올해로 끝" | "다음 해로 넘어감";
/** 다음 해로 넘어가는 금액: 넘어온 것(open) + 올해 생긴 것(add) − 올해 비용으로 돌아온 것(use) = 남은 것(close). */
export interface Carry { open: number; openFrom: string; add: number; use: number; close: number; years?: CarryYear[] }
/** 해마다 남은 금액 한 줄. when: 지난 해(대장·장부로 계산) · 올해(이 계산) · 예상(지금 자산이 그대로일 때). */
export interface CarryYear { year: number; months: number; when: "지난 해" | "올해" | "예상"; book: number; limit: number; add: number; use: number; close: number }
/** 회계·세법 나란히 한 줄: 장부 금액, 세법이 인정하는 금액, 세법 이익에 더하는(−뺌) 금액. 모르면 null. */
/** income: 비용이 아니라 수익 쪽 조정(장부에 없는 수익을 세법이 더함, 예: 가지급금 인정이자). book·tax 는 그때 수익 금액. */
export interface SideRow { key: string; name: string; plain: string; book: number | null; tax: number | null; diff: number | null; nature: Nature; carry?: Carry; income?: boolean }
export interface Adjustment {
  id: string; name: string; plain: string;
  amount: number | null; include: boolean; status: "넣음" | "확인 필요";
  why: string; ref: ArticleRef; lines: LineRef[];
  /** 회계·세법 나란히 줄(넣은 항목은 diff 합 = amount). 법인세 「+ 세무조정」도 amount 를 쓰므로 화면과 세금이 같다. */
  side: SideRow[];
}
export interface TaxAnswers {
  /** 중소기업인가(모르면 예로 봄 — 매출 기준은 credits 에서 따로 판정). */
  sme?: boolean | null;
  /** 가지급금이 대표·임직원에게 빌려준 돈인가. */
  officerLoan?: "예" | "아니오" | null;
  /** 앞 해에서 넘어온 결손금(원). */
  carryLoss?: number | null;
  /** 업무용 승용차(장부에 차량운반구가 있을 때). */
  car?: CarInfo;
  /** 승용차 말고 다른 상각 자산(고정자산관리대장·장부로 계산). */
  dep?: { assets: DepAsset[] };
  /** 대손충당금: 결산 때 쌓을 금액·이미 쌓인 잔액·세법 한도(받을 돈 × 한도율). 지금까지·연말 예상이 같은 값을 쓴다. */
  badDebt?: { set: number; allowance: number; limit: number };
}
/** 상각 자산 한 개: 취득가·취득일·내용연수(년)·올해 장부 상각비·올해 전까지 상각한 누계. */
export interface DepAsset { name: string; cost: number; acquired: string; life: number; annual: number; before: number }
/** 승용차 한 대(해마다 남은 금액을 세는 데 씀). */
export interface CarAsset { cost: number; acquired: string; life: number }
export interface CarInfo {
  /** 차량 한 해 감가상각비(모르면 null). */
  dep: number | null;
  /** 차마다 올해 가진 달 수(모르면 빈 배열 → 1대 12달로 봄). */
  months: number[];
  /** months 와 같은 차례의 산 날(YYYYMMDD). 한도가 산 날로 갈린다(rules.ts carDepCap). 없으면 2027년 앞에 산 차로 봄. */
  acquired?: string[];
  /** 차마다 한 해 감가상각비와 올해 가진 달 수(대장·장부에서 차를 하나씩 알 때). 있으면 한도를 1대마다 본다(코덱스 검토 M04). */
  perCar?: { dep: number; months: number; acquired?: string }[];
  kind?: "승용차" | "승용차 아님" | null;
  /** 운행기록부를 쓰는가. */
  log?: "예" | "아니오" | null;
  /** 작년까지 한도를 넘어 넘어온 감가상각비(신고서 승용차상각초과). */
  carryIn?: number | null;
  /** 작년 신고서 과세표준·장부세전이익·승용차상각초과(답이 없을 때 판단 근거). */
  prior?: { base: number; bookPretax: number; carOver: number } | null;
  /** 차마다 취득가·취득일·내용연수(고정자산관리대장·장부). 있으면 작년까지 넘은 금액과 뒤 해 예상을 센다. */
  assets?: CarAsset[];
}
/** 남은 달 예상의 합(remaining.ts Remaining 에서 계산에 쓰는 칸). */
export type RemainSum = Pick<Remaining, "method" | "months" | "revenue" | "cogs" | "sga" | "costBasis" | "basis" | "open" | "sgaFrom" | "sgaMonthly" | "sgaMonths" | "sgaSoFar">;
/** revenueYear: 연말 어림의 연 매출(확정 + 확보, build.ts). 매출은 지금 속도로 늘리지 않는다 — 인트라넷에 등록되지 않은 새 일감을 넣는 셈(사용자 2026-12-17). */
/** to: 연말 어림에서 장부를 센 마지막 날. 비용은 끝난 달까지 속도로 한 해를 세되, 이날까지 이미 넣은 장부보다 작게 보지 않는다. */
export interface Scope { yearEnd?: boolean; revenueYear?: number; to?: string }

const PENALTY = /벌금|과태료|가산세|과징금|범칙금|교통위반|주정차/;
const EXPENSE = new Set(["원가", "판관비", "영업외비용"]);

export const taxLineRef = (l: JournalLine, amount: number): LineRef =>
  ({ date: l.date, voucher: l.voucher, account: l.account, accountName: l.accountName, remark: l.remark, amount });
const yearLines = (st: Statements, lines: JournalLine[]) =>
  lines.filter((l) => l.date >= (st.from ?? `${st.year}0101`) && l.date <= (st.to ?? st.asOf));
/** 연말 어림의 기간 말: 최근 1년 장부(1월)면 그 기간, 아니면 지금 추세로 12개월. */
const yearEndWhen = (st: Statements) => (st.from ? `연말 예상(최근 1년 장부 ${iso(st.from)} ~ ${iso(st.asOf)})` : "연말 예상(현재 추세로 12개월)");
const isExpense = (l: JournalLine) => EXPENSE.has(groupOf(l.account, l.accountName) ?? "");
const byAmount = (a: LineRef, b: LineRef) => b.amount - a.amount;
const tiers = (base: number, brackets: [number, number][]) => {
  let v = 0, lo = 0;
  for (const [hi, r] of brackets) { if (base <= lo) break; v += (Math.min(base, hi) - lo) * r; lo = hi; }
  return v;
};

/** 1년으로 늘리는 배수: 12 ÷ 지난 달 수(달 중간이면 소수 — 12월 2일을 12달로 보면 12월 매출이 통째로 빠진다). */
export const annualFactor = (st: Pick<Statements, "elapsed" | "months">) => { const e = st.elapsed ?? st.months; return e > 0 ? 12 / e : 1; };
/** 연말 어림이면 올해 비용을 12달로 늘리는 배수(지금 속도), 아니면 1. 매출·이익에는 쓰지 않는다(연 매출은 Scope.revenueYear). */
export const scaleOf = (st: Statements, s: Scope = {}) => (s.yearEnd ? annualFactor(st) : 1);

/** 고른 비용 줄의 한 해 금액과 그 근거 줄. paced: 끝난 달까지 속도로 늘린 값인가. */
type YearCost = (pick: (l: JournalLine) => boolean) => { sum: number; lines: JournalLine[]; paced: boolean; when: string };

export function taxAdjustments(st: Statements, lines: JournalLine[], a: TaxAnswers, scope: Scope = {}): Adjustment[] {
  const f = scaleOf(st, scope);
  const part = scope.yearEnd ? 1 : 1 / annualFactor(st); // 한도를 셀 기간(연의 몇 분의 몇)
  const ys = yearLines(st, lines).filter(isExpense);
  const out: Adjustment[] = [];
  // 연말 어림의 한 해 비용 = 큰 쪽(끝난 달까지 속도로 한 해, 지금까지 넣은 장부). 진행 중인 달에 이미 넣은 비용을 빠뜨리지 않는다(사용자 카드 2026-12-24).
  const to = scope.yearEnd && scope.to ? scope.to : null;
  const booked = to ? lines.filter((l) => l.date >= `${st.year}0101` && l.date <= to) : yearLines(st, lines);
  const bookedCost = to ? booked.filter(isExpense) : ys;
  const total = (ls: JournalLine[]) => ls.reduce((n, l) => n + plValue(l), 0);
  const yearCost: YearCost = (pick) => {
    const own = ys.filter(pick), paced = total(own) * f, all = bookedCost.filter(pick), sum = total(all);
    return to && sum > paced ? { sum, lines: all, paced: false, when: `${iso(to)}까지 장부` } : { sum: paced, lines: own, paced: f !== 1, when: scope.yearEnd ? yearEndWhen(st) : `1~${st.months}월 누계` };
  };

  // 1) 기업업무추진비 한도 초과
  const { sum: entSum, lines: ent, when: entWhen } = yearCost((l) => isCode(l.account, "entertain"));
  const sme = a.sme !== false;
  const basic = rule<number>(sme ? "접대비기본한도_중소" : "접대비기본한도_일반", st.year).value * part;
  const byRevenue = tiers(scope.yearEnd ? scope.revenueYear ?? st.revenue : st.revenue, rule<[number, number][]>("접대비수입비율", st.year).value);
  const limit = Math.round(basic + byRevenue);
  const over = Math.max(0, Math.round(entSum - limit));
  out.push({
    id: "entertain", name: "기업업무추진비(접대비) 한도 초과", plain: "접대비는 한도까지만 비용으로 인정돼, 초과액은 이익에 다시 더합니다.",
    amount: over, include: true, status: "넣음",
    why: `${entWhen} 접대비 ${wonT(entSum)} − 한도 ${wonT(limit)}(기본 ${wonT(basic)}${sme ? "·중소기업" : ""} + 매출 기준 ${wonT(byRevenue)}). 30,000원 넘는 접대비에 법정 증빙이 없으면 한도와 상관없이 비용이 안 되니 따로 확인하세요.`,
    ref: { law: "법인세법", jo: 25 }, lines: ent.map((l) => taxLineRef(l, plValue(l))).sort(byAmount),
    side: [{ key: "entertain", name: "기업업무추진비(접대비)", plain: "거래처 접대비는 한도까지만 비용으로 인정", book: Math.round(entSum), tax: Math.round(entSum) - over, diff: over, nature: "올해로 끝" }],
  });

  // 2) 벌금·과태료·가산세
  const penY = yearCost((l) => PENALTY.test(l.remark)), pen = penY.lines;   // 벌과금은 계정이 따로 없어 적요 글자로 후보만 찾음(아래 why 에 밝힘)
  const penSum = Math.round(penY.sum);
  out.push({
    id: "penalty", name: "벌금·과태료·가산세", plain: "벌금·과태료·가산세는 세법상 비용이 아니라 이익에 다시 더합니다.",
    amount: penSum, include: true, status: "넣음",
    why: `적요에 벌금·과태료·가산세 등이 든 비용 ${cnt(pen.length)}행${penY.paced ? "(연말 예상은 같은 속도로 늘림)" : ""}. 적요에 그런 말이 없으면 놓칠 수 있습니다.`,
    ref: { law: "법인세법", jo: 21 }, lines: pen.map((l) => taxLineRef(l, plValue(l))).sort(byAmount),
    side: [{ key: "penalty", name: "벌금·과태료·가산세", plain: "세법상 비용이 아님", book: penSum, tax: 0, diff: penSum, nature: "올해로 끝" }],
  });

  // 3) 기부금 — 종류별 한도라 세무사 확인
  const donY = yearCost((l) => isCode(l.account, "donation")), don = donY.lines, donSum = Math.round(donY.sum);
  if (don.length) out.push({
    id: "donation", name: "기부금 한도", plain: "기부금은 받는 곳의 종류에 따라 한도가 달라 세무사가 정합니다.",
    amount: donSum, include: false, status: "확인 필요",
    why: `기부금 ${wonT(donSum)}. 특례·일반·비지정 기부금 구분이 필요해 합계에 반영하지 않았습니다.`,
    ref: { law: "법인세법", jo: 24 }, lines: don.map((l) => taxLineRef(l, plValue(l))).sort(byAmount),
    side: [{ key: "donation", name: "기부금", plain: "받는 곳 종류에 따라 한도, 넘으면 10년 안에 이월", book: donSum, tax: null, diff: null, nature: "다음 해로 넘어감" }],
  });

  // 4) 가지급금 인정이자 — 기준일 잔액이 기간 내내 있었다고 보는 간이 계산
  if (st.officerLoan > 0) {
    const rate = rule<number>("인정이자율", st.year).value;
    const interest = Math.round(st.officerLoan * rate * part);
    const yes = a.officerLoan === "예", no = a.officerLoan === "아니오";
    const loanLines = booked.filter((l) => isCode(l.account, "officerLoan"));
    out.push({
      id: "officer-loan", name: "가지급금 인정이자", plain: "대표·직원 대여금에는 이자를 받은 것으로 보고 이익에 더합니다.",
      amount: no ? 0 : interest, include: yes, status: yes || no ? "넣음" : "확인 필요",
      why: no ? "가지급금이 대표·임직원 대여금이 아니라고 답함."
        : `기준일 가지급금 ${wonT(st.officerLoan)} × 인정이자율 ${pctT(rate, 1)} × ${scope.yearEnd ? "12" : st.months}/12개월(잔액이 기간 내내 같았다고 본 추정). ${yes ? "" : "대표·임직원 대여금인지 답하면 반영합니다."}`,
      ref: { law: "법인세법 시행규칙", jo: 43 }, lines: loanLines.map((l) => taxLineRef(l, l.debit - l.credit)).sort(byAmount),
      side: [{ key: "officer-loan", name: "가지급금 인정이자", plain: "대표·직원 대여금엔 이자를 받은 것으로 봄", book: 0, tax: no ? 0 : interest, diff: no ? 0 : interest, nature: "올해로 끝", income: true }],
    });
  }

  // 4-2) 가지급금 관련 지급이자 — 차입금 이자 중 가지급금 비율만큼은 비용이 아님(법인세법 28조). 기준일 잔액 비율로 본 어림.
  //   차입금 = 단기차입금 260·유동성장기부채 264·사채 291·장기차입금 293(가수금 257은 이자를 내는 빚이 아니라 뺌).
  const debt = [...st.balances].filter(([c]) => inAny(c, LOANS)).reduce((n, [, b]) => n + b.balance, 0);
  const int = yearCost((l) => isCode(l.account, "interestExpense"));
  if (st.officerLoan > 0 && int.sum > 0 && debt > 0) {
    const yes = a.officerLoan === "예", no = a.officerLoan === "아니오";
    const share = Math.min(1, st.officerLoan / debt);
    const amount = Math.round(int.sum * share);
    out.push({
      id: "officer-loan-interest", name: "가지급금 관련 지급이자", plain: "회사가 차입금 이자를 내면서 대표·직원에게 자금을 대여했다면, 그 비율만큼의 이자는 비용으로 인정되지 않습니다.",
      amount: no ? 0 : amount, include: yes, status: yes || no ? "넣음" : "확인 필요",
      why: no ? "가지급금이 대표·임직원 대여금이 아니라고 답함."
        : `${int.when} 이자비용 ${wonT(int.sum)} × 가지급금 ${wonT(st.officerLoan)} ÷ 차입금 ${wonT(debt)}(${pctT(share)}, 기준일 잔액 비율로 본 추정 — 실제는 날마다의 잔액으로 계산). ${yes ? "" : "대표·임직원 대여금인지 답하면 반영합니다."}`,
      ref: { law: "법인세법", jo: 28 }, lines: int.lines.map((l) => taxLineRef(l, plValue(l))).sort(byAmount),
      side: [{ key: "officer-loan-interest", name: "가지급금 관련 지급이자", plain: "대여금 비율만큼의 차입금 이자는 비용이 아님", book: Math.round(int.sum), tax: Math.round(int.sum) - (no ? 0 : amount), diff: no ? 0 : amount, nature: "올해로 끝" }],
    });
  }

  // 5) 업무용 승용차(법인세법 27조의2, 시행령 50조의2): 운행기록부가 없으면 비용 합계 대당 연 한도까지만 업무용,
  //    업무용 감가상각비는 대당 연 한도(가진 달만큼)까지만 비용(두 한도는 rules.ts). 넘은 감가상각비는 다음 해로 넘어가 한도가 남을 때 비용이 된다.
  const hasCar = [...st.balances].some(([c, b]) => isCode(c, "vehicle") && b.balance !== 0);
  if (hasCar) out.push(carAdjustment(st, yearCost, a.car, scope));

  // 6) 감가상각비(승용차 말고 다른 자산): 세법 한도(상각범위액) = 취득가 ÷ 내용연수 × 올해 가진 달/12(남은 장부가액까지, 법인세법 23조·시행령 26조 정액법).
  //    넘게 상각한 몫(상각부인액)은 다음 해로 넘어가 한도가 남는 해에 비용으로 돌아온다(시인부족액 추인).
  if (a.dep?.assets.length) out.push(depAdjustment(st, a.dep.assets, scope));
  // 7) 대손충당금: 쌓인 잔액(이미 쌓은 것 + 결산 때 쌓을 것)이 한도(받을 돈 × 한도율)를 넘으면 넘는 몫은 비용이 아니다(법인세법 34조).
  if (a.badDebt) out.push(badDebtAdjustment(a.badDebt, st.year));
  return out;
}

const NO_PRIOR = "작년 신고서가 없어 0원으로 봄";

function depAdjustment(st: Statements, assets: DepAsset[], scope: Scope): Adjustment {
  const part = scope.yearEnd ? 1 : 1 / annualFactor(st);
  let book = 0, tax = 0;
  const rows: string[] = [];
  for (const x of assets) {
    // 취득가를 모르는 자산(작년 전에 산 자산을 누계액으로만 본 것)은 한도를 셀 수 없어 장부 그대로 둔다.
    const lim = x.cost > 0 && x.life > 0 ? straightIn(x.cost, x.life, x.acquired, st.year, x.before) : x.annual;
    book += x.annual * part; tax += Math.min(x.annual, lim) * part;
    rows.push(`${asIs(x.name)} ${wonT(x.annual)} · 한도 ${wonT(lim)}${x.cost > 0 ? `(취득가 ${wonT(x.cost)} ÷ ${x.life}년)` : "(취득가 모름 → 장부 그대로)"}`);
  }
  const b = Math.round(book), t = Math.round(tax), add = b - t;
  return {
    id: "depreciation", name: "감가상각비(승용차 말고 다른 자산)", plain: "자산마다 내용연수로 정한 한도까지만 올해 비용이고, 넘게 상각한 몫은 뒤 해에 한도가 남을 때 비용이 됩니다.",
    // 한도는 정액으로 셌다. 장부의 상각 방법(정액·정률)을 알 수 없으므로 넘는 몫은 예상에 넣지 않고 확인을 받는다(정률이면 한도가 더 큼, 법인세법 시행령 26조).
    amount: add, include: add <= 0, status: add > 0 ? "확인 필요" : "넣음",
    why: `${scope.yearEnd ? "한 해" : `1~${st.months}월`} 자산별 장부 상각비와 세법 한도(정액으로 셈): ${rows.join(", ")}.${add > 0 ? "\n장부가 정률법이면 한도가 더 커서 넘지 않을 수 있어 법인세 예상에는 넣지 않았습니다(세무사 확인)." : ""}`,
    ref: { law: "법인세법", jo: 23 }, lines: [],
    side: [{ key: "depreciation", name: "감가상각비(승용차 말고 다른 자산)", plain: "자산 종류별 내용연수로 정한 한도까지 비용", book: b, tax: t, diff: add, nature: "다음 해로 넘어감",
      carry: { open: 0, openFrom: NO_PRIOR, add, use: 0, close: add } }],
  };
}

function badDebtAdjustment(d: { set: number; allowance: number; limit: number }, year: number): Adjustment {
  const book = Math.round(d.allowance + d.set), limit = Math.round(d.limit), over = Math.max(0, book - limit);
  return {
    id: "baddebt", name: "대손충당금 한도", plain: "받을 돈 중 떼일 것에 대비해 쌓는 충당금은 받을 돈의 일정 비율까지만 비용입니다.",
    amount: over, include: over === 0, status: over ? "확인 필요" : "넣음",
    why: over ? `쌓인 충당금 ${wonT(book)}이 한도 ${wonT(limit)}보다 ${wonT(over)} 많습니다. 작년에 이미 한도를 넘어 신고했는지에 따라 달라 합계에 넣지 않았습니다(세무사 확인).`
      : `쌓인 충당금 ${wonT(book)}(이미 쌓은 ${wonT(d.allowance)} + 결산 때 쌓을 ${wonT(d.set)})이 한도 ${wonT(limit)} 안입니다.`,
    ref: { law: "법인세법", jo: 34 }, lines: [],
    side: [{ key: "baddebt", name: "대손충당금", plain: `받을 돈의 ${pctT(rule<number>("대손충당금률", year).value)}(또는 실제로 떼인 비율)까지 비용`, book, tax: limit, diff: over ? null : 0, nature: "다음 해로 넘어감",
      carry: { open: 0, openFrom: NO_PRIOR, add: 0, use: 0, close: 0 } }],
  };
}

/** 승용차 해마다 남은 금액. 한도와 넘은 몫·돌아오는 몫은 차마다(법인세법 27조의2: 1대마다) 세고 해마다 합친다.
 *  올해 줄은 이 계산(now), 앞 해는 대장으로 센 것, 뒤 해는 지금 차가 그대로일 때 예상. 올해 남은 금액이 대장 계산과 다르면 차마다 남은 몫의 비율로 나눠 이어 간다. */
function carYears(assets: CarAsset[], year: number, now: { book: number; limit: number; add: number; use: number; open: number } | null): CarryYear[] {
  const cap = (a: CarAsset, y: number) => carDepCap(a.acquired, Math.min(y, year));   // 뒤 해 한도는 올해 값으로 봄
  const cars = assets.map((a) => ({ a, start: Number(a.acquired.slice(0, 4)), done: 0, close: 0 }));
  const first = Math.min(...cars.map((c) => c.start));
  const out: CarryYear[] = [];
  for (let y = first; y < year + 80; y++) {
    let book = 0, limit = 0, add = 0, use = 0, months = 0;
    for (const c of cars) {
      if (y < c.start) continue;
      const m = monthsIn(c.a.acquired, y);
      const dep = straightIn(c.a.cost, c.a.life, c.a.acquired, y, c.done);
      c.done += dep;
      const lim = cap(c.a, y) * (dep > 0 ? m : 12) / 12;   // 상각이 끝난 뒤에도 그 차 한도만큼 해마다 돌아온다
      const over = Math.max(0, Math.round(dep - lim));
      const back = over ? 0 : Math.min(c.close, Math.round(lim - dep));
      c.close += over - back;
      book += dep; limit += dep > 0 || back > 0 ? lim : 0; add += over; use += back; months = Math.max(months, dep > 0 ? m : 12);
    }
    let close = cars.reduce((n, c) => n + c.close, 0);
    if (y === year && now) {
      const want = now.open + now.add - now.use;
      // 대장 계산과 올해 실제(입력·운행 비율)가 다르면 차마다 남은 몫의 비율로 맞춘다(남은 게 없으면 첫 차에).
      if (close > 0) for (const c of cars) c.close = want * c.close / close; else if (cars[0]) cars[0].close = want;
      close = want;
      out.push({ year: y, months, when: "올해", book: Math.round(now.book), limit: Math.round(now.limit), add: now.add, use: now.use, close });
      continue;
    }
    if (y > year && close <= 0 && book === 0 && use === 0) break;
    out.push({ year: y, months, when: y < year ? "지난 해" : y === year ? "올해" : "예상", book: Math.round(book), limit: Math.round(limit), add, use, close: Math.round(close) });
  }
  return out;
}

function carAdjustment(st: Statements, yearCost: YearCost, c: CarInfo | undefined, scope: Scope): Adjustment {
  const { sum: carSum, lines: car } = yearCost((l) => isCode(l.account, "vehicleCost"));
  // 한도는 차마다 산 날로 정한다(2027년부터 산 차는 더 작음).
  const capOf = (acquired?: string) => carDepCap(acquired ?? null, st.year);
  const cars = c?.perCar?.length ? c.perCar : (c?.months.length ? c.months : [12]).map((m, i) => ({ months: m, acquired: c?.acquired?.[i] }));
  const capText = [...new Set(cars.map((x) => capOf(x.acquired)))].map((x) => wonT(x)).join("·");
  const hasNew = cars.some((x) => capOf(x.acquired) !== capOf());
  const costCap = rule<number>("승용차비용한도_기록없음", st.year).value;
  const base = {
    id: "car", name: "업무용 승용차 비용 한도", plain: `승용차는 감가상각비가 1대 연 ${capText}까지만 비용이고, 운행기록부가 없으면 차 비용이 1대 연 ${wonT(costCap)}까지만 비용입니다.`,
    ref: { law: "법인세법", jo: 27, sub: 2 } as ArticleRef, lines: car.map((l) => taxLineRef(l, plValue(l))).sort(byAmount),
  };
  const sideOf = (book: number | null, tax: number | null, diff: number | null, cost: number | null, costTax: number | null, costDiff: number | null, carry?: Carry): SideRow[] => [
    { key: "car-dep", name: "업무용 승용차 감가상각비", plain: `1대 연 ${capText}까지만 올해 비용, 넘은 몫은 뒤 해로`, book, tax, diff, nature: "다음 해로 넘어감", ...(carry ? { carry } : {}) },
    { key: "car-cost", name: "업무용 승용차 차 비용 전체(감가상각비 포함)", plain: "운행기록부가 있으면 전부, 없으면 감가상각비까지 합친 차 비용이 1대 연 한도까지 인정", book: cost, tax: costTax, diff: costDiff, nature: "올해로 끝" },
  ];
  const ask = (why: string): Adjustment => ({ ...base, amount: null, include: false, status: "확인 필요", why, side: sideOf(null, null, null, null, null, null) });
  if (c?.kind === "승용차 아님") return { ...base, amount: 0, include: true, status: "넣음", why: "장부의 차량은 승용차가 아니라고 답함(화물차·9인승 이상 등은 한도 없음).", side: sideOf(null, null, 0, null, null, 0) };
  if (!c || c.dep === null) return ask("장부에 차량운반구가 있습니다. 차의 한 해 감가상각비를 알 수 없어 계산하지 못했습니다(고정자산관리대장을 모으거나 감가상각비를 입력해 주세요).");
  const pr = c.prior && c.prior.carOver > 0 ? c.prior : null;
  // 답이 없으면 작년 신고서로 본다: 승용차상각초과가 있으면 승용차, 과세표준 − 장부세전이익 = 승용차상각초과면 다른 차 비용을 더하지 않았으니 운행기록부가 있었던 것.
  const kind = c.kind ?? (pr ? "승용차" : null);
  const priorLog = pr && Math.abs(pr.base - pr.bookPretax - pr.carOver) <= 1;
  const log = c.log ?? (priorLog ? "예" : null);
  const sure = !!c.kind && !!c.log;
  const part = scope.yearEnd ? 1 : 1 / annualFactor(st);
  const months = c.months.length ? c.months : [12];
  const depLimit = cars.reduce((n, x) => n + capOf(x.acquired) * x.months / 12, 0) * part;
  const costLimit = months.reduce((n, m) => n + costCap * m / 12, 0) * part;
  const dep = c.dep * part;
  const cost = carSum + dep;
  const ratio = log === "아니오" ? Math.min(1, costLimit / Math.max(1, cost)) : 1;
  const nonBiz = Math.round(cost * (1 - ratio));
  const bizDep = dep * ratio;
  // 한도는 1대마다(법인세법 27조의2): 차별 목록이 있으면 차마다 넘은 몫만 더한다. 없으면(직접 입력·묶음) 합계로 본다.
  const per = c.perCar?.length ? c.perCar : null;
  const over = per ? Math.max(0, Math.round(per.reduce((n, x) => n + Math.max(0, x.dep * part * ratio - capOf(x.acquired) * x.months / 12 * part), 0)))
    : Math.max(0, Math.round(bizDep - depLimit));
  // 작년까지 넘어온 감가상각비: 작년 신고서 값이 먼저, 없으면 고정자산관리대장·장부의 차로 센다(취득한 해부터 해마다 한도 넘은 몫).
  const assets = c.assets?.filter((x) => x.cost > 0 && x.life > 0 && /^\d{8}$/.test(x.acquired)) ?? [];
  const fromAssets = assets.length ? (carYears(assets, st.year, null).filter((y) => y.year < st.year).at(-1)?.close ?? 0) : null;
  const carryIn = typeof c.carryIn === "number" ? Math.max(0, c.carryIn) : fromAssets ?? 0;
  const openFrom = typeof c.carryIn === "number" ? "작년 신고서(승용차 상각 한도 초과 누계)" : fromAssets !== null ? "고정자산관리대장·장부의 차로 계산(작년 신고서로 확인 안 됨)" : NO_PRIOR;
  // 올해 비용으로 돌리는 몫은 작년 신고서로 확인된 이월분에서만(대장으로 센 것은 남은 금액 표시에만, 법인세 예상에 넣지 않음).
  const room = over ? 0 : Math.max(0, Math.round(depLimit - bizDep));
  const confirmedIn = typeof c.carryIn === "number" ? carryIn : 0;
  const back = Math.min(confirmedIn, room);
  const couldBack = typeof c.carryIn === "number" ? 0 : Math.min(carryIn, room);
  const amount = nonBiz + over - back;
  const when = scope.yearEnd ? "한 해" : `1~${st.months}월(한 해의 ${pctT(part)})`;
  const parts = [
    per ? `${when} 차마다 감가상각비 − 한도(대당 ${capText} × 보유 월/12${scope.yearEnd ? "" : " × 지난 기간"}) · 차마다 상각비와 보유 월: ${per.map((x) => `${wonT(x.dep * part)}(${cnt(x.months)}달)`).join(", ")} · 넘은 금액 합 ${wonT(over)}`
      : `${when} 차 감가상각비 ${wonT(dep)} − 한도 ${wonT(depLimit)}(대당 ${capText} × 보유 월 ${months.join("·")}/12${scope.yearEnd ? "" : " × 지난 기간"}) = 넘은 금액 ${wonT(over)}`,
    log === "아니오" ? `운행기록부가 없어 차 비용 ${wonT(cost)}(차량유지비 + 감가상각비) 중 ${wonT(costLimit)}까지만 업무용 → ${wonT(nonBiz)}을 더함` : "운행기록부가 있어 차 비용은 모두 업무용으로 봄",
    hasNew ? "2027년부터 산 차는 한도가 줄었고(법인세법 27조의2), 전기·수소차면 10,000,000원이라 세무사 확인 필요" : "",
    back ? `한도가 남아 작년에 넘어온 감가상각비 ${wonT(back)}을 비용으로 돌림` : "",
    carryIn ? `작년까지 넘어온 감가상각비 ${wonT(carryIn)}(${openFrom})` : "",
    !c.kind ? `승용차인지 답이 없어 ${pr ? "작년 신고서에 승용차 감가상각 한도 초과가 있어 승용차로 봄" : "승용차로 봄"}` : "",
    !c.log ? (priorLog ? "운행기록부 답이 없어 작년 신고서(과세표준 − 장부 세전이익 = 승용차 상각 초과)로 운행기록부가 있었다고 봄" : "운행기록부 답이 없어 있다고 보고 계산함") : "",
  ].filter(Boolean);
  if (couldBack > 0) parts.push(`작년 신고서로 확인되면 올해 이월분 ${wonT(couldBack)}을 비용으로 돌릴 수 있습니다(대장으로 센 이월분이라 법인세 예상에는 넣지 않음)`);
  const confident = sure || (kind === "승용차" && log !== null);
  const bd = Math.round(bizDep), cs = Math.round(cost);
  const carry: Carry = { open: carryIn, openFrom, add: over, use: back, close: carryIn + over - back,
    ...(scope.yearEnd && assets.length ? { years: carYears(assets, st.year, { book: bizDep, limit: depLimit, add: over, use: back, open: carryIn }) } : {}) };
  return { ...base, amount, include: confident, status: confident ? "넣음" : "확인 필요", why: parts.join(". ") + ".",
    side: sideOf(bd, bd - over + back, over - back, cs, cs - nonBiz, nonBiz, carry) };
}

export interface CreditUse {
  id: string; amount: number; minTax: boolean;
  /** 이름(표에 보일 것). */
  name?: string;
  /** 감면(못 쓰면 사라짐)인가. 아니면 공제(못 쓴 것은 다음 해로 넘어감, 조특법 144조). */
  reduction?: boolean;
  /** 쓴 금액에 농어촌특별세 20%가 붙는가(농특세법 5조, 중소기업 특별감면·창업감면·연구개발비 공제 등은 붙지 않음). */
  nong?: boolean;
  /** 익금불산입(수입배당금 등): 세액이 아니라 과세표준에서 뺀다(법인세법 18조의2, 코덱스 검토 H01). */
  exclusion?: boolean;
}
export interface CreditLine { id: string; name: string; amount: number; used: number; reduction: boolean; nong: boolean; minTax: boolean }
export interface TaxEstimate {
  yearEnd: boolean; year: number;
  pretax: number; added: number; carryLoss: number; base: number;
  /** 넘어온 이월결손금(입력)·올해 새로 생긴 결손금(세법 이익이 음수일 때). */
  carryLossIn: number; newLoss: number;
  computed: number; credits: number; afterCredits: number; minTaxFloor: number;
  /** 농어촌특별세(쓴 공제의 20%). */
  nong: number;
  /** 최저한세 때문에 못 써서 다음 해로 넘어가는 공제. */
  carryNext: number;
  creditLines: CreditLine[];
  local: number; prepaid: number; payable: number;
  /** 익금불산입(세법상 수익 아님, 과세표준에서 뺀 금액). */
  exclusion: number;
  /** 법인세 등(총부담세액) = 감면·공제 뒤 법인세 + 지방소득세 + 농어촌특별세(사용자 2026-12-02 기준. 선납 여부와 상관없는 한 해 세금). */
  taxTotal: number;
  /** 당기순이익 = 세전이익 − 법인세 등. */
  netIncome: number;
  dep: { booked: number; year: number; adj: number; source: DepSource | null; why: string };
  /** 계산 줄. key 는 줄 이름(화면에서 고른 줄), plain 은 회계를 모르는 사람이 읽는 풀이(결산 화면 오른쪽 「선택한 항목」, 2026-12-17 코덱스 04). */
  steps: { key: string; label: string; amount: number; note: string; plain: string }[];
}

/** 감가상각비: 올해 장부에 넣은 것(기준일까지)과 한 해 금액(fixedassets.ts chooseDepreciation 이 고름). */
/** 두 계산(지금까지·연말 예상, 전체·영업외수익 제외)의 줄을 이름(key)으로 짝짓는다. 한쪽에만 있는 줄(익금불산입 등)은
 *  그 쪽의 앞 줄 바로 뒤에 넣는다. 줄 순서(steps[i])로 짝지으면 아래 줄이 한 칸씩 밀린다(리뷰 2026-12-17). 표마다 이것 하나만 쓴다. */
export type Step = TaxEstimate["steps"][number];
export function pairSteps(a: Pick<TaxEstimate, "steps">, b: Pick<TaxEstimate, "steps">): { key: string; label: string; plain: string; a?: Step; b?: Step }[] {
  const keys = a.steps.map((s) => s.key);
  b.steps.forEach((s, i) => { if (!keys.includes(s.key)) keys.splice(i ? keys.indexOf(b.steps[i - 1]!.key) + 1 : 0, 0, s.key); });
  return keys.map((key) => {
    const x = a.steps.find((s) => s.key === key), y = b.steps.find((s) => s.key === key), o = (x ?? y)!;
    return { key, label: o.label, plain: o.plain, a: x, b: y };
  });
}

export interface DepInput { booked: number; annual: number | null; source: DepSource; why: string;
  /** 한 해 감가상각 속도(한 해 금액을 모르거나 작년 장부일 때): 1월은 최근 1년 장부 합. 없으면 올해 장부 × 12 ÷ 지난 달. */
  pace?: number }
export function depreciationInput(st: Statements, lines: JournalLine[], c: Pick<DepChoice, "annual" | "source" | "why">): DepInput {
  const booked = bookedDepreciation(yearLines(st, lines));
  return { booked, annual: c.annual, source: c.source, why: c.why };
}

/** 최저한세가 걸리는 감면·공제를 얼마나 썼고 얼마를 더 쓸 수 있나(산출세액 − 이미 쓴 것 − 꼭 내야 하는 최소 세금).
 *  최저한세가 안 걸리는 공제(연구·인력개발비 등)는 이 한도를 줄이지 않는다. 다만 남은 법인세보다 더 뺄 수는 없다. */
/** 당기순이익을 셀 때 세전이익에서 빼는 세금. 셈(netIncome)과 풀이 글(netWhy)이 이 목록 하나를 쓴다(문제 분석 6-4). */
export const netParts = (e: Pick<TaxEstimate, "afterCredits" | "local" | "nong">): [string, number][] => [["법인세", e.afterCredits], ["법인지방소득세", e.local], ["농어촌특별세", e.nong]];
export const netWhy = (e: Pick<TaxEstimate, "pretax" | "afterCredits" | "local" | "nong">): string =>
  `세전이익 ${wonT(e.pretax)}${netParts(e).map(([k, v]) => (v || k !== "농어촌특별세" ? ` − ${k} ${wonT(v)}` : "")).join("")}`;
export const minTaxRoom = (e: Pick<TaxEstimate, "creditLines" | "computed" | "afterCredits" | "minTaxFloor">) => {
  const used = e.creditLines.filter((c) => c.minTax).reduce((n, c) => n + c.used, 0);
  return { used, left: Math.max(0, Math.min(e.afterCredits, e.computed - used - e.minTaxFloor)) };
};

/**
 * 과세표준 = 세전이익 + 넣은 세무조정 − 이월결손금. 산출세액에서 감면 → 넘어온 공제 → 올해 공제 순으로 빼되(조특법 144조 이월공제 먼저),
 * 최저한세 대상(minTax)은 과세표준의 최저한세율 아래로 내리지 않는다. 못 쓴 공제는 다음 해로, 감면은 사라진다.
 * 농어촌특별세 = 쓴 공제 중 nong 인 것 × 20%. 지방소득세 = 감면 전 산출세액 × 기준표 비율(rules.ts localTax, 10원 아래 버림).
 * 2025 실제 신고서로 확인: 산출세액·최저한세·감면·고용공제·농특세·지방세 모두 신고서와 같음.
 */
export function estimateTax(st: Statements, adj: Adjustment[], o: Scope & { carryLoss?: number | null; credits?: CreditUse[]; sme?: boolean; dep?: DepInput; badDebt?: number; remain?: RemainSum; /** 장부에 아직 없지만 냈다고 직접 확인한 중간예납. */ paidOff?: number } = {}): TaxEstimate {
  // 연말 어림 = 장부 누계 + 남은 달 예상(remaining.ts). 남은 달 예상이 없으면 장부 그대로 — 손익을 12달로 늘리지 않는다
  // (늘리면 인트라넷에 등록되지 않은 일감까지 넣는 셈, 사용자 2026-12-17). 예전 「늘림」 값은 쓰지 않는다.
  const rm = o.yearEnd && o.remain && o.remain.method !== "늘림" ? o.remain : null;
  const fAll = scaleOf(st, o); // 감가상각비 한 해 금액을 모를 때 쓰는 「지금 속도로 12달」
  // 감가상각비는 결산 때 한꺼번에 넣는 회사가 많아 '지금 속도로 12달'이 맞지 않는다.
  // 한 해 금액(대장·장부 계산·직접 입력)을 알면 연말 = max(한 해 금액, 올해 장부), 지금까지 = max(올해 장부, 한 해 금액 × 지난 달/12).
  // 작년 장부만 알면 예전처럼 max(늘린 값, 작년, 올해 장부).
  const d = o.dep;
  const booked = d?.booked ?? 0;
  const depScaled = booked;       // 손익 줄에 이미 들어간 감가상각비(남은 달 예상에는 감가상각비가 없음)
  const depPace = d?.pace ?? booked * fAll;   // 1월(끝난 달 없음)은 최근 1년 장부의 감가상각비(build.ts trailingYear)
  const part = (st.elapsed ?? st.months) / 12;
  let depYear = o.yearEnd ? Math.max(depPace, booked) : depPace;   // 이미 넣은 장부보다 작게 되돌리지 않음
  if (d && d.annual !== null) {
    if (o.yearEnd) depYear = d.source === "작년 장부" ? Math.max(depPace, booked, d.annual) : Math.max(d.annual, booked);
    else if (d.source !== "작년 장부") depYear = Math.max(booked, Math.round(d.annual * part));
  }
  const depAdj = Math.round(depScaled - depYear);
  // 대손충당금: 결산 때 쌓기로 고를 때만(사용자 결정 2026-12-01, 기본은 빼지 않음) 감가상각비처럼 지금까지·연말 예상 모두에서 뺀다(사용자 2026-12-28).
  const badDebt = Math.max(0, Math.round(o.badDebt ?? 0));
  const rmPretax = rm ? opProfitCogs(rm) : 0;
  const pretax = Math.round(st.pretax) + rmPretax + depAdj - badDebt;
  const added = adj.filter((x) => x.include).reduce((n, x) => n + (x.amount ?? 0), 0);
  const sme = o.sme !== false;
  // 익금불산입은 각 사업연도 소득에서 빼고(이월결손금 앞), 감면·공제 줄에는 넣지 않는다.
  const exclusion = Math.round((o.credits ?? []).filter((c) => c.exclusion && c.amount > 0).reduce((n, c) => n + c.amount, 0));
  const rawIncome = pretax + added - exclusion;
  const income = Math.max(0, rawIncome);
  // 이월결손금 공제 한도: 중소기업은 소득의 100%, 그 밖은 80%(법인세법 13조).
  const lossCap = income * (sme ? 1 : rule<number>("이월결손금공제율_일반", st.year).value);
  const carryLoss = Math.max(0, Math.min(o.carryLoss ?? 0, Math.floor(lossCap)));
  const base = Math.max(0, income - carryLoss);
  const computed = corpTax(base, st.year);
  const floor = sme ? Math.round(base * rule<number>("최저한세율", st.year).value)
    : progressive(base, rule<[number, number][]>("최저한세율_일반", st.year).value);
  const cs = (o.credits ?? []).filter((c) => c.amount > 0 && !c.exclusion);
  // 쓰는 순서: 최저한세 대상 감면 → 넘어온 공제(carry) → 올해 공제 → 최저한세 대상 아닌 것.
  const rank = (c: CreditUse) => (!c.minTax ? 3 : c.reduction ? 0 : c.id === "carry" ? 1 : 2);
  const ordered = [...cs].sort((a, b) => rank(a) - rank(b));
  const floorCap = Math.min(floor, computed);
  let tax = computed;
  const creditLines: CreditLine[] = ordered.map((c) => {
    const room = c.minTax ? Math.max(0, tax - floorCap) : Math.max(0, tax);
    const used = Math.min(Math.round(c.amount), room);
    tax -= used;
    return { id: c.id, name: c.name ?? c.id, amount: Math.round(c.amount), used, reduction: !!c.reduction, nong: !!c.nong, minTax: c.minTax };
  });
  tax = Math.max(0, Math.round(tax));
  const carryNext = creditLines.filter((c) => !c.reduction).reduce((n, c) => n + c.amount - c.used, 0);
  const nong = Math.floor(creditLines.filter((c) => c.nong).reduce((n, c) => n + c.used, 0) * rule<number>("농어촌특별세율", st.year).value);
  // 법인지방소득세는 과세표준에 따로 세율을 매기는 독립세라 법인세 감면·공제가 적용되지 않는다 → 감면 전 산출세액 × 기준표 비율(10원 아래 버림).
  const local = localTax(computed, st.year);
  const prepaid = Math.max(0, st.prepaidTax);
  const paidOff = o.paidOff ?? 0;
  const payable = payWon(tax - prepaid - paidOff) + payWon(nong) + local;   // 낼 금액은 세금마다 10원 아래 버림(지방소득세는 이미 버림)
  const brackets = rule<[number, number][]>("법인세율", st.year).value;
  const taxTotal = tax + local + nong, netIncome = netParts({ afterCredits: tax, local, nong }).reduce((n, [, v]) => n - v, pretax);
  const usedSum = computed - tax;
  const lost = creditLines.filter((c) => c.reduction).reduce((n, c) => n + c.amount - c.used, 0);
  const depNote = !d ? "장부 그대로"
    : d.annual === null ? `${d.why}`
    : o.yearEnd ? `한 해 ${wonT(depYear)}(${d.source}: ${d.why}) − 장부에 이미 넣은 값 ${wonT(depScaled)}`
    : d.source === "작년 장부" ? "장부 그대로(작년 장부만 있어 지금까지 항목은 수정하지 않음)"
    : `한 해 ${wonT(d.annual)} × 지난 ${cnt(Math.round((st.elapsed ?? st.months) * 100) / 100)}달/12 − 장부 ${wonT(booked)}(${d.source})`;
  return {
    yearEnd: !!o.yearEnd, year: st.year, pretax, added, exclusion, carryLoss, base, computed,
    carryLossIn: Math.max(0, o.carryLoss ?? 0), newLoss: Math.max(0, -Math.round(rawIncome)),
    credits: usedSum, afterCredits: tax, minTaxFloor: floor, nong, carryNext, creditLines, local, prepaid, payable, taxTotal, netIncome,
    dep: { booked, year: Math.round(depYear), adj: depAdj, source: d?.source ?? null, why: d?.why ?? "" },
    steps: [
      ...plRows(st, rm),
      { key: "dep", plain: "차량·장비처럼 여러 해 쓰는 자산의 값을 쓰는 해마다 나눠 비용으로 넣는 것입니다. 결산 때 넣을 몫을 미리 반영합니다.", label: "± 감가상각비(결산 때 반영할 것)", amount: depAdj, note: depNote },
      { key: "baddebt", plain: "못 받을 수도 있는 매출채권에 대비해 비용으로 쌓는 금액입니다. 「쌓음」을 고를 때만 이익에서 뺍니다.", label: "− 대손상각비(충당금 설정)", amount: -badDebt + 0, note: badDebt ? `결산 때 쌓기로 고름: 매출채권 × ${pctT(rule<number>("대손충당금률", st.year).value)} − 이미 쌓은 것` : o.badDebt === undefined ? "쌓지 않음으로 계산(「쌓음」을 고르면 이익에서 뺌)" : "이미 한도만큼 쌓아 더 뺄 금액 없음" },
      { key: "pretax", plain: "법인세를 빼기 전의 이익입니다. 장부(회계) 기준 이익이고, 세금 계산은 여기서 시작합니다.", label: "= 세전이익", amount: pretax, note: rm ? `1~${st.months}월 장부 ${wonT(st.pretax)}${rm.months ? `\n+ 남은 몫 예상 ${wonT(rmPretax)}` : ""}${depAdj || badDebt ? " + 위 두 결산 줄" : ""}`
        : o.yearEnd ? `1~${st.months}월 장부 그대로(남은 달 예상 없음, 12달로 늘리지 않음)${depAdj || badDebt ? " + 위 두 결산 줄" : ""}` : `1~${st.months}월 누계(법인세 계정 제외)${depAdj ? " + 감가상각비 줄" : ""}${badDebt ? " + 대손상각비 줄" : ""}` },
      { key: "adj", plain: "장부에는 비용이지만 세법이 비용으로 인정하지 않는 몫(접대비 한도를 넘은 금액 등)을 이익에 다시 더합니다. 항목은 이 줄을 펴면 있습니다.", label: "+ 세무조정(반영한 것)", amount: added, note: "'확인 필요'는 제외" },
      ...(exclusion ? [{ key: "exclusion", plain: "장부에는 수익이지만 세법은 수익으로 보지 않아 세금 계산에서 빼는 금액입니다.", label: "− 익금불산입", amount: -exclusion, note: (o.credits ?? []).filter((c) => c.exclusion && c.amount > 0).map((c) => `${c.name ?? c.id} ${wonT(c.amount)}`).join(", ") }] : []),
      { key: "carryLoss", plain: "앞 해에 난 손실 중 아직 쓰지 않은 것을 올해 이익에서 빼 줍니다(생긴 해에 따라 10년·15년 안, 일반 기업은 한도 있음).", label: "− 이월결손금", amount: -carryLoss + 0, note: carryLoss ? "입력한 값" : "없음 또는 미확인" },
      { key: "base", plain: "세율을 곱하는 금액입니다. 세전이익에 세무조정을 더하고 익금불산입·이월결손금을 뺀 값입니다.", label: "= 과세표준", amount: base, note: "" },
      { key: "computed", plain: "과세표준에 법인세율을 구간별로 곱한 세금입니다. 감면·공제를 빼기 전 금액입니다.", label: `산출세액(${rateLabel(brackets, base)})`, amount: computed, note: `${st.year}년 세율 구간` },
      { key: "credits", plain: "고용을 늘리거나 투자한 회사 등에 세금에서 직접 빼 주는 금액입니다. 대부분은 최저한세보다 아래로 뺄 수 없습니다(연구·인력개발비 등 예외).", label: "− 감면·공제", amount: -usedSum + 0, note: creditLines.length ? `${creditLines.map((c) => `${c.name} ${wonT(c.used)}`).join(", ")}${creditLines.some((c) => c.minTax) ? ` · 최저한세(${sme ? `중소기업 ${pctT(rule<number>("최저한세율", st.year).value)}` : "일반 기업"}) ${wonT(floor)} 아래로는 못 내림` : ""}${carryNext ? ` · 못 쓴 공제 ${wonT(carryNext)}은 다음 해로` : ""}${lost ? ` · 못 쓴 감면 ${wonT(lost)}은 사라짐` : ""}` : "반영한 감면·공제 없음" },
      { key: "nong", plain: "일부 공제(고용·투자 공제 등)를 받으면 받은 금액의 일정 비율을 따로 내는 세금입니다.", label: "+ 농어촌특별세", amount: nong, note: nong ? `쓴 고용·투자 공제 등의 ${pctT(rule<number>("농어촌특별세율", st.year).value)}` : "붙는 공제를 사용하지 않음" },
      { key: "local", plain: "법인세와 함께 지방자치단체에 따로 신고·납부하는 세금입니다. 과세표준에 지방세율(법인세율의 10분의 1)을 곱하고, 법인세 감면·공제는 적용되지 않습니다.", label: "+ 지방소득세", amount: local, note: `감면·공제 전 산출세액의 ${pctT(corpLocalRate(st.year))}(지방소득세에는 법인세 감면·공제가 적용되지 않음)` },
      { key: "prepaid", plain: "올해 이미 낸 세금입니다(8월 중간예납, 이자를 받을 때 떼인 원천세). 신고 때 낼 세금에서 뺍니다.", label: "− 기납부 세금(선납세금)", amount: -prepaid, note: "중간예납·이자 원천징수" },
      ...(paidOff ? [{ key: "paidOff", plain: "납부 일정에서 냈다고 직접 확인했지만 장부에는 아직 전표가 없는 중간예납입니다. 전표가 들어오면 이 줄은 없어지고 위 기납부 세금에 들어갑니다.", label: "− 직접 확인한 중간예납(장부에 아직 없음)", amount: -paidOff, note: "납부 일정에서 확인" }] : []),
      { key: "payable", plain: "한 해 세금(법인세 등)에서 이미 낸 세금을 뺀 금액입니다. 신고 때 더 낼 것으로 보는 금액이고, 음수면 환급세액입니다.", label: "= 추가 납부세액", amount: payable, note: payable < 0 ? "환급세액" : "" },
      { key: "taxTotal", plain: "이미 낸 세금까지 합친 올해 한 해 세금 전부입니다. 당기순이익을 셀 때 뺍니다.", label: "− 법인세 등(법인세 + 지방소득세 + 농어촌특별세)", amount: -taxTotal + 0, note: "감면·공제 뒤 법인세 + 지방소득세 + 농어촌특별세. 기납부 세금도 들어간 한 해 세금" },
      { key: "net", plain: "세금을 다 뺀 뒤 남는 올해 이익입니다. 배당·잉여금 판단에 씁니다.", label: "= 당기순이익(세전이익 − 법인세 등)", amount: netIncome, note: "" },
    ],
  };
}

/** 회계·세법 나란히 합계: 넣은 항목의 차이 합. 법인세 「+ 세무조정」 줄(estimateTax added)과 같은 값. */
export const sideTotal = (adj: Adjustment[]) => adj.filter((x) => x.include).reduce((n, x) => n + x.side.reduce((m, s) => m + (s.diff ?? 0), 0), 0);

/** 세금 계산에서 넘어가는 두 가지: 이월결손금(과세표준에서 뺌)·세액공제 이월(세액에서 뺌). 법인세 예상 결과(e)에서 그대로 읽는다. */
export function carryRows(e: TaxEstimate): SideRow[] {
  const cin = e.creditLines.find((c) => c.id === "carry");
  const open = cin?.amount ?? 0, used = cin?.used ?? 0;
  return [
    { key: "carry-loss", name: "이월결손금", plain: "앞 해 손실은 15년 안에 이익에서 뺌", book: null, tax: null, diff: -e.carryLoss + 0, nature: "다음 해로 넘어감",
      carry: { open: e.carryLossIn, openFrom: e.carryLossIn ? "입력한 값" : "없음 또는 미확인", add: e.newLoss, use: e.carryLoss, close: e.carryLossIn - e.carryLoss + e.newLoss } },
    { key: "carry-credit", name: "세액공제 이월", plain: "최저한세로 못 쓴 공제는 10년 안에 뒤 해 세금에서 뺌", book: null, tax: null, diff: null, nature: "다음 해로 넘어감",
      carry: { open, openFrom: cin ? "작년 신고서(공제 이월)" : "없음 또는 미확인", add: Math.max(0, e.carryNext - (open - used)), use: used, close: e.carryNext } },
  ];
}

/** 세전이익까지의 손익 줄(장부 누계 + 남은 몫 예상). 매입은 매출원가·판관비에 들어 있다. */
function plRows(st: Statements, rm: RemainSum | null = null): TaxEstimate["steps"] {
  const r = (n: number) => Math.round(n);
  const note = `1~${st.months}월 장부 누계`;
  const plus = (book: number, more: number, what: string) => (rm && rm.months ? `1~${st.months}월 장부 ${wonT(book)}\n+ 남은 몫 예상 ${wonT(more)}(${what})` : null);
  const x = rm ?? { revenue: 0, cogs: 0, sga: 0 };
  return [
    { key: "revenue", plain: "올해 판 금액입니다. 장부 매출(세금계산서 기준)을 씁니다.", label: "매출", amount: r(st.revenue) + x.revenue, note: plus(st.revenue, x.revenue, "견적 − 장부 매출") ?? note },
    { key: "cogs", plain: "매출을 만들려고 직접 쓴 비용입니다(외주·제작 등).", label: "− 매출원가", amount: -(r(st.cogs) + x.cogs), note: plus(st.cogs, x.cogs, cogsHow(rm?.costBasis)) ?? "외주·제작 등 원가 계정(451~799)" },
    { key: "sga", plain: "회사를 꾸리는 데 쓴 비용입니다(급여·임차료 등).", label: "− 판관비", amount: -(r(st.sga) + x.sga), note: plus(st.sga, x.sga, `${rm ? sgaHow(rm) : ""}, 감가상각비 제외`) ?? "급여·임차료 등(800~900)" },
    { key: "operating", plain: "매출에서 매출원가와 판관비를 뺀, 본업으로 번 이익입니다.", label: "= 영업이익", amount: r(st.operating) + opProfitCogs(x), note: "" },
    { key: "nonOpIn", plain: "본업 밖에서 생긴 수익입니다(이자수익 등).", label: "+ 영업외수익", amount: r(st.nonOpIn), note: "이자수익 등" },
    { key: "nonOpOut", plain: "본업 밖에서 생긴 비용입니다(이자비용·기부금 등).", label: "− 영업외비용", amount: -r(st.nonOpOut), note: "이자비용·기부금 등(법인세 계정 제외)" },
  ];
}

/** 세율 구간 이름: 과세표준이 닿는 구간까지만(최소 둘째 구간까지). 예: 「2억 이하 10%, 넘는 금액 20%」. */
export function rateLabel(brackets: [number, number][], base: number): string {
  let n = brackets.findIndex(([hi]) => base <= hi) + 1;
  n = Math.max(2, n || brackets.length);
  return brackets.slice(0, n).map(([hi, r], i) => (i === 0 ? `${eokExact(hi)} 이하 ${pctT(r)}` : i === n - 1 ? `넘는 금액 ${pctT(r)}` : `${eokExact(hi)}까지 ${pctT(r)}`)).join(", ");
}
