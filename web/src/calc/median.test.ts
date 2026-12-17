// 중앙값 정의 하나(사용자 카드 2026-12-17: 짝수 건이면 두 가운데 평균, 반올림).
import { describe, it, expect } from "vitest";
import { median } from "./util";

describe("median", () => {
  it("홀수 건은 가운데, 짝수 건은 두 가운데 평균을 반올림, 없으면 null", () => {
    expect(median([5, 1, 3])).toBe(3);
    expect(median([1, 2, 4, 9])).toBe(3);      // (2+4)/2
    expect(median([1, 2, 3, 9])).toBe(3);      // (2+3)/2 = 2.5 → 3
    expect(median([10, 20])).toBe(15);
    expect(median([])).toBeNull();
  });
  it("넘긴 배열을 바꾸지 않는다", () => {
    const xs = [3, 1, 2];
    median(xs);
    expect(xs).toEqual([3, 1, 2]);
  });
});
