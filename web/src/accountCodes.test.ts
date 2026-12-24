// 계정 묶음(어느 계정코드가 무엇인지)은 calc/accounts.ts ACCOUNT_CODES 한 곳에만 둔다(땜빵 전수 조사 묶음 3, 2026-12-17).
// 다른 파일은 계정코드 글자("253"·startsWith("261") 등)를 쓰지 않고 isCode·inAny·codesOf 로 묻는다.
import { describe, it, expect } from "vitest";

const RAW = import.meta.glob(["./**/*.ts", "!./**/*.test.ts", "!./calc/accounts.ts", "!./mock/**"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
// 계정코드가 아닌 세 자리 숫자를 쓰는 줄(파일 + 그 줄 글자 그대로): 위하고 전표 출처 번호표. 파일 통째로 빼지 않는다(전수 조사 묶음 9).
const NOT_ACCOUNTS: { file: string; text: string }[] = [
  { file: "./worklog/ledger.ts", text: 'export const SRC_NAME: Record<string, string> = { "88": "카드", "86": "전자세금계산서", "0": "직접 입력", "40": "급여", "129": "사업소득" };' },
];

const PATTERNS = [
  /(account|acct|code|g|cd_acctit)\b[^;\n]{0,40}(startsWith|===|!==)\s*\(?\s*"[1-9]\d{2}/,
  /\[\s*"[1-9]\d{2}",\s*"[1-9]\d{2}"/,          // ["251", "253", …] 묶음 글자
  /=\s*\[\s*"[1-9]\d{2}"\s*\]/,                  // = ["136"]
  /balOf\([^)]*"[1-9]\d{2}"/,
  /"[1-9]\d{2}"\s*:\s*\d/,                       // { "208": 5 } 코드 열쇠 표
  /"[1-9]\d{2}"\s*:\s*"/,                        // { "208": "차량운반구" }
  /const\s+[A-Z_]+\s*=\s*"[1-9]\d{2}"/,           // const P_AND_L = "400"
  /\/\^\(?(\[[1-9][^\]]*\][^$]|[1-9]\d)/,                     // 정규식 /^25[123]/ · /^(108|110)/ · /^[567]/
];

describe("계정 묶음은 accounts.ts 한 곳", () => {
  it("다른 파일에 계정코드 글자가 없다", () => {
    const bad = Object.entries(RAW).flatMap(([p, s]) =>
      s.split("\n").map((l, i) => [i + 1, l] as const)
        .filter(([, l]) => !/^\s*(\/\/|\*)/.test(l) && PATTERNS.some((re) => re.test(l)))
        .filter(([, l]) => !NOT_ACCOUNTS.some((a) => a.file === p && a.text === l.trim()))
        .map(([n, l]) => `${p}:${n} ${l.trim().slice(0, 80)}`));
    expect(bad).toEqual([]);
  });
  it("빼 둔 줄은 지금도 그 파일에 있고 검사에 걸리는 꼴이다(쓸모없어진 예외를 남기지 않음, 전수 조사 묶음 9)", () => {
    const dead = NOT_ACCOUNTS.filter((a) => !(RAW[a.file] ?? "").split("\n").some((l) => l.trim() === a.text && PATTERNS.some((re) => re.test(l))));
    expect(dead).toEqual([]);
  });
});
