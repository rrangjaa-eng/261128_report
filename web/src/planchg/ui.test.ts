import { describe, it, expect } from "vitest";
import { renderPlanChanges } from "./ui";
import type { ChangeRow } from "../calc/planchanges";

const row: ChangeRow = {
  key: "101-2026122801", kind: "일자 바뀜", dir: "out", trade: "가상처", tradeCode: "T1",
  firstDate: "20261228", nowDate: "20270104", firstAmt: 100, nowAmt: 100, note: "7일 미뤄짐", times: 1, lastDay: "20261230",
  origin: "101-2026122801", steps: [{ at: "2026-12-20T01:00:00Z", d: "20261228", a: 100, note: "처음 본 날" }, { at: "2026-12-30T01:00:00Z", d: "20270104", a: 100, note: "7일 미뤄짐" }],
};

describe("자금계획 변동 표: 해를 넘긴 날짜(연도 넘어갈 때 점검 #32)", () => {
  it("오늘과 다른 해의 날짜에만 해를 붙인다", () => {
    const dec = renderPlanChanges([row], { nowAt: "2026-12-30T01:00:00Z", from: "2026-12-01T00:00:00Z", today: "20261230" });
    expect(dec).toContain("12/28(월)");
    expect(dec).toContain("2027/01/04(월)");
    const jan = renderPlanChanges([row], { nowAt: "2027-01-02T01:00:00Z", from: "2026-12-01T00:00:00Z", today: "20270102" });
    expect(jan).toContain("2026/12/28(월)");
    expect(jan).toContain("01/04(월)");
    expect(jan).toContain("2026/12/30");
  });
});
