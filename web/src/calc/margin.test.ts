import { describe, expect, it } from "vitest";
import { marginPct, marginRatio, profitPct, profitRatio } from "./profit";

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
