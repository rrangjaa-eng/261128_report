import { describe, expect, it } from "vitest";
import { restoreHash } from "./shell";

describe("메뉴만 누른 주소 → 마지막 본 곳", () => {
  it("보고서 메뉴는 마지막에 대표 보고를 봤어도 목록 탭부터 연다", () => {
    expect(restoreHash("reports", "#report/week")).toBeNull();
    expect(restoreHash("reports", "#mgmt")).toBeNull();
  });
  it("현황(첫 화면)도 늘 요약", () => {
    expect(restoreHash("", "#today/todo")).toBeNull();
    expect(restoreHash("home", "#today/todo")).toBeNull();
  });
  it("마지막으로 본 곳이 메뉴 첫 탭(메뉴만 적힌 주소)이면 첫 탭을 연다", () => {
    expect(restoreHash("money", "#money")).toBeNull();
    expect(restoreHash("closing", "#closing")).toBeNull();
  });
  it("다른 메뉴는 마지막 본 곳 그대로", () => {
    expect(restoreHash("data", "#data/checks")).toBe("#data/checks");
    expect(restoreHash("money", "#money/pay")).toBe("#money/pay");
  });
  it("메뉴만 누른 주소가 아니거나 기억이 다른 메뉴면 그대로 둔다", () => {
    expect(restoreHash("data", "#money/pay")).toBeNull();
    expect(restoreHash("data", null)).toBeNull();
    expect(restoreHash("data", "#data")).toBeNull();
  });
});
