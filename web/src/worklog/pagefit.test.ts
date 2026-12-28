import { describe, expect, it } from "vitest";
import { fitPick, fitLevel, fold, linesOf, MAIN, rowHeight, share, type Part } from "./pagefit";

describe("A4 한 쪽 채우기 셈", () => {
  it("붙여 쓴 빈칸(U+00A0)에서는 줄을 바꾸지 않는다: 근무 사항의 날짜와 사유는 한 덩어리", () => {
    const at = (gap: string) => linesOf(`${"가".repeat(15)} ${"나".repeat(15)}${gap}${"다".repeat(15)} ${"라".repeat(5)}`, 60, { ...MAIN, side: 34 });
    expect([at(" "), at("\u00a0")]).toEqual([2, 3]);
  });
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
    expect(fitPick([10, 10, 20], 25, [2, 2, 1])).toEqual([2]); expect(fitPick([10, 20, 20], 25, [2, 1, 0])).toEqual([2]);   // 직접 고른 줄, 고친 줄, 나머지
    expect(fitPick([40, 10], 25)).toEqual([1]); expect(fitPick([40], 25)).toEqual([0]); expect(fitPick([10, 40], 25, [2, 1])).toEqual([1]);   // 하나는 꼭
    expect(fitPick([40], 25, [], false)).toEqual([]); expect(fitPick([10, 40], 25, [2, 1], false)).toEqual([0]);   // 이미 실은 것이 있는 쪽: 안 들어가면 싣지 않는다
    expect(fitLevel((l) => l * 10, 25)).toBe(2); expect(fitLevel((l) => l * 100, 25)).toBe(1);
  });
  it("다 들어가면 전부, 넘치면 「외 N건」 한 줄의 자리를 먼저 뗀다", () => {
    expect(fold([10, 10, 10], 30, 5)).toEqual({ ids: [0, 1, 2], off: 0, h: 30 }); expect(fold([10, 10, 10], 24, 5)).toEqual({ ids: [0], off: 2, h: 15 });
  });
  it("앞 칸이 아무리 길어도 뒤 칸의 몫은 남고, 짧으면 남은 높이를 뒤 칸이 받는다", () => {
    const got: number[] = [], part = (want: number, least: number): Part => ({ least, draw: (r) => { got.push(r); return { h: Math.min(want, r), html: `${Math.min(want, r)}` }; } });
    expect(share(100, [part(500, 20), part(500, 30), part(500, 10)])).toEqual(["60", "30", "10"]);
    got.length = 0; expect(share(100, [part(5, 20), part(5, 30), part(500, 10)])).toEqual(["5", "5", "90"]); expect(got).toEqual([60, 85, 90]);
  });
});
