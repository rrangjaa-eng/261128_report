import { describe, it, expect } from "vitest";
import { planMonths, smartaScreenUrl, intranetPageUrl, pageSig, monthLabel } from "../src/auto-lib.js";

const SRC = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130";

describe("자금계획 달 목록", () => {
  it("지난달 + 이번 달부터 6개월(해 넘김 포함)", () => {
    expect(planMonths(new Date(2026, 10, 30), 6)).toEqual(["202610", "202611", "202612", "202701", "202702", "202703", "202704"]);
  });
  it("1월이면 지난달은 작년 12월", () => {
    expect(planMonths(new Date(2027, 0, 5), 1)).toEqual(["202612", "202701"]);
  });
  it("달 목록에서 누를 글자", () => {
    expect(monthLabel("202701")).toBe("2027년 01월");
  });
});

describe("위하고 화면 주소", () => {
  it("분개장: 회사 값은 그대로, 기간은 올해 1월 1일~12월 31일", () => {
    const u = smartaScreenUrl(SRC, "SABK0113", 2026);
    expect(u.startsWith("https://smarta.wehago.com/#/smarta/account/SABK0113?")).toBe(true);
    expect(u).toContain("cno=123");
    expect(u).toContain("cd_com=abc");
    expect(u).toContain("searchData=2026010120261231");
    expect(u).not.toContain("searchDate=");
  });
  it("자금계획: 날짜 값을 빼야 계획월 보기로 열린다", () => {
    const u = smartaScreenUrl(SRC, "SAFM0102");
    expect(u).toContain("#/smarta/account/SAFM0102?");
    expect(u).not.toContain("searchDate=");
    expect(u).not.toContain("searchData=");
  });
  it("회계 화면이 아닌 탭이면 null", () => {
    expect(smartaScreenUrl("https://smarta.wehago.com/#/main", "SABK0113", 2026)).toBe(null);
  });
});

describe("인트라넷 쪽 넘기기", () => {
  it("쪽 주소", () => {
    expect(intranetPageUrl("project", 3)).toBe("https://intranet.plant8.co.kr/project/index/?page=3");
    expect(intranetPageUrl("payment", 1)).toBe("https://intranet.plant8.co.kr/payment/index/?page=1");
  });
  it("같은 줄이 다시 나오면 같은 쪽으로 본다(끝쪽 다음)", () => {
    const a = [{ 번호: "1", 이름: "가" }], b = [{ 번호: "1", 이름: "가" }], c = [{ 번호: "2", 이름: "나" }];
    expect(pageSig(a)).toBe(pageSig(b));
    expect(pageSig(a)).not.toBe(pageSig(c));
    expect(pageSig([])).toBe("");
  });
});
