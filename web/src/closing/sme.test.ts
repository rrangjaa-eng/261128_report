import { describe, it, expect } from "vitest";
import { smeStatus } from "./sme";

describe("중소기업 판단 한 곳", () => {
  it("1,500억 이상은 아님, 독립성 「예」도 아님", () => {
    expect(smeStatus(1500e8, "아니오", 2026).ok).toBe(false);
    expect(smeStatus(10e8, "예", 2026).ok).toBe(false);
  });
  it("400억~1,500억은 업종 확인 필요, 400억 미만은 답에 따라", () => {
    expect(smeStatus(800e8, "아니오", 2026).ok).toBeNull();
    expect(smeStatus(10e8, null, 2026).ok).toBeNull();
    expect(smeStatus(10e8, "아니오", 2026).ok).toBe(true);
  });
});
