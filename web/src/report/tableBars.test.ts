import { describe, it, expect } from "vitest";
import { cashDayBars, cashMonthBars, goalBar } from "./tableBars";

// 표에 붙는 막대 그림(대표 보고, 사용자 카드 2026-12-25): 주간 일별·월간 5일 간격·목표 대비 매출.
const days = (from: string, vals: number[], exp = vals) => vals.map((bal, i) => ({ date: new Date(+new Date(from) + i * 864e5).toISOString().slice(0, 10), bal, balExp: exp[i]! }));
const rects = (h: string) => [...h.matchAll(/<rect class="v" [^>]*?y="([\d.-]+)"[^>]*?height="([\d.-]+)" fill="([^"]+)"[^>]*>(?:<title>([^<]*)<\/title>)?/g)].map((r) => ({ y: +r[1]!, h: +r[2]!, fill: r[3], title: r[4] }));

describe("주간 일별 잔액 막대", () => {
  const d = days("2026-12-01", Array.from({ length: 28 }, (_, i) => (i === 9 ? 100_000_000 : 300_000_000)));
  const h = cashDayBars({ days: d, low: { date: "2026-12-10", balance: 100_000_000 }, minCash: 200_000_000 });
  it("날마다 막대 하나, 최저일만 검정이고 금액이 붙는다", () => {
    const r = rects(h);
    expect(r).toHaveLength(28);
    expect(r.filter((x) => x.fill === "#1b1d21").map((x) => x.title)).toEqual(["12/10 1억"]);
    expect(h).toContain("최저 12/10"); expect(h).toContain("최소 보유 2억");
  });
  it("최소 보유현금을 정하지 않았으면 선을 긋지 않는다", () => {
    expect(cashDayBars({ days: d, low: { date: "2026-12-10", balance: 1 }, minCash: null })).not.toContain("최소");
  });
  it("0 아래 잔액은 0 선 아래로 그린다", () => {
    const neg = days("2026-12-01", [100, -100, 50].map((x) => x * 1e6));
    const r = rects(cashDayBars({ days: neg, low: { date: "2026-12-02", balance: -100e6 }, minCash: null }));
    expect(r[1]!.y).toBeCloseTo(r[0]!.y + r[0]!.h, 1);
    expect(r[1]!.h).toBeGreaterThan(0);
  });
  it("추정으로 늘면 흰 칸, 줄면 옅은 칸을 표시한다", () => {
    const e = days("2026-12-01", [100e6, 100e6], [150e6, 60e6]);
    const x = cashDayBars({ days: e, low: { date: "2026-12-01", balance: 100e6 }, minCash: null });
    expect(x).toContain("추정 증가"); expect(x).toContain("추정 감소");
    expect(cashDayBars({ days: d, low: { date: "2026-12-10", balance: 1 }, minCash: null })).not.toContain("추정");
  });
});

describe("월간 잔액 흐름 줄", () => {
  const d = days("2026-11-01", Array.from({ length: 61 }, (_, i) => (i === 42 ? 50e6 : (100 + i) * 1e6)));   // i=42: 12/13
  const row = cashMonthBars({ days: d, months: ["2026-11", "2026-12"], low: { date: "2026-12-13", balance: 50e6 }, minCash: 70e6 });
  it("한 달 여섯 칸이 달을 넘어 이어지고, 최저일이 든 칸은 그날 금액으로 그린다", () => {
    const r = rects(row);
    expect(r).toHaveLength(12);
    expect(r.map((x) => x.title!.split(" ")[0])).toEqual(["11/5", "11/10", "11/15", "11/20", "11/25", "11/30", "12/5", "12/10", "12/13", "12/20", "12/25", "12/31"]);
    expect(r[8]).toMatchObject({ fill: "#1b1d21", title: "12/13 5,000만" });
    expect(row).toContain("최저 12/13"); expect(row).toContain('colspan="2"');
  });
  it("앞날이 없는 지난 보고는 최저 표시가 없다", () => {
    const x = cashMonthBars({ days: d, months: ["2026-11"], low: null, minCash: null });
    expect(rects(x)).toHaveLength(6); expect(x).not.toContain("최저");
  });
});

describe("목표 대비 매출 줄", () => {
  it("확정·확보·목표 미달 비율을 보인다", () => {
    const h = goalBar({ sure: 60e6, secured: 20e6, target: 100e6 });
    expect(h).toContain("확정 60%"); expect(h).toContain("확보 20%"); expect(h).toContain("목표 미달 20%"); expect(h).toContain("목표 1억");
  });
  it("목표를 넘으면 미달 칸이 없고, 목표가 없으면 줄이 없다", () => {
    expect(goalBar({ sure: 90e6, secured: 30e6, target: 100e6 })).not.toContain("미달");
    expect(goalBar({ sure: 90e7, secured: 30e7, target: 1610e6 })).toContain("목표 16억 1,000만");   // 표의 목표와 같은 글자(억으로 줄이지 않음)
    expect(goalBar({ sure: 1, secured: 1, target: null })).toBe("");
  });
});
