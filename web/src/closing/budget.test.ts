import { describe, it, expect } from "vitest";
import { budgetDraft } from "./budget";
import { statementsFrom } from "./statements";
import { line } from "../calc/testdata";

// 손자료: 실제 회사 금액 아님. 6월 말까지 매출 600, 원가 300, 급여 120, 임차료 60.
const named = (l: ReturnType<typeof line>, accountName: string) => ({ ...l, accountName });
const st = statementsFrom([], [
  named(line("20260110", "1", "40100", 0, 600), "상품매출"),
  named(line("20260110", "1", "45100", 300, 0), "상품매출원가"),
  named(line("20260125", "2", "80200", 120, 0), "직원급여"),
  named(line("20260125", "2", "81900", 60, 0), "임차료"),
], "20260630");
const monthly = [200, 100, 100, 100, 50, 50].map((revenue, k) => ({ month: k + 1, revenue, cogs: revenue / 2, sga: 30 }));
const input = { st, monthly, growth: 0.1, raise: 0.05, inflation: 0.1 };

describe("내년 예산 초안", () => {
  it("12달을 만든다", () => {
    expect(budgetDraft(input).months.map((m) => m.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
  });
  it("매출 = 연 환산 × (1+성장률)을 올해 달별 비중으로, 실적 없는 달은 평균 비중", () => {
    const r = budgetDraft(input);
    expect(r.total.revenue).toBe(1320);
    expect(r.months[0]!.revenue).toBe(220);
    expect(r.months[6]!.revenue).toBe(110);
  });
  it("원가는 목표 원가율, 없으면 올해 실적 원가율", () => {
    expect(budgetDraft(input).months[0]!.cogs).toBe(110);
    expect(budgetDraft({ ...input, costRate: 0.6 }).months[0]!.cogs).toBe(132);
  });
  it("판관비: 급여는 인상률, 나머지는 물가로 늘리고 12달에 나눔", () => {
    // 급여 240×1.05=252, 임차료 120×1.1=132 → 384 ÷ 12 = 32
    const r = budgetDraft(input);
    expect(r.months[0]!.sga).toBe(32);
    expect(r.total.sga).toBe(384);
  });
  it("새 인원은 입사 달부터 더한다", () => {
    const r = budgetDraft({ ...input, newHires: { count: 2, fromMonth: 10, monthlyCost: 5 } });
    expect(r.months[8]!.sga).toBe(32);
    expect(r.months[9]!.sga).toBe(42);
    expect(r.total.sga).toBe(384 + 30);
  });
  it("이익 = 매출 − 원가 − 판관비", () => {
    const m = budgetDraft(input).months[0]!;
    expect(m.profit).toBe(220 - 110 - 32);
  });
  it("숫자의 출처를 적고, 달별 실적이 없으면 빠진 것으로 알린다", () => {
    const r = budgetDraft(input);
    expect(r.basis.some((b) => b.includes("성장률"))).toBe(true);
    const none = budgetDraft({ ...input, monthly: [] });
    expect(none.months[0]!.revenue).toBe(110);
    expect(none.missing.length).toBeGreaterThan(0);
  });
});
