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
  receivables: number; allowance: number; borrowings: number; prepaidTax: number; officerLoan: number;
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
  for (const l of lines) {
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
    receivables: sumCodes(RECEIVABLE), allowance, borrowings: sumCodes(BORROWING), prepaidTax: sumCodes(PREPAID_TAX), officerLoan,
    balances, pl, unknownAccounts: [...unknown].sort(),
  };
}

/**
 * 마감 대체 전표(수익·비용을 손익 계정 400 으로 넘기는 전표)를 뺀 줄. 마감이 끝난 해의 분개장은 이 전표 때문에 손익 계정 합이 0 이 된다.
 * 전표(날짜 + 전표번호)에 손익 계정(코드 400…) 줄이 있으면 그 전표를 통째로 뺀다. 결산 때 넣는 다른 전표(감가상각비·원가 대체 등)는 그대로 둔다.
 */
export function withoutClosingTransfer(lines: JournalLine[]): JournalLine[] {
  const key = (l: JournalLine) => `${l.date}|${l.voucher}`;
  const closing = new Set(lines.filter((l) => l.account.startsWith("400")).map(key));
  return closing.size ? lines.filter((l) => !closing.has(key(l))) : lines;
}
