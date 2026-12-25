import { describe, expect, it } from "vitest";
import { ledgerCost, ledgerRevenue, projectBudget, projectRates, projectSizeBands, teamCostRates, topBottom, topBottomProfit } from "./derive";
import type { Project } from "./model";

const p = (id: string, rev: number, cost: number, done = true, prior: { revenue: number; cost: number } | null = null): Project =>
  ({ id, name: id, teamId: "t", client: "", planRevenue: 0, planCost: 0, actualRevenue: rev, actualCost: cost, requested: 0, done, prior });

describe("장부 매출·원가(올해 + 작년 몫) 한 곳", () => {
  it("작년 몫을 더함", () => {
    const x = p("a", 100, 60, true, { revenue: 50, cost: 10 });
    expect([ledgerRevenue(x), ledgerCost(x)]).toEqual([150, 70]);
  });
});

describe("프로젝트 규모별 수익률: 끝난 프로젝트를 장부 매출 크기로 건수가 같게 넷으로 나눔(기준 금액 없음)", () => {
  const ps = [p("a", 100, 90), p("b", 200, 150), p("c", 300, 200), p("d", 400, 200), p("e", 500, 250), p("f", 600, 300), p("g", 700, 300), p("h", 800, 900),
    p("x", 900, 100, false), p("z", 0, 50)];
  it("끝나지 않은·장부 매출 0 이하는 빼고, 작은 묶음부터: 범위·건수·매출·이익·수익률·적자 건수", () => {
    const b = projectSizeBands(ps);
    expect(b.bands.map((x) => [x.min, x.max, x.n, x.revenue, x.profit, x.loss])).toEqual([
      [100, 200, 2, 300, 60, 0], [300, 400, 2, 700, 300, 0], [500, 600, 2, 1100, 550, 0], [700, 800, 2, 1500, 300, 1]]);
    expect(b.bands[0]!.rate).toBeCloseTo(0.2);
    expect(b.total).toMatchObject({ n: 8, revenue: 3600, profit: 1210 });
    expect(b.smallWorse).toBe(true);   // 작은 묶음 20% < 전체 33.6%
  });
  it("장부 원가가 아직 없는 끝난 프로젝트는 수익률 순위처럼 빼고 따로 셈(noCost)", () => {
    const b = projectSizeBands([p("a", 100, 50), p("b", 300, 0)]);
    expect([b.bands.map((x) => x.n), b.noCost]).toEqual([[1], 1]);
  });
  it("넷보다 적으면 건수만큼 묶음, 없으면 빈 목록", () => {
    expect(projectSizeBands([p("a", 100, 50), p("b", 300, 100)]).bands.map((x) => x.n)).toEqual([1, 1]);
    expect(projectSizeBands([]).bands).toEqual([]);
    expect(projectSizeBands([]).smallWorse).toBe(false);
  });
  it("9건은 3·2·2·2 가 아니라 앞에서부터 고르게(2·2·2·3)", () => {
    const nine = Array.from({ length: 9 }, (_, k) => p(String(k), (k + 1) * 100, 50));
    expect(projectSizeBands(nine).bands.map((x) => x.n)).toEqual([2, 2, 2, 3]);
  });
});

describe("팀별 견적 대비 실행가율·장부 원가율(운영 효율 다): 끝난 프로젝트로 두 비율을 각각 셈(프로젝트끼리 잇지 않음)", () => {
  const q = (id: string, team: string, quote: number, exec: number, rev: number, cost: number, done = true): Project =>
    ({ ...p(id, rev, cost, done), teamId: team, planRevenue: quote, planCost: exec });
  const ps = [q("a", "t1", 1000, 700, 1000, 600), q("b", "t1", 1000, 900, 0, 0), q("c", "t1", 0, 500, 500, 0), q("d", "t2", 2000, 1000, 2000, 1500), q("e", "t2", 9000, 9000, 9000, 9000, false)];
  it("실행가율 = 실행가 합 ÷ 사전견적 합(둘 다 있는 것), 원가율 = 장부 원가 합 ÷ 장부 매출 합(원가 없는 것 뺌), 팀 순서는 처음 나온 순, 전체 줄", () => {
    const r = teamCostRates(ps);
    expect(r.teams.map((t) => [t.teamId, t.plan.n, t.plan.quote, t.plan.exec, t.plan.rate, t.ledger.n, t.ledger.revenue, t.ledger.cost, t.ledger.rate])).toEqual([
      ["t1", 2, 2000, 1600, 0.8, 1, 1000, 600, 0.6], ["t2", 1, 2000, 1000, 0.5, 1, 2000, 1500, 0.75]]);
    expect([r.total.plan.rate, r.total.ledger.rate]).toEqual([2600 / 4000, 2100 / 3000]);
    expect(r.noCost).toBe(1);
  });
  it("끝난 프로젝트가 없으면 빈 목록, 비율은 null", () => {
    const r = teamCostRates([]);
    expect([r.teams, r.total.plan.rate, r.total.ledger.rate]).toEqual([[], null, null]);
  });
});

describe("남은 예산 한 길(전수 조사 묶음 4): 계산(calc/budget.ts budgetOutlook)이 센 쓴 돈을 그대로 씀", () => {
  const q = (extra: Partial<Project>): Project => ({ ...p("a", 100, 60, false, { revenue: 0, cost: 10 }), planCost: 200, ...extra });
  it("남은 예산의 쓴 돈 = budgetSpent(오늘까지 장부 원가 + 미대체 선급금), 「원가(장부)」 칸 spent 는 장부 원가 그대로", () => {
    const b = projectBudget(q({ budgetSpent: 90, requested: 30 }));   // 장부 70 + 선급금 20
    expect(b).toMatchObject({ spent: 70, committed: 120, remain: 80 });
  });
  it("금액을 못 읽은 지급 요청이 있으면 남은 예산은 모름(null), 0으로 채우지 않음", () => {
    expect(projectBudget(q({ budgetSpent: 90, requestUnknown: 1 })).remain).toBeNull();
    expect(projectBudget(q({ budgetSpent: 90, requestUnknown: 1, done: true })).remain).toBe(0);   // 끝난 프로젝트는 그대로 0
  });
});

describe("쓴 금액·원가 없는 프로젝트는 한 규칙", () => {
  it("projectBudget.spent = ledgerCost, 이익 순위의 noCost = isNoCost", () => {
    const x = p("a", 100, 60, true, { revenue: 50, cost: 10 });
    expect(projectBudget(x).spent).toBe(ledgerCost(x));
    expect(topBottomProfit([p("a", 100, 0), p("b", 100, 50)]).noCost.map((y) => y.id)).toEqual(["a"]);
  });
  it("장부 원가가 마이너스(환불·취소)인 프로젝트도 순위·규모별 수익률·팀 원가율에서 빼고 수익률은 비움(사용자 카드 2026-12-23)", () => {
    const ps = [p("m", 100, -20), p("b", 100, 50), p("c", 200, 100), p("prior", 100, 10, true, { revenue: 0, cost: -10 })];
    for (const f of [topBottom, topBottomProfit]) {
      const r = f(ps);
      expect(r.noCost.map((y) => y.id)).toEqual(["m", "prior"]);
      expect([...r.top, ...r.bottom].map((y) => y.id).sort()).toEqual(["b", "c"]);
    }
    expect(projectSizeBands(ps)).toMatchObject({ noCost: 2, total: { n: 2, revenue: 300, profit: 150 } });
    expect(teamCostRates(ps)).toMatchObject({ noCost: 2, total: { ledger: { n: 2, revenue: 300, cost: 150 } } });
    expect(projectRates(ps[0]!)).toMatchObject({ actual: null, ledger: null });
  });
});

describe("「30일 넘게 연체」 한 판정(사용자 카드 2026-12-17: 31일째부터)", () => {
  it("30일째는 빼고 31일째부터", async () => {
    const { isLongLate, LATE_DAYS } = await import("./derive");
    expect(LATE_DAYS).toBe(30);
    expect([29, 30, 31, 60].map((d) => isLongLate({ daysLate: d }))).toEqual([false, false, true, true]);
  });
});

describe("여유·부족은 spareCash 한 곳(흩어진 곳 고치기 2묶음)", () => {
  it("보고 화면 코드가 최소 보유현금을 직접 빼거나 잔액과 견주지 않는다", async () => {
    const { readdirSync, readFileSync } = (await import("node:" + "fs")) as { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
    const dir = new URL("./", import.meta.url);
    const bad = readdirSync(dir).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && f !== "derive.ts")
      .filter((f) => /(?:-|<|<=|>|>=)\s*\(?(?:m\.)?minCash\b|minCash\s*\?\?\s*0/.test(readFileSync(new URL(f, dir), "utf8")));
    expect(bad).toEqual([]);
  });
});
