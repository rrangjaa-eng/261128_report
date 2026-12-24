import { describe, it, expect } from "vitest";
import { cnt, eokAxis, eokExact, eokT, signedEok, signedEokT, signedWonT, withUnit } from "./money";
import { parseAmount, readPair } from "./money";

describe("parseAmount", () => {
  it("숫자는 그대로", () => {
    expect(parseAmount(1000)).toBe(1000);
    expect(parseAmount(-25)).toBe(-25);
    expect(parseAmount(0)).toBe(0);
    expect(parseAmount(12.5)).toBe(12.5);
  });
  it("쉼표 넣은 글자", () => {
    expect(parseAmount("360,100,000")).toBe(360100000);
    expect(parseAmount("1000")).toBe(1000);
    expect(parseAmount("1,234.50")).toBe(1234.5);
  });
  it("괄호와 빼기는 음수", () => {
    expect(parseAmount("(1,000)")).toBe(-1000);
    expect(parseAmount("-1,000")).toBe(-1000);
    expect(parseAmount("( 1,000 )")).toBe(-1000);
    expect(parseAmount("- 1,000")).toBe(-1000);
  });
  it("앞뒤 공백 허용", () => {
    expect(parseAmount("  2,000 ")).toBe(2000);
    expect(parseAmount("\t7\n")).toBe(7);
  });
  it("0 과 -0 은 0", () => {
    expect(Object.is(parseAmount("-0"), 0)).toBe(true);
    expect(Object.is(parseAmount(-0), 0)).toBe(true);
  });
  it("못 읽으면 null(0 아님)", () => {
    for (const v of ["", "   ", "abc", "1,00", "12,3456", "1.2.3", "(1,000", "--1", "-(1)", "1-", "₩1,000", "1 000"])
      expect(parseAmount(v), JSON.stringify(v)).toBeNull();
    for (const v of [null, undefined, NaN, Infinity, true, {}, []])
      expect(parseAmount(v), String(v)).toBeNull();
  });
});

describe("readPair(차변, 대변)", () => {
  it("둘 다 읽히면 그대로", () => expect(readPair("1,000", "0")).toEqual({ debit: 1000, credit: 0 }));
  it("한쪽만 비었으면 빈 쪽은 0(가정: 한 줄은 한쪽에만 금액)", () => {
    expect(readPair("", "500")).toEqual({ debit: 0, credit: 500 });
    expect(readPair(300, null)).toEqual({ debit: 300, credit: 0 });
  });
  it("둘 다 비었으면 못 읽음", () => expect(readPair("", undefined)).toEqual({ error: expect.any(String) }));
  it("읽을 수 없는 글자가 있으면 못 읽음", () => {
    expect(readPair("abc", "0")).toEqual({ error: expect.any(String) });
    expect(readPair("", "x")).toEqual({ error: expect.any(String) });
  });
});

import { parseLooseAmount } from "./money";
describe("인트라넷 금액·비율", () => {
  it("끝의 '원'과 공백을 떼고 읽는다", () => {
    expect(parseLooseAmount("1,000원")).toBe(1000);
    expect(parseLooseAmount(" 2,500 원 ")).toBe(2500);
    expect(parseLooseAmount("")).toBeNull();
    expect(parseLooseAmount("미정")).toBeNull();
  });
  it("손으로 넣는 칸: 고른 단위(원·%·년·점) 하나를 끝에서 떼고, 쉼표는 세 자리마다만", () => {
    expect(parseLooseAmount("12.5%", ["원", "%"])).toBe(12.5);
    expect(parseLooseAmount("10 년", ["년", "점"])).toBe(10);
    expect(parseLooseAmount("(1,000)원")).toBe(-1000);
    expect(parseLooseAmount("1,00")).toBeNull();
    expect(parseLooseAmount("12%")).toBeNull();
    expect(parseLooseAmount(1500)).toBe(1500);
  });
  it("비율 '12.5%' → 12.5", () => {
    expect(parseLooseAmount("12.5%", ["%"])).toBe(12.5);
    expect(parseLooseAmount("-3 %", ["%"])).toBe(-3);
    expect(parseLooseAmount("", ["%"])).toBeNull();
    expect(parseLooseAmount("x", ["%"])).toBeNull();
  });
});

// 금액 꼴 하나(사용 편의성 3-나, 2026-12-17): 표 칸 = 숫자만(원 단위), 글 = 「N원」, 요약·카드 = 「억·만」.
import { amt, wonT, signedAmt, eok } from "./money";
describe("금액 꼴", () => {
  it("표 칸: 원 단위 반올림, 쉼표, 음수는 「−」, −0 은 0, 빈 값은 정한 글자", () => {
    expect(amt(1234567.4)).toBe("1,234,567");
    expect(amt(-1500)).toBe("−1,500");
    expect(amt(-0.4)).toBe("0");
    expect(amt(null)).toBe("—");
    expect(amt(undefined, "모름")).toBe("모름");
    expect(amt(NaN, "")).toBe("");
  });
  it("글: 「N원」", () => {
    expect(wonT(98000)).toBe("98,000원");
    expect(wonT(-98000)).toBe("−98,000원");
    expect(wonT(null, "모름")).toBe("모름");
  });
  it("부호 붙임: +·−, 0 은 부호 없음", () => {
    expect(signedAmt(1200)).toBe("+1,200");
    expect(signedAmt(-1200)).toBe("−1,200");
    expect(signedAmt(0)).toBe("0");
    expect(signedAmt(0.3)).toBe("0");
  });
  it("요약: 억·만(만 원 아래 반올림, 만 원 미만은 원)", () => {
    expect(eok(447_700_000)).toBe("4억 4,770만");
    expect(eok(84_100_000)).toBe("8,410만");
    expect(eok(200_000_000)).toBe("2억");
    expect(eok(-84_100_000)).toBe("−8,410만");
    expect(eok(9000)).toBe("9,000원");
    expect(eok(0)).toBe("0");
    expect(eok(NaN)).toBe("—");
  });
  it("글 속 요약: 억·만 뒤에 「원」 한 번(만 원 미만도 「원원」 안 됨)", () => {
    expect(eokT(447_700_000)).toBe("4억 4,770만원");
    expect(eokT(3000)).toBe("3,000원");
    expect(eokT(-3000)).toBe("−3,000원");
    expect(eokT(0)).toBe("0원");
  });
  it("부호 붙은 글 금액: 「+3,000원」·「−3,000원」·「0원」", () => {
    expect(signedWonT(3000)).toBe("+3,000원");
    expect(signedWonT(-3000)).toBe("−3,000원");
    expect(signedWonT(0.2)).toBe("0원");
    expect(signedWonT(null, "모름")).toBe("모름");
  });
  it("부호 붙은 요약: 「+1억 2,000만」, 0 은 부호 없음", () => {
    expect(signedEok(120_000_000)).toBe("+1억 2,000만");
    expect(signedEok(-84_100_000)).toBe("−8,410만");
    expect(signedEok(0)).toBe("0");
    expect(signedEokT(120_000_000)).toBe("+1억 2,000만원");
    expect(signedEokT(-3000)).toBe("−3,000원");
  });
  it("차트 축 짧은 꼴: 4.2억·3,500만·900, 자릿수·만 단위 고르기", () => {
    expect(eokAxis(420_000_000)).toBe("4.2억");
    expect(eokAxis(1_500_000_000)).toBe("15억");
    expect(eokAxis(-35_000_000)).toBe("−3,500만");
    expect(eokAxis(900)).toBe("900");
    expect(eokAxis(241_234_567, 2)).toBe("2.41억");
    expect(eokAxis(241_234_567, "만")).toBe("24,123만");
  });
  it("건수 꼴: 쉼표만", () => {
    expect(cnt(12345)).toBe("12,345");
    expect(cnt(0)).toBe("0");
    expect(cnt(3.5, 2)).toBe("3.50");   // 인원 평균 등 소수 자릿수 고정(옛 toFixed(2)와 같음)
    expect(cnt(1234.56, 1)).toBe("1,234.6");
    expect(cnt(null)).toBe("—");
    expect(cnt(-1.46, 1)).toBe("−1.5");   // 음수는 빼기 기호(금액 amt 와 같게). 옛 「배」 꼴은 toFixed+replace("-")로 손으로 바꿨다
    expect(cnt(-0.04, 1)).toBe("0.0");    // 반올림해 0 이면 부호 없음
    expect(cnt(-1234)).toBe("−1,234");
    expect(withUnit(null, "명")).toBe("—");
    expect(withUnit(1200, "명")).toBe("1,200명");
    expect(eokExact(200_000_000)).toBe("2억");
    expect(eokExact(200_000_001)).toBe("200,000,001원");
  });
});

import { pct, pctPt, pctPtT, pctT, signedPct, signedPctPt } from "./money";
describe("비율 꼴", () => {
  it("pctPtT: 이미 % 단위인 값(목표·지분) → 끝 0 없이, ÷100 되돌리기 없음", () => {
    expect(pctPtT(12, 4)).toBe("12%");
    expect(pctPtT(12.5, 2)).toBe("12.5%");
    expect(pctPtT(7, 4)).toBe("7%");
    expect(pctPtT(null)).toBe("—");
  });
  it("이익 ÷ 매출은 pct(이익/매출) 하나로(예전 gapRate), 기준 0 이면 —", () => {
    expect(pct(40_171_431 / 239_000_000)).toBe("16.8%");
    expect(pct(-50 / 100)).toBe("−50.0%");
    expect(pct(null)).toBe("—");
  });
  it("pct: 비율(0.123) → 표·글 「12.3%」, 자릿수 고정, 음수 「−」, 빈 값", () => {
    expect(pct(0.123)).toBe("12.3%");
    expect(pct(0.5)).toBe("50.0%");
    expect(pct(0.5, 0)).toBe("50%");
    expect(pct(-0.0123)).toBe("−1.2%");
    expect(pct(-0.0001)).toBe("0.0%");
    expect(pct(null)).toBe("—");
    expect(pct(undefined, 1, "—")).toBe("—");
    expect(pct(12.345, 1)).toBe("1,234.5%");
  });
  it("pctT: 글 속 비율은 끝 0 없이(세율 등), 소수 자릿수까지만", () => {
    expect(pctT(0.12)).toBe("12%");
    expect(pctT(0.125)).toBe("12.5%");
    expect(pctT(0.099, 4)).toBe("9.9%");
    expect(pctT(0.0245, 4)).toBe("2.45%");
    expect(pctT(null)).toBe("—");
  });
  it("pctPt: 이미 % 단위인 값(12.3)", () => {
    expect(pctPt(12.34)).toBe("12.3%");
    expect(pctPt(70, 0)).toBe("70%");
    expect(pctPt(null)).toBe("—");
  });
  it("signedPct·signedPctPt: 「+1.2%」·「−1.2%」, 0 은 부호 없음", () => {
    expect(signedPct(0.012)).toBe("+1.2%");
    expect(signedPct(-0.012)).toBe("−1.2%");
    expect(signedPct(0)).toBe("0.0%");
    expect(signedPct(0.0001)).toBe("0.0%");
    expect(signedPctPt(-3.25, 1)).toBe("−3.3%");
    expect(signedPctPt(5, 0)).toBe("+5%");
    expect(signedPctPt(null)).toBe("—");
  });
});
