// 거래처 계좌 목록(본인 버킷 accounts/accounts.json, 사용자 요청 2026-12-01). 지급 화면에서 넣고 고치고, 이체 파일을 만들 때 쓴다.
// 거래처는 위하고 거래처코드(tradeKey)로만 잇는다. 한 거래처에 계좌가 여럿이면 하나를 「기본」으로 정한다.
// 지운 계좌는 deleted 표시로 남겨 두 기기에서 합칠 때 되살아나지 않게 한다.
import { tradeKey } from "../calc/keys";
import type { AccountBook, AccountRow } from "./accounts";

export interface SavedAccount {
  id: string;
  /** 위하고 거래처코드(받은 그대로). 잇기는 tradeKey 로. */
  code: string;
  name: string;
  bank: string;
  number: string;
  holder: string;
  /** 이 거래처의 기본 계좌. */
  main?: boolean;
  deleted?: boolean;
  updatedAt: string;
  /** 은행·계좌번호를 넣거나 바꾼 때(2026-12-16부터 남김, 그 전 계좌는 없음). 「바뀐 계좌」 표시에 쓴다. */
  changedAt?: string;
}
export interface AccountsFile { version: 1; accounts: SavedAccount[] }

export const emptyAccounts = (): AccountsFile => ({ version: 1, accounts: [] });

const str = (v: unknown) => typeof v === "string";
export function readAccountsFile(v: unknown): AccountsFile | null {
  if (!v || typeof v !== "object") return null;
  const o = v as { version?: unknown; accounts?: unknown };
  if (o.version !== 1 || !Array.isArray(o.accounts)) return null;
  const ok = o.accounts.every((a) => a && typeof a === "object" && ["id", "code", "bank", "number", "holder", "updatedAt"].every((k) => str((a as Record<string, unknown>)[k])));
  return ok ? { version: 1, accounts: (o.accounts as SavedAccount[]).map((a) => ({ ...a, name: str(a.name) ? a.name : "" })) } : null;
}

/** 살아 있는 계좌만. */
export const live = (f: AccountsFile) => f.accounts.filter((a) => !a.deleted);

/** 이체 파일용 장부: 거래처코드 → 계좌(기본 계좌가 맨 앞). */
export function bookOf(f: AccountsFile): AccountBook {
  const byCode = new Map<string, AccountRow[]>();
  let rows = 0;
  for (const a of live(f)) {
    const k = tradeKey(a.code);
    if (!k || !a.number) continue;
    (byCode.get(k) ?? byCode.set(k, []).get(k)!).push({ id: a.id, code: a.code, name: a.name, bank: a.bank, number: a.number, holder: a.holder, main: !!a.main });
    rows++;
  }
  for (const v of byCode.values()) v.sort((x, y) => Number(!!y.main) - Number(!!x.main));
  return { byCode, rows, noCode: 0 };
}

/** 두 판을 합친다(id 별로 나중에 고친 것). 기본 계좌가 한 거래처에 둘이 되면 나중에 고친 것만 남긴다. */
export function mergeAccounts(theirs: AccountsFile, mine: AccountsFile): AccountsFile {
  const m = new Map(theirs.accounts.map((a) => [a.id, a]));
  for (const a of mine.accounts) { const b = m.get(a.id); if (!b || a.updatedAt >= b.updatedAt) m.set(a.id, a); }
  const all = [...m.values()];
  const lastMain = new Map<string, SavedAccount>();
  for (const a of all) if (a.main && !a.deleted) { const k = tradeKey(a.code), p = lastMain.get(k); if (!p || a.updatedAt > p.updatedAt) lastMain.set(k, a); }
  return { version: 1, accounts: all.map((a) => (a.main && lastMain.get(tradeKey(a.code)) !== a ? { ...a, main: false } : a)) };
}

const newId = () => (globalThis.crypto?.randomUUID?.() ?? `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);
const digits = (t: string) => t.replace(/[\s-]/g, "");

export interface AccountInput { code: string; name: string; bank: string; number: string; holder: string; main?: boolean }

/** 계좌 하나 더하기. 그 거래처의 첫 계좌이거나 main 이면 기본으로(다른 계좌의 기본은 푼다). */
export function addAccount(f: AccountsFile, a: AccountInput, now: string): { file: AccountsFile; id: string } {
  const k = tradeKey(a.code);
  const first = !live(f).some((x) => tradeKey(x.code) === k);
  const main = first || !!a.main;
  const id = newId();
  const acc: SavedAccount = { id, code: a.code.trim(), name: a.name.trim(), bank: a.bank.trim(), number: digits(a.number), holder: a.holder.trim(), main, updatedAt: now, changedAt: now };
  const rest = main ? f.accounts.map((x) => (x.main && tradeKey(x.code) === k ? { ...x, main: false, updatedAt: now } : x)) : f.accounts;
  return { file: { version: 1, accounts: [...rest, acc] }, id };
}

/** 계좌 고치기. number 가 빈칸이면 계좌번호는 그대로 둔다(화면에 원문을 다시 보이지 않으려고). */
export function editAccount(f: AccountsFile, id: string, p: Partial<Pick<SavedAccount, "bank" | "number" | "holder">>, now: string): AccountsFile {
  return { version: 1, accounts: f.accounts.map((a) => {
    if (a.id !== id) return a;
    const next = { ...a, ...(p.bank !== undefined ? { bank: p.bank.trim() } : {}), ...(p.holder !== undefined ? { holder: p.holder.trim() } : {}),
      ...(p.number && digits(p.number) ? { number: digits(p.number) } : {}), updatedAt: now };
    return next.bank !== a.bank || next.number !== a.number ? { ...next, changedAt: now } : next;
  }) };
}

/** 기본 계좌 바꾸기. */
export function setMain(f: AccountsFile, id: string, now: string): AccountsFile {
  const t = f.accounts.find((a) => a.id === id);
  if (!t) return f;
  const k = tradeKey(t.code);
  return { version: 1, accounts: f.accounts.map((a) => (a.id === id ? { ...a, main: true, updatedAt: now } : a.main && tradeKey(a.code) === k ? { ...a, main: false, updatedAt: now } : a)) };
}

/** 지우기(표시만). 기본을 지우면 남은 첫 계좌가 기본. */
export function removeAccount(f: AccountsFile, id: string, now: string): AccountsFile {
  const t = f.accounts.find((a) => a.id === id);
  if (!t) return f;
  let next = f.accounts.map((a) => (a.id === id ? { ...a, deleted: true, main: false, updatedAt: now } : a));
  if (t.main) {
    const k = tradeKey(t.code), heir = next.find((a) => !a.deleted && tradeKey(a.code) === k);
    if (heir) next = next.map((a) => (a === heir ? { ...a, main: true, updatedAt: now } : a));
  }
  return { version: 1, accounts: next };
}

/** 예전 거래처계좌.csv(readAccountBook 결과) 가져오기. 이미 계좌가 있는 거래처코드는 건너뛴다. */
export function importBook(f: AccountsFile, book: AccountBook, now: string): { file: AccountsFile; added: number; skipped: number } {
  const have = new Set(live(f).map((a) => tradeKey(a.code)));
  let file = f, added = 0, skipped = 0;
  for (const [k, rows] of book.byCode) {
    if (have.has(k)) { skipped++; continue; }
    for (const r of rows) { file = addAccount(file, { code: r.code, name: r.name, bank: r.bank, number: r.number, holder: r.holder }, now).file; }
    added++;
  }
  return { file, added, skipped };
}
