// 전에 줄이 있던 자료가 0줄로 오면 바꾸지 않는다(문제 분석 8-9). 정말 비었으면 그 자료만 골라 받으면 그대로 저장한다.
import { describe, it, expect } from "vitest";
import { emptyProblem } from "../src/runlog.js";
const had = { a: { rows: [{ x: 1 }] } }, none = { a: { rows: [] }, 진단: { rows: [{ x: 1 }] } };

describe("0줄로 온 자료", () => {
  it("전에 줄이 있었으면 까닭을 준다", () => {
    expect(emptyProblem("자금계획", had, 0, false)).toContain("0줄로 왔습니다");
    expect(emptyProblem("자금계획", had, 0, false)).toContain("「받기」");
  });
  it("그 자료만 골라 받았거나, 줄이 있거나, 전에도 없었으면 막지 않는다", () => {
    expect(emptyProblem("자금계획", had, 0, true)).toBe("");
    expect(emptyProblem("자금계획", had, 2, false)).toBe("");
    expect(emptyProblem("자금계획", none, 0, false)).toBe("");
    expect(emptyProblem("자금계획", undefined, 0, false)).toBe("");
  });
});
