// 세금 기한·중간예납 셈·부가세 분기 셈은 한 곳(중복 계산 묶음 4, 2026-12-17). 다른 파일에 사본이 다시 생기면 실패한다.
// 기한: closing/rules.ts(corpTaxDue·corpLocalDue·interimDue·vatDueDate·whtDueDate·agmDay). 중간예납 6/12: closing/schedule.ts interimOf.
// 부가세 앞 분기 환급 빼기: calc/cashflow.ts vatQuarterRaw. 장부 감가상각비: closing/fixedassets.ts bookedDepreciation.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));
const hits = (re: RegExp, allow: string[]) =>
  files.filter((f) => !allow.includes(f)).flatMap((f) => fs.readFileSync(new URL(f, root), "utf8").split("\n").map((l, i) => [f, i + 1, l] as const).filter(([, , l]) => re.test(l)).map(([f, n]) => `${f}:${n}`));

describe("세금 기한·셈 한 곳", () => {
  it("세금 기한 날짜(3/31·4/30·8/31·25일·10일)를 dueOn 으로 직접 만들지 않는다(rules.ts 기한 함수로)", () => {
    expect(hits(/dueOn\(`\$\{[^}]+\}(0331|0430|0831|25|10)`\)/, ["closing/rules.ts"])).toEqual([]);
  });
  it("중간예납 6/12 셈은 schedule.ts interimOf 하나", () => {
    expect(hits(/\*\s*6\s*\/\s*12/, ["closing/schedule.ts"])).toEqual([]);
  });
  it("부가세 셈(vatNet)은 cashflow.ts 안에서만 부른다(밖은 vatQuarterRaw)", () => {
    expect(hits(/\bvatNet\(/, ["calc/cashflow.ts"])).toEqual([]);
  });
  it("감가상각비 계정 금액 합은 fixedassets.ts bookedDepreciation 하나(손익 보고의 달별 셈 profit.ts 는 따로)", () => {
    expect(hits(/inGroup\([^)]*"depreciation"\)\)\.reduce/, ["closing/fixedassets.ts"])).toEqual([]);
  });
});
