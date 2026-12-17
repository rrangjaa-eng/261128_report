import { describe, it, expect } from "vitest";
import { collectionHabits, settledStats } from "./collection";
import { codedTradeKey, hasTradeCode } from "./keys";
import type { TradeReceivable } from "./receivables";

const T = (code: string, xs: [string, number, number][]): TradeReceivable =>
  ({ tradeCode: code, tradeName: `이름${code}`, balance: 0, open: [], settled: xs.map(([paidOn, days, amount]) => ({ date: paidOn, paidOn, days, amount })) }) as unknown as TradeReceivable;

describe("입금까지 걸린 날 한 곳(collection.ts): 거래처별·회사 전체 금액 가중 평균", () => {
  it("settledStats: 건수·금액·가중 평균(반올림)·가장 늦은 날, 금액 0 이면 평균 null", () => {
    expect(settledStats([{ days: 10, amount: 100 }, { days: 31, amount: 200 }])).toEqual({ count: 2, amount: 300, avgDays: 24, maxDays: 31 });
    expect(settledStats([])).toEqual({ count: 0, amount: 0, avgDays: null, maxDays: null });
  });
  it("companyDays = 모든 다 받은 건을 한꺼번에 가중(거래처 평균을 반올림한 뒤 다시 가중하지 않음)", () => {
    const r = collectionHabits([T("1", [["20260201", 10, 1], ["20260202", 11, 1]]), T("2", [["20260203", 11, 2]])], "20260101");
    expect(r.habits.map((h) => h.avgDays)).toEqual([11, 11]);   // 10.5 → 11
    expect(r.companyDays).toBe(11);   // (10+11+22)/4 = 10.75 → 11
    const q = collectionHabits([T("1", [["20260201", 10, 1], ["20260202", 11, 1]]), T("2", [["20260203", 10, 2]])], "20260101");
    expect(q.companyDays).toBe(10);   // (10+11+20)/4 = 10.25 (반올림한 평균 11·10 을 가중하면 10.5 → 11 로 어긋남)
  });
  it("숫자 거래처 코드만 센다(keys.ts hasTradeCode 한 기준)", () => {
    expect([hasTradeCode("0012"), hasTradeCode("000"), hasTradeCode("A1"), hasTradeCode("")]).toEqual([true, false, false, false]);
    expect([codedTradeKey("0012"), codedTradeKey("A1")]).toEqual(["12", ""]);
    expect(collectionHabits([T("A1", [["20260201", 10, 1]])], "20260101").companyDays).toBeNull();
  });
});
