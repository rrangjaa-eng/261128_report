import { describe, expect, it } from "vitest";
import type { Project } from "../report/model";
import { workload } from "./workload";

const P = (id: string, event: string | undefined, quote: number, cost: number, x: Partial<Project> = {}): Project =>
  ({ id, name: id, teamId: "t", client: "", planRevenue: quote, planCost: cost, actualRevenue: 0, actualCost: 0, requested: 0, done: false, event, ...x }) as Project;

describe("workload (앞으로 석 달 등록된 행사의 이익 어림 대 고정비)", () => {
  it("기준일 다음 달부터 석 달, 행사가 열리는 달로 센다(해를 넘김)", () => {
    const w = workload([P("a", "2027-01-10", 100, 60), P("b", "2027-01-20", 50, 40), P("c", "2027-03-31", 100, 100), P("d", "2027-04-01", 100, 0), P("e", "2026-12-20", 100, 0)], "2026-12-24", 100);
    expect(w.months.map((m) => [m.month, m.count, m.profit, m.rate])).toEqual([["2027-01", 2, 50, 0.5], ["2027-02", 0, 0, 0], ["2027-03", 1, 0, 0]]);
  });
  it("여러 날 행사는 시작하는 달로 센다", () => {
    const w = workload([P("a", "2027-02-02", 100, 60, { eventStart: "2027-01-30" })], "2026-12-24", 100);
    expect(w.months.map((m) => m.count)).toEqual([1, 0, 0]);
  });
  it("견적이나 예산을 모르는 행사는 이익을 지어내지 않고 건수로 남긴다", () => {
    expect(workload([P("a", "2027-01-10", 100, 0), P("b", "2027-01-10", 0, 50), P("c", "2027-01-10", 100, 30)], "2026-12-24", 100).months[0]).toMatchObject({ count: 3, unknown: 2, profit: 70 });
  });
  it("예산은 실행가와 견적 × 원가율 가운데 큰 쪽", () => {
    expect(workload([P("a", "2027-01-10", 100, 30, { estBudget: 80 })], "2026-12-24", 100).months[0]!.profit).toBe(20);
  });
  it("아직 정산 승인 전인 것도 등록된 일감이라 센다. 끝난 것으로 닫은 프로젝트는 뺀다", () => {
    expect(workload([P("a", "2027-01-10", 100, 30, { leadPending: true }), P("b", "2027-01-10", 100, 30, { done: true })], "2026-12-24", 100).months[0]!.count).toBe(1);
  });
  it("고정비를 모르면 비율을 비운다. 행사일이 없는 등록 건은 따로 센다", () => {
    const w = workload([P("a", undefined, 100, 30)], "2026-12-24", null);
    expect(w.months.every((m) => m.rate === null)).toBe(true);
    expect(w.noDate).toBe(1);
  });
  it("달마다 센 행사와 행사일 없는 건을 줄로 함께 준다, 이익 줄 합 = 그 달 이익", () => {
    const w = workload([P("a", "2027-01-10", 100, 60), P("b", "2027-01-20", 50, 0), P("c", undefined, 30, 10)], "2026-12-24", 100), m = w.months[0]!;
    expect(m.rows).toEqual([{ id: "a", name: "a", date: "2027-01-10", quote: 100, budget: 60, profit: 40 }, { id: "b", name: "b", date: "2027-01-20", quote: 50, budget: 0, profit: null }]);
    expect(m.rows.reduce((s, r) => s + (r.profit ?? 0), 0)).toBe(m.profit);
    expect(w.undated.map((r) => r.id)).toEqual(["c"]);
  });
});
