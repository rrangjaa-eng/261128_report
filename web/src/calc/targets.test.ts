import { describe, it, expect } from "vitest";
import { memoryBackend } from "../localstore";
import { teamIdOf, goalRateOf, isGoalRate, saveTeamGoals, TEAM_TARGETS } from "./targets";

describe("팀 목표 읽기 한 곳", () => {
  it("팀 id 는 부서 코드에서", () => { expect(teamIdOf("1100")).toBe("d1100"); expect(teamIdOf("a b")).toBe("da_b"); });
  it("목표 수익률은 0 이상 100 미만만", () => {
    expect(isGoalRate(0)).toBe(true); expect(isGoalRate(28.5)).toBe(true);
    expect(isGoalRate(100)).toBe(false); expect(isGoalRate(-1)).toBe(false); expect(isGoalRate(NaN)).toBe(false);
    expect(goalRateOf({ "d1100:rate": 28 }, "1100")).toBe(28);
    expect(goalRateOf({ "d1100:rate": 100 }, "1100")).toBeNull();
    expect(goalRateOf(undefined, "1100")).toBeNull();
  });
});

describe("팀 목표는 고친 칸만 저장한다(사용자 2026-12-28 「둘 다 고치기」)", () => {
  it("화면을 연 뒤 다른 곳에서 넣은 해·팀 목표를 지우지 않고, 비운 칸만 지운다", async () => {
    const b = memoryBackend(); await b.set(TEAM_TARGETS, { 2025: { d1: 5 }, 2026: { d1: 10, "d1:rate": 20, d2: 30 } });
    const next = { 2025: { d1: 5 }, 2026: { d1: 11, d2: 30 } };
    expect(await saveTeamGoals(b, "2026", { d1: 11, "d1:rate": null })).toEqual(next);
    expect(await b.get(TEAM_TARGETS)).toEqual(next);
    expect(await saveTeamGoals(b, "2027", { d1: 1 })).toEqual({ ...next, 2027: { d1: 1 } });
  });
});
