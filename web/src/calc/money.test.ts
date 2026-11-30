import { describe, it, expect } from "vitest";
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

import { parseLooseAmount, parsePercent } from "./money";
describe("인트라넷 금액·비율", () => {
  it("끝의 '원'과 공백을 떼고 읽는다", () => {
    expect(parseLooseAmount("1,000원")).toBe(1000);
    expect(parseLooseAmount(" 2,500 원 ")).toBe(2500);
    expect(parseLooseAmount("")).toBeNull();
    expect(parseLooseAmount("미정")).toBeNull();
  });
  it("비율 '12.5%' → 12.5", () => {
    expect(parsePercent("12.5%")).toBe(12.5);
    expect(parsePercent("-3 %")).toBe(-3);
    expect(parsePercent("")).toBeNull();
    expect(parsePercent("x")).toBeNull();
  });
});
