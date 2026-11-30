import { describe, it, expect } from "vitest";
import { planMonths, smartaScreenUrl, intranetPageUrl, pageSig, monthLabel, monthsByYear } from "../src/auto-lib.js";

const SRC = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130";

describe("자금계획 달 목록", () => {
  it("지난달 + 이번 달부터 6개월(해 넘김 포함)", () => {
    expect(planMonths(new Date(2026, 10, 30), 6)).toEqual(["202610", "202611", "202612", "202701", "202702", "202703", "202704"]);
  });
  it("1월이면 지난달은 작년 12월", () => {
    expect(planMonths(new Date(2027, 0, 5), 1)).toEqual(["202612", "202701"]);
  });
  it("해마다 나눈다(기수가 해마다 다름)", () => {
    expect(monthsByYear(["202612", "202701", "202702"])).toEqual([[2026, ["202612"]], [2027, ["202701", "202702"]]]);
  });
  it("달 목록에서 누를 글자", () => {
    expect(monthLabel("202701")).toBe("2027년 01월");
  });
});

describe("위하고 화면 주소", () => {
  it("연도 없이: 화면 번호만 바꾸고 나머지 주소는 그대로(예전 확장과 같음, 분개장)", () => {
    expect(smartaScreenUrl(SRC, "SABK0113")).toBe("https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130");
  });
  it("연도를 주면: 기수·연도를 그해로, 날짜(searchDate)는 뺀다(자금계획 계획월 보기)", () => {
    expect(smartaScreenUrl(SRC, "SAFM0102", 2026)).toBe("https://smarta.wehago.com/#/smarta/account/SAFM0102?cno=123&cd_com=abc&gisu=2&yminsa=2026");
    expect(smartaScreenUrl(SRC, "SAFM0102", 2027)).toBe("https://smarta.wehago.com/#/smarta/account/SAFM0102?cno=123&cd_com=abc&gisu=3&yminsa=2027");
  });
  it("searchData 가 있으면 그해 1/1~12/31로 바꾼다", () => {
    const src = SRC + "&searchData=2026010120261130";
    expect(smartaScreenUrl(src, "SAFM0102", 2027)).toContain("searchData=2027010120271231");
  });
  it("연도를 주었는데 주소에 기수·연도가 없으면 null", () => {
    expect(smartaScreenUrl("https://smarta.wehago.com/#/smarta/account/SABK0113?cno=1", "SAFM0102", 2026)).toBe(null);
  });
  it("회계 화면이 아닌 탭이면 null", () => {
    expect(smartaScreenUrl("https://smarta.wehago.com/#/main", "SABK0113", 2026)).toBe(null);
  });
});

describe("인트라넷 쪽 넘기기", () => {
  it("쪽 주소", () => {
    // page 는 건너뛸 줄 수(실제 2쪽 링크 ?page=10). 첫 쪽은 page 없이.
    expect(intranetPageUrl("project", 0)).toBe("https://intranet.plant8.co.kr/project/index/");
    expect(intranetPageUrl("project", 10)).toBe("https://intranet.plant8.co.kr/project/index/?page=10");
    expect(intranetPageUrl("payment", 20)).toBe("https://intranet.plant8.co.kr/payment/index/?page=20");
  });
  it("같은 줄이 다시 나오면 같은 쪽으로 본다(끝쪽 다음)", () => {
    const a = [{ 번호: "1", 이름: "가" }], b = [{ 번호: "1", 이름: "가" }], c = [{ 번호: "2", 이름: "나" }];
    expect(pageSig(a)).toBe(pageSig(b));
    expect(pageSig(a)).not.toBe(pageSig(c));
    expect(pageSig([])).toBe("");
  });
});
