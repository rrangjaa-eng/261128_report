import { describe, it, expect } from "vitest";
import { kindOf, sideOf, openingToBalance, naturalAmount } from "./accounts";

describe("계정 방향(가정)", () => {
  it("첫 자리로 종류를 정한다", () => {
    expect(kindOf("11100")).toBe("자산");
    expect(kindOf("25100")).toBe("부채");
    expect(kindOf("33100")).toBe("자본");
    expect(kindOf("40100")).toBe("매출");
    for (const c of ["50100", "60100", "70100", "80100"]) expect(kindOf(c)).toBe("비용");
  });
  it("모르는 코드는 null", () => {
    expect(kindOf("90100")).toBeNull();
    expect(kindOf("01000")).toBeNull();
    expect(kindOf("")).toBeNull();
    expect(kindOf("1110")).toBeNull();
    expect(sideOf("90100")).toBeNull();
  });
  it("자산·비용은 차변, 부채·자본·매출은 대변", () => {
    expect(sideOf("11100")).toBe("debit");
    expect(sideOf("81100")).toBe("debit");
    expect(sideOf("25100")).toBe("credit");
    expect(sideOf("33100")).toBe("credit");
    expect(sideOf("40100")).toBe("credit");
  });
  it("초기이월: 양수 금액은 그 계정의 정상 방향 잔액으로 본다", () => {
    expect(openingToBalance("11100", 1000)).toBe(1000);   // 자산 차변 1000
    expect(openingToBalance("25100", 1000)).toBe(-1000);  // 부채 대변 1000 → 차변−대변 = -1000
    expect(openingToBalance("33100", -200)).toBe(200);    // 자본 음수(결손) → 차변 쪽
    expect(openingToBalance("90100", 1000)).toBeNull();   // 방향 모름 → 해석 못 함
  });
  it("정상 방향 금액으로 보이기", () => {
    expect(naturalAmount("25100", -1000)).toBe(1000);
    expect(naturalAmount("11100", -50)).toBe(-50);
    expect(naturalAmount("90100", 10)).toBeNull();
  });
});
<<<<<<< HEAD
=======

import { ACCOUNT_ASSUMPTIONS, inGroup, isRevenue, isExpense, isCost } from "./accounts";

describe("계정코드 범위(가정 4)", () => {
  it("앞 3자리로 묶음을 정한다", () => {
    expect(inGroup("10100", "cash")).toBe(true);
    expect(inGroup("10399", "cash")).toBe(true);
    expect(inGroup("10400", "cash")).toBe(false);
    expect(inGroup("10800", "receivable")).toBe(true);
    expect(inGroup("25500", "vatPayable")).toBe(true);
    expect(inGroup("13500", "vatReceivable")).toBe(true);
    expect(inGroup("25400", "withholding")).toBe(true);
    expect(inGroup("25700", "suspense")).toBe(true);
    expect(inGroup("81800", "depreciation")).toBe(true);
    expect(inGroup("1010", "cash")).toBe(false); // 5자리 아님
  });
  it("가정 목록은 모두 이름이 있다", () => {
    for (const g of Object.values(ACCOUNT_ASSUMPTIONS)) expect(g.label).not.toBe("");
  });
  it("매출 4xxxx, 비용 5~8xxxx, 원가 = 5xxxx 또는 이름에 (도)", () => {
    expect(isRevenue("40100")).toBe(true);
    expect(isRevenue("50100")).toBe(false);
    expect(isExpense("81100")).toBe(true);
    expect(isExpense("40100")).toBe(false);
    expect(isCost("50100", "외주비")).toBe(true);
    expect(isCost("81100", "외주비(도)")).toBe(true);
    expect(isCost("81100", "복리후생비")).toBe(false);
    expect(isCost("40100", "매출(도)")).toBe(false); // 비용 계정이 아니면 원가 아님
  });
});
>>>>>>> b6f65df451f2743ee8e0324faff266243c48db8a
