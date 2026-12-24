import { describe, expect, it } from "vitest";
import { teamGrossRate } from "./model";
import { teamGp } from "../calc/teamprofit";

// 팀 총이익 = 매출 − 원가 − 프로젝트 코드 붙은 판관비(사용자 결정 team-gross-margin). 한 곳에서만 센다.
describe("팀 총이익", () => {
  it("매출 − 원가 − 프로젝트 판관비, 프로젝트 판관비가 없으면 0", () => {
    expect(teamGp({ revenue: 1000, cost: 600, sgaProject: 100 })).toBe(300);
    expect(teamGp({ revenue: 1000, cost: 600 })).toBe(400);
  });
  it("총이익률(%)은 매출이 0이면 null", () => {
    expect(teamGrossRate({ revenue: 1000, cost: 600, sgaProject: 100 })).toBe(30);
    expect(teamGrossRate({ revenue: 0, cost: 50 })).toBeNull();
  });
});
