import { describe, it, expect } from "vitest";
import { nowBookDate } from "../calc/journal";
import { line } from "../calc/testdata";

describe("nowBookDate (장부일: 대표 보고·비용표가 함께 씀)", () => {
  const ls = [line("20261128", "1", "10300", 1, 0)];
  it("시산표 기준일이 더 늦으면 그 날", () => expect(nowBookDate(ls, "20261130", "20261204")).toBe("20261130"));
  it("시산표가 없거나 더 이르면 분개장 마지막 날", () => {
    expect(nowBookDate(ls, null, "20261204")).toBe("20261128");
    expect(nowBookDate(ls, "20261120", "20261204")).toBe("20261128");
  });
  it("오늘보다 뒤인 시산표 기준일은 쓰지 않음", () => expect(nowBookDate(ls, "20261210", "20261204")).toBe("20261128"));
  // 12/24 에 받은 장부에 12/31 날짜로 미리 넣은 전표가 있어도, 12/31 에 그날까지 받은 것으로 보지 않는다(2026-12-24 전수 조사).
  const pre = [line("20261224", "1", "10300", 1, 0), line("20261231", "2", "10300", 1, 0)];
  it("장부를 받은 날보다 뒤로 가지 않음(미리 넣은 전표·시산표 기준일)", () => {
    expect(nowBookDate(pre, null, "20261231", { book: "20261224" })).toBe("20261224");
    expect(nowBookDate(pre, "20261231", "20261231", { book: "20261224", trial: "20261224" })).toBe("20261224");
    expect(nowBookDate(pre, null, "20270102", { book: "20270102" })).toBe("20261231");
  });
  it("시산표를 장부보다 늦게 받았으면 시산표는 받은 날까지 쓴다", () => expect(nowBookDate(pre, "20261228", "20261231", { book: "20261224", trial: "20261228" })).toBe("20261228"));
  it("받은 날을 모르면 오늘까지", () => expect(nowBookDate(pre, null, "20261231", { book: null })).toBe("20261231"));
});
