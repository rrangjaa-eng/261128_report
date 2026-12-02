import { describe, expect, it } from "vitest";
import { pageStarts } from "./blockPager";

describe("결산 묶음 쪽 나누기", () => {
  // 조각 높이를 주고 한 쪽 높이에 들어가는 만큼씩 자른다.
  const by = (hs: number[], room: number) => (i: number, j: number) => hs.slice(i, j + 1).reduce((a, b) => a + b, 0) <= room;
  it("한 쪽에 들어가는 만큼씩 자르고 조각을 빠뜨리지 않는다", () => {
    const hs = [30, 30, 30, 30, 30, 30, 30];
    expect(pageStarts(hs.length, by(hs, 100))).toEqual([0, 3, 6]);
  });
  it("한 쪽보다 큰 조각도 혼자 한 쪽을 차지한다(멈추지 않음)", () => {
    const hs = [500, 30, 30];
    expect(pageStarts(hs.length, by(hs, 100))).toEqual([0, 1]);
  });
  it("제목이 쪽 끝에 홀로 남으면 다음 쪽으로 넘긴다", () => {
    const hs = [30, 30, 20, 60, 30];   // 2번이 제목
    expect(pageStarts(hs.length, by(hs, 100), (i) => i === 2)).toEqual([0, 2, 4]);
  });
  it("다 들어가면 한 쪽", () => {
    expect(pageStarts(3, () => true)).toEqual([0]);
    expect(pageStarts(0, () => true)).toEqual([]);
  });
});
