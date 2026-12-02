import { describe, expect, it } from "vitest";
import { groupUnits, pageStarts, type Kind } from "./blockPager";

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

describe("서류 덩어리로 묶기(연관된 항목은 한 쪽에)", () => {
  const g = (s: string) => groupUnits(s.split("").map((c): Kind => (c === "H" ? "head" : c === "r" ? "ref" : c === "t" ? "text" : "body")));
  it("제목과 그 아래 설명·표·목록은 한 덩어리, 다음 제목에서 새 덩어리", () => {
    expect(g("HbbbHbb")).toEqual([[0, 1, 2, 3], [4, 5, 6]]);
  });
  it("제목 앞의 글도 한 덩어리, 큰 제목 바로 아래 작은 제목은 붙인다", () => {
    expect(g("bbHb")).toEqual([[0, 1], [2, 3]]);
    expect(g("HHbb")).toEqual([[0, 1, 2, 3]]);
  });
  it("맨 끝에 이어진 접힌 칸만 따로, 본문 사이의 접힌 칸은 본문과 함께", () => {
    expect(g("Hbrr")).toEqual([[0, 1], [2], [3]]);
    expect(g("Hbrbrb")).toEqual([[0, 1, 2, 3, 4, 5]]);   // 「글 + 같은 줄 N개」가 번갈아 나오는 대조표
    expect(g("HbrHbrr")).toEqual([[0, 1, 2], [3, 4], [5], [6]]);
    expect(g("Hbr")).toEqual([[0, 1, 2]]);   // 하나뿐인 접힌 칸(「그 뒤 N건 보기」)은 앞 표에 딸린 것   // 가운데 접힌 칸은 제 표에 딸린 것
  });
  it("제목 아래가 접힌 칸뿐이면 첫 칸은 제목과 함께(제목 홀로 두지 않음)", () => {
    expect(g("Hrr")).toEqual([[0, 1], [2]]);
    expect(g("rr")).toEqual([[0], [1]]);
  });
  it("판단·설명 글만 있는 덩어리는 다음 덩어리(그 표)와 한 쪽", () => {
    expect(g("HttHb")).toEqual([[0, 1, 2, 3, 4]]);
    expect(g("HtbHb")).toEqual([[0, 1, 2], [3, 4]]);
    expect(g("Htt")).toEqual([[0, 1, 2]]);
  });
  it("낱개를 빠뜨리거나 두 번 넣지 않는다", () => {
    for (const s of ["HbrbHHrbbrrH", "bHrHb", "H", "", "HttHtrrHbtr", "trr"]) expect(g(s).flat()).toEqual(s.split("").map((_, i) => i));
  });
});
