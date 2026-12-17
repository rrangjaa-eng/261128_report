import { describe, expect, it } from "vitest";
import { reserveFor, reserveRoom } from "./reserve";
import { surplusPlan } from "./surplus";
import { dividendLimit } from "./surplusbook";

// 손숫자
describe("이익준비금 한 곳", () => {
  it("현금배당의 10%(원 올림), 소수 곱셈 넘침 없음", () => {
    expect(reserveFor(110, 1e9, 0, 2026)).toBe(11);   // 110 × 0.1 = 11.000…02 → 예전 올림은 12
    expect(reserveFor(105, 1e9, 0, 2026)).toBe(11);
  });
  it("자본금 절반까지만", () => {
    expect(reserveRoom(1_001, 400)).toBe(100);
    expect(reserveFor(5_000, 1_001, 400, 2026)).toBe(100);
    expect(reserveRoom(100, 80)).toBe(0);
  });
  it("처분계산서와 배당 한도가 같은 값을 쓴다", () => {
    for (const y of [2026, 2027, 2030]) {
      const d = dividendLimit(1_100, 1_000_000, 0, y)!;
      const p = surplusPlan({ carriedForward: 1_100, netIncome: 0, capital: 1_000_000, legalReserve: 0, cashDividend: d, year: y });
      const res = p.rows.find((r) => r.label.includes("이익준비금"))!.amount!;
      expect(d + res).toBeLessThanOrEqual(1_100);
      expect(res).toBe(reserveFor(d, 1_000_000, 0, y));
    }
  });
});
