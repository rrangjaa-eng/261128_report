import { describe, it, expect } from "vitest";
import { rule, corpTax, RULE_KEYS, ruleRef } from "./rules";
import { creditLaws } from "./creditlaw";
// @ts-expect-error 서버 모듈(JS)
import { LAWS } from "../../../server/lawwatch.mjs";

describe("세법 기준표", () => {
  it("값마다 근거 조문이 있다", () => {
    for (const k of RULE_KEYS) expect(rule(k, 2026).ref.law).toBeTruthy();
  });
  it("그해 값이 없으면 가장 가까운 앞 해 값을 쓰되 '확인 필요'", () => {
    const r = rule("최저한세율", 2031);
    expect(r.value).toBe(0.07);
    expect(r.status).toBe("확인 필요");
  });
  it("2026년 법인세: 2억 10%, 초과분 20%", () => {
    expect(corpTax(100_000_000, 2026)).toBe(10_000_000);
    expect(corpTax(300_000_000, 2026)).toBe(20_000_000 + 20_000_000);
  });
  it("2025년 법인세: 2억 9%", () => { expect(corpTax(200_000_000, 2025)).toBe(18_000_000); });
  it("과세표준이 0 이하면 0", () => { expect(corpTax(-5, 2026)).toBe(0); });
});
describe("기준표 해", () => {
  it("그해 값이 따로 없으면 앞 해 값을 쓰되 확인 필요", () => { expect(rule("최저한세율", 2026).status).toBe("확인 필요"); });
  it("그해 값이 있으면 자료확인", () => { expect(rule("법인세율", 2026).status).toBe("자료확인"); });
  it("살펴본 해 뒤는 확인 필요", () => { expect(rule("법인세율", 2027).status).toBe("확인 필요"); });
});

describe("조문을 받을 수 있는 법령", () => {
  it("기준표와 감면·공제 후보가 쓰는 법령은 모두 서버가 받는 법령 목록(server/lawwatch.mjs)에 있다", () => {
    const laws = [...RULE_KEYS.map((k) => ruleRef(k).law), ...creditLaws(2026).map((c) => c.ref.law)];
    expect(laws.filter((l) => !(LAWS as string[]).includes(l))).toEqual([]);
  });
});

describe("법인세+지방소득세 한 곳", () => {
  it("지방소득세는 산출세액 × 비율, 10원 아래 버림", async () => {
    const { localTax, taxWithLocal } = await import("./rules");
    expect(localTax(1_234_567, 2026)).toBe(123_450);
    expect(taxWithLocal(100_000_000, 2026)).toBe(corpTax(100_000_000, 2026) + localTax(corpTax(100_000_000, 2026), 2026));
  });
  it("과세표준에서 금액을 빼면 줄어드는 세금(한계세율, 0 아래로 안 감)", async () => {
    const { taxCut, taxWithLocal } = await import("./rules");
    expect(taxCut(300_000_000, 100_000_000, 2026)).toBe(taxWithLocal(300_000_000, 2026) - taxWithLocal(200_000_000, 2026));
    expect(taxCut(50_000_000, 80_000_000, 2026)).toBe(taxWithLocal(50_000_000, 2026));
    expect(taxCut(50_000_000, -10_000_000, 2026)).toBe(taxWithLocal(50_000_000, 2026) - taxWithLocal(60_000_000, 2026));
  });
});

describe("지방소득세 끝수·개인 비율", () => {
  it("localOf: 세액 × 비율, 10원 아래 버림", async () => {
    const { localOf } = await import("./rules");
    expect(localOf(140_007, 0.1)).toBe(14_000);
  });
  it("개인지방소득세 비율은 법인 것과 따로(지방세법 92조)", () => {
    expect(rule<number>("개인지방소득세비율", 2026).value).toBe(0.1);
    expect(ruleRef("개인지방소득세비율")).toMatchObject({ law: "지방세법", jo: 92 });
  });
});

