import { describe, it, expect } from "vitest";
import { dueOn, holidaysKnown, HOLIDAY_YEARS, isOffDay } from "./bizday";

// 연도 넘어갈 때 점검 「라」: 영업일·세금 기한 한 곳.
describe("영업일·기한 한 곳", () => {
  it("기한(YYYYMMDD)이 쉬는 날이면 다음 영업일, 꼴은 YYYYMMDD 그대로", () => {
    expect(dueOn("20270331")).toBe("20270331");          // 수
    expect(dueOn("20290331")).toBe("20290402");          // 토 → 월
    expect(dueOn("20300831")).toBe("20300902");          // 토 → 월
    expect(dueOn("20270915")).toBe("20270917");          // 추석 연휴 → 금
  });
  it("공휴일 표가 있는 해를 알려 준다", () => {
    expect(holidaysKnown(2026)).toBe(true);
    expect(holidaysKnown(2027)).toBe(true);
    expect(holidaysKnown(2031)).toBe(false);
    expect(HOLIDAY_YEARS).toContain(2027);
    expect(isOffDay("2027-12-27")).toBe(true);
  });
});
