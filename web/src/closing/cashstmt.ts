// 현금흐름표(직접법) — 통장(현금·예금 101~103) 줄이 있는 전표에서 상대 계정 줄마다 (대변 − 차변)을 그 줄 때문에 오간 돈으로 본다.
// 전표는 차변 = 대변이라 상대 줄을 다 더하면 통장 증감과 원 단위로 같다(옛 ceo_report/cashflow.py 와 같은 방식).
// 옛 프로그램과 다른 곳:
//   · 나누는 기준은 계정 코드와 거래처 코드(옛: 계정 이름·거래처 이름·적요). 카드사만 거래처 이름 모양 「카드사_끝번호」(calc/recurring.ts 와 같은 규칙).
//   · 미지급금·미지급비용 거래처가 급여인지 보수인지는 그 거래처 전표의 상대 줄로 가린다(급여 계정이 차변이면 급여, 예수금을 뗀 전표면 보수).
//   · 정기예금·적금은 만기와 상관없이 투자활동(옛: 만기 3개월 이내는 현금으로 봄). 사이트의 잔액이 정기예금을 뺀 통장 잔액이라 그대로 맞춘다(사용자 결정 2026-11-30).
// 이익 → 현금 맞추기(간접법): 장부 이익 + 받을 돈·줄 돈·미리 준 돈·맡아 둔 세금의 변화 = 본업 합계. 남는 차이는 「기타 자산·부채 증감」.
import { groupOf, inAny, inGroup, isCode, isCost, isFixedAsset, isNonCurrentAsset, kindOf, LOANS, OWED, openingToBalance, plSection, SALARY, TRADE_RECEIVABLE, type CodeSet } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import { cardCompanyOf, groupByVoucher, tradeKey } from "../calc/keys";
import { withoutClosingTransfer } from "./statements";

export type Section = "op" | "inv" | "fin";
export const ITEMS = [
  ["고객", "op", "매출대금 회수", "고객사에서 입금된 행사 대금입니다(부가세 포함)."],
  ["지원금", "op", "정부지원금 수령", "고용 지원 등 정부 지원 사업으로 입금된 금액입니다."],
  ["업체", "op", "외주·매입 대금 지급", "외주·장소·물품·인력 등 협력업체에 지급한 금액입니다(부가세 포함)."],
  ["카드", "op", "법인카드 대금 결제", "카드사에 결제한 금액입니다. 사용일이 아니라 결제일에 출금됩니다."],
  ["급여", "op", "급여 지급", "원천세·4대보험을 공제한 실지급액입니다."],
  ["보수", "op", "사업·기타소득 지급", "프리랜서·강사 등에게 지급한 용역 대가입니다(원천징수 후 금액)."],
  ["원천", "op", "4대보험·원천세 납부", "급여에서 공제한 세금·보험료와 회사 부담 보험료를 공단·세무서에 납부한 금액입니다."],
  ["세금", "op", "부가세·법인세 납부", "부가가치세(매출세액 − 매입세액)와 법인세 등의 납부액입니다."],
  ["이자낸", "op", "이자 지급", "차입금에 대해 지급한 이자입니다."],
  ["이자받", "op", "이자 수령", "예금·정기예금에서 받은 이자입니다."],
  ["기타", "op", "기타 영업활동", "은행 수수료·잡이익 등 소액 입출금입니다."],
  ["정기넣음", "inv", "정기예금·적금 가입", "보통예금에서 정기예금·적금으로 이체한 금액입니다. 회사 자산으로 남고 만기에 회수됩니다."],
  ["정기찾음", "inv", "정기예금·적금 만기·해지", "정기예금·적금이 만기·해지되어 보통예금으로 회수된 금액입니다."],
  ["보증금", "inv", "임차보증금 지급·회수", "사무실 등의 임차보증금입니다. 계약이 끝나면 회수합니다."],
  ["자산", "inv", "유형·무형자산 취득·처분", "비품·차량·시설 등 고정자산의 취득·처분 금액입니다."],
  ["투자기타", "inv", "기타 투자·대여", "보증금·예금 외에 외부에 예치하거나 대여한 금액입니다."],
  ["자본", "fin", "증자·배당", "주주의 자본금 납입액 또는 주주에게 지급한 배당금입니다."],
  ["대출받음", "fin", "차입금 차입", "금융기관에서 차입한 금액입니다. 상환 의무가 있습니다."],
  ["대출갚음", "fin", "차입금 상환", "차입금 원금 상환액입니다. 이자는 영업활동에 있습니다."],
  ["대표", "fin", "가수금 입금·반제", "대표이사 가수금의 입금 또는 반제(상환) 금액입니다."],
] as const;
export type CashKey = (typeof ITEMS)[number][0];
const SECTION = new Map<string, Section>(ITEMS.map(([k, s]) => [k, s]));

export const REC = [
  ["profit", "세전이익(장부)", "매출에서 비용을 제외한 장부상 이익입니다. 행사가 마감 월에 매출·비용을 인식합니다."],
  ["ar", "매출채권 증감", "매출로 인식했으나 미회수된 금액이 늘면 그만큼 현금이 적고, 줄면 그만큼 회수된 것입니다."],
  ["ap", "미지급금·미지급비용 증감", "비용으로 인식했으나 미지급한 금액이 늘면 현금은 그만큼 남아 있습니다."],
  ["pre", "선급금 증감", "협력업체에 선지급한 계약금이 늘면 현금이 먼저 나간 것이고, 비용으로 대체되어 줄면 더해 줍니다."],
  ["tax", "부가세·예수금 증감", "부가세예수금과 원천징수한 예수금은 납부 전까지 현금으로 남아 있습니다."],
] as const;
export type RecKey = (typeof REC)[number][0] | "other";

const AR: readonly CodeSet[] = [...TRADE_RECEIVABLE, "advanceReceived"];
const AP: readonly CodeSet[] = ["payable", "notesPayable", "accrued", "accruedExpense"];
const TAX_PAY: readonly CodeSet[] = ["vatReceivable", "prepaidTax", "vatPayable", "taxPayable"];
const TAX: readonly CodeSet[] = [...TAX_PAY, "withholding"];
const LENT: readonly CodeSet[] = ["shortSecurities", "shortLoanLent", "officerLoan"];

type Kind = "pl" | "cash" | "inv" | "fin" | "ar" | "ap" | "pre" | "tax" | "other";
function kindOfLine(code: string): Kind {
  if (groupOf(code) === null) return "other";
  const k = kindOf(code);
  if (inGroup(code, "cash")) return "cash";
  if (inAny(code, ["deposit", "leaseDeposit", ...LENT]) || isNonCurrentAsset(code)) return "inv";
  if (k === "자본" || inAny(code, ["suspense", ...LOANS])) return "fin";
  if (k === "매출" || k === "비용" || k === "영업외수익") return "pl";
  if (inAny(code, AR)) return "ar";
  if (isCode(code, "prepayment")) return "pre";
  if (inAny(code, TAX)) return "tax";
  if (inAny(code, AP)) return "ap";
  return "other";
}

interface Roles { payees: Set<string>; salary: Set<string>; fee: Set<string> }
/** 거래처 코드의 구실: 예수금 줄이 있는 거래처 = 납부처(공단·세무서), 미지급 거래처의 전표 상대 줄이 급여 계정이면 급여, 예수금을 뗐으면 보수. */
function rolesOf(vouchers: readonly (readonly JournalLine[])[]): Roles {
  const payees = new Set<string>(), sal = new Map<string, [number, number]>(), fee = new Set<string>();
  for (const ls of vouchers) {
    const salaryDebit = ls.reduce((n, l) => n + (inAny(l.account, SALARY) ? l.debit : 0), 0);
    const withheld = ls.some((l) => inGroup(l.account, "withholding") && l.credit > 0);
    for (const l of ls) {
      const t = tradeKey(l.tradeCode); if (!t) continue;
      if (inGroup(l.account, "withholding")) payees.add(t);
      if (inAny(l.account, OWED) && l.credit > 0) {
        const s = sal.get(t) ?? sal.set(t, [0, 0]).get(t)!;
        s[0] += l.credit; if (salaryDebit > 0) s[1] += l.credit; else if (withheld) fee.add(t);
      }
    }
  }
  const salary = new Set([...sal].filter(([, [all, s]]) => s * 2 >= all && s > 0).map(([t]) => t));
  for (const t of [...fee]) if (salary.has(t) || payees.has(t)) fee.delete(t);
  for (const t of payees) salary.delete(t);
  return { payees, salary, fee };
}

/** 통장 전표의 상대 줄 하나 → 현금 항목. x = 그 줄의 대변 − 차변(통장에 들어온 돈이면 +). */
export function itemOf(l: JournalLine, x: number, r: Roles): CashKey {
  const a = l.account, k = kindOf(a), t = tradeKey(l.tradeCode);
  if (inGroup(a, "deposit")) return x < 0 ? "정기넣음" : "정기찾음";
  if (isCode(a, "leaseDeposit")) return "보증금";
  if (isFixedAsset(a)) return "자산";
  if (inAny(a, LENT) || isNonCurrentAsset(a)) return "투자기타";
  if (k === "자본") return "자본";
  if (isCode(a, "suspense")) return "대표";
  if (inAny(a, LOANS)) return x > 0 ? "대출받음" : "대출갚음";
  if (inAny(a, AR) || k === "매출") return "고객";
  if (isCode(a, "subsidy")) return "지원금";
  if (isCode(a, "interestExpense")) return "이자낸";
  if (isCode(a, "interestIncome")) return "이자받";
  if (inAny(a, TAX_PAY) || plSection(a) === "법인세") return "세금";
  if (isCode(a, "withholding") || (t && r.payees.has(t))) return "원천";
  if (inAny(a, OWED)) {
    if (cardCompanyOf(l.tradeName)) return "카드";
    if (t && r.salary.has(t)) return "급여";
    if (t && r.fee.has(t)) return "보수";
    return "업체";
  }
  if (inAny(a, ["prepayment", "payable", "notesPayable"])) return "업체";
  if (inAny(l.account, SALARY)) return "급여";
  if (isCost(l.account)) return "업체";
  return "기타";
}

export interface Period {
  cash: Record<CashKey, number>; op: number; inv: number; fin: number; total: number;
  rec: Record<RecKey, number>;
}
/** 달별 줄: 세 칸·합계·달 말 잔액, cash = 그 달 항목별 금액(기간 Y.cash 와 같은 나눔). */
export interface MonthRow { month: number; op: number; inv: number; fin: number; total: number; /** 모르면 null(초기이월 없음). */ end: number | null; cash: Record<CashKey, number> }
export interface CashStatement {
  year: number; from: string; to: string;
  /** 기간 처음·끝 통장 잔액(초기이월 + 장부). 초기이월을 모르면 null(0원에서 세지 않음). 그때는 월말 잔액·정기예금도 null. */
  start: number | null; end: number | null;
  /** 끝 날의 정기예금·적금 잔액(통장 잔액에는 안 들어감). */
  deposit: number | null;
  Y: Period; months: MonthRow[];
  /** 처음 잔액 + 오간 돈 − 끝 잔액. 0 이어야 한다. */
  diff: number;
  /** 통장 줄만 있고 상대 계정 줄이 없는 전표(계좌 사이 이체가 아니어서 금액이 남는 것). 「그 밖」에 넣는다. */
  alone: { date: string; voucher: string; amount: number }[];
  /** 최근 석 달(자료가 모자라면 있는 만큼) 본업으로 나간 돈의 한 달 평균과 그 달 수. */
  spendMonthly: number; spendMonths: number;
}

const zeroCash = () => Object.fromEntries(ITEMS.map(([k]) => [k, 0])) as Record<CashKey, number>;
const zeroRec = (): Record<RecKey, number> => ({ profit: 0, ar: 0, ap: 0, pre: 0, tax: 0, other: 0 });
function close(p: Period): Period {
  for (const [k, s] of SECTION) p[s] += p.cash[k as CashKey];
  p.total = p.op + p.inv + p.fin;
  p.rec.other = p.op - (p.rec.profit + p.rec.ar + p.rec.ap + p.rec.pre + p.rec.tax);
  return p;
}

/** opening = 초기이월. 자료가 없으면 null 을 넘긴다(빈 목록 [] 은 「잔액이 0원」이라는 뜻). */
export function cashStatement(known: OpeningEntry[] | null, all: JournalLine[], asOf: string): CashStatement {
  const year = Number(asOf.slice(0, 4)), from = `${year}0101`;
  const lines = withoutClosingTransfer(all).filter((l) => l.date <= asOf), opening = known ?? [];
  const bal0 = (n: number) => (known ? n : null);
  let start = opening.reduce((n, o) => n + (inGroup(o.account, "cash") ? openingToBalance(o.account, o.amount, o.name) ?? 0 : 0), 0);
  const inYear: JournalLine[] = [];
  for (const l of lines) {
    if (l.date < from) { if (inGroup(l.account, "cash")) start += l.debit - l.credit; continue; }
    inYear.push(l);
  }
  const vouchers = [...groupByVoucher(inYear).values()], roles = rolesOf(vouchers);
  const mk = (): Period => ({ cash: zeroCash(), op: 0, inv: 0, fin: 0, total: 0, rec: zeroRec() });
  const Y = mk(), byMonth = new Map<number, Period>(), alone: CashStatement["alone"] = [];
  const REC_OF: Partial<Record<Kind, RecKey>> = { pl: "profit", ar: "ar", ap: "ap", pre: "pre", tax: "tax" };
  for (const ls of vouchers) {
    const m = Number(ls[0]!.date.slice(4, 6)), M = byMonth.get(m) ?? byMonth.set(m, mk()).get(m)!;
    let cash = 0, attributed = 0, others = 0;
    for (const l of ls) if (inGroup(l.account, "cash")) cash += l.debit - l.credit;
    const hasCash = ls.some((l) => inGroup(l.account, "cash"));
    for (const l of ls) {
      if (inGroup(l.account, "cash")) continue;
      const x = l.credit - l.debit; if (!x) continue;
      const rk = REC_OF[kindOfLine(l.account)];
      if (rk) { Y.rec[rk] += x; M.rec[rk] += x; }
      if (!hasCash) continue;
      const key = itemOf(l, x, roles);
      Y.cash[key] += x; M.cash[key] += x; attributed += x; others++;
    }
    const rest = cash - attributed;
    if (rest) { Y.cash["기타"] += rest; M.cash["기타"] += rest; if (!others) alone.push({ date: ls[0]!.date, voucher: ls[0]!.voucher, amount: rest }); }
  }
  close(Y);
  const lastM = Number(asOf.slice(4, 6)), months: MonthRow[] = [];
  let bal = start;
  for (let m = 1; m <= lastM; m++) {
    const p = close(byMonth.get(m) ?? mk());
    bal += p.total; months.push({ month: m, op: p.op, inv: p.inv, fin: p.fin, total: p.total, end: bal0(bal), cash: p.cash });
  }
  const end = start + lines.reduce((n, l) => n + (l.date >= from && inGroup(l.account, "cash") ? l.debit - l.credit : 0), 0);
  const deposit = opening.reduce((n, o) => n + (inGroup(o.account, "deposit") ? openingToBalance(o.account, o.amount, o.name) ?? 0 : 0), 0)
    + lines.reduce((n, l) => n + (inGroup(l.account, "deposit") ? l.debit - l.credit : 0), 0);
  const recent = [...byMonth].filter(([m]) => m > lastM - 3).map(([, p]) => p);
  const spend = recent.reduce((n, p) => n + ITEMS.reduce((s, [k, sec]) => s + (sec === "op" && p.cash[k] < 0 ? -p.cash[k] : 0), 0), 0);
  const spendMonths = Math.min(3, lastM);
  return { year, from, to: asOf, start: bal0(start), end: bal0(end), deposit: bal0(deposit), Y, months, diff: start + Y.total - end, alone, spendMonthly: spendMonths ? Math.round(spend / spendMonths) : 0, spendMonths };
}
