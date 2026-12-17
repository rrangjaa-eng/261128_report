import { describe, it, expect } from "vitest";
import { teamIdOf, goalRateOf, isGoalRate } from "./targets";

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
