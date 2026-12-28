// 분개장 원문 줄(위하고 키) → 계산용 줄. 중복은 하나로, 못 읽는 줄은 버리지 않고 따로 모은다.
import { str } from "./str";
import { readPair, isBlank, parseAmount } from "./money";
import { seoulYmd } from "./util";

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
  /** 인트라넷 프로젝트 코드: nm_project 앞 대괄호 둘 중 두 번째(실제 모양 '[25168][26036] 이름'). 인트라넷 행사명 [코드]와 같은 값. */
  projectCode: string | null;
  /** 위하고 프로젝트 코드: nm_project 맨 앞 대괄호. */
  wehagoProject: string | null;
  dept: string;          // nm_dept 원문
  /** 위하고 부서 코드: nm_dept 맨 앞 대괄호(실제 모양 '[0002]기획1팀'). 팀은 이 코드로 나눈다. */
  deptCode: string | null;
  /** 부서 이름(코드 뒤 글자). 화면 표시용, 잇는 데는 안 씀. */
  deptName: string;
  /** 사원 코드: nm_emp 맨 앞 대괄호(실제 모양 '[0001]이름', 급여 802·퇴직급여 806 줄에서 봄). 없으면 칸이 없다. */
  empCode?: string;
  /** 사원 이름(코드 뒤 글자). 화면 표시용. */
  empName?: string;
}

export type RawRow = Record<string, unknown>;
export interface Unreadable { row: RawRow; reason: string }
export interface JournalResult { lines: JournalLine[]; duplicates: number; unreadable: Unreadable[] }


/** '[26218]이름' → '26218'. 맨 앞 대괄호가 없거나 비었으면 null. */
export function projectCode(v: unknown): string | null {
  const m = /^\s*\[([^\]]*)\]/.exec(str(v));
  const code = m?.[1]?.trim();
  return code ? code : null;
}

/**
 * 분개장 nm_project → 위하고 코드·인트라넷 코드. 실제 자료(2026-11-30 백업): '[25168][26036] 이름' 4,797줄,
 * 대괄호 하나뿐인 줄('[25998]이름')은 위하고 코드뿐이라 인트라넷 코드는 null.
 */
export function journalProjectCodes(v: unknown): { wehago: string | null; intranet: string | null } {
  const head = /^\s*((?:\[[^\]]*\]\s*)*)/.exec(str(v))?.[1] ?? "";
  const codes = [...head.matchAll(/\[([^\]]*)\]/g)].map((m) => m[1]!.trim());
  return { wehago: codes[0] || null, intranet: codes.length >= 2 ? codes[1] || null : null };
}

/** nm_dept '[0002]기획1팀' → 코드 '0002'·이름 '기획1팀'. 대괄호가 없으면 코드 null, 이름은 원문. */
export function deptOf(v: unknown): { code: string | null; name: string } {
  const m = /^\s*\[([^\]]*)\]\s*(.*)$/.exec(str(v));
  return m ? { code: m[1]!.trim() || null, name: m[2]!.trim() } : { code: null, name: str(v) };
}

/** YYYYMMDD(구분자 - . / 허용, 숫자도 허용) → YYYYMMDD. 달력에 없는 날이면 null. */
import { normDate } from "../../../server/ymd.mjs";
/** 날짜 칸 읽기 원천은 server/ymd.mjs 한 곳(서버·확장도 같은 파일). */
export { normDate, leadDate } from "../../../server/ymd.mjs";

// 금액 표기("1,000"·1000)가 달라도 같은 줄로 보도록 읽히면 숫자로, 아니면 원문으로.
const amtKey = (v: unknown) => { const n = parseAmount(v); return n === null ? `raw:${str(v)}` : String(n); };

function dupKey(r: RawRow): string {
  const sq = str(r.sq_acttax2);
  if (sq) return `sq\u0000${sq}`;
  return ["f", str(r.da_date), str(r.no_acct), str(r.cd_acctit), amtKey(r.mn_bungae1), amtKey(r.mn_bungae2), str(r.nm_remark)].join("\u0000");
}

// 같은 줄 배열을 여러 화면이 또 정리하지 않게 결과를 담아 둔다(2026-12-04 느림 고침: 한 번 열 때 8번 되풀이, 실제 자료 약 0.8초).
// 받은 배열(줄 묶음)이 같을 때만 같은 결과. 결과 배열은 얼려 두어 누가 고치면 바로 드러나게 한다.
const journalMemo = new WeakMap<readonly RawRow[], JournalResult>();
export function normalizeJournal(rawRows: RawRow[]): JournalResult {
  const hit = journalMemo.get(rawRows);
  if (hit) return hit;
  const r = normalizeJournalOnce(rawRows);
  Object.freeze(r.lines); Object.freeze(r.unreadable);
  journalMemo.set(rawRows, r);
  return r;
}

function normalizeJournalOnce(rawRows: RawRow[]): JournalResult {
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

    const pc = journalProjectCodes(r.nm_project), dp = deptOf(r.nm_dept), emp = deptOf(r.nm_emp);
    lines.push({
      date, voucher: str(r.no_acct), seq: isBlank(r.sq_acttax2) ? null : str(r.sq_acttax2),
      account, accountName: str(r.nm_acctit), debit: amt.debit, credit: amt.credit,
      tradeCode: str(r.cd_trade), tradeName: str(r.nm_trade), remark: str(r.nm_remark),
      project: str(r.nm_project), projectCode: pc.intranet, wehagoProject: pc.wehago,
      dept: str(r.nm_dept), deptCode: dp.code, deptName: dp.name,
      ...(emp.code ? { empCode: emp.code, empName: emp.name } : {}),
    });
  }
  return { lines, duplicates, unreadable };
}

/** 받은 때(ISO) → 서울 날짜 YYYYMMDD. 읽을 수 없으면 null(받은 날을 모름 → 자르지 않음). */
export const receivedDay = (at: string | null | undefined): string | null => (at && !Number.isNaN(Date.parse(at)) ? seoulYmd(at) : null);

/**
 * 자료를 받은 날(YYYYMMDD, 모르면 null)과 오늘 중 앞선 날 = 그 자료로 알 수 있는 마지막 날.
 * 뒤 날짜로 미리 넣은 전표(12/31 이자 등)가 있어도 받은 날 뒤는 받은 것으로 보지 않는다(2026-12-24 전수 조사). 기준일을 정하는 곳이 모두 쓴다.
 */
export const receivedLimit = (day: string | null | undefined, today: string): string => (day && day < today ? day : today);

/** 확장이 작년 분개장에 붙이는 「12/31 시산표까지 맞춰 봄」 표시(지문기준일)의 날(YYYYMMDD). 있으면 받은 날과 상관없이 그해를 다 받은 것. 없거나 12/31이 아니면 null. */
export function yearEndMark(info: object | null | undefined): string | null {
  const d = normDate((info as Record<string, unknown> | null | undefined)?.지문기준일);
  return d?.endsWith("1231") ? d : null;
}

/** 장부일: 오늘까지의 분개장 마지막 날. 분개장이 없으면 null. */
export function bookDate(lines: JournalLine[], today: string): string | null {
  let d = "";
  for (const l of lines) if (l.date <= today && l.date > d) d = l.date;
  return d || null;
}

/** 지금 장부일: 분개장 마지막 날, 시산표 기준일이 더 늦으면(그 사이 전표 없음) 그 날. 오늘보다도, 자료마다 받은 날(got)보다도 뒤는 쓰지 않는다. 대표 보고·비용표·결산 세금이 같이 쓴다. */
export function nowBookDate(lines: JournalLine[], trialAsOf: string | null | undefined, today: string, got: { book?: string | null; trial?: string | null } = {}): string | null {
  const j = bookDate(lines, receivedLimit(got.book, today)), t = trialAsOf && trialAsOf <= receivedLimit(got.trial, today) ? trialAsOf : null;
  return j && t ? (t > j ? t : j) : j;
}
/** 분개장 프로젝트 칸의 이름(앞 대괄호 코드들을 뗌). 인트라넷 목록에 없는 프로젝트의 표시용. */
export const projectTitle = (l: Pick<JournalLine, "project">): string => l.project.replace(/^\s*(?:\[[^\]]*\]\s*)*/, "");
