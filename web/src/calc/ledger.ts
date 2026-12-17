// 계정별 잔액: 초기이월 + 분개장 증감. 잔액은 언제나 차변 − 대변(accounts.ts 가정 2).
import { parseAmount } from "./money";
import { openingToBalance } from "./accounts";
import type { JournalLine, RawRow, Unreadable } from "./journal";

/** 초기이월 한 줄. amount 는 원문 mn_amt 그대로(부호 해석은 accounts.ts openingToBalance). */
export interface OpeningEntry { account: string; name: string; amount: number }
/** name = 계정 이름(초기이월 이름 먼저, 없으면 분개장의 처음 비지 않은 이름). */
export interface AccountBalance { name: string; opening: number; debit: number; credit: number; balance: number }

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** 초기이월 원문(cd_acctit, nm_acctit, mn_amt) 읽기. 금액·계정·방향을 모르면 unreadable. */
export function normalizeOpening(rawRows: RawRow[]): { entries: OpeningEntry[]; unreadable: Unreadable[] } {
  const entries: OpeningEntry[] = [];
  const unreadable: Unreadable[] = [];
  for (const r of rawRows) {
    const account = str(r.cd_acctit);
    if (!account) { unreadable.push({ row: r, reason: "계정코드가 비어 있음" }); continue; }
    const amount = parseAmount(r.mn_amt);
    if (amount === null) { unreadable.push({ row: r, reason: `금액을 읽을 수 없음: ${str(r.mn_amt)}` }); continue; }
    const name = str(r.nm_acctit);
    if (openingToBalance(account, amount, name) === null) { unreadable.push({ row: r, reason: `계정 종류 미확인: ${account} ${name}`.trim() }); continue; }
    entries.push({ account, name, amount });
  }
  return { entries, unreadable };
}

/**
 * 계정코드 → { opening, debit, credit, balance }.
 * opening = 초기이월 잔액(차변−대변), debit/credit = 분개장 합, balance = opening + debit − credit.
 * upTo(YYYYMMDD, 그날 포함)를 주면 그 뒤 분개장 줄은 뺀다. 같은 계정 초기이월이 여러 줄이면 더한다.
 * 방향을 모르는 초기이월 계정은 넣지 않는다(normalizeOpening 이 미리 걸러 냄).
 */
export function accountBalances(opening: OpeningEntry[], lines: JournalLine[], upTo?: string): Map<string, AccountBalance> {
  const m = new Map<string, AccountBalance>();
  const get = (a: string, name: string) => {
    let b = m.get(a);
    if (!b) { b = { name, opening: 0, debit: 0, credit: 0, balance: 0 }; m.set(a, b); }
    else if (!b.name) b.name = name;
    return b;
  };
  for (const o of opening) {
    const ob = openingToBalance(o.account, o.amount, o.name);
    if (ob === null) continue;
    get(o.account, o.name).opening += ob;
  }
  for (const l of lines) {
    if (upTo !== undefined && l.date > upTo) continue;
    const b = get(l.account, l.accountName);
    b.debit += l.debit;
    b.credit += l.credit;
  }
  for (const b of m.values()) b.balance = b.opening + b.debit - b.credit;
  return m;
}
