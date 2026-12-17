import { describe, it, expect } from "vitest";
import { surplusPlan, surplusInputsFrom } from "./surplus";
import { statementsFrom } from "./statements";
import { closingSteps } from "./articles";

// 손자료: 실제 회사 금액 아님
const base = { carriedForward: 300, netIncome: 1000, capital: 10000, legalReserve: 0, cashDividend: 500, year: 2026 };
const amt = (r: ReturnType<typeof surplusPlan>, start: string) => r.rows.find((x) => x.label.startsWith(start))?.amount;

describe("이익잉여금처분계산서", () => {
  it("Ⅰ 미처분이익잉여금 = 전기이월 + 순이익 − 중간배당", () => {
    const r = surplusPlan({ ...base, interimDividend: 100 });
    expect(amt(r, "Ⅰ")).toBe(300 + 1000 - 100);
  });
  it("이익준비금은 현금배당의 10%, 차기이월 = Ⅰ + Ⅱ − Ⅲ", () => {
    const r = surplusPlan({ ...base, voluntary: 200 });
    expect(amt(r, "  1. 이익준비금")).toBe(50);
    expect(amt(r, "Ⅲ")).toBe(50 + 500 + 200);
    expect(amt(r, "Ⅳ")).toBe(1300 - 750);
  });
  it("이익준비금이 자본금의 절반에 차면 더 쌓지 않는다", () => {
    expect(amt(surplusPlan({ ...base, legalReserve: 5000 }), "  1. 이익준비금")).toBe(0);
    expect(amt(surplusPlan({ ...base, legalReserve: 4980 }), "  1. 이익준비금")).toBe(20);
  });
  it("주식배당은 이익준비금 계산에 넣지 않는다", () => {
    const r = surplusPlan({ ...base, cashDividend: 0, stockDividend: 400 });
    expect(amt(r, "  1. 이익준비금")).toBe(0);
    expect(amt(r, "  2. 배당금")).toBe(400);
  });
  it("전기이월을 모르면 지어내지 않고 합계도 모름", () => {
    const r = surplusPlan({ ...base, carriedForward: null });
    expect(amt(r, "Ⅰ")).toBeNull();
    expect(amt(r, "Ⅳ")).toBeNull();
    expect(r.warnings.join(" ")).toContain("미확인");
  });
  it("처분액이 미처분이익잉여금보다 많으면 알린다", () => {
    const r = surplusPlan({ ...base, cashDividend: 2000 });
    expect(r.warnings.some((w) => w.includes("넘"))).toBe(true);
  });
  // 중복 계산 묶음 4: 결산 처리 순서는 화면에 보이는 closingSteps 한 벌(surplusPlan.steps 사본 지움), 날짜는 rules.ts 기한.
  it("결산 일정: 12/31 마감, 다음 해 주총·법인세 기한은 rules.ts 기한(쉬는 날 반영), 배당 있으면 지급 일정", () => {
    const s = closingSteps(2026, true).map(([w, t]) => `${w} ${t}`);
    expect(s.some((x) => x.includes("2026년 12월 31일"))).toBe(true);
    expect(s.some((x) => x.includes("2027년 3월 31일까지") && x.includes("정기 주주총회"))).toBe(true);
    expect(s.some((x) => x.includes("15.4%"))).toBe(true);
    const s28 = closingSteps(2028, false).map(([w, t]) => `${w} ${t}`);
    expect(s28.some((x) => x.includes("2029년 3월 30일까지") && x.includes("정기 주주총회"))).toBe(true);   // 3/31 토 → 그 전 영업일
    expect(s28.some((x) => x.startsWith("2029년 4월 2일") && x.includes("법인세 신고·납부"))).toBe(true);   // 기한 다음 영업일
    expect("steps" in surplusPlan(base)).toBe(false);
  });
  it("모든 결과는 세무사 확인 필요 어림값", () => {
    expect(surplusPlan(base).warnings.join(" ")).toContain("세무사 확인");
  });
});

describe("장부에서 처분계산서 입력값 읽기", () => {
  it("이익잉여금 이름 계정·자본금(331)·이익준비금(351)", () => {
    const st = statementsFrom([
      { account: "10300", name: "보통예금", amount: 1700 },
      { account: "33100", name: "자본금", amount: 1000 },
      { account: "35100", name: "이익준비금", amount: 100 },
      { account: "37500", name: "이월이익잉여금", amount: 400 },
      { account: "37700", name: "미처분이익잉여금", amount: 200 },
    ], [], "20261130");
    const r = surplusInputsFrom(st);
    expect(r.capital).toBe(1000);
    expect(r.legalReserve).toBe(100);
    expect(r.carriedForward).toBe(600);
  });
  it("이익잉여금 계정이 없으면 전기이월은 모름(null)", () => {
    const st = statementsFrom([
      { account: "10300", name: "보통예금", amount: 1000 },
      { account: "33100", name: "자본금", amount: 1000 },
    ], [], "20261130");
    expect(surplusInputsFrom(st).carriedForward).toBeNull();
  });
});
