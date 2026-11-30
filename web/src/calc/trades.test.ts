import { describe, it, expect } from "vitest";
import { normTradeName, buildTradeIndex, resolveTrade, tradeCodeCheck } from "./trades";
import { line } from "./testdata";

const T = (code: string, name: string) => ({ ...line("20261101", "1", "25300", 1, 0), tradeCode: code, tradeName: name });

describe("거래처 이름 → 위하고 거래처코드 표", () => {
  it("이름 정규화: (주)·주식회사·㈜·공백·괄호 뗌", () => {
    expect(normTradeName(" (주) 가나 [다] ")).toBe("가나다");
    expect(normTradeName("주식회사 가나다(본점)")).toBe("가나다본점");
    expect(normTradeName("㈜가나다")).toBe("가나다");
  });
  const idx = buildTradeIndex([T("001", "(주)가"), T("001", "가"), T("002", "나"), T("003", "나 "), T("", "코드없음")], [{ tradeCode: "004", tradeName: "라" }]);
  it("한 이름에 코드 하나면 ok, 여럿이면 확인 필요, 없으면 못 찾음", () => {
    expect(resolveTrade(idx, "주식회사 가")).toEqual({ status: "ok", code: "1" });
    expect(resolveTrade(idx, "나")).toEqual({ status: "ambiguous", codes: ["2", "3"] });
    expect(resolveTrade(idx, "마")).toEqual({ status: "missing" });
    expect(resolveTrade(idx, "코드없음")).toEqual({ status: "missing" });
    expect(resolveTrade(idx, "라")).toEqual({ status: "ok", code: "4" });   // 자금계획에서 온 코드
  });
  it("정합성 점검: 지급 요청 거래처 중 코드를 찾은 비율, 못 찾은·여럿인 이름 목록", () => {
    const c = tradeCodeCheck([{ 파트너: "가" }, { 파트너: "가" }, { 파트너: "나" }, { 파트너: "마" }], idx);
    expect(c.status).toBe("unknown");
    expect(c.detail).toMatch(/거래처 3곳 중 1곳/);
    expect(c.rows).toEqual([{ name: "나", result: "코드 여럿", codes: "2, 3" }, { name: "마", result: "장부·자금계획에 없음", codes: "" }]);
    expect(tradeCodeCheck([{ 파트너: "가" }], idx).status).toBe("ok");
  });
});

describe("이름→코드 표는 앞 0 을 뗀 코드로 묶는다(keys.ts tradeKey)", () => {
  it("00012 와 12 는 같은 코드", () => {
    const idx = buildTradeIndex([T("00012", "가"), T("12", "가")]);
    expect(resolveTrade(idx, "가")).toEqual({ status: "ok", code: "12" });
  });
});
