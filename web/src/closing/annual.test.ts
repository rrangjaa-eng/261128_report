import { describe, it, expect } from "vitest";
import { annualClosingSummary } from "./annual";
import type { creditPreview } from "./creditrating";

// 손자료: 실제 회사 금액 아님
const credit = (lo: string, hi: string, todo: string[] = []) =>
  ({ ratios: [], score: { lo: 60, hi: 70 }, grade: { lo, hi }, capped: false, vsLastYear: null, todo, questions: [], notes: [] }) as unknown as ReturnType<typeof creditPreview>;

describe("대표 연간 보고 요약", () => {
  it("등급 범위는 좋은 쪽 ~ 나쁜 쪽 (추정)", () => {
    expect(annualClosingSummary({ credit: credit("BB+", "BBB-"), todos: [] }).gradeRange).toBe("BBB- ~ BB+ (추정)");
  });
  it("범위가 한 등급이면 하나만", () => {
    expect(annualClosingSummary({ credit: credit("B+", "B+"), todos: [] }).gradeRange).toBe("B+ (추정)");
  });
  it("할 일은 앞부분 쉬운 말만, 겹치면 하나, 최대 5개", () => {
    const r = annualClosingSummary({
      credit: credit("BB+", "BBB-", ["대표 가지급금 300원을 결산 전에 정리하세요 — 긴 설명", "부채비율을 낮추세요 — 설명"]),
      todos: ["대표 가지급금 300원을 결산 전에 정리하세요", "가", "나", "다", "라"],
    });
    expect(r.todo).toEqual(["대표 가지급금 300원을 결산 전에 정리하세요", "부채비율을 낮추세요", "가", "나", "다"]);
  });
});
