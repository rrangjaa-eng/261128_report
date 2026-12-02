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
const opt = (ev: Record<string, string>, hasPrev = true) => ({ asOf: "20261130", hasPrev, eventOf: (c: string) => ev[c] ?? null, closedOf: () => false });
const parts = (g: ReturnType<typeof profitGap>, code: string) => Object.fromEntries(g.rows.find((r) => r.code === code)!.parts.map((p) => [p.key, p.amount]));

describe("프로젝트 이익 차이: 원인별 금액을 더하면 차이", () => {
  it("매출 다름 + 대표 승인 끝난 요청 + 승인 전 요청 + 나머지", () => {
    const g = profitGap(R([P("A", { quote: 15_000_000, budget: 10_000_000, rev: 14_000_000, cost: 6_000_000, pending: 1_100_000 })],
      [{ id: "pay:9", code: "A", amount: 2_200_000, date: null }]), opt({ A: "20261001" }));
    const r = g.rows[0]!;
    expect([r.iProfit, r.bProfit, r.diff]).toEqual([5_000_000, 8_000_000, 3_000_000]);
    expect(parts(g, "A")).toEqual({ revenue_diff: -1_000_000, paid_not_booked: 2_000_000, pending: 1_000_000, cost_less: 1_000_000 });
    expect(g.balanced).toBe(true);
  });
  it("요청은 원가 차이가 남는 만큼만", () => {
    const g = profitGap(R([P("A", { quote: 10, budget: 5_000_000, rev: 10, cost: 4_500_000, pending: 1_100_000 })]), opt({}));
    expect(parts(g, "A")).toEqual({ pending: 500_000 });
  });
  it("원가가 실행가보다 많음", () => {
    expect(parts(profitGap(R([P("D", { quote: 15_000_000, budget: 10_000_000, rev: 15_000_000, cost: 12_000_000 })]), opt({ D: "20261001" })), "D")).toEqual({ cost_more: -2_000_000 });
  });
  it("계산서 아직(장부 매출 0)", () => {
    expect(parts(profitGap(R([P("E", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 5_000_000 })]), opt({ E: "20261001" })), "E")).toEqual({ revenue_not_yet: -8_000_000 });
  });
  it("전표가 없으면 행사일로 행사 전/누락", () => {
    const g = profitGap(R([P("B", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 0, lines: 0 }), P("C", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 0, lines: 0 })]),
      opt({ B: "20261215", C: "20260901" }));
    expect(parts(g, "B")).toEqual({ before: -3_000_000 });
    expect(parts(g, "C")).toEqual({ missing_book: -3_000_000 });
  });
  it("실행가가 비었거나 너무 작으면 인트라넷 값", () => {
    expect(parts(profitGap(R([P("F", { quote: 70_000_000, budget: 69_000, rev: 0, cost: 60_000 })]), opt({ F: "20261125" })), "F")).toEqual({ intranet_blank: -69_991_000 });
  });
  it("전표가 없으면 실행가가 비어도 행사 전/누락이 먼저", () => {
    expect(parts(profitGap(R([P("J", { quote: 5_000_000, budget: 0, rev: 0, cost: 0, lines: 0 })]), opt({ J: "20261220" })), "J")).toEqual({ before: -5_000_000 });
  });
  it("작년 행사인데 작년 분개장이 없으면 그것이 원인", () => {
    expect(parts(profitGap(R([P("G", { quote: 6_000_000, budget: 3_000_000, rev: 0, cost: 1_000_000 })]), opt({ G: "20251201" }, false)), "G")).toEqual({ prior_missing: -4_000_000 });
  });
  it("견적이 없으면 견주지 않음, 인트라넷에 없으면 따로", () => {
    const g = profitGap(R([P("H", { quote: null, budget: 1, rev: 1, cost: 0 }), { ...P("I", { quote: null, budget: null, rev: 5, cost: 0 }), inIntranet: false }]), opt({}));
    expect(g.rows).toHaveLength(0);
    expect(g.uncompared.map((x) => x.reason)).toEqual(["인트라넷 견적금액·사전견적 없음", "인트라넷 목록에 없음"]);
    expect(g.unassigned).toEqual({ revenue: 0, cost: 500, lines: 1 });
  });
  it("원인별 합계 = 차이 합", () => {
    const g = profitGap(R([P("A", { quote: 15, budget: 10, rev: 14, cost: 6 }), P("D", { quote: 15, budget: 10, rev: 15, cost: 12 })]), opt({}));
    expect(gapSummary(g).reduce((s, c) => s + c.amount, 0)).toBe(g.rows.reduce((s, r) => s + r.diff, 0));
  });
});
