import { describe, it, expect } from "vitest";
import { monthlyPL } from "./profit";
import { line } from "./testdata";

// 매출 40100, 원가 45100, 판관비 81100, 감가상각비 81800(판관비), 영업외수익 90100, 영업외비용 95100.
const base = [
  line("20260105", "1", "40100", 0, 10_000),
  line("20260106", "2", "45100", 4_000, 0),
  line("20260107", "3", "81100", 1_000, 0),
  line("20260108", "4", "90100", 0, 50),
  line("20260109", "5", "95100", 30, 0),
  line("20260205", "6", "40100", 0, 8_000),
];

describe("monthlyPL", () => {
  it("매출 − 원가 − 판관비 = 영업이익, + 영업외 = 경상이익. 감가상각비는 작년 연간 ÷ 12", () => {
    const r = monthlyPL(base, ["202601", "202602"], { annualDepreciation: 1_200, asOf: "20260228" });
    expect(r[0]).toMatchObject({ month: "202601", revenue: 10_000, cost: 4_000, sga: 1_100, operating: 4_900, nonOpIncome: 50, nonOpExpense: 30, ordinary: 4_920 });
    expect(r[0]!.depreciation).toEqual({ booked: 0, used: 100, estimated: true });
    expect(r[0]!.provisional).toBe(true); // 감가상각 추정
    expect(r[1]).toMatchObject({ revenue: 8_000, operating: 7_900 });
  });
  it("감가상각 전표가 들어온 달까지는 장부 금액으로 바꾼다(그 앞 달 추정도 없앰)", () => {
    const lines = [...base, line("20260228", "7", "81800", 2_500, 0)];
    const r = monthlyPL(lines, ["202601", "202602", "202603"], { annualDepreciation: 1_200, asOf: "20260331" });
    expect(r[0]!.depreciation).toEqual({ booked: 0, used: 0, estimated: false });
    expect(r[1]!.depreciation).toEqual({ booked: 2_500, used: 2_500, estimated: false });
    expect(r[2]!.depreciation).toEqual({ booked: 0, used: 100, estimated: true });
    expect(r[0]!.sga).toBe(1_000);
    expect(r[1]!.sga).toBe(2_500);
  });
  it("작년 연간액을 모르면 감가상각 미반영 달의 이익은 null(0 으로 채우지 않음)", () => {
    const r = monthlyPL(base, ["202601"], { annualDepreciation: null, asOf: "20260131" });
    expect(r[0]!.depreciation).toEqual({ booked: 0, used: null, estimated: true });
    expect(r[0]!.operating).toBeNull();
    expect(r[0]!.ordinary).toBeNull();
    expect(r[0]!.revenue).toBe(10_000);
  });
  it("기준일이 달 끝 전이면 미확정, 세목 계정도 상위 구분으로", () => {
    const r = monthlyPL([line("20260310", "1", "40101", 0, 5), line("20260311", "2", "81801", 7, 0)], ["202603"], { annualDepreciation: 1_200, asOf: "20260315" });
    expect(r[0]).toMatchObject({ revenue: 5, provisional: true });
    expect(r[0]!.depreciation).toEqual({ booked: 7, used: 7, estimated: false });
  });
});

describe("monthlyPL 리뷰 반영", () => {
  it("추정 감가상각은 그해 장부 감가상각의 원가(518)·판관비(818) 비율대로 나눈다", () => {
    const lines = [line("20260131", "1", "51800", 300, 0), line("20260131", "2", "81800", 100, 0)];
    const r = monthlyPL(lines, ["202602"], { annualDepreciation: 1_200, asOf: "20260228" });
    expect(r[0]).toMatchObject({ cost: 75, sga: 25 });
  });
});
