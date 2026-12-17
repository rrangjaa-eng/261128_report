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
});
