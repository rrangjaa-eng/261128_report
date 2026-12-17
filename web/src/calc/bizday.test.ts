import { describe, it, expect } from "vitest";
import { dueOn, holidaysKnown, HOLIDAY_YEARS, isOffDay } from "./bizday";
import { seoulYmd } from "./util";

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
  // 공휴일 표는 해마다 손으로 더한다(docs/ROUTINE.md 매년). 11월부터 다음 해 표가 없으면 검사가 실패해 알린다.
  it("11월부터는 다음 해 공휴일 표가 있어야 한다(우주항공청 월력요항)", () => {
    const t = seoulYmd(Date.now()), y = +t.slice(0, 4);
    if (+t.slice(4, 6) >= 11) expect(holidaysKnown(y + 1), `${y + 1}년 공휴일을 web/src/calc/bizday.ts 에 더하세요`).toBe(true);
    expect(holidaysKnown(y), `${y}년 공휴일을 web/src/calc/bizday.ts 에 더하세요`).toBe(true);
  });
});
