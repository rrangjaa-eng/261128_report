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

// 전수 조사 묶음 6: 표가 없는 해는 이체일·세금 기한이 주말만 피한다(조용히 틀림). 표가 끝나기 전에 검사가 먼저 알린다.
//   docs/ROUTINE.md 매년 9번(6~11월 다음 해 공휴일 넣기)을 놓치면 11월부터 모든 PR 검사가 여기서 멈춘다.
/** now(YYYY-MM-DD)에 필요한 공휴일 표가 없는 해(없으면 null). 11월부터는 다음 해도 필요. */
const missingYear = (now: string): number | null => {
  const y = +now.slice(0, 4);
  if (!holidaysKnown(y)) return y;
  return +now.slice(5, 7) >= 11 && !holidaysKnown(y + 1) ? y + 1 : null;
};
describe("공휴일 표가 앞서 있다", () => {
  it("판정: 10월엔 다음 해 표가 없어도 되고, 11월부터는 있어야 한다", () => {
    const last = HOLIDAY_YEARS.at(-1)!;
    expect(missingYear(`${last}-10-31`)).toBeNull();
    expect(missingYear(`${last}-11-01`)).toBe(last + 1);
    expect(missingYear(`${last + 1}-01-02`)).toBe(last + 1);
  });
  it("오늘(서울) 필요한 표가 있다", async () => {
    const { seoulIso } = await import("./util");
    const y = missingYear(seoulIso(Date.now()));
    expect(y, `${y}년 공휴일을 calc/bizday.ts HOLIDAYS 에 넣으세요(docs/ROUTINE.md 매년 9번)`).toBeNull();
  });
});
