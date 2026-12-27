import { describe, expect, it } from "vitest";
import { fitPick, fitLevel, linesOf, MAIN, rowHeight } from "./pagefit";

describe("A4 한 쪽 채우기 셈", () => {
  it("칸 너비에 맞춰 줄 수를 센다: 짧으면 한 줄, 띄어쓰기에서 바꾸고 긴 말은 끊는다", () => {
    expect(linesOf("", 26, MAIN)).toBe(1); expect(linesOf("장부와 대조", 26, MAIN)).toBe(1);
    expect(linesOf("부서별로 목록을 나눠 보내고 받은 것부터 반영", 26, MAIN)).toBe(2); expect(linesOf("가".repeat(40), 26, MAIN)).toBe(3);
  });
  it("줄 높이는 가장 긴 칸이 정한다", () => {
    expect(rowHeight([["가", 12], ["가".repeat(40), 26]], MAIN)).toBeCloseTo(3 * MAIN.line + MAIN.pad); expect(rowHeight([["가", 12]], MAIN, 2)).toBeCloseTo(2 * MAIN.line + MAIN.pad);
  });
  it("앞에서부터 들어가는 만큼, 다 들어가는 가장 긴 단계. 짧은 단계도 넘치면 1", () => {
    expect(fitPick([10, 10, 10], 25)).toEqual([0, 1]); expect(fitPick([], 25)).toEqual([]);
    expect(fitPick([10, 20, 10], 25)).toEqual([0, 2]);   // 안 들어가는 줄은 건너뛰고 다음 줄
    expect(fitPick([10, 10, 20], 25, [false, false, true])).toEqual([2]);   // 직접 고친 줄 먼저
    expect(fitPick([40, 10], 25)).toEqual([1]); expect(fitPick([40], 25)).toEqual([0]); expect(fitPick([10, 40], 25, [false, true])).toEqual([1]);   // 하나는 꼭
    expect(fitLevel((l) => l * 10, 25)).toBe(2); expect(fitLevel((l) => l * 100, 25)).toBe(1);
  });
});
