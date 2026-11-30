// 분개장 원문 줄(위하고 키) → 계산용 줄. 중복은 하나로, 못 읽는 줄은 버리지 않고 따로 모은다.
import { readPair, isBlank, parseAmount } from "./money";

export interface JournalLine {
  date: string;          // YYYYMMDD (da_date)
  voucher: string;       // 전표번호 (no_acct)
  seq: string | null;    // 줄 고유번호 (sq_acttax2), 없으면 null
  account: string;       // cd_acctit
  accountName: string;   // nm_acctit
  debit: number;         // mn_bungae1
  credit: number;        // mn_bungae2
  tradeCode: string; tradeName: string; remark: string;
  project: string;       // nm_project 원문
  projectCode: string | null;
  dept: string;
}

export type RawRow = Record<string, unknown>;
export interface Unreadable { row: RawRow; reason: string }
export interface JournalResult { lines: JournalLine[]; duplicates: number; unreadable: Unreadable[] }

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** '[26218]이름' → '26218'. 맨 앞 대괄호가 없거나 비었으면 null. */
export function projectCode(v: unknown): string | null {
  const m = /^\s*\[([^\]]*)\]/.exec(str(v));
  const code = m?.[1]?.trim();
  return code ? code : null;
}

/** YYYYMMDD(구분자 - . / 허용, 숫자도 허용) → YYYYMMDD. 달력에 없는 날이면 null. */
export function normDate(v: unknown): string | null {
  const s = str(v).replace(/[-./]/g, "");
  if (!/^\d{8}$/.test(s)) return null;
  const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? s : null;
}

// 금액 표기("1,000"·1000)가 달라도 같은 줄로 보도록 읽히면 숫자로, 아니면 원문으로.
const amtKey = (v: unknown) => { const n = parseAmount(v); return n === null ? `raw:${str(v)}` : String(n); };

function dupKey(r: RawRow): string {
  const sq = str(r.sq_acttax2);
  if (sq) return `sq\u0000${sq}`;
  return ["f", str(r.da_date), str(r.no_acct), str(r.cd_acctit), amtKey(r.mn_bungae1), amtKey(r.mn_bungae2), str(r.nm_remark)].join("\u0000");
}

export function normalizeJournal(rawRows: RawRow[]): JournalResult {
  const seen = new Set<string>();
  const lines: JournalLine[] = [];
  const unreadable: Unreadable[] = [];
  let duplicates = 0;
  for (const r of rawRows) {
    const key = dupKey(r);
    if (seen.has(key)) { duplicates++; continue; }
    seen.add(key);

    const date = normDate(r.da_date);
    if (!date) { unreadable.push({ row: r, reason: `날짜를 읽을 수 없음: ${str(r.da_date)}` }); continue; }
    const account = str(r.cd_acctit);
    if (!account) { unreadable.push({ row: r, reason: "계정코드가 비어 있음" }); continue; }
    const amt = readPair(r.mn_bungae1, r.mn_bungae2);
    if ("error" in amt) { unreadable.push({ row: r, reason: amt.error }); continue; }

    lines.push({
      date, voucher: str(r.no_acct), seq: isBlank(r.sq_acttax2) ? null : str(r.sq_acttax2),
      account, accountName: str(r.nm_acctit), debit: amt.debit, credit: amt.credit,
      tradeCode: str(r.cd_trade), tradeName: str(r.nm_trade), remark: str(r.nm_remark),
      project: str(r.nm_project), projectCode: projectCode(r.nm_project), dept: str(r.nm_dept),
    });
  }
  return { lines, duplicates, unreadable };
}
