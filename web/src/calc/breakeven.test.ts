import { describe, it, expect } from "vitest";
import { breakeven, monthsFromPL, renderBreakeven, type BreakevenMonth } from "./breakeven";
import type { MonthPL } from "./profit";

const M = (mo: number, revenue: number, cost: number, sga: number, complete = true): BreakevenMonth =>
  ({ month: `2026-${String(mo).padStart(2, "0")}`, revenue, cost, sga, complete });
const year = [M(1, 1000, 600, 100), M(2, 1000, 600, 200), M(3, 1000, 600, 300), M(4, 1000, 600, 400), M(5, 1000, 600, 999, false), M(6, 500, 300, 999, false)];

describe("breakeven", () => {
  it("다 들어온 최근 3개월 판관비 평균 ÷ 올해 매출총이익률", () => {
    const b = breakeven(year, "2026");
    expect(b.used.map((u) => u.month)).toEqual(["2026-02", "2026-03", "2026-04"]);
    expect(b.sgaAvg).toBe(300);
    expect(b.grossMargin).toBeCloseTo(0.4);   // (5500−3300)/5500
    expect(b.amount).toBe(750);
    expect(b.avgRevenue).toBe(1000);
    expect(b.gap).toBe(250);
    expect(b.how).toContain("영업외");
  });
  it("매출총이익률 0 이하 / 매출 없음 / 완료 달 부족", () => {
    expect(breakeven([M(1, 100, 100, 5), M(2, 100, 120, 5), M(3, 100, 100, 5)], "2026")).toMatchObject({ amount: null });
    expect(breakeven([M(1, 100, 100, 5), M(2, 100, 120, 5), M(3, 100, 100, 5)], "2026").reason).toMatch(/0 이하/);
    expect(breakeven([M(1, 0, 0, 5), M(2, 0, 0, 5), M(3, 0, 0, 5)], "2026").reason).toMatch(/매출이 없어/);
    expect(breakeven([M(1, 100, 50, 5), M(2, 100, 50, 5)], "2026").reason).toMatch(/2개뿐/);
  });
  it("monthsFromPL: 이번 달·전월은 잠정", () => {
    const pl = ["202609", "202610", "202611", "202612"].map((month) => ({ month, revenue: 1, cost: 0, sga: 1 }) as MonthPL);
    expect(monthsFromPL(pl, "20261201").map((m) => m.complete)).toEqual([true, true, false, false]);
  });
  it("HTML", () => {
    const h = renderBreakeven(breakeven(year, "2026"));
    expect(h).toContain("750");
    expect(h).toContain("250원 위");
    expect(h).toContain("넘어야 판관비");
    expect(h).toContain("그보다 적으면 그 달은 손실");   // 2026-12-07 제안서 20번: 「그보다 입력하면」(치환 흔적)
    expect(renderBreakeven(breakeven([], "2026"))).toContain("계산할 수 없음");
  });
});
