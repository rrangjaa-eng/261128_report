import { describe, it, expect } from "vitest";
import { cnoOf, requestCno, pickSmartaTab, companyCheck, otherCompany } from "../src/auto-lib.js";

const A = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=111&cd_com=a&gisu=2&yminsa=2026";
const B = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=222&cd_com=b&gisu=2&yminsa=2026";

describe("위하고 회사 번호(1단계, 2026-12-08)", () => {
  it("SmartA 주소의 cno 를 읽는다. 없으면 빈 글자", () => {
    expect(cnoOf(A)).toBe("111");
    expect(cnoOf("https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=2")).toBe("");
    expect(cnoOf(undefined)).toBe("");
  });

  it("지금 보고 있는 SmartA 탭을 먼저 고른다", () => {
    const tabs = [{ id: 1, url: A }, { id: 2, url: B }];
    expect(pickSmartaTab(tabs, 2).id).toBe(2);
  });
  it("보고 있는 탭이 아니면, 열린 SmartA 탭이 모두 같은 회사일 때만 고른다", () => {
    expect(pickSmartaTab([{ id: 1, url: A }, { id: 3, url: A }], 9).id).toBe(1);
    expect(() => pickSmartaTab([{ id: 1, url: A }, { id: 2, url: B }], 9)).toThrow(/여러 회사/);
  });
  it("회사 번호 없는 탭은 고르지 않는다", () => {
    expect(pickSmartaTab([{ id: 1, url: "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=2" }], 1)).toBe(null);
  });

  it("기억한 회사가 없으면 지금 회사를 기억한다", () => {
    expect(companyCheck("", "111")).toEqual({ ok: true, remember: "111" });
  });
  it("기억한 회사와 같으면 그대로 모은다", () => {
    expect(companyCheck("111", "111")).toEqual({ ok: true });
  });
  it("기억한 회사와 다르면 모으지 않는다", () => {
    const r = companyCheck("111", "222");
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/다른 회사/);
  });
  it("위하고 회사 번호를 못 읽으면 모으지 않는다", () => {
    expect(companyCheck("111", "").ok).toBe(false);
    expect(companyCheck("", "").ok).toBe(false);
  });

  it("받은 응답이 기억한 회사와 다르면 버린다(평소 엿보기 포함)", () => {
    expect(otherCompany("111", { source: "wehago_journal", cno: "222" })).toBe(true);
    expect(otherCompany("111", { source: "wehago_journal", cno: "" })).toBe(true);
    expect(otherCompany("111", { source: "wehago_journal", cno: "111" })).toBe(false);
  });
  it("인트라넷 자료는 위하고 회사 번호와 상관없이 받는다", () => {
    expect(otherCompany("111", { source: "intranet_payments" })).toBe(false);
  });
  it("기억한 회사가 아직 없으면 예전처럼 받는다", () => {
    expect(otherCompany("", { source: "wehago_journal", cno: "222" })).toBe(false);
  });
});

describe("requestCno — 응답을 낳은 요청에서 위하고 회사 번호 읽기", () => {
  it("요청 주소의 cno 를 먼저 쓴다", () => {
    expect(requestCno("/smarta/sabm0109/bsflist?cno=8&gisu=3", "", "https://x/#/?cno=9")).toBe("8");
  });
  it("주소에 없으면 요청 본문(폼·JSON)에서 읽는다", () => {
    expect(requestCno("/smarta/x", "gisu=3&cno=8", "")).toBe("8");
    expect(requestCno("/smarta/x", '{"gisu":3,"cno":"8"}', "")).toBe("8");
    expect(requestCno("/smarta/x", '{"cno":8}', "")).toBe("8");
  });
  it("요청에 없으면 화면 주소에서 읽는다", () => {
    expect(requestCno("/smarta/x", "", "https://x/#/smarta?cno=9")).toBe("9");
  });
  it("어디에도 없으면 빈 값", () => {
    expect(requestCno("/smarta/x", "", "https://x/#/smarta")).toBe("");
  });
});
