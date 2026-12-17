import { describe, it, expect } from "vitest";
import { WAGE_DED_YEARS, wageDeduction, lawFor } from "./dividend";
import { WAGE_CREDIT_YEARS, wageCredit } from "./payout";
import { baseRule } from "./rules";

// 연도 넘어갈 때 점검 #27: 임금 계산표도 해별 열쇠로 두고, 세법 기준표(rules.ts)의 해와 같게 둔다.
describe("임금 계산표는 해별", () => {
  it("계산표의 해 = 세법 기준표에 적은 해", () => {
    const ys = (k: "근로소득공제" | "근로소득세액공제") => [2025, 2026, 2027, 2028].filter((y) => baseRule(k, y).cause === null);
    expect(Object.keys(WAGE_DED_YEARS).map(Number)).toEqual(ys("근로소득공제"));
    expect(Object.keys(WAGE_CREDIT_YEARS).map(Number)).toEqual(ys("근로소득세액공제"));
  });
  it("표가 없는 뒤 해는 가장 가까운 앞 해 표를 쓴다(그해 기준표는 「확인 필요」)", () => {
    expect(wageDeduction(30_000_000, 2028)).toBe(wageDeduction(30_000_000, 2026));
    expect(wageCredit(50_000_000, 3_000_000, 2028)).toBe(wageCredit(50_000_000, 3_000_000, 2026));
    expect(lawFor(2027).year).toBe(2027);
    expect(baseRule("근로소득공제", 2027).status).toBe("확인 필요");
  });
});
