import { describe, expect, it } from "vitest";
import type { Project } from "../report/model";
import { endedEvents } from "./ended";

const P = (id: string, event: string, rev: number, cost: number, x: Partial<Project> = {}): Project =>
  ({ id, name: id, teamId: "t", client: "", planRevenue: 0, planCost: 0, actualRevenue: rev, actualCost: cost, requested: 0, done: true, event, ...x }) as Project;

describe("endedEvents (보고 달에 끝난 행사 결산)", () => {
  it("보고 달에 열린 행사만, 이익이 작은 것(손실)부터", () => {
    const e = endedEvents([P("a", "2026-11-03", 100, 60), P("b", "2026-11-30", 100, 130), P("c", "2026-10-31", 100, 10), P("d", "2026-12-01", 100, 10)], "2026-11", "2026-12-24");
    expect(e.rows.map((r) => [r.id, r.profit, r.rate])).toEqual([["b", -30, -30], ["a", 40, 40]]);
    expect(e).toMatchObject({ count: 2, open: 0, loss: 1, total: { revenue: 200, cost: 190, profit: 10 } });
  });
  it("정산이 안 끝났거나 장부 원가가 없는 행사는 이익을 확정하지 않고 건수로만", () => {
    const e = endedEvents([P("a", "2026-11-03", 100, 60, { done: false }), P("b", "2026-11-03", 100, 60, { done: false, leadPending: true }), P("c", "2026-11-03", 100, 0), P("d", "2026-11-03", 100, 60, { done: false, leadDone: true })], "2026-11", "2026-12-24");
    expect(e.rows.map((r) => r.id)).toEqual(["d"]);
    expect(e.open).toBe(3);
  });
  it("작년에 먼저 들어온 매출·원가도 함께 센다. 기준일 뒤 행사는 아직 끝나지 않았다", () => {
    const e = endedEvents([P("a", "2026-11-03", 100, 60, { prior: { revenue: 50, cost: 20 } }), P("b", "2026-11-29", 1, 1)], "2026-11", "2026-11-20");
    expect(e.rows).toEqual([expect.objectContaining({ id: "a", revenue: 150, cost: 80, profit: 70 })]);
  });
});
