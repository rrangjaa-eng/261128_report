import { describe, expect, it } from "vitest";
import { projectFindItems } from "./findProjects";
import type { ReportModel } from "./report/model";

const p = (id: string, extra: object = {}) => ({ id, name: `행사 ${id}`, client: "고객", teamId: "t", planRevenue: 0, planCost: 0, actualRevenue: 100, actualCost: 60, requested: 0, done: false, ...extra });
const g = (id: string, approval = "팀장 승인 전") => ({ id, code: id, name: `행사 ${id}`, quote: 0, budget: 0, revenue: 0, cost: 0, iProfit: 10, bProfit: 40, diff: 30, parts: [], note: "", closed: false, approval });
const m = { projects: [p("1"), p("2", { leadPending: true })], profitGap: { rows: [g("1", "팀장 승인"), g("2"), g("3"), g("4", "대표 승인(관리팀 전)")] }, evidence: {} } as unknown as ReportModel;

describe("찾기 목록의 프로젝트", () => {
  it("팀장 승인 전 프로젝트도 꼬리표를 달고 나온다(첫 화면 차이표의 번호를 모두 찾음)", () => {
    const xs = projectFindItems(m);
    expect(xs.map((x) => x.title)).toEqual(["1 행사 1", "2 행사 2", "3 행사 3", "4 행사 4"]);
    expect(xs[0]!.tag).toBeUndefined();
    expect(xs[1]!.tag).toBe("팀장 승인 전");
    expect(xs[2]!.tag).toBe("팀장 승인 전");
    expect(xs[3]!.tag).toBeUndefined();
  });
  it("팀장 승인 전 프로젝트는 첫 화면과 같은 차이 서랍으로 간다", () => {
    const xs = projectFindItems(m);
    expect(xs[0]!.hash).toBe("#own/proj-1");
    expect(xs[1]!.hash).toBe("#own/gap-2");
    expect(xs[2]!.hash).toBe("#own/gap-3");
    expect(xs[2]!.detail?.find(([k]) => k === "장부 − 인트라넷")?.[1]).toBe("+30원");
  });
  it("그릴 줄이 없는 곳(차이 0, 차이표에 없는 승인 전)으로는 보내지 않는다(코드 검토 2026-12-04)", () => {
    const z = { ...g("5"), diff: 0 }, z2 = { ...g("6"), diff: 0 };
    const mm = { projects: [p("5", { leadPending: true }), p("7", { leadPending: true })], profitGap: { rows: [z, z2] }, evidence: {} } as unknown as ReportModel;
    const xs = projectFindItems(mm);
    expect(xs.map((x) => x.hash)).toEqual(["#results/proj", "#results/proj", "#results/proj"]);
    expect(xs.every((x) => x.tag === "팀장 승인 전")).toBe(true);
  });
});
