import { describe, expect, it } from "vitest";
import { netOfGross, vatOfGross, VAT_IN, VAT_RATE } from "./vat";

describe("부가세 한 곳", () => {
  it("세율 10%, 포함 금액 = 공급가 × 1.1", () => {
    expect(VAT_RATE).toBe(0.1);
    expect(VAT_IN).toBeCloseTo(1.1, 12);
  });
  it("포함 금액 = 공급가 + 부가세", () => {
    for (const g of [1_100, 110_000, 3_300_000, 12_345]) {
      expect(netOfGross(g) + vatOfGross(g)).toBeCloseTo(g, 6);
      expect(vatOfGross(g)).toBeCloseTo(g / 11, 6);
    }
  });
});
