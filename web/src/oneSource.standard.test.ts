// 화면 부품 한 곳(2026-12-25 사용자 카드 「전부, 위험한 순서로」 4묶음): 찾기·짧은 날짜·파일 내려받기·점검 상태 이름을 화면마다 따로 만들지 않는다.
import { describe, expect, it } from "vitest";
import { mdDot, mdKo, mdPad, mdSlash } from "./calc/util";
import { perPage } from "./pager";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const src = new URL("./", import.meta.url);
const walk = (d: string): string[] => fs.readdirSync(new URL(d, src)).flatMap((f) =>
  f.endsWith(".ts") ? (f.endsWith(".test.ts") ? [] : [`${d}${f}`]) : /^[\w-]+$/.test(f) ? walk(`${d}${f}/`) : []);
const hits = (home: string, re: RegExp) => walk("").filter((f) => f !== home).flatMap((f) => fs.readFileSync(new URL(f, src), "utf8").split("\n")
  .map((l, i) => (re.test(l) ? `${f}:${i + 1}` : "")).filter(Boolean));

describe("화면 부품 한 곳", () => {
  it("짧은 날짜 네 꼴은 두 날짜 꼴을 모두 받는다", () => {
    for (const d of ["20261205", "2026-12-05"]) expect([mdSlash(d), mdPad(d), mdKo(d), mdDot(d)]).toEqual(["12/5", "12/05", "12월 5일", "12. 5."]);
  });
  it("짧은 날짜 함수를 calc/util.ts 밖에서 만들지 않는다", () => {
    expect(hits("calc/util.ts", /const \w+ = \((\w+): string\) => `\$\{\+?\1\.slice\((4, 6|5, 7)\)\}(\/|월 |\. )\$\{\+?\1\.slice\((6|8)(, (8|10))?\)\}(일|\.)?`;/)).toEqual([]);
  });
  it("낱말 나누기는 find.ts, 내려받기는 download.ts, 점검 상태 이름은 checkState.ts 만 한다", () => {
    expect(hits("find.ts", /toLowerCase\(\)\.split\(\/\\s/)).toEqual([]);
    expect(hits("download.ts", /createObjectURL/)).toEqual([]);
    expect(hits("checkState.ts", /unknown: "미확인"/)).toEqual([]);
  });
  it("휴대폰 표는 한 쪽 15줄(사용자 2026-12-04), 표가 정한 상한이 더 작으면 상한", () => {
    expect([perPage(true, Infinity, 12), perPage(true, 6, 6), perPage(false, Infinity, 12), perPage(false, 10, 12)]).toEqual([15, 6, 12, 10]);
  });
});
