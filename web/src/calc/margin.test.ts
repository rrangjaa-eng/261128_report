import { describe, expect, it } from "vitest";
import { marginPct, marginRatio, noProjectCost, profitPct, profitRatio, projectMargin } from "./profit";

describe("이익률 한 판정(사용자 카드 2026-12-17: 비용이 아직 없으면 「–」)", () => {
  it("매출 0 또는 비용 0 이면 null", () => {
    expect(marginRatio(0, 10)).toBeNull();
    expect(marginRatio(100, 0)).toBeNull();
    expect(profitRatio(100, 100)).toBeNull();   // 이익 = 매출 → 비용 0
  });
  it("그 밖은 (매출 − 비용) ÷ 매출", () => {
    expect(marginRatio(100, 80)).toBeCloseTo(0.2);
    expect(marginPct(100, 80)).toBeCloseTo(20);
    expect(profitRatio(100, 20)).toBeCloseTo(0.2);
    expect(profitPct(200, -20)).toBeCloseTo(-10);
  });
});

describe("원가 없는 프로젝트 = 장부 원가 0원 이하(사용자 카드 2026-12-23): 환불·취소로 마이너스인 것도", () => {
  it("판정", () => { expect([-1, 0, 1].map(noProjectCost)).toEqual([true, true, false]); });
  it("프로젝트 수익률은 원가가 0원 이하면 null, 회사·달 이익률(marginRatio)은 그대로", () => {
    expect([projectMargin(100, -20), projectMargin(100, 0), projectMargin(0, 10)]).toEqual([null, null, null]);
    expect(projectMargin(100, 80)).toBeCloseTo(0.2);
    expect(marginRatio(100, -20)).toBeCloseTo(1.2);
  });
});
