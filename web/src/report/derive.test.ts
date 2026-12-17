import { describe, expect, it } from "vitest";
import { ledgerCost, ledgerRevenue, projectSizeBands } from "./derive";
import type { Project } from "./model";

const p = (id: string, rev: number, cost: number, done = true, prior: { revenue: number; cost: number } | null = null): Project =>
  ({ id, name: id, teamId: "t", client: "", planRevenue: 0, planCost: 0, actualRevenue: rev, actualCost: cost, requested: 0, done, prior });

describe("장부 매출·원가(올해 + 작년 몫) 한 곳", () => {
  it("작년 몫을 더함", () => {
    const x = p("a", 100, 60, true, { revenue: 50, cost: 10 });
    expect([ledgerRevenue(x), ledgerCost(x)]).toEqual([150, 70]);
  });
});

describe("프로젝트 규모별 수익률: 끝난 프로젝트를 장부 매출 크기로 건수가 같게 넷으로 나눔(기준 금액 없음)", () => {
  const ps = [p("a", 100, 90), p("b", 200, 150), p("c", 300, 200), p("d", 400, 200), p("e", 500, 250), p("f", 600, 300), p("g", 700, 300), p("h", 800, 900),
    p("x", 900, 100, false), p("z", 0, 50)];
  it("끝나지 않은·장부 매출 0 이하는 빼고, 작은 묶음부터: 범위·건수·매출·이익·수익률·적자 건수", () => {
    const b = projectSizeBands(ps);
    expect(b.bands.map((x) => [x.min, x.max, x.n, x.revenue, x.profit, x.loss])).toEqual([
      [100, 200, 2, 300, 60, 0], [300, 400, 2, 700, 300, 0], [500, 600, 2, 1100, 550, 0], [700, 800, 2, 1500, 300, 1]]);
    expect(b.bands[0]!.rate).toBeCloseTo(0.2);
    expect(b.total).toMatchObject({ n: 8, revenue: 3600, profit: 1210 });
    expect(b.smallWorse).toBe(true);   // 작은 묶음 20% < 전체 33.6%
  });
  it("장부 원가가 아직 없는 끝난 프로젝트는 수익률 순위처럼 빼고 따로 셈(noCost)", () => {
    const b = projectSizeBands([p("a", 100, 50), p("b", 300, 0)]);
    expect([b.bands.map((x) => x.n), b.noCost]).toEqual([[1], 1]);
  });
  it("넷보다 적으면 건수만큼 묶음, 없으면 빈 목록", () => {
    expect(projectSizeBands([p("a", 100, 50), p("b", 300, 100)]).bands.map((x) => x.n)).toEqual([1, 1]);
    expect(projectSizeBands([]).bands).toEqual([]);
    expect(projectSizeBands([]).smallWorse).toBe(false);
  });
  it("9건은 3·2·2·2 가 아니라 앞에서부터 고르게(2·2·2·3)", () => {
    const nine = Array.from({ length: 9 }, (_, k) => p(String(k), (k + 1) * 100, 50));
    expect(projectSizeBands(nine).bands.map((x) => x.n)).toEqual([2, 2, 2, 3]);
  });
});
