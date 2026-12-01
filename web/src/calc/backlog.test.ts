import { describe, it, expect } from "vitest";
import { backlog, renderBacklog } from "./backlog";
import type { Project, Team } from "../report/model";

const P = (id: string, teamId: string, planRevenue: number, actualRevenue: number, extra: Partial<Project> = {}): Project =>
  ({ id, name: `행사${id}`, teamId, client: "", planRevenue, planCost: 0, actualRevenue, actualCost: 0, requested: 0, done: false, ...extra });
const T = (id: string, name: string): Team => ({ id, name, targetYtd: 0, actualYtd: 0, targetMonth: 0, actualMonth: 0 });
const teams = [T("d1", "가팀"), T("d2", "나팀")];

describe("backlog", () => {
  const b = backlog({
    teams,
    projects: [
      P("A1", "d1", 1_000, 400), P("A2", "d1", 500, 700),            // 초과
      P("B1", "d2", 2_000, 0), P("B2", "d2", 300, 300, { done: true }), // 끝남
      P("B3", "d2", 0, 50), P("C1", "unknown", 100, 0, { prior: { revenue: 40, cost: 0 } }),
    ],
  });
  it("끝난·견적 없는 것은 빼고 수를 알린다", () => {
    expect(b.doneCount).toBe(1);
    expect(b.noQuoteCount).toBe(1);
    expect(b.total.count).toBe(4);
  });
  it("음수는 0, 초과분은 따로", () => {
    const a2 = b.teams.find((t) => t.teamId === "d1")!.rows.find((r) => r.code === "A2")!;
    expect(a2).toMatchObject({ remain: 0, over: 200 });
    expect(b.overCount).toBe(1);
    expect(b.total.over).toBe(200);
  });
  it("작년 몫 포함, 합계·소계·진행률", () => {
    const c = b.teams.find((t) => t.teamId === "unknown")!;
    expect(c.team).toBe("팀 모름");
    expect(c.rows[0]).toMatchObject({ revenue: 40, remain: 60, progress: 40 });
    expect(b.teams.find((t) => t.teamId === "d1")).toMatchObject({ quote: 1_500, revenue: 1_100, remain: 600 });
    expect(b.total).toMatchObject({ quote: 3_600, revenue: 1_140, remain: 2_660 });
  });
  it("HTML: 번호 독립 칸, 소계·합계, 참고 문구", () => {
    const h = renderBacklog(b);
    expect(h).toContain(`<td class="c-code">A1</td><td>행사A1</td>`);
    expect(h).toContain("가팀 소계");
    expect(h).toContain("합계 (4개)");
    expect(h).toContain("대표 보고 숫자에는 넣지 않습니다");
    expect(h).toContain("견적 초과 200");
  });
});
