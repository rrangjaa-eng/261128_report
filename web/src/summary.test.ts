import { describe, expect, it } from "vitest";
import { gapRows } from "./summary";
import type { ProfitGapModel } from "./report/model";

const row = (id: string, iProfit: number, bProfit: number, parts: [string, number][]) => ({ id, code: id, name: `프로젝트 ${id}`, quote: 0, budget: 0, revenue: 0, cost: 0, iProfit, bProfit, diff: bProfit - iProfit, parts: parts.map(([name, amount]) => ({ key: name, name, amount })), note: "", closed: false, approval: "승인 전" });
const gap = { excluded: { n: 0, diffN: 0, iProfit: 0, bProfit: 0, rows: [] }, rows: [row("A", 100, 100, []), row("B", 100, 400, [["매출 다름", 500], ["원가 많음", -200]]), row("C", 900, 100, [["원가 많음", -800]])],
  summary: [{ key: "r", name: "매출 다름", stays: "", todo: "", n: 1, amount: 500 }, { key: "c", name: "원가 많음", stays: "", todo: "", n: 2, amount: -1000 }], uncompared: [], unassigned: { revenue: 0, cost: 0, lines: 0 } } as unknown as ProfitGapModel;

describe("프로젝트 차이 목록", () => {
  it("차이가 있는 프로젝트만, 차이 큰 순으로, 가장 큰 까닭과 함께", () => {
    expect(gapRows(gap).map((r) => [r.code, r.diff, r.why])).toEqual([["C", -800, "원가 많음"], ["B", 300, "매출 다름"]]);
  });
});
