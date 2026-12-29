// 사이트에서 본인이 정한 값(자료가 아닌 것)을 백업·클라우드에 함께 싣는다(사용자 2026-12-01 결정: 연동 계획 4).
// 다른 기기·자동 점검(selfaudit)이 같은 값으로 계산하게 한다. 이 목록 밖의 저장 값(계좌 파일 등)은 싣지 않는다.
import type { Backend } from "../localstore";

/** 저장소 열쇠 → 설명. 열쇠는 각 화면이 쓰는 이름 그대로. */
export const SETTINGS_KEYS = {
  minCash: "최소 보유현금",
  teamTargets: "팀 목표",
  loanDue: "차입금 만기일(직접 입력)",
  loanDueState: "차입금 연장 여부(만기에 연장·연장 예정·만기 상환 예정)",
  manualOut: "직접 입력한 예정 출금(장부·인트라넷에 없는 것)",
  "closing-answers": "결산 질문 답",
  "closing-rules": "세법 기준 확인 값",
  "closing-articles": "조문별 확인한 글(바뀌었는지 견주는 기준)",
  "closing-lawwatch": "세법 조문 확인 기록",
  "closing-estlog": "매월 남긴 법인세 연말 예상",
  "closing-budget": "확정한 연간 예산",
  reportHistory: "대표 보고 비교 기록(예상과 실제 비교)",
  forecastLog: "수집 때마다 남긴 4주 예상 잔액(예상 정확도 표)",
  reportExtras: "대표 보고서에 넣을 항목과 순서, 직접 넣은 기한",
  reportArchive: "대표 보고 제출본과 이전 인쇄본",
  watchNotes: "경영 살핌에 직접 넣은 칸(지원금 조건·남은 연차·경품 계정·남은 상품권)",
  payoutChecks: "금요일 출금 체크",
  transferSplits: "지급 나누기(지급일별 계좌 id·금액)",
} as const;
/** 백업에 싣지 않고 이 기기에만 두는 열쇠와 까닭. 새 열쇠는 위 목록이나 여기 가운데 하나에 꼭 적는다(keys.test.ts). */
export const DEVICE_KEYS = {
  lastCollectDiff: "이 브라우저의 마지막 수집 전후 비교(다시 수집하면 새로 만듦)",
  collectBefore: "마지막으로 본 자료(다음 수집이 끝나면 견주고 새것으로 바꿈. 자료 자체는 백업에 따로 들어감)",
  worklogUnsent: "서버에 못 보낸 일지(다음에 열 때 업무일지 서버로 보내고 지움)",
  worklogUnsentUnreadable: "모양이 이상해 읽지 못한 안 보낸 일지(옮겨 둠)",
  backupTimes: "이 PC에서 백업 파일을 받은 때와 되돌린 때(이 브라우저의 일이라 되돌릴 값이 아님)",
} as const;
export const BACKUP_TIMES = "backupTimes";
export const readBackupTimes = (v: unknown): { save?: string; restore?: string } => {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>, at = (k: string) => (typeof o[k] === "string" ? { [k]: o[k] as string } : {});
  return { ...at("save"), ...at("restore") };
};
export type SettingKey = keyof typeof SETTINGS_KEYS;
const KEYS = Object.keys(SETTINGS_KEYS) as SettingKey[];

/** 정해 둔 것만 모은다(없거나 빈 것은 뺌). */
export async function readSettings(b: Backend): Promise<Record<string, unknown>> {
  const values = new Map<string, unknown>();
  // 어느 한 키라도 못 읽으면 빈 값으로 덮지 않도록 실패를 넘긴다.
  for (const k of KEYS) values.set(k, await b.get(k));
  return settingsFrom(values);
}

export function settingsFrom(values: ReadonlyMap<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of KEYS) {
    const v = values.get(k);
    if (v === undefined || v === null || (typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length)) continue;
    out[k] = v;
  }
  return out;
}

/** 백업에서 알려진 열쇠만 되살린다. */
export async function restoreSettings(b: Backend, v: unknown): Promise<string[]> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return [];
  const done: string[] = [];
  for (const k of KEYS) if (Object.hasOwn(v, k)) { await b.set(k, (v as Record<string, unknown>)[k]); done.push(SETTINGS_KEYS[k]); }
  return done;
}

/** 백업 읽기에서 모양 걸러 내기: 알려진 열쇠만 남김. */
export function pickSettings(v: unknown): Record<string, unknown> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, unknown> = {};
  for (const k of KEYS) if (Object.hasOwn(v, k)) out[k] = (v as Record<string, unknown>)[k];
  return Object.keys(out).length ? out : null;
}
