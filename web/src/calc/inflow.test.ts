import { describe, it, expect } from "vitest";
import { expectedInflows } from "./inflow";
import { parsePlan, startingCash, forecastWeeks } from "./cashflow";
import { receivables } from "./receivables";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const L = (d: string, v: string, acct: string, dr: number, cr: number, trade: string, name: string): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), tradeCode: trade, tradeName: name });

// 기준일 2026-11-30(월). 다음 금요일 12-04.
const ar = receivables([
  L("20261015", "1", "10800", 1_000, 0, "A", "가"),   // +60 = 12-14 → 예상 입금 12-14
  L("20260901", "2", "10800", 500, 0, "B", "나"),     // +60 = 10-31 지남 → 이번 주(12-04) 예상
  L("20261020", "3", "10800", 700, 0, "C", "(주)다"), // 자금계획 입금에 같은 거래처·금액 → 한 번만
], [{ cd_acctit: "10800", cd_trade: "D", nm_trade: "라", mn_amt: 300 }], "20261130");
const plan = parsePlan([
  { date: "20261210", yn_inout: "입금", nm_trade: "다", mn_fplan: "700" },
  { date: "20261125", yn_inout: "입금", nm_trade: "마", mn_fplan: "400" },   // 예정일 지났는데 안 들어옴
  { date: "20261125", yn_inout: "지급", nm_trade: "바", mn_fplan: "9" },     // 지급은 해당 없음
]).items;

describe("expectedInflows (들어올 돈 예상)", () => {
  const r = expectedInflows({ plan, receivables: ar, asOf: "20261130" });
  it("미수는 매출일 + 60일을 예상 입금일로(입금예정일 자료가 없어 짐작)", () => {
    expect(r.events.find((e) => e.id === "ar:A:0")).toMatchObject({ date: "20261214", amount: 1_000, direction: "in", source: "receivable", dateAssumed: true });
  });
  it("예상일이 지난 미수와 지난 자금계획 입금은 이번 주 금요일 예상 입금으로", () => {
    expect(r.events.find((e) => e.id === "ar:B:0")).toMatchObject({ date: "20261204", amount: 500, lateFrom: "20261031" });
    expect(r.events.find((e) => e.id === "late:plan:1")).toMatchObject({ date: "20261204", amount: 400, source: "plan", lateFrom: "20261125" });
    expect(r.events.map((e) => e.id)).not.toContain("late:plan:2");
  });
  it("자금계획 입금과 같은 거래처·같은 금액인 미수는 한 번만(자금계획 쪽을 씀)", () => {
    expect(r.events.map((e) => e.id)).not.toContain("ar:C:0");
    expect(r.inPlan).toEqual([{ id: "ar:C:0", planId: "plan:0" }]);
  });
  it("날짜를 모르는 작년 미수는 날짜 없음 목록으로", () => {
    expect(r.undated).toEqual([{ tradeName: "라", amount: 300 }]);
  });
  it("4주 전망에 expected 로 넘기면 주별 expectedIn, 확정 잔액은 그대로", () => {
    const start = startingCash([{ cd_acctit: "10100", llp: "100", rrp: "0" }], "20261130", [], "20261130");
    const f = forecastWeeks({ start, plan, extra: [], expected: r.events });
    expect(f.weeks[0]!.expectedIn).toBe(900);
    expect(f.weeks[1]!.expectedIn).toBe(1_000); // 12-14 는 둘째 주(12-08~12-14)
    expect(f.weeks[1]!.endBalance).toBe(800); // 12-10 자금계획 입금 700 은 확정
  });
});
