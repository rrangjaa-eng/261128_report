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
