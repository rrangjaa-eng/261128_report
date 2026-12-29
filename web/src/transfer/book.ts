// 거래처 계좌 목록(본인 버킷 accounts/accounts.json, 사용자 요청 2026-12-01). 지급 화면에서 넣고 고치고, 이체 파일을 만들 때 쓴다.
// 거래처는 위하고 거래처코드(tradeKey)로만 잇는다. 한 거래처에 계좌가 여럿이면 하나를 「기본」으로 정한다.
// 지운 계좌는 deleted 표시로 남겨 두 기기에서 합칠 때 되살아나지 않게 한다.
import { tradeKey } from "../calc/keys";
import type { AccountBook, AccountRow } from "./accounts";
import { acctDigits as digits } from "./bank";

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

/** 고칠 계좌. 그 사이 다른 기기에서 지웠으면 고치지 않고 알린다(지운 계좌를 되살리거나, 안 고쳐졌는데 저장했다고 하지 않게). */
function target(f: AccountsFile, id: string): SavedAccount {
  const a = f.accounts.find((x) => x.id === id && !x.deleted);
  if (!a) throw new AccountChanged("이미 지워진 계좌입니다. 거래처 계좌 목록을 확인해 주세요.");
  return a;
}

/** 고치려는 계좌가 그 사이 바뀌었거나 지워짐: 다시 눌러도 되지 않고, 최신 목록을 보고 고쳐야 한다. */
export class AccountChanged extends Error {}
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `a${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

export interface AccountInput { code: string; name: string; bank: string; number: string; holder: string; main?: boolean }

/** 계좌 하나 더하기. 그 거래처의 첫 계좌이거나 main 이면 기본으로(다른 계좌의 기본은 푼다). */
export function addAccount(f: AccountsFile, a: AccountInput, now: string): { file: AccountsFile; id: string } {
  const k = tradeKey(a.code);
  // 저장은 됐는데 답을 못 받아 다시 눌렀으면 같은 계좌가 이미 있다. 두 번 넣지 않는다.
  const same = live(f).find((x) => tradeKey(x.code) === k && x.bank === a.bank.trim() && x.number === digits(a.number) && x.holder === a.holder.trim());
  if (same) return { file: a.main ? setMain(f, same.id, now) : f, id: same.id };
  const first = !live(f).some((x) => tradeKey(x.code) === k);
  const main = first || !!a.main;
  const id = newId();
  const acc: SavedAccount = { id, code: a.code.trim(), name: a.name.trim(), bank: a.bank.trim(), number: digits(a.number), holder: a.holder.trim(), main, updatedAt: now, changedAt: now };
  const rest = main ? f.accounts.map((x) => (x.main && tradeKey(x.code) === k ? { ...x, main: false, updatedAt: now } : x)) : f.accounts;
  return { file: { version: 1, accounts: [...rest, acc] }, id };
}

/** 계좌 고치기. was = 고치기 칸을 열었을 때 보인 계좌: 그때와 달라진 칸만 최신 판에 적용한다.
 *  number 가 빈칸이면 계좌번호는 그대로 둔다(화면에 원문을 다시 보이지 않으려고).
 *  은행과 계좌번호는 한 짝이다 — 그 사이 다른 기기가 바꿨으면 섞지 않고 알린다(옛 은행에 새 번호가 붙으면 잘못 보낸다). */
export function editAccount(f: AccountsFile, was: SavedAccount, p: Partial<Pick<SavedAccount, "bank" | "number" | "holder">>, now: string): AccountsFile {
  const cur = target(f, was.id);
  const bank = p.bank !== undefined && p.bank.trim() !== was.bank ? p.bank.trim() : undefined;
  const number = p.number && digits(p.number) ? digits(p.number) : undefined;
  const holder = p.holder !== undefined && p.holder.trim() !== was.holder ? p.holder.trim() : undefined;
  if ((bank !== undefined || number) && (cur.bank !== was.bank || cur.number !== was.number)) throw new AccountChanged("다른 기기에서 바뀐 계좌입니다. 칸을 닫고 바뀐 내용을 확인한 뒤 고쳐 주세요.");
  return { version: 1, accounts: f.accounts.map((a) => {
    if (a !== cur) return a;
    const next = { ...a, ...(bank !== undefined ? { bank } : {}), ...(holder !== undefined ? { holder } : {}), ...(number ? { number } : {}), updatedAt: now };
    return next.bank !== a.bank || next.number !== a.number ? { ...next, changedAt: now } : next;
  }) };
}

/** 기본 계좌 바꾸기. */
export function setMain(f: AccountsFile, id: string, now: string): AccountsFile {
  const k = tradeKey(target(f, id).code);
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

/** 방금 지운 계좌를 되돌린다(지운 직후 「되돌리기」, 문제 분석 3-3). 기본이던 계좌는, 지울 때 저절로 물려받은 계좌가 아직 기본일 때만 다시 기본으로: 그 사이 다른 기기가 정한 기본은 덮지 않는다. */
export function reviveAccount(f: AccountsFile, was: SavedAccount, now: string): AccountsFile {
  const gone = f.accounts.find((a) => a.id === was.id);
  if (!gone?.deleted) return f;
  const k = tradeKey(gone.code), mates = live(f).filter((a) => tradeKey(a.code) === k), main = mates.find((a) => a.main);
  if (mates.some((a) => a.bank === gone.bank && a.number === gone.number && a.holder === gone.holder)) throw new AccountChanged("지운 뒤 같은 계좌를 다시 넣어 두어 되돌리지 않았습니다.");
  const { deleted: _off, ...rest } = gone;
  const back = { version: 1 as const, accounts: f.accounts.map((a) => (a === gone ? { ...rest, updatedAt: now } : a)) };
  return !main || (was.main && main.updatedAt === gone.updatedAt) ? setMain(back, was.id, now) : back;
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
