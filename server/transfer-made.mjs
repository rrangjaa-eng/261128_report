// 만든 이체 파일 기록 한 장(문제 분석 2, 2026-12-29): 본인 버킷 transfer/made.json. 이체 파일을 만들기 직전에 먼저 적는 곳이다.
// 읽을 때 받은 판 번호가 그대로일 때만 쓰므로, 두 PC가 거의 동시에 눌러도 먼저 적은 쪽만 만든다. 계좌번호는 들어가지 않는다.
import { jsonHistoryName, makeJsonStore } from "./worklog.mjs";
import { goodMade } from "./transfer-ledger.mjs";

export const TRANSFER_MADE = "transfer/made.json";
export const TRANSFER_MADE_MAX = 5 * 1024 * 1024;

export function makeTransferMade({ bucket, token, fetchFn, now }) {
  return makeJsonStore({ bucket, token, fetchFn, now, name: TRANSFER_MADE, max: TRANSFER_MADE_MAX, valid: goodMade, historyName: (at) => jsonHistoryName("transfer", at), what: "이체 파일 기록" });
}
