import { describe, expect, it } from "vitest";
import type { JournalLine } from "../calc/journal";
import { misadds } from "../calc/how";
import { budgetPlan, compareBudget, confirmAsk, confirmBudget, NO_TEAM, readBudgetStore, teamId } from "./teambudget";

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
  // 올해 1년치 = 올해 연말 전망(확정 + 확보, 결산 모델 outlook 과 같은 값). 12달로 늘리지 않는다(사용자 카드 2026-12-18).
  const remain = { projects: [{ code: "26001", revenue: 3000, cost: 1800 }], sgaByAccount: [{ code: "802", amount: 720 }, { code: "812", amount: 180 }] };
  const teamOf = (code: string) => (code === "26001" ? "01" : null);
  it("올해 연말 전망(확정 + 그 팀 프로젝트의 확보)에 팀 성장률을 곱한다(팀 칸이 비면 회사 성장률)", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: { bg_growth: 10, bg_g_02: 20 }, remain, teamOf });
    expect(p.year).toBe(2027);
    expect(p.teams.map((t) => [t.code, t.baseRevenue, t.growth, t.revenue])).toEqual([["01", 9000, 10, 9900], ["02", 3000, 20, 3600]]);
    expect(p.total.revenue).toBe(13500);
    expect(p.months).toHaveLength(12);
    expect(p.basis.join()).not.toContain("늘렸");
  });
  it("남은 달 예상이 없으면 끝난 달까지 장부 그대로(12달로 늘리지 않음)", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: {} });
    expect(p.teams.map((t) => t.baseRevenue)).toEqual([6000, 3000]);
    expect(p.base.salary).toBe(1200);
  });
  it("진행 중인 달에 넣은 장부(to)까지 올해 실적에 넣고, 달 비중·1명당 급여는 끝난 달까지로(사용자 카드 2026-12-24)", () => {
    const ls = [...lines, L("20260710", "40100", 0, 700, "01"), L("20260710", "80200", 30, 0, "09", { empCode: "0001" })];
    const a = budgetPlan({ lines: ls, baseYear: 2026, basis: "20260630", answers: {} }), b = budgetPlan({ lines: ls, baseYear: 2026, basis: "20260630", to: "20260720", answers: {} });
    expect(a.teams.map((t) => t.baseRevenue)).toEqual([6000, 3000]);
    expect(b.teams.map((t) => t.baseRevenue)).toEqual([6700, 3000]);
    expect(b.base.salary).toBe(1230);
    expect(b.perHead).toBe(a.perHead);
    expect([a.bookedMonths, b.bookedMonths]).toEqual([6, 7]);
    expect(b.basis.join()).toContain("1~7월에 장부에 넣은 전표 전부");
  });
  it("남은 판관비는 결산이 나눈 계정 그대로 급여(801~806)와 기타로 센다(지금까지 비율로 다시 나누지 않음)", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: {}, remain: { projects: [], sgaByAccount: [{ code: "802", amount: 700 }, { code: "812", amount: 200 }] } });
    expect([p.base.salary, p.base.other]).toEqual([1200 + 700, 300 + 200]);
  });
  it("팀을 모르는 매출·원가는 팀에는 넣지 않고 회사 예산과 올해 예상에는 넣는다: 올해 예상이 회사 연말 전망과 같다(문제 분석 5-7)", () => {
    const r2 = { projects: [...remain.projects, { code: "26999", revenue: 500, cost: 100 }], sgaByAccount: remain.sgaByAccount };
    const ls = [...lines, L("20260620", "45100", 30, 0, "")];   // 부서 없는 원가
    const p = budgetPlan({ lines: ls, baseYear: 2026, basis: "20260630", answers: { bg_growth: 10 }, remain: r2, teamOf });
    expect(p.teams.map((t) => t.baseRevenue)).toEqual([9000, 3000]);
    // 매출 = 장부 9000 + 남은 3500, 영업이익 = 매출 − 원가(6000+30+1900) − 판관비(2100+900)
    expect(p.base).toMatchObject({ revenue: 12500, gp: 3970, profit: 3970 - 1920 - 480 });
    expect(p.noTeam).toMatchObject({ projects: 1, baseRevenue: 500, baseGp: 370, revenue: 550, rate: 0.3, rateFrom: "팀 전체" });   // 총이익률은 팀 전체 3600 ÷ 12000
    expect(Math.abs(p.noTeam!.gp - (550 * 0.3 - 30))).toBeLessThan(12);   // 부서 없는 장부 원가 30은 올해 금액 그대로 뺀다
    expect(Math.abs(p.total.revenue - (9900 + 3300 + 550))).toBeLessThan(12);   // 달마다 원 단위로 맞춘 끝수
    expect(p.missing.join()).toContain("팀을 모르는 프로젝트 1곳");
    const q = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: {}, remain, teamOf });
    expect(q.noTeam).toBeNull();
    expect(q.missing.join()).not.toContain("팀을 모르는");
  });
  it("팀을 모르는 원가만 있으면 올해 금액 그대로 내년 총이익에서 뺀다", () => {
    const p = budgetPlan({ lines: [...lines, L("20260620", "45100", 120, 0, "")], baseYear: 2026, basis: "20260630", answers: {}, remain, teamOf });
    expect(p.noTeam).toMatchObject({ projects: 0, baseRevenue: 0, baseGp: -120, revenue: 0, gp: -120 });
    expect(p.total.gp).toBe(p.teams.reduce((n, t) => n + t.gp, 0) - 120);
  });
  it("팀을 모르는 프로젝트의 매출이 조금 있어도 부서 없는 장부 원가와 매출 없는 프로젝트의 원가는 사라지지 않는다", () => {
    const r2 = { projects: [...remain.projects, { code: "26999", revenue: 10, cost: 5 }, { code: "26998", revenue: 0, cost: 240 }], sgaByAccount: [] };
    const p = budgetPlan({ lines: [...lines, L("20260620", "45100", 1200, 0, "")], baseYear: 2026, basis: "20260630", answers: {}, remain: r2, teamOf });
    expect(p.noTeam!.baseGp).toBe(5 - 1200 - 240);
    expect(Math.abs(p.noTeam!.gp - (10 * 0.3 - 1200 - 240))).toBeLessThan(12);
    expect(p.missing.join()).toContain("부서가 없는 장부 원가");
  });
  it("팀 총이익률을 모르면 팀을 모르는 프로젝트 자체의 비율로 세고, 그것도 모르면 0원으로 센다고 알린다", () => {
    const solo = (cost: number) => budgetPlan({ lines: [L("20260620", "81200", 50, 0, "09")], baseYear: 2026, basis: "20260630", answers: {}, remain: { projects: [{ code: "26999", revenue: 1200, cost }], sgaByAccount: [] } });
    expect(solo(900).noTeam).toMatchObject({ rate: 0.25, rateFrom: "올해 실적", gp: 300 });
    expect(solo(0).noTeam).toMatchObject({ rate: 0, rateFrom: "모름", gp: 0 });
    expect(solo(0).missing.join()).toContain("총이익률을 알 수 없는");
    expect(solo(900).missing.join()).not.toContain("총이익률을 알 수 없는");
  });
  it("총이익률: 올해 연말 전망 총이익률(매출 − 원가 − 프로젝트 코드 붙은 판관비), 팀 목표 수익률이 있으면 그 값", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: {}, targets: { [`${teamId("02")}:rate`]: 30 }, remain, teamOf });
    expect(p.teams[0]!.rate).toBeCloseTo(3000 / 9000);
    expect(p.teams[0]).toMatchObject({ rateFrom: "올해 실적", baseGp: 3000 });
    expect(p.teams[1]).toMatchObject({ rate: 0.3, rateFrom: "팀 목표 수익률", gp: 900 });
    expect(p.missing.join()).toContain("성장률을 반영하지 않은 팀 2곳");
  });
  it("원가가 아직 없는 팀은 올해 총이익률을 모름(100%로 세지 않음): 0%로 세고 「모름」·알림(전수 조사 묶음 5)", () => {
    const ls = [...lines, L("20260310", "40100", 0, 700, "03")];
    const p = budgetPlan({ lines: ls, baseYear: 2026, basis: "20260630", answers: {} });
    const t = p.teams.find((x) => x.code === "03")!;
    expect(t).toMatchObject({ rate: 0, rateFrom: "모름", gp: 0 });
    expect(p.missing.join()).toContain("올해 총이익률을 알 수 없는 팀 1곳");
    expect(budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: {} }).missing.join()).not.toContain("총이익률을 알 수 없는");
  });
  it("급여·그 밖의 판관비: 지금까지 + 남은 달 판관비(지금까지 비율로 나눔)에 인상률·물가를 곱하고, 프로젝트 코드 붙은 판관비는 두 번 세지 않는다", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: { bg_raise: 10, bg_inflation: 100 }, remain, teamOf });
    expect(p.base).toMatchObject({ salary: 1920, other: 480, gp: 3600, profit: 1200 });   // 1200 + 900×4/5, 300 + 900×1/5
    expect(p.total.salary).toBe(2112);   // 1920 × 1.1
    expect(p.total.other).toBe(960);     // 480 × 2
    expect(p.total.profit).toBe(p.total.gp - 2112 - 960);
  });
  it("계산 방법 표: 인상률·물가·늘릴 인원 줄을 더하면 예산표의 급여·기타 판관비와 같다", () => {
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20260630", answers: { bg_raise: 10, bg_inflation: 100, bg_h_01: 2, bg_hm_01: 11 }, remain, teamOf });
    const at = (k: string) => p.basis.find((r) => r[0] === k)?.[1];
    expect(misadds(p.basis)).toEqual([]);
    expect([at("+ 급여 인상 몫"), at("+ 늘릴 인원"), at("= 급여 예산"), at("= 기타 판관비 예산")]).toEqual([expect.closeTo(192), expect.closeTo(440), p.total.salary, p.total.other]);
  });
  // 코덱스 검토 M08: 프로젝트 코드가 붙은 급여는 팀 총이익(프로젝트 코드 붙은 판관비)에서 이미 뺐으므로 급여 줄에서 다시 빼지 않는다.
  it.each([2027, 2028, 2030])("%i년: 프로젝트 코드 붙은 급여는 급여 예산에 두 번 들어가지 않는다", (Y) => {
    const ls = [...year(Y, 12), ...Array.from({ length: 12 }, (_, k) => L(`${Y}${String(k + 1).padStart(2, "0")}20`, "80200", 30, 0, "01", { projectCode: "26001", empCode: "0003" }))];
    const p = budgetPlan({ lines: ls, baseYear: Y, basis: `${Y}1231`, answers: {} });
    expect(p.year).toBe(Y + 1);
    expect(p.total.salary).toBe(2400);   // 코드 없는 급여 200 × 12. 프로젝트 급여 30은 팀01 총이익에서 뺌
    expect(p.teams[0]!.actualGp).toBe(12 * (1000 - 600 - 100 - 30));
  });
  it.each([2027, 2030])("%i년: 매출 없는 부서의 프로젝트 코드 붙은 급여는 급여 예산에 남긴다", (Y) => {
    const ls = [...year(Y, 12), ...Array.from({ length: 12 }, (_, k) => L(`${Y}${String(k + 1).padStart(2, "0")}20`, "80200", 30, 0, "09", { projectCode: "26001", empCode: "0003" }))];
    const p = budgetPlan({ lines: ls, baseYear: Y, basis: `${Y}1231`, answers: {} });
    expect(p.total.salary).toBe(2400 + 360);   // 팀 총이익에 들어가지 않으므로 급여로
  });
  it.each([2027, 2030])("%i년: 매출 없는 부서의 프로젝트 코드 붙은 기타 판관비는 기타 예산에 남긴다(빠뜨리지 않는다)", (Y) => {
    const base = budgetPlan({ lines: year(Y, 12), baseYear: Y, basis: `${Y}1231`, answers: {} });
    const ls = [...year(Y, 12), ...Array.from({ length: 12 }, (_, k) => L(`${Y}${String(k + 1).padStart(2, "0")}20`, "81100", 10, 0, "09", { projectCode: "26001" }))];
    const p = budgetPlan({ lines: ls, baseYear: Y, basis: `${Y}1231`, answers: {} });
    expect(p.total.other - base.total.other).toBe(120);   // 12달 10씩
  });
  it("늘릴 인원: 입사 달부터 1명당 급여(끝난 마지막 달 직원 급여 ÷ 사원 코드 수)를 더한다", () => {
    const p = budgetPlan({ lines: year(2026, 12), baseYear: 2026, basis: "20261231", answers: { bg_h_01: 2, bg_hm_01: 11 } });
    expect(p.perHead).toBe(100);
    expect(p.months[9]!.salary).toBe(200);
    expect(p.months[10]!.salary).toBe(400);
    const noCode = budgetPlan({ lines: year(2026, 12).map((l) => ({ ...l, empCode: undefined })), baseYear: 2026, basis: "20261231", answers: { bg_h_01: 2 } });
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
  it("팀 합에 「팀을 모름」 줄을 더하면 예산도 실적도 회사 합계와 같다(부서 없는 전표·예산에 없던 새 팀)", () => {
    const remain = { projects: [{ code: "26999", revenue: 1200, cost: 900 }], sgaByAccount: [] };
    const nb = confirmBudget(budgetPlan({ lines: [...year(2026, 12), L("20261120", "45100", 360, 0, "")], baseYear: 2026, basis: "20261231", answers: {}, remain }), "20261220");
    const ls = [...year(2027, 3), L("20270220", "45100", 70, 0, ""), L("20270220", "40100", 0, 900, "07"), L("20270220", "81200", 40, 0, "07", { projectCode: "27007" })];
    const r = compareBudget(nb, ls, "20270331")!, add = (k: "revenue" | "gp", f: "budget" | "actual") => r.teams.reduce((n, t) => n + t[k][f], 0);
    expect(r.teams.at(-1)!.name).toBe(NO_TEAM);
    for (const f of ["budget", "actual"] as const) { expect(add("revenue", f)).toBe(r.company[0]![f]); expect(add("gp", f)).toBe(r.company[1]![f]); }
    expect(r.teams.at(-1)!.gp.actual).toBe(-70);
    expect(r.teams.at(-1)!.revenue.budget).toBeGreaterThan(0);
    expect(compareBudget(c, year(2027, 3), "20270331")!.teams.map((t) => t.name)).not.toContain(NO_TEAM);   // 없으면 줄도 없다
  });
  it("견줄 때도 프로젝트 코드 붙은 급여는 급여가 아니라 팀 총이익 쪽(예산과 같은 기준)", () => {
    const extra = [1, 2, 3].map((m) => L(`20270${m}20`, "80200", 30, 0, "01", { projectCode: "27001", empCode: "0003" }));
    const r = compareBudget(c, [...year(2027, 3, 2), ...extra], "20270331")!;
    expect(r.company[1]!.actual).toBe(2400 - 90);
    expect(r.company[2]!.actual).toBe(600);
  });
});

describe("예산: 안 적은 값과 끝수(문제 분석 6-7)", () => {
  const lines = year(2026, 11, 7.77);
  it("성장률을 안 적으면 올해 예상과 예산이 1원도 다르지 않다", () => {
    const remain = { projects: [{ code: "26001", revenue: 3001, cost: 1807 }], sgaByAccount: [{ code: "802", amount: 721 }, { code: "812", amount: 187 }] };
    const p = budgetPlan({ lines, baseYear: 2026, basis: "20261130", answers: {}, remain, teamOf: () => "01" });
    for (const k of ["revenue", "gp", "salary", "other", "profit"] as const) expect(p.total[k], k).toBe(Math.round(p.base[k]));
  });
  it("0으로 적은 것과 안 적은 것을 가른다", () => {
    const at = (answers: Record<string, unknown>) => budgetPlan({ lines, baseYear: 2026, basis: "20261130", answers }).unset;
    expect(at({})).toEqual(["팀 매출 성장률", "급여 인상률", "물가 상승률"]);
    expect(at({ bg_growth: 0, bg_raise: 0, bg_inflation: 0 })).toEqual([]);
    expect(at({ bg_growth: 0, bg_raise: 3 })).toEqual(["물가 상승률"]);
  });
  it("확정하기 전에 안 적은 것을 알린다", () => {
    const p = (answers: Record<string, unknown>) => budgetPlan({ lines, baseYear: 2026, basis: "20261130", answers });
    expect(confirmAsk(p({}))).toContain("팀 매출 성장률, 급여 인상률, 물가 상승률");
    expect(confirmAsk(p({ bg_growth: 0, bg_raise: 0, bg_inflation: 0 }))).toBe("");
  });
});
