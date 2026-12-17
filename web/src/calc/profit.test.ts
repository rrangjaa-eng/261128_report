import { describe, it, expect } from "vitest";
import { balanceProfit, monthlyPL } from "./profit";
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
    expect(r[0]!.depreciation).toEqual({ booked: 0, used: 100, estimated: true, spread: false });
    expect(r[0]!.provisional).toBe(true); // 감가상각 추정
    expect(r[1]).toMatchObject({ revenue: 8_000, operating: 7_900 });
  });
  it("감가상각 전표를 달마다 넣었으면 장부 금액 그대로, 그 뒤 달만 추정", () => {
    const lines = [...base, line("20260131", "6", "81800", 90, 0), line("20260228", "7", "81800", 110, 0)];
    const r = monthlyPL(lines, ["202601", "202602", "202603"], { annualDepreciation: 1_200, asOf: "20260331" });
    expect(r[0]!.depreciation).toEqual({ booked: 90, used: 90, estimated: false, spread: false });
    expect(r[1]!.depreciation).toEqual({ booked: 110, used: 110, estimated: false, spread: false });
    expect(r[2]!.depreciation).toEqual({ booked: 0, used: 100, estimated: true, spread: false });
  });
  it("한 번에 몰아 넣은 감가상각 전표는 1월~그달에 똑같이 나눈다(해 합계는 장부와 같음)", () => {
    // 손계산: 2월에 2,500 한 번 → 1·2월 각 1,250. 1월 판관비 1,000 + 1,250 = 2,250, 2월 0 + 2,500 − 2,500 + 1,250 = 1,250.
    const lines = [...base, line("20260228", "7", "81800", 2_500, 0)];
    const r = monthlyPL(lines, ["202601", "202602", "202603"], { annualDepreciation: 1_200, asOf: "20260331" });
    expect(r[0]!.depreciation).toEqual({ booked: 0, used: 1_250, estimated: false, spread: true });
    expect(r[1]!.depreciation).toEqual({ booked: 2_500, used: 1_250, estimated: false, spread: true });
    expect(r[2]!.depreciation).toEqual({ booked: 0, used: 100, estimated: true, spread: false });
    expect(r[0]!.sga).toBe(2_250);
    expect(r[1]!.sga).toBe(1_250);
    // 나눠도 1~2월 판관비 합은 장부 합(1,000 + 2,500)과 같다.
    expect(r[0]!.sga + r[1]!.sga).toBe(3_500);
  });
  it("도급원가 감가상각(618)도 감가상각으로 보고, 나눌 때 원가·판관비 비율을 지킨다", () => {
    // 손계산: 12월에 618 6,000 + 818 6,000 = 12,000 → 달마다 1,000(원가 500·판관비 500). 연간액 추정은 쓰지 않음.
    const lines = [line("20261231", "1", "61800", 6_000, 0), line("20261231", "1", "81800", 6_000, 0)];
    const ms = Array.from({ length: 12 }, (_, i) => `2026${String(i + 1).padStart(2, "0")}`);
    const r = monthlyPL(lines, ms, { annualDepreciation: 99_999, asOf: "20261231" });
    for (const m of r) expect(m).toMatchObject({ cost: 500, sga: 500, depreciation: { used: 1_000, estimated: false, spread: true } });
    expect(r.reduce((s, m) => s + m.cost + m.sga, 0)).toBe(12_000);
  });
  it("법인세 계정(998)은 영업외비용·세전이익에 넣지 않는다", () => {
    const lines = [...base, line("20260131", "9", "99800", 700, 0)];
    const r = monthlyPL(lines, ["202601"], { annualDepreciation: 0, asOf: "20260131" });
    const b = monthlyPL(base, ["202601"], { annualDepreciation: 0, asOf: "20260131" });
    expect(r[0]!.nonOpExpense).toBe(b[0]!.nonOpExpense);
    expect(r[0]!.ordinary).toBe(b[0]!.ordinary);
  });
  it("작년 연간액을 모르면 감가상각 미반영 달의 이익은 null(0 으로 채우지 않음)", () => {
    const r = monthlyPL(base, ["202601"], { annualDepreciation: null, asOf: "20260131" });
    expect(r[0]!.depreciation).toEqual({ booked: 0, used: null, estimated: true, spread: false });
    expect(r[0]!.operating).toBeNull();
    expect(r[0]!.ordinary).toBeNull();
    expect(r[0]!.revenue).toBe(10_000);
  });
  it("기준일이 달 끝 전이면 미확정, 세목 계정도 상위 구분으로", () => {
    const r = monthlyPL([line("20260310", "1", "40101", 0, 5), line("20260311", "2", "81801", 7, 0)], ["202603"], { annualDepreciation: 1_200, asOf: "20260315" });
    expect(r[0]).toMatchObject({ revenue: 5, provisional: true });
    expect(r[0]!.depreciation.booked).toBe(7);
  });
});

describe("monthlyPL 리뷰 반영", () => {
  it("추정 감가상각은 그해 장부 감가상각의 원가(518)·판관비(818) 비율대로 나눈다", () => {
    const lines = [line("20260131", "1", "51800", 300, 0), line("20260131", "2", "81800", 100, 0)];
    const r = monthlyPL(lines, ["202602"], { annualDepreciation: 1_200, asOf: "20260228" });
    expect(r[0]).toMatchObject({ cost: 75, sga: 25 });
  });
});

describe("monthlyPL asBooked (원장 우선: 장부 값 그대로)", () => {
  it("감가상각을 나누거나 추정하지 않고 그달 장부 금액 그대로, 전표가 없는 달도 이익이 null 이 아님", () => {
    const ls = [line("20260115", "1", "40100", 0, 1000), line("20260120", "2", "81100", 300, 0), line("20260310", "3", "40100", 0, 500), line("20260331", "4", "81800", 120, 0),
      line("20260320", "5", "90100", 0, 7), line("20260321", "6", "93100", 3, 0)];
    const r = monthlyPL(ls, ["202601", "202602", "202603"], { annualDepreciation: 1200, asOf: "20260331", asBooked: true });
    expect(r.map((x) => [x.revenue, x.cost + x.sga, x.operating])).toEqual([[1000, 300, 700], [0, 0, 0], [500, 120, 380]]);
    expect(r.map((x) => x.depreciation)).toEqual([0, 0, 120].map((b) => ({ booked: b, used: b, estimated: false, spread: false })));
    expect([r[2]!.nonOpIncome, r[2]!.nonOpExpense, r[2]!.ordinary]).toEqual([7, 3, 384]);
    // 달 합 = 장부 합(추정이 끼지 않음)
    expect(r.reduce((a, x) => a + (x.operating ?? 0), 0)).toBe(1500 - 300 - 120);
  });
});

describe("balanceProfit(계정 잔액 → 그해 손익)", () => {
  it("손익 계정 잔액(차변−대변)의 부호를 뒤집어 더한다: 매출·영업외수익 − 원가·판관비·영업외비용·법인세, 자산·부채·자본은 뺀다", () => {
    const bal = new Map([
      ["40100", { balance: -10_000 }], ["45100", { balance: 4_000 }], ["81100", { balance: 1_000 }],
      ["90100", { balance: -50 }], ["95100", { balance: 30 }], ["99800", { balance: 500 }],
      ["10300", { balance: 99_999 }], ["25300", { balance: -7 }], ["37500", { balance: -3 }],
    ]);
    expect(balanceProfit(bal)).toBe(10_000 - 4_000 - 1_000 + 50 - 30 - 500);
  });
  it("결산 대체로 손익 계정이 0이면 0, 반올림", () => {
    expect(balanceProfit(new Map([["40100", { balance: 0 }]]))).toBe(0);
    expect(balanceProfit(new Map([["40100", { balance: -0.6 }]]))).toBe(1);
  });
});
