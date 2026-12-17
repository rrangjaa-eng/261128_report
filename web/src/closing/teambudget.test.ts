import { describe, expect, it } from "vitest";
import type { JournalLine } from "../calc/journal";
import { budgetPlan, compareBudget, confirmBudget, readBudgetStore, teamId } from "./teambudget";

// 손자료(실제 금액 아님). 계정: 401 매출 · 451 원가 · 802 직원급여 · 812 판관비.
const L = (date: string, account: string, debit: number, credit: number, dept: string, x: Partial<JournalLine> = {}): JournalLine =>
  ({ date, voucher: "1", account, accountName: "", debit, credit, remark: "", tradeCode: null, tradeName: "", project: "", projectCode: null, wehagoProject: null,
    dept: "", deptCode: dept || null, deptName: dept ? `팀${dept}` : "", ...x }) as JournalLine;
const year = (y: number, months: number, scale = 1): JournalLine[] => Array.from({ length: months }, (_, k) => {
  const d = `${y}${String(k + 1).padStart(2, "0")}15`;
  return [
    L(d, "40100", 0, 1000 * scale, "01"), L(d, "45100", 600 * scale, 0, "01"), L(d, "81200", 100 * scale, 0, "01", { projectCode: "26001" }),
    L(d, "40100", 0, 500 * scale, "02"), L(d, "45100", 400 * scale, 0, "02"),
    L(d, "80200", 100, 0, "09", { empCode: "0001" }), L(d, "80200", 100, 0, "09", { empCode: "0002" }), L(d, "81200", 50, 0, "09"),
  ];
}).flat();

describe("내년 예산 — 팀별", () => {
  const lines = year(2026, 6);
  it("끝난 달 장부를 1년으로 늘려 팀 성장률을 곱한다(팀 칸이 비면 회사 성장률)", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: { bg_growth: 10, bg_g_02: 20 } });
    expect(p.year).toBe(2027);
    expect(p.teams.map((t) => [t.code, t.baseRevenue, t.growth, t.revenue])).toEqual([["01", 12000, 10, 13200], ["02", 6000, 20, 7200]]);
    expect(p.total.revenue).toBe(20400);
    expect(p.months).toHaveLength(12);
  });
  it("총이익률: 올해 실적률(매출 − 원가 − 프로젝트 코드 붙은 판관비), 팀 목표 수익률이 있으면 그 값", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: {}, targets: { [`${teamId("02")}:rate`]: 30 } });
    expect(p.teams[0]).toMatchObject({ rate: 0.3, rateFrom: "올해 실적" });
    expect(p.teams[1]).toMatchObject({ rate: 0.3, rateFrom: "팀 목표 수익률", gp: 1800 });
    expect(p.missing.join()).toContain("성장률을 반영하지 않은 팀 2곳");
  });
  it("급여·그 밖의 판관비: 1년으로 늘려 인상률·물가를 곱하고, 프로젝트 코드 붙은 판관비는 두 번 세지 않는다", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: { bg_raise: 10, bg_inflation: 100 } });
    expect(p.total.salary).toBe(2640);   // 200 × 12 × 1.1
    expect(p.total.other).toBe(1200);    // 50 × 12 × 2
    expect(p.total.profit).toBe(p.total.gp - 2640 - 1200);
  });
  // 코덱스 검토 M08: 프로젝트 코드가 붙은 급여는 팀 총이익(프로젝트 코드 붙은 판관비)에서 이미 뺐으므로 급여 줄에서 다시 빼지 않는다.
  it.each([2027, 2028, 2030])("%i년: 프로젝트 코드 붙은 급여는 급여 예산에 두 번 들어가지 않는다", (Y) => {
    const ls = [...year(Y, 6), ...Array.from({ length: 6 }, (_, k) => L(`${Y}${String(k + 1).padStart(2, "0")}20`, "80200", 30, 0, "01", { projectCode: "26001", empCode: "0003" }))];
    const p = budgetPlan({ lines: ls, baseYear: Y, basis: `${Y}0630`, answers: {} });
    expect(p.year).toBe(Y + 1);
    expect(p.total.salary).toBe(2400);   // 코드 없는 급여 200 × 12. 프로젝트 급여 30은 팀01 총이익에서 뺌
    expect(p.teams[0]!.actualGp).toBe(6 * (1000 - 600 - 100 - 30));
  });
  it.each([2027, 2030])("%i년: 매출 없는 부서의 프로젝트 코드 붙은 급여는 급여 예산에 남긴다", (Y) => {
    const ls = [...year(Y, 6), ...Array.from({ length: 6 }, (_, k) => L(`${Y}${String(k + 1).padStart(2, "0")}20`, "80200", 30, 0, "09", { projectCode: "26001", empCode: "0003" }))];
    const p = budgetPlan({ lines: ls, baseYear: Y, basis: `${Y}0630`, answers: {} });
    expect(p.total.salary).toBe(2400 + 360);   // 팀 총이익에 들어가지 않으므로 급여로
  });
  it.each([2027, 2030])("%i년: 매출 없는 부서의 프로젝트 코드 붙은 기타 판관비는 기타 예산에 남긴다(빠뜨리지 않는다)", (Y) => {
    const base = budgetPlan({ lines: year(Y, 6), baseYear: Y, basis: `${Y}0630`, answers: {} });
    const ls = [...year(Y, 6), ...Array.from({ length: 6 }, (_, k) => L(`${Y}${String(k + 1).padStart(2, "0")}20`, "81100", 10, 0, "09", { projectCode: "26001" }))];
    const p = budgetPlan({ lines: ls, baseYear: Y, basis: `${Y}0630`, answers: {} });
    expect(p.total.other - base.total.other).toBe(120);   // 6개월 60을 1년으로
  });
  it("늘릴 인원: 입사 달부터 1명당 급여(끝난 마지막 달 직원 급여 ÷ 사원 코드 수)를 더한다", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: { bg_h_01: 2, bg_hm_01: 11 } });
    expect(p.perHead).toBe(100);
    expect(p.months[9]!.salary).toBe(200);
    expect(p.months[10]!.salary).toBe(400);
    const noCode = budgetPlan({ lines: lines.map((l) => ({ ...l, empCode: undefined })), baseYear: 2026, basis: "20260630", answers: { bg_h_01: 2 } });
    expect(noCode.perHead).toBeNull();
    expect(noCode.missing.join()).toContain("늘릴 인원 2명의 급여를 넣지 못했습니다");
  });
  it("1명당 급여는 기준일까지 장부만(1월 중순 기준일이면 그 뒤 급여 줄은 안 셈, 리뷰 지적 2027)", () => {
    const ls = [L("20270105", "80200", 300, 0, "09", { empCode: "0001" }), L("20270125", "80200", 500, 0, "09", { empCode: "0002" })];
    expect(budgetPlan({ lines: ls, baseYear: 2027, basis: "20270110", answers: { bg_h_01: 1 } }).perHead).toBe(300);
  });
});

describe("예산 확정과 실적 비교", () => {
  const plan = budgetPlan({ lines: year(2026, 12), baseYear: 2026, basis: "20261231", answers: {} });
  const c = confirmBudget(plan, "20261220");
  it("확정한 예산을 저장 모양 그대로 읽는다", () => {
    expect(readBudgetStore({ "2027": JSON.parse(JSON.stringify(c)), bad: { year: 1 } })).toEqual({ "2027": c });
  });
  it("그해 끝난 달까지 장부와 견준다: 회사·달·팀", () => {
    const r = compareBudget(c, year(2027, 3, 2), "20270331")!;
    expect(r.uptoMonth).toBe(3);
    expect(r.company[0]).toMatchObject({ label: "매출", budget: 4500, actual: 9000, diff: 4500, ratio: 2 });
    expect(r.company[1]).toMatchObject({ budget: 1200, actual: 2400 });           // 팀 총이익 (1000−600−100 + 500−400) × 3
    expect(r.company[2]).toMatchObject({ budget: 600, actual: 600 });             // 급여
    expect(r.company[4]!.actual).toBe(2400 - 600 - 150);
    expect(r.teams.find((t) => t.code === "01")!.revenue).toMatchObject({ budget: 3000, actual: 6000 });
    expect(r.monthly).toHaveLength(3);
    expect(compareBudget(c, year(2026, 3), "20260331")).toBeNull();               // 다른 해 장부와는 견주지 않음
  });
  it("견줄 때도 프로젝트 코드 붙은 급여는 급여가 아니라 팀 총이익 쪽(예산과 같은 기준)", () => {
    const extra = [1, 2, 3].map((m) => L(`20270${m}20`, "80200", 30, 0, "01", { projectCode: "27001", empCode: "0003" }));
    const r = compareBudget(c, [...year(2027, 3, 2), ...extra], "20270331")!;
    expect(r.company[1]!.actual).toBe(2400 - 90);
    expect(r.company[2]!.actual).toBe(600);
  });
});
