import { expect, it } from "vitest";
import { lowestMonth } from "./lowestMonth";

it("월말 잔액이 없으면 달을 고르지 않고, 한 달이면 잔액이 0이어도 그 달을 고른다", () => {
  expect(lowestMonth([], "end")).toBeNull();
  const only = { month: 1, end: 0 };
  expect(lowestMonth([only], "end")).toBe(only);
});

it("확정과 예상의 최저 월을 따로 고르고 동률이면 기간 안의 첫 줄을 유지한다", () => {
  const rows = [
    { month: "2026-12", end: 0, endExp: -3 },
    { month: "2027-01", end: -2, endExp: 1 },
    { month: "2027-02", end: -2, endExp: -3 },
  ];
  expect(lowestMonth(rows, "end")).toBe(rows[1]);
  expect(lowestMonth(rows, "endExp")).toBe(rows[0]);
  expect(lowestMonth(rows.slice(1), "endExp")).toBe(rows[2]);
});
