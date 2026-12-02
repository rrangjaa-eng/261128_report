import { describe, it, expect } from "vitest";
import { profitGap, gapSummary } from "./profitgap";
import type { ProjectResult, ProjectResults } from "./projects";

const P = (code: string, o: { quote: number | null; budget: number | null; rev: number; cost: number; lines?: number; pending?: number; old?: boolean }): ProjectResult => ({
  code, name: `가상 ${code}`, inIntranet: !o.old, teamCode: null, team: "",
  revenue: o.rev, cost: o.cost, profit: o.rev - o.cost, rate: null, prior: { revenue: 0, cost: 0, evidence: [] },
  whole: { revenue: o.rev, cost: o.cost, profit: o.rev - o.cost, rate: null },
  plan: { quote: o.quote, budget: o.budget, profit: null, rate: null }, budgetUse: null,
  pending: { amount: o.pending ?? 0, ids: o.pending ? ["pay:1"] : [], items: [] }, ambiguous: [],
  evidence: { revenue: Array(o.lines ?? 1).fill("r"), cost: [] },
  ...(o.old ? { old: { client: "", eventDate: "20250501" } } : {}),
});
const R = (ps: ProjectResult[], stale: ProjectResults["stalePayments"] = []): ProjectResults => ({
  projects: ps, unassigned: { revenue: 0, cost: 500, evidence: ["x"] }, totals: { revenue: 0, cost: 0 }, unassignedShare: { revenue: null, cost: null },
  unreadablePayments: [], projectConflicts: [], stalePayments: stale, bookedByLiability: [], matched: [], check: { id: "", title: "", status: "ok", detail: "" },
});
const opt = () => ({ closedOf: () => false });
const parts = (g: ReturnType<typeof profitGap>, code: string) => Object.fromEntries(g.rows.find((r) => r.code === code)!.parts.map((p) => [p.key, p.amount]));

describe("프로젝트 수익 비교: 매출 쪽·원가 쪽 차이를 더하면 이익 차이", () => {
  it("매출이 견적보다 적고 원가가 실행가보다 적음 · 지급요청은 차이를 나누는 데 쓰지 않는다", () => {
    const g = profitGap(R([P("A", { quote: 15_000_000, budget: 10_000_000, rev: 14_000_000, cost: 6_000_000, pending: 1_100_000 })],
      [{ id: "pay:9", code: "A", amount: 2_200_000, date: null }]), opt());
    const r = g.rows[0]!;
    expect([r.iProfit, r.bProfit, r.diff]).toEqual([5_000_000, 8_000_000, 3_000_000]);
    expect(parts(g, "A")).toEqual({ revenue_less: -1_000_000, cost_less: 4_000_000 });
    expect(g.balanced).toBe(true);
  });
  it("원가가 실행가보다 많음", () => {
    expect(parts(profitGap(R([P("D", { quote: 15_000_000, budget: 10_000_000, rev: 15_000_000, cost: 12_000_000 })]), opt()), "D")).toEqual({ cost_more: -2_000_000 });
  });
  it("매출이 견적보다 많음", () => {
    expect(parts(profitGap(R([P("E", { quote: 8_000_000, budget: 5_000_000, rev: 9_000_000, cost: 5_000_000 })]), opt()), "E")).toEqual({ revenue_more: 1_000_000 });
  });
  it("전표가 아직 없어도 판정하지 않고 두 줄로만", () => {
    expect(parts(profitGap(R([P("B", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 0, lines: 0 })]), opt()), "B")).toEqual({ revenue_less: -8_000_000, cost_less: 5_000_000 });
  });
  it("같으면 차이 줄이 없다", () => {
    expect(parts(profitGap(R([P("K", { quote: 10, budget: 4, rev: 10, cost: 4 })]), opt()), "K")).toEqual({});
  });
  it("견적이 없으면 견주지 않음, 인트라넷에 없으면 따로", () => {
    const g = profitGap(R([P("H", { quote: null, budget: 1, rev: 1, cost: 0 }), { ...P("I", { quote: null, budget: null, rev: 5, cost: 0 }), inIntranet: false }]), opt());
    expect(g.rows).toHaveLength(0);
    expect(g.uncompared.map((x) => x.reason)).toEqual(["인트라넷 견적금액·사전견적 없음", "인트라넷 목록에 없음"]);
    expect(g.unassigned).toEqual({ revenue: 0, cost: 500, lines: 1 });
  });
  it("원인별 합계 = 차이 합", () => {
    const g = profitGap(R([P("A", { quote: 15, budget: 10, rev: 14, cost: 6 }), P("D", { quote: 15, budget: 10, rev: 15, cost: 12 })]), opt());
    expect(gapSummary(g).reduce((s, c) => s + c.amount, 0)).toBe(g.rows.reduce((s, r) => s + r.diff, 0));
  });
});
