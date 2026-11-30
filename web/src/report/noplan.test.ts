// 2026-11-30 두 번째 점검: 실행가(예산)가 없는 프로젝트를 '예산 넘음'·'가장 낮은 수익률'로 잡던 오류.
import { describe, it, expect } from "vitest";
import type { Project } from "./model";
import { hasBudget, projectBudget, projectRates, topBottom } from "./derive";

const P = (id: string, x: Partial<Project>): Project => ({ id, name: id, teamId: "t", client: "", planRevenue: 0, planCost: 0, actualRevenue: 0, actualCost: 0, requested: 0, done: false, ...x });

describe("예산 없는 프로젝트", () => {
  const none = P("n", { actualRevenue: 50, actualCost: 40 });
  it("예산 넘음이 아니다", () => {
    expect(hasBudget(none)).toBe(false);
    expect(projectBudget(none).over).toBe(0);
    expect(projectBudget(none).remain).toBe(0);
  });
  it("예산 있는 프로젝트는 예전대로 넘은 만큼", () => {
    expect(projectBudget(P("b", { planRevenue: 100, planCost: 80, actualCost: 90 })).over).toBe(10);
  });
  it("계약 금액이 없으면 예상 수익률 null, 높은·낮은 순위에서 빠진다", () => {
    expect(projectRates(none).expected).toBeNull();
    const ps = [none, P("a", { planRevenue: 100, planCost: 70 }), P("b", { planRevenue: 100, planCost: 95 })];
    const { top, bottom } = topBottom(ps);
    expect([...top, ...bottom].map((p) => p.id).sort()).toEqual(["a", "b"]);
    expect(bottom.map((p) => p.id)).toEqual(["b"]);
  });
});
