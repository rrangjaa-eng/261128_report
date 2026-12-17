import { describe, it, expect } from "vitest";
import { lawYear } from "./rules";
import { byYear } from "./dividend";

describe("세법 값 고르는 해(한 곳)", () => {
  const ys = [2024, 2026];
  it("그해 것, 없으면 가장 가까운 앞 해, 그보다 앞이면 가장 이른 해", () => {
    expect(lawYear(ys, 2026)).toBe(2026);
    expect(lawYear(ys, 2025)).toBe(2024);
    expect(lawYear(ys, 2030)).toBe(2026);
    expect(lawYear(ys, 2020)).toBe(2024);
  });
  it("배당 쪽 표 고르기도 같은 해를 쓴다", () => {
    const t = { 2024: "a", 2026: "b" };
    for (const y of [2020, 2024, 2025, 2026, 2030]) expect(byYear(t, y)).toBe(t[lawYear(ys, y) as 2024 | 2026]);
  });
});

import { foundedOf } from "./credits";
describe("설립일 답 읽기(한 곳)", () => {
  it("날짜 꼴이면 해·달, 아니면 null", () => {
    expect(foundedOf("2019-03-15")).toEqual({ ymd: "20190315", y: 2019, m: 3 });
    expect(foundedOf("2019.03.15")).toEqual({ ymd: "20190315", y: 2019, m: 3 });
    expect(foundedOf("")).toBeNull();
    expect(foundedOf(undefined)).toBeNull();
    expect(foundedOf("2019-02-31")).toBeNull();
  });
});

import { unappropriatedOf, nextCarriedOf } from "./surplusbook";
describe("처분계산서 식(한 곳)", () => {
  it("Ⅰ 미처분 = 전기이월 − 중간배당 + 당기순이익, Ⅳ = Ⅰ + 이입 − 처분, 모르면 null", () => {
    expect(unappropriatedOf(100, 10, 50)).toBe(140);
    expect(unappropriatedOf(null, 10, 50)).toBeNull();
    expect(unappropriatedOf(100, 0, null)).toBeNull();
    expect(nextCarriedOf(140, 5, 30)).toBe(115);
    expect(nextCarriedOf(null, 5, 30)).toBeNull();
  });
});

import { dropCleared } from "./build";
describe("결산 답 지우기(한 곳)", () => {
  it("같은 열쇠와 「_」로 끝나는 앞머리로 시작하는 답만 지운다", () => {
    const a: Record<string, unknown> = { sh_1_name: "x", sh_2_share: 1, shx: 2, founded: "2019-01-01", carryLoss: 0 };
    dropCleared(a, ["sh_", "carryLoss"]);
    expect(a).toEqual({ shx: 2, founded: "2019-01-01" });
  });
});
