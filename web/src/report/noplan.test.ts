// 2026-11-30 두 번째 점검: 실행가(예산)가 없는 프로젝트를 '예산 넘음'·'가장 낮은 수익률'로 잡던 오류.
import { describe, it, expect } from "vitest";
import type { Project } from "./model";
import { hasBudget, projectBudget, projectRates, topBottom } from "./derive";

const P = (id: string, x: Partial<Project>): Project => ({ id, name: id, teamId: "t", client: "", planRevenue: 0, planCost: 0, actualRevenue: 0, actualCost: 0, requested: 0, done: false, ...x });

describe("예산 없는 프로젝트", () => {
  const none = P("n", { actualRevenue: 50, actualCost: 40 });
  it("남은 예산 0", () => {
    expect(hasBudget(none)).toBe(false);
    expect(projectBudget(none).remain).toBe(0);
  });
  it("예산보다 더 써도 남은 예산은 0(넘음으로 잡지 않음)", () => {
    expect(projectBudget(P("b", { planRevenue: 100, planCost: 80, actualCost: 90 }))).toMatchObject({ remain: 0, committed: 90 });
  });
  it("장부 매출이 없으면 수익률 null, 높은·낮은 순위에서 빠진다", () => {
    const noRev = P("x", { planRevenue: 100, planCost: 70, actualCost: 40 });
    expect(projectRates(noRev).ledger).toBeNull();
    const ps = [noRev, P("a", { actualRevenue: 100, actualCost: 70 }), P("b", { actualRevenue: 100, actualCost: 95 })];
    const { top, bottom } = topBottom(ps);
    expect([...top, ...bottom].map((p) => p.id).sort()).toEqual(["a", "b"]);
    expect(bottom.map((p) => p.id)).toEqual(["b"]);
  });
});

describe("금요일 출금에 체크한 지급 요청은 예상에서 뺀다", () => {
  it("req_<id> 예상 출금이 체크한 요청과 같으면 한 번만", async () => {
    const { projectFourWeeks } = await import("./derive");
    const fw = { opening: 1000, payDate: "2026-12-04", weeks: [{ from: "2026-12-01", to: "2026-12-07" }], flows: [],
      expected: [{ id: "req_pay_9", date: "2026-12-04", kind: "나감" as const, label: "요청", amount: 100, cat: "지급 요청(장부에 없음)" }] };
    // 지급 요청은 확실한 예상이라 확정 잔액에 들어간다(사용자 2026-12-04). 체크해도 한 번만.
    const on = projectFourWeeks(fw, [{ id: "pay_9", client: "Z", amount: 100, request: null, checked: true }]);
    expect([on.weeks[0]!.end, on.weeks[0]!.endExp]).toEqual([900, 900]);
    const off = projectFourWeeks(fw, [{ id: "pay_9", client: "Z", amount: 100, request: null, checked: false }]);
    expect([off.weeks[0]!.end, off.weeks[0]!.endExp]).toEqual([900, 900]);
  });
});

describe("프로젝트 수익률은 원장 기준", () => {
  it("끝났든 진행 중이든 장부 매출(작년 포함)·장부 원가로, 견적·예산·요청은 쓰지 않는다", () => {
    const base = { id: "p", name: "p", teamId: "t", client: "", planRevenue: 1000, planCost: 800, actualRevenue: 900, actualCost: 600, requested: 50, prior: { revenue: 100, cost: 100 } };
    expect(projectRates({ ...base, done: true }).ledger).toBeCloseTo(30);    // (1000 − 700) ÷ 1000
    expect(projectRates({ ...base, done: false }).ledger).toBeCloseTo(30);   // 진행 중도 같다(예산 800·요청 50은 안 씀)
    expect(projectRates({ ...base, done: false, actualRevenue: 500 }).ledger).toBeCloseTo(((600 - 700) / 600) * 100);
    expect(projectRates({ ...base, done: false, actualRevenue: 0, prior: null }).ledger).toBeNull();   // 장부 매출 전
  });
});

describe("첫 화면 이번 주 자금 = 자금 현황(체크해 넣은 계획 없는 지급 요청까지)", () => {
  it("summaryWeek 은 projection(m, st) 의 첫 주를 쓰고, 넣은 요청은 「승인 전 요청」 건수에서 뺀다", async () => {
    const { summaryWeek } = await import("./docs");
    const fw = { opening: 1000, payDate: "2026-12-04", weeks: [{ from: "2026-12-01", to: "2026-12-07" }], flows: [],
      expected: [{ id: "req_q1", date: "2026-12-04", kind: "나감" as const, label: "요청", amount: 50, cat: "지급 요청(장부에 없음)" }] };
    const m = { fourWeeks: fw, payouts: [], unplannedRequests: [{ id: "q2", client: "Y", amount: 200 }] } as never;
    const none = summaryWeek(m, { added: new Set() });
    expect(none.week!.out).toBe(50);
    expect(none.req).toEqual({ n: 1, amount: 50 });
    const on = summaryWeek(m, { added: new Set(["q2"]) });
    expect(on.week!.out).toBe(250);
    expect(on.week!.end).toBe(750);
  });
});
