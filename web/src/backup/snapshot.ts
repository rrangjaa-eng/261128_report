// 클라우드와 수동 파일이 같은 브라우저 자료를 쓰도록 허용된 키만 한 트랜잭션에서 읽는다.
import { changeStored, UPLOADS, type Backend } from "../localstore";
import { EDITS_KEY, readEdits } from "../report/edits";
import { FIXES_KEY, readFixes } from "../calc/fixes";
import { TRANSFER_KEY, readLogs } from "../transfer/history";
import { SAVED_AT_KEY, readSavedAt } from "./savedAt";
import { SETTINGS_KEYS, settingsFrom } from "./settings";
import { goodCaptures } from "./format";
import { KINDS } from "../upload/parse";

export const BACKUP_KEYS = [UPLOADS, EDITS_KEY, FIXES_KEY, TRANSFER_KEY, SAVED_AT_KEY, ...Object.keys(SETTINGS_KEYS)];

export async function readBackupSnapshot(backend: Backend) {
  let values!: Map<string, unknown>;
  await changeStored(backend, BACKUP_KEYS, current => {
    values = current;
    return new Map(); // 저장할 값 없음. 트랜잭션이 완료돼야 읽은 결과를 사용한다.
  });
  const raw = values.get(UPLOADS);
  const uploads = raw === undefined ? {} : raw;
  if (!goodCaptures(uploads) || Object.keys(uploads).some(k => !Object.hasOwn(KINDS, k))) {
    throw new Error("올린 자료의 형식을 확인해 주세요");
  }
  return {
    uploads,
    settings: settingsFrom(values),
    reportEdits: readEdits(values.get(EDITS_KEY)),
    checkFixes: readFixes(values.get(FIXES_KEY)),
    savedAt: readSavedAt(values.get(SAVED_AT_KEY)),
    transferLog: readLogs(values.get(TRANSFER_KEY)),
  };
}
