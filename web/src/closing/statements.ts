// 분개장·초기이월 → 올해 손익과 기준일 재무상태(어림). 결산 전이라 자본 = 자산 − 부채로 센다.
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import { codeIn, debitNormal, groupOf, type Group } from "./classify";
import { openingToBalance, isCode } from "../calc/accounts";

export const RECEIVABLE = ["108", "110", "120"] as const;           // 외상매출금·받을어음·미수금
export const BORROWING = ["257", "260", "264", "291", "293"] as const; // 가수금·단기차입금·유동성장기부채·사채·장기차입금
export const PREPAID_TAX = ["136"] as const;                           // 선납세금
export const INTEREST = ["931"] as const;                              // 이자비용(더존 931, accounts.ts ACCOUNT_CODES.interestExpense)

export interface Statements {
  year: number; asOf: string; months: number;
  /** 1월 1일부터 기준일까지 지난 달 수(소수: 12월 2일 = 11 + 2/31). 1년으로 늘리는 배수는 이 값으로 센다. */
  elapsed: number;
  revenue: number; cogs: number; sga: number; operating: number;
  nonOpIn: number; nonOpOut: number; interest: number; pretax: number; taxBooked: number;
  currentAssets: number; nonCurrentAssets: number; totalAssets: number;
  currentLiab: number; nonCurrentLiab: number; totalLiab: number; equity: number;
  receivables: number; allowance: number; borrowings: number;
  /** 선납세금(136) 잔액. 법인세 결산분개로 덜어낸 몫은 되돌려 센다(결산분개 전 잔액). */
  prepaidTax: number; officerLoan: number;
  /** 계정코드 → { name, balance(정상 방향), group } (기준일 잔액). */
  balances: Map<string, { name: string; balance: number; group: Group }>;
  /** 올해 손익 계정 → 정상 방향 합. */
  pl: Map<string, { name: string; amount: number; group: Group }>;
  unknownAccounts: string[];
}

export function statementsFrom(opening: OpeningEntry[], lines: JournalLine[], asOf: string): Statements {
  const year = Number(asOf.slice(0, 4)), start = `${year}0101`;
  const months = Number(asOf.slice(4, 6));
  const daysInMonth = new Date(Date.UTC(year, months, 0)).getUTCDate();
  const elapsed = months - 1 + Number(asOf.slice(6, 8)) / daysInMonth;
  const unknown = new Set<string>();
  const raw = new Map<string, { name: string; dc: number }>(); // 차변 − 대변
  const add = (code: string, name: string, dc: number) => {
    const r = raw.get(code) ?? { name, dc: 0 };
    if (!r.name) r.name = name;
    r.dc += dc; raw.set(code, r);
  };
  for (const o of opening) {
    const g = groupOf(o.account, o.name);
    if (!g) { unknown.add(o.account); continue; }
    // 초기이월 부호는 계산 쪽 규칙 그대로(차감 계정 누계액·충당금은 대변).
    add(o.account, o.name, openingToBalance(o.account, o.amount, o.name) ?? 0);
  }
  const plRaw = new Map<string, { name: string; dc: number }>();
  // 법인세 결산분개(차 법인세비용 / 대 선납세금·미지급세금)가 든 전표: 그 전표의 선납세금 대변은 선납액에서 빼지 않는다(결산분개 전 잔액, 코덱스 검토 H03).
  const taxVouchers = new Set(lines.filter((l) => l.date <= asOf && groupOf(l.account, l.accountName) === "법인세").map((l) => `${l.date}|${l.voucher}`));
  let prepaidBack = 0;
  for (const l of lines) {
    if (l.date <= asOf && codeIn(l.account, PREPAID_TAX) && l.credit > 0 && taxVouchers.has(`${l.date}|${l.voucher}`)) prepaidBack += l.credit;
    if (l.date > asOf) continue;
    const g = groupOf(l.account, l.accountName);
    if (!g) { unknown.add(l.account); continue; }
    add(l.account, l.accountName, l.debit - l.credit);
    if (l.date >= start && ["매출", "원가", "판관비", "영업외수익", "영업외비용", "법인세"].includes(g)) {
      const r = plRaw.get(l.account) ?? { name: l.accountName, dc: 0 };
      r.dc += l.debit - l.credit; plRaw.set(l.account, r);
    }
  }
  const balances: Statements["balances"] = new Map();
  for (const [code, r] of raw) {
    const g = groupOf(code, r.name)!;
    balances.set(code, { name: r.name, balance: (debitNormal(g) ? r.dc : -r.dc) + 0, group: g });
  }
  const pl: Statements["pl"] = new Map();
  for (const [code, r] of plRaw) {
    const g = groupOf(code, r.name)!;
    pl.set(code, { name: r.name, amount: (debitNormal(g) ? r.dc : -r.dc) + 0, group: g });
  }
  const sumPl = (g: Group) => [...pl.values()].filter((x) => x.group === g).reduce((n, x) => n + x.amount, 0);
  const sumBal = (g: Group) => [...balances.values()].filter((x) => x.group === g).reduce((n, x) => n + x.balance, 0);
  const sumCodes = (ps: readonly string[]) => [...balances].filter(([c]) => codeIn(c, ps)).reduce((n, [, x]) => n + x.balance, 0);

  const revenue = sumPl("매출"), cogs = sumPl("원가"), sga = sumPl("판관비");
  const nonOpIn = sumPl("영업외수익"), nonOpOut = sumPl("영업외비용");
  const operating = revenue - cogs - sga;
  const currentAssets = sumBal("유동자산"), nonCurrentAssets = sumBal("비유동자산");
  const currentLiab = sumBal("유동부채"), nonCurrentLiab = sumBal("비유동부채");
  const totalAssets = currentAssets + nonCurrentAssets, totalLiab = currentLiab + nonCurrentLiab;
  // 대손충당금은 자산 차감 계정이라 잔액이 음수로 잡힌다 → 양수로 보여 준다.
  const allowance = -[...balances].filter(([c]) => isCode(c, "allowance")).reduce((n, [, x]) => n + x.balance, 0) + 0;
  const officerLoan = [...balances].filter(([c]) => isCode(c, "officerLoan")).reduce((n, [, x]) => n + x.balance, 0);
  return {
    year, asOf, months, elapsed, revenue, cogs, sga, operating, nonOpIn, nonOpOut,
    interest: [...pl].filter(([c]) => codeIn(c, INTEREST)).reduce((n, [, x]) => n + x.amount, 0),
    pretax: operating + nonOpIn - nonOpOut, taxBooked: sumPl("법인세"),
    currentAssets, nonCurrentAssets, totalAssets, currentLiab, nonCurrentLiab, totalLiab,
    equity: totalAssets - totalLiab,
    receivables: sumCodes(RECEIVABLE), allowance, borrowings: sumCodes(BORROWING), prepaidTax: sumCodes(PREPAID_TAX) + prepaidBack, officerLoan,
    balances, pl, unknownAccounts: [...unknown].sort(),
  };
}

/** 마감 대체 전표 판별은 calc/statement.ts 한 곳(결산·보고·비용표가 같은 규칙). */
export { withoutClosingTransfer } from "../calc/statement";

/**
 * 작년 12월 31일 장부: 작년 초 잔액(작년 초기이월) + 작년 전표로 센 잔액이 올해 초기이월과 같을 때만(자산·부채 합과 유동 합이 같음). 다르면 null.
 * 작년이 첫 해면 작년 초 잔액은 없음([]). 둘째 해부터는 작년 초기이월이 있어야 맞는다(연도 넘어갈 때 점검 「가」).
 */
export function lastYearEnd(prevOpening: OpeningEntry[], prevLines: JournalLine[] | null, opening: OpeningEntry[], year: number): Statements | null {
  if (!prevLines?.length || !opening.length) return null;
  const last = statementsFrom(prevOpening, prevLines, `${year - 1}1231`), open = statementsFrom(opening, [], `${year}0101`);
  return last.totalAssets === open.totalAssets && last.totalLiab === open.totalLiab && last.currentAssets === open.currentAssets && last.currentLiab === open.currentLiab ? last : null;
}
