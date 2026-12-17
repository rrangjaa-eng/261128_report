import { describe, it, expect } from "vitest";
import { makeCaptures, nearDate } from "./fixtures.mjs";

// 자동 화면 검사 자료는 사이트처럼 서울 날짜로 만든다(연도 넘어갈 때 점검 #12: CI 기계는 UTC).
describe("화면 검사 가짜 자료의 날짜", () => {
  it("UTC 11/30 15:30 = 서울 12/1 0시 30분 → 장부·시산표 기준일이 12월 1일", () => {
    const c = makeCaptures(new Date("2026-11-30T15:30:00Z"));
    expect(c.wehago_trial_balance.parts.t.info.기준일).toBe("20261201");
    const dates = Object.values(c.wehago_journal.parts).flatMap((p) => p.rows.map((r) => r.da_date));
    expect(dates.some((d) => d.startsWith("202612"))).toBe(true);
  });
  it("UTC 12/31 15:30 = 서울 1/1 → 새해 장부", () => {
    const c = makeCaptures(new Date("2026-12-31T15:30:00Z"));
    const dates = Object.values(c.wehago_journal.parts).flatMap((p) => p.rows.map((r) => r.da_date));
    expect(dates.every((d) => d.startsWith("2027"))).toBe(true);
  });
  it("주 제목의 월/일은 오늘에 가장 가까운 해(주가 해를 넘어도)", () => {
    const now = new Date("2026-12-30T01:00:00Z");
    expect(nearDate(1, 3, now)).toBe("2027-01-03");
    expect(nearDate(12, 31, now)).toBe("2026-12-31");
    expect(nearDate(12, 28, new Date("2027-01-02T01:00:00Z"))).toBe("2026-12-28");
  });
});
