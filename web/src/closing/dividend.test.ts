import { describe, it, expect } from "vitest";
import { dividendPlan, wageDeduction } from "./dividend";

// 손숫자: 실제 회사·주주 금액 아님
const adult = { name: "갑", share: 1, minor: false, wage: 0, otherFinancial: 0, otherIncome: 0 };

describe("근로소득공제 간이표", () => {
  it("구간마다", () => {
    expect(wageDeduction(4_000_000)).toBe(2_800_000);
    expect(wageDeduction(10_000_000)).toBe(5_500_000);
    expect(wageDeduction(30_000_000)).toBe(9_750_000);
    expect(wageDeduction(100_000_000)).toBe(14_750_000);
    expect(wageDeduction(1_000_000_000)).toBe(20_000_000);
  });
});

describe("배당 권장액", () => {
  it("다른 소득 없는 어른 1명: 추가 세금이 15.4% 이하인 가장 큰 금액(백만 원 단위)", () => {
    // 2천만 넘는 몫 e 에서 기본세율(1.1e) ≤ 0.24e 인 동안은 배당세액공제로 15.4% 그대로 → e ≤ 약 1억 648만
    const r = dividendPlan({ year: 2026, shareholders: [adult], distributable: 200_000_000 });
    expect(r.recommended).toBe(126_000_000);
    expect(r.perPerson[0]!.effRate).toBeLessThanOrEqual(0.154 + 1e-9);
  });
  it("1천만 원 배당이면 추가 세금은 154만 원(15.4%)", () => {
    const r = dividendPlan({ year: 2026, shareholders: [adult], distributable: 10_000_000 });
    expect(r.recommended).toBe(10_000_000);
    expect(r.perPerson[0]).toMatchObject({ name: "갑", amount: 10_000_000, extraTax: 1_540_000 });
  });
  it("근로소득이 크면 금융소득 2천만 원까지만", () => {
    const r = dividendPlan({ year: 2026, shareholders: [{ ...adult, wage: 100_000_000 }], distributable: 100_000_000 });
    expect(r.recommended).toBe(20_000_000);
    expect(r.why.join(" ")).toContain("종합과세");
  });
  it("미성년자는 다른 금융소득 포함 1인 2천만 원 이하", () => {
    const r = dividendPlan({ year: 2026, shareholders: [{ ...adult, minor: true, otherFinancial: 5_000_000 }], distributable: 100_000_000 });
    expect(r.recommended).toBe(15_000_000);
    expect(r.why.join(" ")).toContain("미성년");
  });
  it("배당 가능 한도와 현금 한도를 넘지 않는다", () => {
    expect(dividendPlan({ year: 2026, shareholders: [adult], distributable: 10_500_000 }).recommended).toBe(10_000_000);
    const c = dividendPlan({ year: 2026, shareholders: [adult], distributable: 100_000_000, cashCap: 5_000_000 });
    expect(c.recommended).toBe(5_000_000);
    expect(c.why.join(" ")).toContain("현금");
  });
  it("지분율대로 나눈다", () => {
    const r = dividendPlan({ year: 2026, shareholders: [{ ...adult, share: 0.6 }, { ...adult, name: "을", share: 0.4 }], distributable: 10_000_000 });
    expect(r.perPerson.map((p) => p.amount)).toEqual([6_000_000, 4_000_000]);
  });
  it("배당 가능 한도가 없으면 0", () => {
    const r = dividendPlan({ year: 2026, shareholders: [adult], distributable: 0 });
    expect(r.recommended).toBe(0);
  });
  it("모르는 칸은 0으로 계산하되 반드시 밝힌다", () => {
    const r = dividendPlan({ year: 2026, shareholders: [{ ...adult, wage: null, otherFinancial: null }], distributable: 10_000_000 });
    const a = r.assumptions.join(" ");
    expect(a).toContain("갑");
    expect(a).toContain("모름");
    expect(a).toContain("근로소득");
    expect(a).toContain("세무사 확인");
  });
});
