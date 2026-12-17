// 직원 수는 closing/headcount.ts(staffPayOf·staffCount·hasNameless) 한 곳에서만 센다(2026-12-17 전수 조사표).
// 예전엔 상시근로자·신용평가 직원 수·팀 인원·팀 예산 1명당 급여가 각자 사원 코드를 모아 셌고, 앞 0·되돌린 급여 처리가 갈렸다.
// 이 검사: 사원 코드(empCode)를 읽는 파일이 새로 생기면 실패한다. ALLOW 는 직원 수를 세지 않는 곳만.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));

const ALLOW: Record<string, string> = {
  "closing/headcount.ts": "직원 수 세기 한 곳",
  "calc/journal.ts": "분개장 읽기(사원 코드 칸을 줄에 붙임)",
  "closing/shareholders.ts": "배당: 주주로 고를 사원별 급여 합과 이름(세지 않음, 저장된 답의 사원 코드와 그대로 맞춤)",
};

describe("직원 수는 headcount.ts 한 곳", () => {
  it("사원 코드(empCode)를 읽는 파일은 허용 목록뿐", () => {
    const got = files.filter((f) => /\bempCode\b/.test(fs.readFileSync(new URL(f, root), "utf8"))).sort();
    expect(got).toEqual(Object.keys(ALLOW).sort());
  });
});
