import { describe, it, expect } from "vitest";
import { filingCalendar } from "./calendar";

describe("신고 일정", () => {
  const c = filingCalendar("20261201");
  it("가까운 순서로 1년 안의 기한만", () => {
    expect(c[0]).toMatchObject({ date: "20261231", what: "2026년 결산일" });
    expect(c.every((f) => f.date > "20261201" && f.date <= "20271201")).toBe(true);
    expect([...c].sort((a, b) => a.date.localeCompare(b.date)).map((f) => f.date)).toEqual(c.map((f) => f.date));
  });
  it("기한이 쉬는 날이면 다음 영업일(2027-01-10 일요일 → 01-11, 2027-04-25 일요일 → 04-26)", () => {
    expect(c.find((f) => f.what.startsWith("원천세 2026년 하반기"))!.date).toBe("20270111");
    expect(c.find((f) => f.what.startsWith("부가세 2027년 1기 예정"))!.date).toBe("20270426");
  });
  it("법인세 3/31, 지방소득세 4/30, 중간예납 8/31", () => {
    expect(c.find((f) => f.what.startsWith("2026년 법인세 신고"))!.date).toBe("20270331");
    expect(c.find((f) => f.what.startsWith("2026년 법인지방소득세"))!.date).toBe("20270430");
    expect(c.find((f) => f.what.includes("중간예납"))!.date).toBe("20270831");
  });
  it("원천세를 매달 내는 회사면 반기 줄을 넣지 않는다", () => {
    expect(filingCalendar("20261201", false).some((f) => f.what.startsWith("원천세"))).toBe(false);
  });
});

describe("결산일은 옮기지 않는다", () => {
  it("2028-12-31(일)도 결산일은 그날, 2029-03-31(토) 법인세는 04-02", () => {
    const c = filingCalendar("20281201");
    expect(c.find((f) => f.what === "2028년 결산일")!.date).toBe("20281231");
    expect(c.find((f) => f.what.startsWith("2028년 법인세 신고"))!.date).toBe("20290402");
  });
});

describe("공휴일 표가 없는 해의 기한은 알린다(점검 라)", () => {
  it("2028년 기한은 토·일만 옮겼다고 적고, 2027년 기한은 적지 않는다", () => {
    const c = filingCalendar("20270601");
    expect(c.find((f) => f.date.startsWith("2028"))!.plain).toContain("2028년 공휴일 표가 아직 없어");
    expect(c.find((f) => f.date.startsWith("2027"))!.plain).not.toContain("공휴일 표가 아직 없어");
  });
});
