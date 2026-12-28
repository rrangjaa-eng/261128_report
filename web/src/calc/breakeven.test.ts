import { describe, it, expect } from "vitest";
import { howText } from "./how";
import { breakeven, monthsFromPL, renderBreakeven, type BreakevenMonth } from "./breakeven";
import type { MonthPL } from "./profit";
import { eokT } from "./money";
import { provisionalOf } from "./provisional";

const M = (mo: number, revenue: number, cost: number, sga: number, complete = true): BreakevenMonth =>
  ({ month: `2026-${String(mo).padStart(2, "0")}`, revenue, cost, sga, complete });
const year = [M(1, 1000, 600, 100), M(2, 1000, 600, 200), M(3, 1000, 600, 300), M(4, 1000, 600, 400), M(5, 1000, 600, 999, false), M(6, 500, 300, 999, false)];

describe("breakeven", () => {
  it("다 들어온 최근 3개월 판관비 평균 ÷ 올해 매출총이익률", () => {
    const b = breakeven(year, "2026");
    expect(b.used.map((u) => u.month)).toEqual(["2026-02", "2026-03", "2026-04"]);
    expect(b.sgaAvg).toBe(300);
    expect(b.grossMargin).toBeCloseTo(0.4);   // (4000−2400)/4000
    expect(b.amount).toBe(750);
    expect(b.avgRevenue).toBe(1000);
    expect(b.gap).toBe(250);
    expect(howText(b.how)).toContain("영업외");
  });
  // 2026-12-24 전수 조사: 판관비는 8~10월인데 이익률은 원가가 덜 들어온 11·12월까지 섞어, 이익률이 부풀고 손익분기 매출이 작게 나왔다.
  it("이익률도 장부가 다 들어온 달만으로 센다(원가가 덜 들어온 달은 매출·원가 모두 뺌)", () => {
    const b = breakeven([M(1, 1000, 600, 300), M(2, 1000, 600, 300), M(3, 1000, 600, 300), M(4, 2000, 100, 300, false)], "2026");
    expect(b.grossMargin).toBeCloseTo(0.4);
    expect(b.amount).toBe(750);
    expect(b.ytd).toEqual({ revenue: 3000, cost: 1800, months: 3 });
    expect(howText(b.how)).toContain("장부가 다 들어온 1~3월");
  });
  it("올해 다 들어온 달이 아직 없으면(1·2월) 이익률은 작년 다 들어온 달로, 이름도 작년으로", () => {
    const last = [M(10, 1000, 600, 300), M(11, 1000, 600, 300), M(12, 1000, 600, 300)];
    const b = breakeven([...last, { month: "2027-01", revenue: 500, cost: 0, sga: 10, complete: false }], "2027");
    expect(b).toMatchObject({ amount: 750, rateYear: "2026", avgRevenue: null, gap: null });
    expect(b.brief).toContain("2026년 매출총이익률 40.0%");
    expect(renderBreakeven(b)).toContain("2026년 매출총이익률");
  });
  it("매출총이익률 0 이하 / 매출 없음 / 완료 달 부족", () => {
    expect(breakeven([M(1, 100, 100, 5), M(2, 100, 120, 5), M(3, 100, 100, 5)], "2026")).toMatchObject({ amount: null });
    expect(breakeven([M(1, 100, 100, 5), M(2, 100, 120, 5), M(3, 100, 100, 5)], "2026").reason).toMatch(/0 이하/);
    expect(breakeven([M(1, 0, 0, 5), M(2, 0, 0, 5), M(3, 0, 0, 5)], "2026").reason).toMatch(/매출이 없어/);
    expect(breakeven([M(1, 100, 50, 5), M(2, 100, 50, 5)], "2026").reason).toMatch(/2개뿐/);
  });
  it("monthsFromPL: 잠정 달 규칙(provisional.ts)을 그대로 받는다", () => {
    const pl = ["202609", "202610", "202611", "202612"].map((month) => ({ month, revenue: 1, cost: 0, sga: 1 }) as MonthPL);
    expect(monthsFromPL(pl, provisionalOf("20261201")).map((m) => m.complete)).toEqual([true, true, false, false]);
    // 월간 보고(11월 보고): 11월까지 마감 → 9~11월
    expect(monthsFromPL(pl.slice(0, 3), provisionalOf("20261217", "202611")).map((m) => m.complete)).toEqual([true, true, true]);
  });
  it("보고용 한 줄 설명: 쓴 달 이름은 자료에서, 손익분기의 뜻", () => {
    const b = breakeven(year, "2026");
    expect(b.brief).toBe(`손익분기 매출 ${eokT(b.amount!)} = 월 고정비 ${eokT(Math.round(b.sgaAvg!))}(2~4월 판관비 평균) ÷ 매출총이익률 40.0%.`);
    expect(howText(b.how)).not.toContain("대표 보고에는 반영하지 않습니다");
    expect(howText(b.how)).toContain("2~4월");
    // 해를 넘는 3달(1월 보고): 「11~1월」이 아니라 「작년 11월~1월」
    const jan = breakeven([{ month: "2026-11", revenue: 1, cost: 0, sga: 3, complete: true }, { month: "2026-12", revenue: 1, cost: 0, sga: 3, complete: true }, { month: "2027-01", revenue: 10, cost: 5, sga: 3, complete: true }], "2027");
    expect(jan.brief).toContain("2026년 11월~2027년 1월 판관비 평균");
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
