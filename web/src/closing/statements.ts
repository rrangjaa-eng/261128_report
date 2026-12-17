// 분개장·초기이월 → 올해 손익과 기준일 재무상태(어림). 결산 전이라 자본 = 자산 − 부채로 센다.
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import { debitNormal, groupOf, type Group } from "./classify";
import { inAny, isCode, LOANS, openingToBalance, TRADE_RECEIVABLE, type CodeSet } from "../calc/accounts";
import { plRows } from "../calc/profit";

/** 빌린 돈: 가수금 + 차입금(accounts.ts LOANS). */
const BORROWING: readonly CodeSet[] = ["suspense", ...LOANS];

export interface Statements {
  year: number; asOf: string; months: number;
  /** 손익·잔액을 센 마지막 날(기준일 뒤 날짜로 이미 넣은 그해 전표까지, calc/statement bookedTo). 지난 기간(months·elapsed)도 이 날까지. */
  to: string;
  /** 1월 1일부터 기준일까지 지난 달 수(소수: 12월 2일 = 11 + 2/31). 1년으로 늘리는 배수는 이 값으로 센다. */
  elapsed: number;
  /** 손익을 센 첫날(YYYYMMDD). 없으면 그해 1월 1일. 최근 1년 손익(trailingYear)일 때만 작년 날. */
  from?: string;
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

export function statementsFrom(opening: OpeningEntry[], lines: JournalLine[], asOf: string, from?: string, toIn?: string): Statements {
  const to = toIn && toIn > asOf ? toIn : asOf;
  const year = Number(asOf.slice(0, 4)), start = from ?? `${year}0101`;
  // 지난 기간은 센 마지막 날(to)까지: 한도 나누기(접대비 등)·「1~N월」 이름이 센 전표의 기간과 같게.
  const months = Number(to.slice(4, 6));
  const daysInMonth = new Date(Date.UTC(year, months, 0)).getUTCDate();
  const elapsed = months - 1 + Number(to.slice(6, 8)) / daysInMonth;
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
  const plRaw = new Map<string, { name: string; amount: number }>();
  // 법인세 결산분개(차 법인세비용 / 대 선납세금·미지급세금)가 든 전표: 그 전표의 선납세금 대변은 선납액에서 빼지 않는다(결산분개 전 잔액, 코덱스 검토 H03).
  const taxVouchers = new Set(lines.filter((l) => l.date <= to && groupOf(l.account, l.accountName) === "법인세").map((l) => `${l.date}|${l.voucher}`));
  let prepaidBack = 0;
  for (const l of lines) {
    if (l.date <= to && isCode(l.account, "prepaidTax") && l.credit > 0 && taxVouchers.has(`${l.date}|${l.voucher}`)) prepaidBack += l.credit;
    if (l.date > to) continue;
    const g = groupOf(l.account, l.accountName);
    if (!g) { unknown.add(l.account); continue; }
    add(l.account, l.accountName, l.debit - l.credit);
  }
  // 손익 계정 금액(정상 방향)은 calc/profit.ts plRows 한 곳에서.
  for (const x of plRows(lines)) {
    if (x.date < start || x.date > to) continue;
    const r = plRaw.get(x.line.account) ?? { name: x.line.accountName, amount: 0 };
    r.amount += x.v; plRaw.set(x.line.account, r);
  }
  const balances: Statements["balances"] = new Map();
  for (const [code, r] of raw) {
    const g = groupOf(code, r.name)!;
    balances.set(code, { name: r.name, balance: (debitNormal(g) ? r.dc : -r.dc) + 0, group: g });
  }
  const pl: Statements["pl"] = new Map();
  for (const [code, r] of plRaw) {
    const g = groupOf(code, r.name)!;
    pl.set(code, { name: r.name, amount: r.amount + 0, group: g });
  }
  const sumPl = (g: Group) => [...pl.values()].filter((x) => x.group === g).reduce((n, x) => n + x.amount, 0);
  const sumBal = (g: Group) => [...balances.values()].filter((x) => x.group === g).reduce((n, x) => n + x.balance, 0);
  const sumCodes = (sets: readonly CodeSet[]) => [...balances].filter(([c]) => inAny(c, sets)).reduce((n, [, x]) => n + x.balance, 0);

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
    year, asOf, to, months, elapsed, ...(from ? { from } : {}), revenue, cogs, sga, operating, nonOpIn, nonOpOut,
    interest: [...pl].filter(([c]) => isCode(c, "interestExpense")).reduce((n, [, x]) => n + x.amount, 0),
    pretax: operating + nonOpIn - nonOpOut, taxBooked: sumPl("법인세"),
    currentAssets, nonCurrentAssets, totalAssets, currentLiab, nonCurrentLiab, totalLiab,
    equity: totalAssets - totalLiab,
    receivables: sumCodes(TRADE_RECEIVABLE), allowance, borrowings: sumCodes(BORROWING), prepaidTax: sumCodes(["prepaidTax"]) + prepaidBack, officerLoan,
    balances, pl, unknownAccounts: [...unknown].sort(),
  };
}

/** 최근 1년 손익(기준일 1년 전 다음 날 ~ 기준일)으로 센 한 해 속도. 잔액·기준일은 base 그대로.
 *  1월처럼 끝난 달이 없을 때 며칠 치를 12달로 늘리지 않고 연말 어림의 세무조정·감가상각 속도·급여에 쓴다(사용자 카드 2026-12-17 「최근 1년 장부로」).
 *  lines 에는 작년 분개장(마감 대체 전표 뺌)과 올해 분개장을 함께 넣는다. elapsed = 12 라 1년으로 늘리는 배수는 1. */
export function trailingYear(base: Statements, lines: JournalLine[]): Statements {
  const y = Number(base.asOf.slice(0, 4)) - 1, md = base.asOf.slice(4, 8);
  const mo = Number(md.slice(0, 2)), dd = Math.min(Number(md.slice(2, 4)), new Date(Date.UTC(y, mo, 0)).getUTCDate());   // 2/29의 1년 전은 2/28
  const back = new Date(Date.UTC(y, mo - 1, dd + 1));
  const from = `${back.getUTCFullYear()}${String(back.getUTCMonth() + 1).padStart(2, "0")}${String(back.getUTCDate()).padStart(2, "0")}`;
  const f = statementsFrom([], lines.filter((l) => l.date >= from), base.asOf, from);
  return { ...base, from, elapsed: 12, revenue: f.revenue, cogs: f.cogs, sga: f.sga, operating: f.operating, nonOpIn: f.nonOpIn, nonOpOut: f.nonOpOut,
    interest: f.interest, pretax: f.pretax, taxBooked: f.taxBooked, pl: f.pl };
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
