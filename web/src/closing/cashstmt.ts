// 현금흐름표(직접법) — 통장(현금·예금 101~103) 줄이 있는 전표에서 상대 계정 줄마다 (대변 − 차변)을 그 줄 때문에 오간 돈으로 본다.
// 전표는 차변 = 대변이라 상대 줄을 다 더하면 통장 증감과 원 단위로 같다(옛 ceo_report/cashflow.py 와 같은 방식).
// 옛 프로그램과 다른 곳:
//   · 나누는 기준은 계정 코드와 거래처 코드(옛: 계정 이름·거래처 이름·적요). 카드사만 거래처 이름 모양 「카드사_끝번호」(calc/recurring.ts 와 같은 규칙).
//   · 미지급금·미지급비용 거래처가 급여인지 보수인지는 그 거래처 전표의 상대 줄로 가린다(급여 계정이 차변이면 급여, 예수금을 뗀 전표면 보수).
//   · 정기예금·적금은 만기와 상관없이 「묶어 둔 돈」(옛: 만기 3개월 이내는 현금으로 봄). 사이트의 잔액이 정기예금을 뺀 통장 잔액이라 그대로 맞춘다(사용자 결정 2026-11-30).
// 이익 → 현금 맞추기(간접법): 장부 이익 + 받을 돈·줄 돈·미리 준 돈·맡아 둔 세금의 변화 = 본업 합계. 남는 차이는 「그 밖」.
import { groupOf, inGroup, isCode, isCost, kindOf, openingToBalance } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import { tradeKey } from "../calc/keys";
import { withoutClosingTransfer } from "./statements";

export type Section = "op" | "inv" | "fin";
export const ITEMS = [
  ["고객", "op", "고객에게 받은 행사 대금", "행사를 하고 고객사에게서 실제로 통장에 입금받은 돈입니다. 부가세가 포함된 금액입니다."],
  ["지원금", "op", "정부 지원금", "정부 지원 사업(고용 지원 등)으로 받은 돈입니다."],
  ["업체", "op", "행사 업체에 보낸 돈", "외주·장소·물품·인력 등 행사 업체에 통장에서 이체한 돈입니다(부가세 포함)."],
  ["카드", "op", "법인카드 대금", "법인카드로 쓴 돈을 카드사에 갚은 것입니다. 카드는 쓴 날이 아니라 갚는 날 통장에서 나갑니다."],
  ["급여", "op", "직원 급여", "직원 통장으로 들어간 실수령액입니다. 세금·4대보험을 떼고 남은 금액입니다."],
  ["보수", "op", "프리랜서·강사 보수", "직원이 아닌 사람에게 일의 대가로 준 돈입니다(사업소득·기타소득)."],
  ["원천", "op", "4대보험·원천세 납부", "급여에서 떼어 둔 세금·보험료와 회사 부담 보험료를 공단·세무서에 낸 돈입니다."],
  ["세금", "op", "부가세·법인세 납부", "고객에게 받아 둔 부가세에서 업체에 낸 부가세를 빼고 나라에 낸 돈, 법인세 등입니다."],
  ["이자낸", "op", "대출 이자", "빌린 돈에 대해 은행에 낸 이자입니다."],
  ["이자받", "op", "예금 이자", "정기예금 등에서 받은 이자입니다."],
  ["기타", "op", "그 밖의 작은 금액", "은행 수수료·잡수입 등 작은 금액입니다."],
  ["정기넣음", "inv", "정기예금·적금에 넣은 돈", "통장에서는 빠지지만 회사 돈이 없어진 것은 아닙니다. 만기가 되면 돌아옵니다."],
  ["정기찾음", "inv", "정기예금·적금에서 찾은 돈", "정기예금 등이 끝나 통장으로 돌아온 돈입니다."],
  ["보증금", "inv", "보증금 맡김·돌려받음", "사무실 등을 빌리며 맡긴 돈입니다. 나가면 돌려받습니다."],
  ["자산", "inv", "장비·시설 등 산 돈", "오래 쓰는 물건(비품·차량·시설 등)을 사거나 판 돈입니다."],
  ["투자기타", "inv", "그 밖에 맡기거나 빌려준 돈", "보증금·예금 말고 회사 밖에 맡기거나 빌려준 돈입니다."],
  ["자본", "fin", "주주와 주고받은 돈", "주주가 넣은 자본금이나 주주에게 준 배당금입니다."],
  ["대출받음", "fin", "은행 대출 받음", "은행에서 빌린 돈입니다. 들어왔지만 갚아야 할 돈입니다."],
  ["대출갚음", "fin", "대출 원금 갚음", "빌린 돈 중 원금을 갚은 것입니다. 이자는 위 본업 칸에 있습니다."],
  ["대표", "fin", "대표이사와 주고받은 돈", "회사가 대표이사에게서 잠시 받아 쓴 돈(가수금)을 받거나 돌려드린 것입니다."],
] as const;
export type CashKey = (typeof ITEMS)[number][0];
const SECTION = new Map<string, Section>(ITEMS.map(([k, s]) => [k, s]));

export const REC = [
  ["profit", "장부상 이익", "매출에서 비용을 뺀 이익입니다. 행사를 끝낸 달에 매출·비용을 잡습니다."],
  ["ar", "아직 못 받은 매출 대금", "매출로 잡았지만 고객이 아직 입금하지 않은 돈이 늘면 그만큼 통장 돈은 적습니다. 줄면 그만큼 더 들어온 것입니다."],
  ["ap", "아직 안 준 업체·카드·급여", "비용으로 잡았지만 아직 주지 않은 돈이 늘면 통장 돈은 그만큼 남아 있습니다."],
  ["pre", "미리 준 돈 정리", "행사 전에 업체에 먼저 준 계약금이 늘면 통장 돈이 먼저 나간 것이고, 비용으로 바뀌어 줄면 더해 줍니다."],
  ["tax", "부가세·원천세 맡아 둔 돈", "고객에게 받은 부가세, 급여에서 뗀 세금은 나중에 나라에 낼 돈입니다. 내기 전까지는 통장에 있습니다."],
] as const;
export type RecKey = (typeof REC)[number][0] | "other";

const AR = ["108", "110", "120", "259"];        // 외상매출금·받을어음·미수금·선수금
const AP = ["251", "252", "253", "262"];        // 외상매입금·지급어음·미지급금·미지급비용
const TAX = ["135", "136", "254", "255", "261"]; // 부가세대급금·선납세금·예수금·부가세예수금·미지급세금
const LOAN = ["260", "264", "291", "293"];      // 단기차입금·유동성장기부채·사채·장기차입금
const LENT = ["107", "114", "134"];             // 단기매매증권·단기대여금·가지급금
const INTEREST_IN = "901", SUBSIDY = "922";     // 이자수익·정부지원금수익(이 회사 장부, accounts.ts 영업외수익 경계 주석)
const cardCompany = (name: string) => /^([^_\s]+)_\d{3,4}$/.exec(name.trim())?.[1] ?? null;

type Kind = "pl" | "cash" | "inv" | "fin" | "ar" | "ap" | "pre" | "tax" | "other";
function kindOfLine(code: string): Kind {
  const g = groupOf(code); if (g === null) return "other";
  const n = Number(g), k = kindOf(code);
  if (inGroup(code, "cash")) return "cash";
  if (inGroup(code, "deposit") || g === "962" || LENT.includes(g) || (k === "자산" && n >= 171)) return "inv";
  if (k === "자본" || g === "257" || LOAN.includes(g)) return "fin";
  if (k === "매출" || k === "비용" || k === "영업외수익") return "pl";
  if (AR.includes(g)) return "ar";
  if (g === "131") return "pre";
  if (TAX.includes(g)) return "tax";
  if (AP.includes(g)) return "ap";
  return "other";
}

interface Roles { payees: Set<string>; salary: Set<string>; fee: Set<string> }
/** 거래처 코드의 구실: 예수금 줄이 있는 거래처 = 납부처(공단·세무서), 미지급 거래처의 전표 상대 줄이 급여 계정이면 급여, 예수금을 뗐으면 보수. */
function rolesOf(vouchers: JournalLine[][]): Roles {
  const payees = new Set<string>(), sal = new Map<string, [number, number]>(), fee = new Set<string>();
  for (const ls of vouchers) {
    const salaryDebit = ls.reduce((n, l) => n + (isCode(l.account, "salary") ? l.debit : 0), 0);
    const withheld = ls.some((l) => inGroup(l.account, "withholding") && l.credit > 0);
    for (const l of ls) {
      const t = tradeKey(l.tradeCode); if (!t) continue;
      if (inGroup(l.account, "withholding")) payees.add(t);
      const g = groupOf(l.account);
      if ((g === "253" || g === "262") && l.credit > 0) {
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
  const g = groupOf(l.account) ?? "", n = Number(g), k = kindOf(l.account), t = tradeKey(l.tradeCode);
  if (inGroup(l.account, "deposit")) return x < 0 ? "정기넣음" : "정기찾음";
  if (g === "962") return "보증금";
  if (k === "자산" && n >= 201) return "자산";
  if (LENT.includes(g) || (k === "자산" && n >= 171)) return "투자기타";
  if (k === "자본") return "자본";
  if (g === "257") return "대표";
  if (LOAN.includes(g)) return x > 0 ? "대출받음" : "대출갚음";
  if (AR.includes(g) || k === "매출") return "고객";
  if (g === SUBSIDY) return "지원금";
  if (isCode(l.account, "interestExpense")) return "이자낸";
  if (g === INTEREST_IN) return "이자받";
  if (["135", "136", "255", "261"].includes(g) || n >= 998) return "세금";
  if (g === "254" || (t && r.payees.has(t))) return "원천";
  if (g === "253" || g === "262") {
    if (cardCompany(l.tradeName)) return "카드";
    if (t && r.salary.has(t)) return "급여";
    if (t && r.fee.has(t)) return "보수";
    return "업체";
  }
  if (g === "131" || g === "251" || g === "252") return "업체";
  if (isCode(l.account, "salary")) return "급여";
  if (isCost(l.account)) return "업체";
  return "기타";
}

export interface Period {
  cash: Record<CashKey, number>; op: number; inv: number; fin: number; total: number;
  rec: Record<RecKey, number>;
}
export interface MonthRow { month: number; op: number; inv: number; fin: number; total: number; end: number }
export interface CashStatement {
  year: number; from: string; to: string;
  /** 기간 처음·끝 통장 잔액(초기이월 + 장부). */
  start: number; end: number;
  /** 끝 날의 정기예금·적금 잔액(통장 잔액에는 안 들어감). */
  deposit: number;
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

export function cashStatement(opening: OpeningEntry[], all: JournalLine[], asOf: string): CashStatement {
  const year = Number(asOf.slice(0, 4)), from = `${year}0101`;
  const lines = withoutClosingTransfer(all).filter((l) => l.date <= asOf);
  let start = opening.reduce((n, o) => n + (inGroup(o.account, "cash") ? openingToBalance(o.account, o.amount, o.name) ?? 0 : 0), 0);
  const byV = new Map<string, JournalLine[]>();
  for (const l of lines) {
    if (l.date < from) { if (inGroup(l.account, "cash")) start += l.debit - l.credit; continue; }
    const k = `${l.date}|${l.voucher}`; (byV.get(k) ?? byV.set(k, []).get(k)!).push(l);
  }
  const vouchers = [...byV.values()], roles = rolesOf(vouchers);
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
    bal += p.total; months.push({ month: m, op: p.op, inv: p.inv, fin: p.fin, total: p.total, end: bal });
  }
  const end = start + lines.reduce((n, l) => n + (l.date >= from && inGroup(l.account, "cash") ? l.debit - l.credit : 0), 0);
  const deposit = opening.reduce((n, o) => n + (inGroup(o.account, "deposit") ? openingToBalance(o.account, o.amount, o.name) ?? 0 : 0), 0)
    + lines.reduce((n, l) => n + (inGroup(l.account, "deposit") ? l.debit - l.credit : 0), 0);
  const recent = [...byMonth].filter(([m]) => m > lastM - 3).map(([, p]) => p);
  const spend = recent.reduce((n, p) => n + ITEMS.reduce((s, [k, sec]) => s + (sec === "op" && p.cash[k] < 0 ? -p.cash[k] : 0), 0), 0);
  const spendMonths = Math.min(3, lastM);
  return { year, from, to: asOf, start, end, deposit, Y, months, diff: start + Y.total - end, alone, spendMonthly: spendMonths ? Math.round(spend / spendMonths) : 0, spendMonths };
}
