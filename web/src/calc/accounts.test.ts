import { describe, it, expect } from "vitest";
import { kindOf, sideOf, groupOf, openingToBalance, naturalAmount } from "./accounts";

describe("계정 방향(더존 계정 체계: 앞 세 자리)", () => {
  it("앞 세 자리 범위로 종류를 정한다", () => {
    expect(kindOf("11100")).toBe("자산");
    expect(kindOf("20800")).toBe("자산");     // 차량운반구 — 2로 시작해도 자산(실제 시산표)
    expect(kindOf("25000")).toBe("자산");
    expect(kindOf("25100")).toBe("부채");
    expect(kindOf("33000")).toBe("부채");
    expect(kindOf("33100")).toBe("자본");
    expect(kindOf("40100")).toBe("매출");
    for (const c of ["45100", "50100", "63301", "80100", "95100"]) expect(kindOf(c)).toBe("비용");
    expect(kindOf("90100")).toBe("영업외수익");
    expect(kindOf("96200")).toBe("자산");     // 임차보증금 — 9로 시작해도 자산(실제 시산표)
  });
  it("모르는 코드는 null", () => {
    expect(kindOf("10000")).toBeNull();
    expect(kindOf("01000")).toBeNull();
    expect(kindOf("")).toBeNull();
    expect(kindOf("1110")).toBeNull();
    expect(sideOf("01000")).toBeNull();
  });
  it("자산·비용은 차변, 부채·자본·매출·영업외수익은 대변", () => {
    expect(sideOf("11100")).toBe("debit");
    expect(sideOf("81100")).toBe("debit");
    expect(sideOf("96200")).toBe("debit");
    expect(sideOf("25100")).toBe("credit");
    expect(sideOf("33100")).toBe("credit");
    expect(sideOf("40100")).toBe("credit");
    expect(sideOf("90100")).toBe("credit");
  });
  it("차감 계정(누계액·충당금)은 자산이어도 대변", () => {
    expect(sideOf("20900", "감가상각누계액")).toBe("credit");
    expect(sideOf("10900", "대손충당금")).toBe("credit");
    expect(sideOf("20800", "차량운반구")).toBe("debit");
  });
  it("세목 코드는 앞 세 자리 묶음으로 합친다", () => {
    expect(groupOf("64301")).toBe("643");
    expect(groupOf("64300")).toBe("643");
    expect(groupOf("1")).toBeNull();
  });
  it("초기이월: 양수 금액은 그 계정의 정상 방향 잔액으로 본다", () => {
    expect(openingToBalance("11100", 1000)).toBe(1000);
    expect(openingToBalance("20800", 1000)).toBe(1000);   // 차량운반구 차변
    expect(openingToBalance("96200", 500)).toBe(500);     // 임차보증금 차변
    expect(openingToBalance("25100", 1000)).toBe(-1000);
    expect(openingToBalance("20900", 300, "감가상각누계액")).toBe(-300);
    expect(openingToBalance("33100", -200)).toBe(200);
    expect(openingToBalance("01000", 1000)).toBeNull();
  });
  it("정상 방향 금액으로 보이기", () => {
    expect(naturalAmount("25100", -1000)).toBe(1000);
    expect(naturalAmount("11100", -50)).toBe(-50);
    expect(naturalAmount("01000", 10)).toBeNull();
  });
});

import { ACCOUNT_ASSUMPTIONS, inGroup, isRevenue, isExpense, isCost, plSection } from "./accounts";

describe("계산용 묶음(가정 5)", () => {
  it("앞 3자리로 묶음을 정하고 세목도 들어간다", () => {
    expect(inGroup("10100", "cash")).toBe(true);
    expect(inGroup("10301", "cash")).toBe(true);   // 세목
    expect(inGroup("10400", "cash")).toBe(false);
    expect(inGroup("10800", "receivable")).toBe(true);
    expect(inGroup("25500", "vatPayable")).toBe(true);
    expect(inGroup("13500", "vatReceivable")).toBe(true);
    expect(inGroup("25400", "withholding")).toBe(true);
    expect(inGroup("25700", "suspense")).toBe(true);
    expect(inGroup("81800", "depreciation")).toBe(true);
    expect(inGroup("1010", "cash")).toBe(false);
  });
  it("가정 목록은 모두 이름이 있다", () => {
    for (const g of Object.values(ACCOUNT_ASSUMPTIONS)) expect(g.label).not.toBe("");
  });
  it("매출·비용·원가", () => {
    expect(isRevenue("40100")).toBe(true);
    expect(isRevenue("50100")).toBe(false);
    expect(isExpense("81100")).toBe(true);
    expect(isCost("50100", "외주비")).toBe(true);
    expect(isCost("70100", "")).toBe(true);
    expect(isCost("81100", "외주비(도)")).toBe(true);
    expect(isCost("81100", "복리후생비")).toBe(false);
    expect(isCost("40100", "매출(도)")).toBe(false);
    expect(isCost("95100", "이자(도)")).toBe(false);
  });
  it("손익 구분(세목은 상위를 따름)", () => {
    expect(plSection("40100")).toBe("매출");
    expect(plSection("45101")).toBe("원가");
    expect(plSection("64301")).toBe("원가");
    expect(plSection("81101")).toBe("판관비");
    expect(plSection("90100")).toBe("영업외수익");
    expect(plSection("95100")).toBe("영업외비용");
    expect(plSection("10100")).toBeNull();
    expect(plSection("96200")).toBeNull(); // 임차보증금(자산)
  });
});
