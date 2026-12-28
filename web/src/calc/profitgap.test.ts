import { describe, it, expect } from "vitest";
import { profitGap, gapSummary, gapScope } from "./profitgap";
import type { ProjectResult, ProjectResults } from "./projects";

const P = (code: string, o: { quote: number | null; budget: number | null; rev: number; cost: number; lines?: number; pending?: number; old?: boolean }): ProjectResult => ({
  code, name: `가상 ${code}`, inIntranet: !o.old, teamCode: null, team: "",
  revenue: o.rev, cost: o.cost, profit: o.rev - o.cost, rate: null, prior: { revenue: 0, cost: 0, evidence: [] },
  whole: { revenue: o.rev, cost: o.cost, profit: o.rev - o.cost, rate: null }, wholeToday: { revenue: o.rev, cost: o.cost }, sgaToday: 0,
  plan: { quote: o.quote, budget: o.budget, profit: null, rate: null, unbilled: o.quote === null ? null : o.quote - o.rev }, budgetUse: null,
  pending: { amount: o.pending ?? 0, ids: o.pending ? ["pay:1"] : [], items: o.pending ? [{ id: "pay:1", amount: o.pending, date: null, partner: "병" }] : [] }, ambiguous: [], prepaid: { amount: 0, evidence: [] },
  evidence: { revenue: Array(o.lines ?? 1).fill("r"), cost: [] },
  ...(o.old ? { old: { client: "", eventDate: "20250501", eventStart: "20250501" } } : {}),
});
const R = (ps: ProjectResult[], stale: ProjectResults["stalePayments"] = []): ProjectResults => ({
  projects: ps, unassigned: { revenue: 0, cost: 500, evidence: ["x"] }, totals: { revenue: 0, cost: 0 }, unassignedShare: { revenue: null, cost: null },
  unreadablePayments: [], unknownRequests: new Map(), projectConflicts: [], stalePayments: stale, bookedByLiability: [], matched: [], matchedAhead: [], prepaid: { items: [], open: [], over: [] }, check: { id: "", title: "", status: "ok", detail: "" },
});
/** 행사일: 「YYYYMMDD」(하루) 또는 「시작-끝」(기간). */
const opt = (ev: Record<string, string>, hasPrev = true) => ({ asOf: "20261130", hasPrev, closedOf: () => false,
  eventOf: (c: string) => { const v = ev[c]; if (!v) return null; const [start, end = start] = v.split("-"); return { start: start!, end: end! }; } });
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
  it("장부 전표가 하나도 없는 프로젝트는 차이 목록에서 빼고 견주지 않은 목록에(사용자 2026-12-17)", () => {
    const g = profitGap(R([P("B", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 0, lines: 0 }), P("C", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 0, lines: 0 }),
      P("K", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 0, lines: 0 })]), opt({ B: "20261130", C: "20260901" }));
    expect(g.rows).toHaveLength(0);
    expect(g.uncompared.map((x) => [x.code, x.reason])).toEqual([["B", "장부에 전표 없음"], ["C", "장부에 전표 없음"], ["K", "장부에 전표 없음"]]);
  });
  it("행사가 아직 시작되지 않은 프로젝트는 전표가 있어도 빼고, 기간 행사는 시작한 날부터 견줌(사용자 2026-12-17)", () => {
    const g = profitGap(R([P("S", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 1_000_000 }), P("T", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 1_000_000 }),
      P("U", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 1_000_000 }), P("V", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 1_000_000, lines: 0 })]),
      opt({ S: "20261201", T: "20261125-20261203", U: "20261201-20261203", V: "20270105" }));
    expect(g.rows.map((r) => r.code)).toEqual(["T"]);
    expect(g.uncompared.map((x) => [x.code, x.reason])).toEqual([["S", "행사 시작 전"], ["U", "행사 시작 전"], ["V", "행사 시작 전"]]);
  });
  it("행사일을 모르면 전표가 있을 때만 견줌", () => {
    const g = profitGap(R([P("W", { quote: 8_000_000, budget: 5_000_000, rev: 0, cost: 1_000_000 })]), opt({}));
    expect(parts(g, "W")).toEqual({ revenue_not_yet: -8_000_000, cost_less: 4_000_000 });
  });
  it("작년 행사인데 작년 분개장이 없으면 올해 전표가 없어도 작년분 미확인으로 남김", () => {
    expect(parts(profitGap(R([P("X", { quote: 6_000_000, budget: 3_000_000, rev: 0, cost: 0, lines: 0 })]), opt({ X: "20251201" }, false)), "X")).toEqual({ prior_missing: -3_000_000 });
  });
  it("실행가가 비었거나 너무 작으면 인트라넷 값", () => {
    expect(parts(profitGap(R([P("F", { quote: 70_000_000, budget: 69_000, rev: 0, cost: 60_000 })]), opt({ F: "20261125" })), "F")).toEqual({ intranet_blank: -69_991_000 });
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
  it("견적이 없어도 전표가 없거나 시작 전이면 그 까닭이 먼저다(끝난 행사에 전표가 없으면 묻게)", () => {
    const none = { quote: null, budget: null, rev: 0, cost: 0, lines: 0 };
    const g = profitGap(R([P("H", none), P("S", none)]), opt({ H: "20261001", S: "20991231" }));
    expect(g.uncompared.map((x) => [x.code, x.reason, x.quote])).toEqual([["H", "장부에 전표 없음", null], ["S", "행사 시작 전", null]]);
  });
  it("원인별 합계 = 차이 합", () => {
    const g = profitGap(R([P("A", { quote: 15, budget: 10, rev: 14, cost: 6 }), P("D", { quote: 15, budget: 10, rev: 15, cost: 12 })]), opt({}));
    expect(gapSummary(g.rows).reduce((s, c) => s + c.amount, 0)).toBe(g.rows.reduce((s, r) => s + r.diff, 0));
  });
});

describe("원인별 대상 프로젝트(사용자 2026-12-04)", () => {
  const row = (code: string, parts: [string, number][]) => ({ code, diff: parts.reduce((s, p) => s + p[1], 0), parts: parts.map(([key, amount]) => ({ key: key as never, amount })) });
  const st: Record<string, { lead: boolean; mgmt: boolean }> = { A: { lead: false, mgmt: false }, B: { lead: true, mgmt: false }, C: { lead: true, mgmt: true }, D: { lead: true, mgmt: true } };
  const { kept, excluded } = gapScope([
    row("A", [["revenue_diff", 100], ["cost_more", -30], ["paid_not_booked", 20]]),
    row("B", [["revenue_diff", 50], ["cost_more", -10]]),
    row("C", [["revenue_diff", 40], ["cost_more", -5]]),
    row("D", [["revenue_diff", 40]]),
  ], (c) => st[c]!);
  const by = new Map(kept.map((r) => [r.code, r]));
  it("팀장 승인 전: 원가 두 원인은 빼서 「팀장 승인 전」 한 줄로, 나머지 원인은 그대로", () => {
    expect(by.get("A")!.parts).toEqual([{ key: "revenue_diff", amount: 100 }, { key: "out_lead", amount: -10 }]);
  });
  it("팀장 승인·관리팀 전: 모든 원인 그대로", () => { expect(by.get("B")!.parts.map((p) => p.key)).toEqual(["revenue_diff", "cost_more"]); });
  it("관리팀 승인 끝: 원가 두 원인만 남기고 나머지는 「관리팀 승인 끝」 한 줄로, 원가 두 원인이 없으면 뺌", () => {
    expect(by.get("C")!.parts).toEqual([{ key: "cost_more", amount: -5 }, { key: "out_mgmt", amount: 40 }]);
    expect(excluded.map((r) => r.code)).toEqual(["D"]);
  });
  it("줄마다 원인별 합 = 차이", () => { for (const r of kept) expect(r.parts.reduce((s, p) => s + p.amount, 0)).toBe(r.diff); });
});

// 땜빵 조사 묶음 5: 남은 차이를 원가 차이에 몰아 늘 「맞음」이던 것 — 원가 차이는 계산한 그대로, 맞지 않는 몫은 「원인 모름」.
describe("남은 차이를 원가에 몰지 않는다", () => {
  it("예산 어림이 소수여도 원 단위로 먼저 맞춰 원가 차이 = 실행가 − 장부 원가 − 요청 몫, 원인 모름 없음", () => {
    const g = profitGap(R([P("F", { quote: 15_000_000, budget: 9_999_999.6, rev: 15_000_000, cost: 6_000_000, pending: 1_100_000 })]), opt({ F: "20261001" }));
    const r = g.rows[0]!;
    expect(r.budget).toBe(10_000_000);
    expect(parts(g, "F")).toEqual({ pending: 1_000_000, cost_less: 3_000_000 });
    expect(r.parts.reduce((s, p) => s + p.amount, 0)).toBe(r.diff);
    expect(g.balanced).toBe(true);
  });
  it("「원인 모름」은 원인 표에 있다(합이 어긋나면 이 줄로 보인다)", async () => {
    const { GAP_CAUSES } = await import("./profitgap");
    expect(GAP_CAUSES.find((c) => c.key === "unknown")!.name).toBe("원인 모름");
  });
});

it("「원인 모름」은 관리팀 승인 끝난 프로젝트에서도 접지 않고 보인다", () => {
  const rows = [{ code: "A", parts: [{ key: "cost_less" as const, amount: 5 }, { key: "unknown" as const, amount: 1 }] }];
  const { kept } = gapScope(rows, () => ({ lead: true, mgmt: true }));
  expect(kept[0]!.parts.map((p) => p.key)).toEqual(["unknown", "out_mgmt"]);
});

describe("프로젝트 이익 차이: 미리 넣은 원가 줄에 들어간 요청(ahead)은 「승인 전 요청」으로 세지 않음(사용자 카드 2026-12-17)", () => {
  it("ahead 요청은 원인에서 빼고 나머지로", () => {
    const p = P("A", { quote: 2_000, budget: 1_000, rev: 2_000, cost: 900, pending: 330 });
    p.pending.items = [{ id: "pay:1", amount: 330, date: null, partner: "병", ahead: true }];
    const g = profitGap(R([p]), opt({ A: "20261001" }));
    expect(parts(g, "A")).toEqual({ cost_less: 100 });
    expect(g.rows[0]!.pending).toEqual({ ids: [], amount: 0 });
  });
});
