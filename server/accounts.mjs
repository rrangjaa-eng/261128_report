// 거래처 계좌(사용자 요청 2026-12-01): 본인 버킷 accounts/accounts.json 에 둔다. 지급 화면이 이체 파일을 만들 때 쓴다.
// 업무일지와 같은 방식: 읽을 때 받은 판 번호(generation)가 그대로일 때만 쓰고(두 기기 동시 수정 막기), 쓸 때마다 accounts/history/ 에 사본.
// 계좌 원문은 이 파일에만 있다. 서버는 기록(로그)에 내용을 쓰지 않는다.
import { makeJsonStore } from "./worklog.mjs";
import { seoulStamp } from "./seoul.mjs";

export const ACCOUNTS = "accounts/accounts.json";
export const ACCOUNTS_MAX = 1024 * 1024;

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v) => typeof v === "string";
/** 계좌 파일 모양인지(칸 검사는 화면에서). 줄마다 id·거래처코드·은행·계좌번호·예금주·고친 때가 글자여야 한다. */
export function goodAccounts(v) {
  return isObj(v) && v.version === 1 && Array.isArray(v.accounts) && v.accounts.length <= 5000
    && v.accounts.every((a) => isObj(a) && ["id", "code", "bank", "number", "holder", "updatedAt"].every((k) => str(a[k])));
}

export const accountsHistoryName = (now) =>
  `accounts/history/${seoulStamp(now).slice(0, 23).replace(/[:.]/g, "-")}.json`;

export function makeAccountStore({ bucket, token, fetchFn, now }) {
  return makeJsonStore({ bucket, token, fetchFn, now, name: ACCOUNTS, max: ACCOUNTS_MAX, valid: goodAccounts, historyName: accountsHistoryName, what: "계좌" });
}
