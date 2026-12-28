import { describe, it, expect } from "vitest";
import { seoulParts, seoulYear, seoulYmd8, planMonths, closeYears, hrYears, baseDate, screenInfo, thisYearScreenUrl } from "../src/auto-lib.js";

// 서울 1월 1일 0시 30분 = UTC 12월 31일 15시 30분. PC 시간대가 UTC 여도 확장은 새해로 봐야 한다(연도 넘어갈 때 점검 다).
const NEWYEAR = new Date("2026-12-31T15:30:00Z");
const SRC = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130";

describe("확장 서울 날짜 한 곳", () => {
  it("서울 날짜·해", () => {
    expect(seoulParts(NEWYEAR)).toEqual({ y: 2027, m: 1, d: 1 });
    expect(seoulYear(NEWYEAR)).toBe(2027);
    expect(seoulYmd8(NEWYEAR)).toBe("20270101");
    expect(seoulYear(new Date("2026-12-31T14:59:00Z"))).toBe(2026);
  });
  it("해를 쓰는 곳이 모두 서울 해를 쓴다", () => {
    expect(planMonths(NEWYEAR, 1)).toEqual(["202612", "202701"]);
    expect(closeYears(NEWYEAR)).toEqual([2027, 2026]);
    expect(hrYears(NEWYEAR, "biz_income")).toEqual([2027, 2026]);
    expect(hrYears(NEWYEAR, "staff")).toEqual([2027]);   // 사원등록은 지금 명단 하나(해마다 나뉘지 않음)
    expect(hrYears(new Date("2027-03-31T15:30:00Z"), "biz_income")).toEqual([2027]);   // 서울 4월 1일
    expect(baseDate("", NEWYEAR).date).toBe("2027-01-01");
    expect(screenInfo({ id: "fixed_assets", key: "", rows: 1, total: null, at: "", now: NEWYEAR }).기준연도).toBe("2027");
    expect(thisYearScreenUrl(SRC, "SAAC0105", NEWYEAR)).toContain("2027");
  });
});
