import { describe, it, expect } from "vitest";
import { isMonthOpen, isProvisionalMonth, provisionalFrom, provisionalOf } from "./provisional";

describe("잠정 달 한 곳", () => {
  it("이번 달·전월은 잠정, 그 앞은 아님(여러 해, 1월 경계 포함)", () => {
    for (const y of [2026, 2027, 2030]) {
      expect(isProvisionalMonth(`${y}01`, `${y}0105`)).toBe(true);
      expect(isProvisionalMonth(`${y - 1}12`, `${y}0105`)).toBe(true);
      expect(isProvisionalMonth(`${y - 1}11`, `${y}0105`)).toBe(false);
      expect(isProvisionalMonth(`${y - 1}12`, `${y}0131`)).toBe(true);
      expect(isProvisionalMonth(`${y - 1}12`, `${y}0201`)).toBe(false);
      expect(isProvisionalMonth(`${y}-01`, `${y}0201`)).toBe(true);
    }
  });
  it("기준일 뒤의 달은 잠정이 아님(장부 없는 달)", () => { expect(isProvisionalMonth("202703", "20270228")).toBe(false); });
  it("잠정 구간 첫날은 전월 1일", () => { expect(provisionalFrom("20270115")).toBe("20261201"); });
  it("provisionalFrom 과 isProvisionalMonth 가 같은 구간", () => {
    const asOf = "20280229";
    for (const m of ["202712", "202801", "202802"]) expect(isProvisionalMonth(m, asOf)).toBe(`${m}01` >= provisionalFrom(asOf));
  });
  it("월간 보고는 보고하는 달까지 마감된 것으로 본다(사용자 2026-12-17: 그 달 자료가 다 들어와서 내는 보고)", () => {
    for (const y of [2026, 2027, 2030]) {
      const own = provisionalOf(`${y}1217`), month = provisionalOf(`${y}1217`, `${y}11`);
      expect(own(`${y}11`)).toBe(true);
      expect(month(`${y}11`)).toBe(false);
      expect(month(`${y}-10`)).toBe(false);
      expect(month(`${y}12`)).toBe(true);
      // 1월 경계: 1월에 내는 작년 12월 보고
      expect(provisionalOf(`${y + 1}0110`, `${y}12`)(`${y}12`)).toBe(false);
      expect(provisionalOf(`${y + 1}0110`)(`${y}12`)).toBe(true);
    }
  });
});

describe("아직 끝나지 않은 달(isMonthOpen): 잠정 달 + 기준일 뒤 달(미리 넣은 전표, 사용자 카드 2026-12-17)", () => {
  it("기준일 뒤 달도 끝나지 않음, 잠정 규칙은 그대로", () => {
    for (const y of [2026, 2027, 2030]) {
      expect(isMonthOpen(`${y}12`, `${y}1117`)).toBe(true);
      expect(isMonthOpen(`${y}11`, `${y}1117`)).toBe(true);
      expect(isMonthOpen(`${y}09`, `${y}1117`)).toBe(false);
      expect(isProvisionalMonth(`${y}12`, `${y}1117`)).toBe(false);
    }
  });
});
