import { describe, it, expect } from "vitest";
import { kindOf, sideOf, groupOf, openingToBalance, naturalAmount } from "./accounts";
import { isCode, accountNameChecks } from "./accounts";

describe("계정 방향(더존 계정 체계: 앞 세 자리)", () => {
  it("앞 세 자리 범위로 종류를 정한다", () => {
    expect(kindOf("10100")).toBe("자산");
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
    expect(sideOf("10100")).toBe("debit");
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
    expect(openingToBalance("10100", 1000)).toBe(1000);
    expect(openingToBalance("20800", 1000)).toBe(1000);   // 차량운반구 차변
    expect(openingToBalance("96200", 500)).toBe(500);     // 임차보증금 차변
    expect(openingToBalance("25100", 1000)).toBe(-1000);
    expect(openingToBalance("20900", 300, "감가상각누계액")).toBe(-300);
    expect(openingToBalance("33100", -200)).toBe(200);
    expect(openingToBalance("01000", 1000)).toBeNull();
  });
  it("정상 방향 금액으로 보이기", () => {
    expect(naturalAmount("25100", -1000)).toBe(1000);
    expect(naturalAmount("10100", -50)).toBe(-50);
    expect(naturalAmount("01000", 10)).toBeNull();
  });
});

import { ACCOUNT_CODES, inGroup, isRevenue, isExpense, isCost, plSection } from "./accounts";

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
    for (const g of Object.values(ACCOUNT_CODES)) expect(g.label).not.toBe("");
  });
  it("매출·비용·원가", () => {
    expect(isRevenue("40100")).toBe(true);
    expect(isRevenue("50100")).toBe(false);
    expect(isExpense("81100")).toBe(true);
    expect(isCost("50100", "외주비")).toBe(true);
    expect(isCost("70100", "")).toBe(true);
    expect(isCost("61100", "외주비(도)")).toBe(true);
    expect(isCost("81100", "외주비(도)")).toBe(false);   // 이름은 안 봄(코드로만). 엇갈리면 accountNameChecks 가 띄움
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

describe("계정 판단은 코드로만(이름은 안 봄)", () => {
  it("차감 계정은 코드로: 109 대손충당금·209 감가상각누계액은 대변, 이름이 '충당금'이어도 코드가 아니면 차변", () => {
    expect(sideOf("10900")).toBe("credit");
    expect(sideOf("20901")).toBe("credit");
    expect(sideOf("10800", "대손충당금")).toBe("debit");
  });
  it("영업외 경계 930/931: 930 잡이익 = 수익, 931 이자비용 = 비용", () => {
    expect(kindOf("93000")).toBe("영업외수익");
    expect(kindOf("93100")).toBe("비용");
    expect(plSection("93100")).toBe("영업외비용");
    expect(kindOf("96200")).toBe("자산");
  });
  it("isCode: 원가·판관비가 끝 두 자리를 같이 씀", () => {
    expect(isCode("81300", "entertain")).toBe(true);
    expect(isCode("61301", "entertain")).toBe(true);
    expect(isCode("81200", "entertain")).toBe(false);
    expect(isCode("93300", "donation")).toBe(true);
  });
  it("accountNameChecks: 코드표와 이름이 엇갈리는 계정만", () => {
    const r = accountNameChecks([
      { code: "10900", name: "대손충당금" },            // 맞음
      { code: "11900", name: "대손충당금" },            // 이름은 충당금인데 표에 없음
      { code: "81300", name: "기업업무추진비" },        // 맞음
      { code: "81300", name: "기업업무추진비" },        // 같은 코드 두 번은 한 번만
      { code: "84500", name: "접대비" },                // 표에 없음
      { code: "93300", name: "잡손실" },                // 코드는 기부금 표인데 이름이 다름
      { code: "93301", name: "잡손실 세목" },           // 세목은 이름 자유
      { code: "81100", name: "외주비(도)" },            // (도)인데 판관비 코드
    ]);
    expect(r.map((x) => x.code)).toEqual(["11900", "81100", "84500", "93300"]);
  });
});

describe("계정 묶음 한 표(땜빵 조사 묶음 3)", () => {
  it("유동·비유동: 자산 175 유동·176 비유동(962 임차보증금도 비유동), 부채 290 유동·291 비유동", async () => {
    const { isNonCurrentAsset, isNonCurrentLiab } = await import("./accounts");
    expect(["17500", "17600", "96200", "10300"].map(isNonCurrentAsset)).toEqual([false, true, true, false]);
    expect(["29000", "29100", "29300"].map(isNonCurrentLiab)).toEqual([false, true, true]);
  });
  it("유형·무형·기타비유동은 201~250, 962 는 넣지 않음", async () => {
    const { isFixedAsset } = await import("./accounts");
    expect(["20100", "23200", "25000", "96200", "17600"].map(isFixedAsset)).toEqual([true, true, true, false, false]);
  });
  it("묶음은 5자리 코드와 앞 세 자리 모두로 물을 수 있고, 여러 묶음은 inAny·codesOf", async () => {
    const { isCode, inAny, codesOf, LOANS, TRADE_RECEIVABLE } = await import("./accounts");
    expect(isCode("26200", "accruedExpense") && isCode("262", "accruedExpense")).toBe(true);
    expect(isCode("23200", "leaseDeposit") && isCode("96200", "leaseDeposit")).toBe(true);
    expect(["26000", "26400", "29100", "29300", "25700"].map((c) => inAny(c, LOANS))).toEqual([true, true, true, true, false]);
    expect(codesOf(TRADE_RECEIVABLE)).toEqual(["108", "110", "120"]);
  });
  it("한 계정은 한 묶음 이름에만(같은 앞 세 자리를 두 묶음이 나눠 갖지 않음)", async () => {
    const { ACCOUNT_CODES } = await import("./accounts");
    const seen = new Map<string, string>(), dup: string[] = [];
    for (const [k, v] of Object.entries(ACCOUNT_CODES)) for (const p of v.prefixes) { if (seen.has(p)) dup.push(`${p}: ${seen.get(p)}·${k}`); seen.set(p, k); }
    expect(dup).toEqual([]);
  });
});

describe("parentCode (계정 묶음 코드 한 곳)", () => {
  it("다섯 자리 계정은 앞 세 자리 + 00, 그 밖은 코드 + 00", async () => {
    const { parentCode } = await import("./accounts");
    expect(parentCode("81101")).toBe("81100");
    expect(parentCode("81100")).toBe("81100");
    expect(parentCode("abc")).toBe("abc00");
  });
});
