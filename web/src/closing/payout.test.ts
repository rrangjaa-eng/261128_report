import { describe, it, expect } from "vitest";
import { payoutCompare, personTotalTax, wageCredit } from "./payout";
import { lawFor } from "./dividend";

// 손숫자: 실제 회사·주주 금액 아님
const sh = (wage: number | null, share = 1, name = "갑") => ({ name, share, minor: false, wage, otherFinancial: 0, otherIncome: 0 });
const run = (shareholders: ReturnType<typeof sh>[], corpBase: number, dividend: number) =>
  payoutCompare({ year: 2026, payYear: 2026, shareholders, corpBase, dividend, distributable: 500_000_000 });

describe("근로소득세액공제", () => {
  it("산출세액 130만 원까지 55%, 넘는 몫 30%, 총급여별 한도", () => {
    expect(wageCredit(30_000_000, 1_000_000, 2026)).toBe(550_000);
    expect(wageCredit(50_000_000, 3_000_000, 2026)).toBe(660_000); // 1,225,000 → 한도 66만
    expect(wageCredit(130_000_000, 20_000_000, 2026)).toBe(200_000);
  });
  it("총급여 5천만 원: (3,775만 − 150만)의 세액 4,177,500 − 공제 660,000, 지방소득세 10%", () => {
    expect(personTotalTax(lawFor(2026), { wage: 50_000_000, otherIncome: 0, interest: 0 }, 0)).toBe(3_869_250);
  });
});

describe("배당과 급여(상여) 견주기", () => {
  it("급여가 큰 주주: 배당이 이익(법인세 22% + 배당 15.4% < 급여 위에 얹힌 세율)", () => {
    const r = run([sh(100_000_000)], 300_000_000, 20_000_000);
    expect(r.budget).toBe(25_641_037); // ≈ 20,000,000 ÷ (1 − 20% × 1.1), 지방소득세 10원 아래 버림(법인세 예상과 같은 taxCut)
    const [div, wage] = r.scenarios;
    expect(div).toMatchObject({ corpTax: 5_641_037, personTax: 3_080_000, net: 16_920_000 });
    expect(wage!.corpTax).toBe(0);
    expect(wage!.net).toBeLessThan(div!.net);
    expect(r.verdict).toBe("배당");
    expect(r.headline).toContain("권장: 배당");
  });
  it("급여가 작은 주주: 급여(상여)가 이익", () => {
    const r = run([sh(30_000_000)], 300_000_000, 20_000_000);
    expect(r.verdict).toBe("급여(상여)");
    expect(r.todo.join(" ")).toContain("임원 보수 한도");
  });
  it("길마다 세금·보험료 + 주주 실수령액 = 회사 지급액", () => {
    const r = run([sh(60_000_000, 0.7), sh(0, 0.3, "을")], 500_000_000, 100_000_000);
    for (const s of r.scenarios) {
      expect(s.cost + s.net).toBe(r.budget);
      expect(s.corpTax + s.companyIns + s.personTax + s.personIns).toBe(s.cost);
      expect(s.people.reduce((n, p) => n + p.net, 0)).toBe(s.net);
    }
  });
  it("급여는 회사 급여를 받는 주주에게만, 배당은 지분율대로", () => {
    const r = run([sh(100_000_000, 0.6), sh(0, 0.4, "을")], 300_000_000, 30_000_000);
    expect(r.scenarios[0]!.people.map((p) => p.dividend)).toEqual([18_000_000, 12_000_000]);
    expect(r.scenarios[1]!.people[1]).toMatchObject({ bonus: 0, net: 0 });
  });
  it("나눠 주는 쪽이 회사 돈의 1% 넘게 더 남을 때만 나눠 주기를 권한다", () => {
    const r = run([sh(60_000_000)], 500_000_000, 100_000_000);
    expect(r.verdict).toBe("나눠서");
    const mix = r.scenarios.find((s) => s.key === "mix")!;
    expect(mix.net).toBeGreaterThan(Math.max(r.scenarios[0]!.net, r.scenarios[1]!.net) + r.budget * 0.01);
  });
  it("회사 급여를 받는 주주가 없으면 배당만", () => {
    const r = run([sh(0)], 300_000_000, 20_000_000);
    expect(r.verdict).toBe("배당");
    expect(r.scenarios).toHaveLength(1);
    expect(r.headline).toContain("급여(상여)로는 줄 수 없습니다");
  });
  it("회사 급여를 모르면 보류하고 넣을 칸을 알려 준다", () => {
    const r = run([sh(null)], 300_000_000, 20_000_000);
    expect(r.verdict).toBe("보류");
    expect(r.scenarios).toHaveLength(0);
    expect(r.todo.join(" ")).toContain("회사 급여");
  });
  it("배당할 돈이 없으면 보류", () => {
    const r = payoutCompare({ year: 2026, payYear: 2026, shareholders: [sh(50_000_000)], corpBase: 0, dividend: 0, distributable: 0 });
    expect(r.verdict).toBe("보류");
  });
  it("직장가입자의 배당이 2천만 원을 넘으면 넘는 몫에 건강보험료", () => {
    const r = run([sh(50_000_000)], 300_000_000, 30_000_000);
    expect(r.scenarios[0]!.personIns).toBe(Math.round(10_000_000 * 0.0719 * 1.1314));
  });
  it("살펴보지 않은 해(2028)는 세율·공제 표마다 확인 필요를 밝힌다", () => {
    const a = payoutCompare({ year: 2028, payYear: 2028, shareholders: [sh(50_000_000)], corpBase: 300_000_000, dividend: 20_000_000, distributable: 500_000_000 }).assumptions.join(" ");
    for (const k of ["법인세율", "소득세율", "근로소득공제", "근로소득세액공제", "건강보험료율"]) expect(a).toContain(`${k}: `);
    expect(a).toContain("2028년 개정 확인 필요");
  });
  it("가정과 세무사 확인을 밝힌다", () => {
    const a = run([sh(50_000_000)], 300_000_000, 20_000_000).assumptions.join(" ");
    expect(a).toContain("국민연금");
    expect(a).toContain("세무사 확인");
  });
});

describe("주주 세금 끝수", () => {
  it("근로소득세액공제를 뺀 뒤 낼 소득세에서 10원 아래를 한 번 버린다(지방소득세도 그 뒤)", () => {
    for (const wage of [23_456_789, 37_000_123, 61_234_567, 88_888_888]) {
      const t = personTotalTax(lawFor(2026), { wage, otherIncome: 0, interest: 0 }, 0);
      expect(t % 10).toBe(0);
    }
  });
});
it("법인세는 결산하는 해, 주주 세금은 지급하는 해의 세법으로 센다", () => {
  const at = (payYear: number) => payoutCompare({ year: 2026, payYear, shareholders: [sh(100_000_000)], corpBase: 300_000_000, dividend: 200_000_000, distributable: 500_000_000 }).scenarios.find((s) => s.key === "div")!;
  expect(at(2027).corpTax).toBe(at(2026).corpTax);
  expect(at(2027).personTax).not.toBe(at(2026).personTax);
});
