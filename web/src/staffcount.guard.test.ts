// 직원 수는 closing/headcount.ts(StaffPay·staffPayOf) 한 곳에서만 센다(2026-12-17 전수 조사표·리뷰 지적).
// 예전엔 상시근로자·신용평가 직원 수·팀 인원·팀 예산 1명당 급여·배당 주주 급여가 각자 사원 코드를 모아 셌고, 앞 0·되돌린 급여 처리가 갈렸다.
// StaffPay 안쪽 표는 숨겨져(#pay) 밖에서 따로 셀 수 없다. 이 검사는 사원 코드·이름이나 인원 칸을 읽는 줄이 새로 생기면 실패한다(파일·줄 수 고정).
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));

/** 사원 코드·이름(장부 급여 줄), 인원 칸(위하고 급여·원천세 화면). */
const STAFF = /\bemp(Code|Name)\b|\.인원(?![\p{L}\d_])|["'`]인원["'`]/u;

const ALLOW: Record<string, { n: number; why: string }> = {
  "closing/headcount.ts": { n: 4, why: "직원 수 세기 한 곳(StaffPay.add 사원 코드·이름, 급여 화면 달별 인원)" },
  "calc/journal.ts": { n: 3, why: "분개장 읽기: 사원 코드·이름 칸을 줄에 붙임" },
  "closing/whtform.ts": { n: 4, why: "원천세 신고서 대조: 신고된 인원을 그대로 보여 줌(세지 않음) — 인원 칸 읽기 2, 모르는 칸 목록에서 인원 빼기 1, 표 칸 이름 1" },
};

describe("직원 수는 headcount.ts 한 곳", () => {
  it("사원 코드·이름·인원 칸을 읽는 줄은 허용 목록의 파일·줄 수뿐", () => {
    const got: Record<string, number> = {};
    for (const f of files) {
      const n = fs.readFileSync(new URL(f, root), "utf8").split("\n").filter((x) => STAFF.test(x)).length;
      if (n) got[f] = n;
    }
    expect(got).toEqual(Object.fromEntries(Object.entries(ALLOW).map(([f, a]) => [f, a.n])));
  });
  it("직원 수 급여 계정은 staffPayOf 기본값(802~805) 한 곳 — 계정을 따로 주는 곳은 배당 주주 고르기뿐(802만 세던 곳이 갈렸음, 2026-12-23)", () => {
    const own = files.filter((f) => f !== "closing/headcount.ts" && fs.readFileSync(new URL(f, root), "utf8").split("\n")
      .some((x) => x.includes("staffPayOf(") && /_PAY\b|STAFF_WAGE|SALARY|\[\s*["'`]|accounts/.test(x.slice(x.indexOf("staffPayOf(")))));
    expect(own).toEqual(["closing/shareholders.ts"]);
  });
});
