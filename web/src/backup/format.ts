// 백업 파일 모양. 이 PC에 내려받고, 되살릴 때 고른 파일을 읽는다. 어디로도 보내지 않는다.
import type { Captures } from "../localstore";
import { KINDS } from "../upload/parse";
import { scrubRow } from "../upload/scrub";
import { ALL_SOURCES } from "../view";
import { pickSettings } from "./settings";
import { readSavedAt, type SavedAt } from "./savedAt";
import { readLogs, type LogEntry } from "../transfer/history";

export const BACKUP_KIND = "report-261128-backup";
export const BACKUP_VERSION = 1;

export interface Backup {
  kind: typeof BACKUP_KIND;
  version: typeof BACKUP_VERSION;
  madeAt: string;
  extension: Captures;
  uploads: Captures;
  /** 확장에 닿지 못해 확장 자료 없이 만든 백업. 되살릴 때 확장 자료를 건드리지 않는다. */
  extensionSkipped?: true;
  /** 대표 보고에서 고친 값(report/edits.ts). 없으면 빈 것. */
  reportEdits?: Record<string, unknown>;
  /** 점검에서 본인이 직접 정한 것(calc/fixes.ts: 거래처·프로젝트 잇기, 날짜, 짝, 확인함). 없으면 빈 것. */
  checkFixes?: Record<string, unknown>;
  /** 본인이 정한 값(최소 보유현금·팀 목표·결산 답·보고 인쇄 기록·금요일 출금 체크, backup/settings.ts). 없으면 빈 것. */
  settings?: Record<string, unknown>;
  /** 값 칸마다 바뀐 시각(backup/savedAt.ts). 다른 기기와 합칠 때 칸마다 더 최근 값을 고르는 데 쓴다. 없으면 빈 것. */
  savedAt?: SavedAt;
  /** 이체 파일을 만든 기록(transfer/history.ts). 지급 표·거래처·금액·파일 이름만(계좌번호 없음). 없으면 빈 것. */
  transferLog?: LogEntry[];
}

export function makeBackup(a: { extension: Captures; uploads: Captures; now: Date; extensionSkipped?: boolean; reportEdits?: Record<string, unknown> | null; checkFixes?: Record<string, unknown> | null; settings?: Record<string, unknown> | null; savedAt?: SavedAt | null; transferLog?: LogEntry[] | null }): Backup {
  const b: Backup = { kind: BACKUP_KIND, version: BACKUP_VERSION, madeAt: a.now.toISOString(), extension: a.extension, uploads: a.uploads };
  if (a.extensionSkipped) b.extensionSkipped = true;
  if (a.reportEdits && Object.keys(a.reportEdits).length) b.reportEdits = a.reportEdits;
  if (a.checkFixes && Object.values(a.checkFixes).some((v) => isObj(v) && Object.keys(v).length)) b.checkFixes = a.checkFixes;
  const st = pickSettings(a.settings);
  if (st) b.settings = st;
  const sa = readSavedAt(a.savedAt);
  if (Object.keys(sa).length) b.savedAt = sa;
  const tl = readLogs(a.transferLog);
  if (tl.length) b.transferLog = tl;
  return b;
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** 조각 설명(info)은 없거나 글자·숫자 값만 든 객체. */
const goodInfo = (i: unknown) => i === undefined || (isObj(i) && Object.values(i).every((v) => typeof v === "string" || typeof v === "number"));

/** {이름: {label, parts:{열쇠:{at, rows:[], info?}}}} 모양인지. */
function goodCaptures(v: unknown): v is Captures {
  return isObj(v) && Object.values(v).every((c) => isObj(c) && typeof c.label === "string" && isObj(c.parts)
    && Object.values(c.parts).every((p) => isObj(p) && typeof p.at === "string" && Array.isArray(p.rows) && goodInfo(p.info)));
}

export type ReadResult = { ok: true; backup: Backup } | { ok: false; error: string };

export function readBackup(text: string): ReadResult {
  let j: unknown;
  try { j = JSON.parse(text); } catch { return { ok: false, error: "백업 파일을 읽을 수 없습니다(JSON 아님)." }; }
  if (!isObj(j)) return { ok: false, error: "백업 파일 모양이 맞지 않습니다." };
  if (j.kind !== BACKUP_KIND) return { ok: false, error: "이 사이트의 백업 파일이 아닙니다." };
  if (j.version !== BACKUP_VERSION) return { ok: false, error: `모르는 백업 판(${String(j.version)})입니다.` };
  if (typeof j.madeAt !== "string") return { ok: false, error: "백업 파일 모양이 맞지 않습니다(만든 때)." };
  if (!goodCaptures(j.extension)) return { ok: false, error: "백업 파일 모양이 맞지 않습니다(확장 자료)." };
  if (!goodCaptures(j.uploads)) return { ok: false, error: "백업 파일 모양이 맞지 않습니다(올린 파일 자료)." };
  const badExt = Object.keys(j.extension).find((k) => !Object.hasOwn(ALL_SOURCES, k));
  if (badExt !== undefined) return { ok: false, error: `백업 파일 모양이 맞지 않습니다(모르는 확장 자료 이름: ${badExt}).` };
  const bad = Object.keys(j.uploads).find((k) => !Object.hasOwn(KINDS, k));
  if (bad !== undefined) return { ok: false, error: `백업 파일 모양이 맞지 않습니다(모르는 올린 자료 이름: ${bad}).` };
  // 손으로 고친 백업이어도 개인정보 칸은 다시 걸러 낸다.
  const uploads: Captures = {};
  for (const [k, c] of Object.entries(j.uploads)) {
    uploads[k] = { label: KINDS[k as keyof typeof KINDS].label, parts: Object.fromEntries(Object.entries(c.parts).map(([pk, p]) =>
      [pk, { at: p.at, rows: p.rows.map((row) => (isObj(row) ? scrubRow(row) : row)) }])) };
  }
  return { ok: true, backup: makeBackup({ extension: j.extension, uploads, now: new Date(j.madeAt), extensionSkipped: j.extensionSkipped === true, reportEdits: isObj(j.reportEdits) ? j.reportEdits : null, checkFixes: isObj(j.checkFixes) ? j.checkFixes : null, settings: isObj(j.settings) ? j.settings : null, savedAt: readSavedAt(j.savedAt), transferLog: readLogs(j.transferLog) }) };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** report-backup-YYYYMMDD-HHmm.json (이 PC 시각) */
export function backupFileName(now: Date): string {
  const d = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  return `report-backup-${d}-${pad(now.getHours())}${pad(now.getMinutes())}.json`;
}

/** 백업 안에 든 것: 자료 이름과 줄 수만. 값(금액 등)은 보이지 않는다. */
export function describeBackup(b: Backup): string[] {
  const line = (where: string, c: Captures) => Object.values(c).map((x) =>
    `${where}: ${x.label} ${Object.values(x.parts).reduce((n, p) => n + p.rows.length, 0)}줄`);
  const lines = [...line("확장", b.extension), ...line("올린 파일", b.uploads)];
  return lines.length ? lines : ["(자료 없음)"];
}
