import { describe, it, expect } from "vitest";
import { profitGap, gapSummary, projectCardVat, unfoundCause } from "./profitgap";
import type { JournalLine } from "./journal";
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
  it("매출 다름 + 승인 전 요청 + 나머지. 못 찾은 승인 끝난 요청은 금액에 이름 붙이지 않고 번호·요청서 금액 그대로", () => {
    const g = profitGap(R([P("A", { quote: 15_000_000, budget: 10_000_000, rev: 14_000_000, cost: 6_000_000, pending: 1_100_000 })],
      [{ id: "pay:9", code: "A", amount: 2_200_000, date: null }]), opt({ A: "20261001" }));
    const r = g.rows[0]!;
    expect([r.iProfit, r.bProfit, r.diff]).toEqual([5_000_000, 8_000_000, 3_000_000]);
    expect(parts(g, "A")).toEqual({ revenue_diff: -1_000_000, pending: 1_000_000, cost_less: 3_000_000 });
    expect(r.paidNotBooked.items).toEqual([{ id: "pay:9", amount: 2_200_000 }]);
    expect(g.balanced).toBe(true);
  });
  it("실행가가 장부 원가보다 많은 만큼은 카드 부가세(있는 만큼)로 먼저 설명", () => {
    const g = profitGap(R([P("A", { quote: 10, budget: 5_000_000, rev: 10, cost: 4_500_000 }), P("B", { quote: 10, budget: 5_000_000, rev: 10, cost: 4_500_000 }), P("C", { quote: 10, budget: 4_000_000, rev: 10, cost: 4_500_000 })]),
      { ...opt({}), cardVat: new Map([["A", 80_000], ["B", 900_000], ["C", 80_000]]) });
    expect(parts(g, "A")).toEqual({ card_vat: 80_000, cost_less: 420_000 });
    expect(parts(g, "B")).toEqual({ card_vat: 500_000 });
    expect(parts(g, "C")).toEqual({ cost_more: -500_000 });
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

const L = (o: Partial<JournalLine>): JournalLine => ({ date: "20260403", voucher: "1", seq: null, account: "64308", accountName: "행사진행비", debit: 0, credit: 0, tradeCode: "", tradeName: "", remark: "",
  project: "", projectCode: "A", wehagoProject: null, dept: "", deptCode: null, deptName: "", ...o });
describe("못 찾은 승인 끝난 요청의 추정 원인(설명만)", () => {
  it("금액이 조금 다른 원가 줄이 하나뿐이면 다른 금액으로 적힌 것, 외화 글자가 있으면 환율 차이", () => {
    const c = unfoundCause(18_581_090, [L({ debit: 18_730_410, remark: "스폰서비용_usd12,360.5" }), L({ debit: 99_000 })], "");
    expect(c.text).toContain("장부에 다른 금액으로 적힌 것으로 보임: 4/3 행사진행비 18,730,410원, 요청서보다 149,320원 많음");
    expect(c.text).toContain("환율 차이");
    expect(c.line?.debit).toBe(18_730_410);
  });
  it("부가세 뺀 값과 가까우면 그 기준으로 차이를 말함", () => {
    expect(unfoundCause(110_000, [L({ debit: 101_000 })], "").text).toContain("요청서(부가세 뺀 값)보다 1,000원 많음");
  });
  it("비슷한 줄이 없고 상세에 증빙을 기다린다는 글이 있으면 그 글", () => {
    expect(unfoundCause(88_000, [L({ debit: 99_000 })], "세금계산서 확인중").text).toContain("증빙을 기다리는 중으로 보임: 요청 상세에 「세금계산서 확인중」");
  });
  it("비슷한 줄이 여럿이면 정하지 않음", () => {
    const c = unfoundCause(100_000, [L({ debit: 101_000 }), L({ debit: 99_500 })], "");
    expect(c.line).toBeUndefined();
    expect(c.text).toContain("2개(하나로 못 정함)");
  });
});

describe("카드 전표 부가세(프로젝트별)", () => {
  it("카드 거래처 줄이 있는 전표의 부가세대급금만, 원가 비율로 나눔", () => {
    const ls = [
      L({ voucher: "1", debit: 60_000, projectCode: "A" }), L({ voucher: "1", debit: 40_000, projectCode: "B" }), L({ voucher: "1", account: "13500", accountName: "부가세대급금", debit: 10_000, projectCode: null }),
      L({ voucher: "1", account: "25300", accountName: "미지급금", credit: 110_000, tradeName: "신한_1234", projectCode: null }),
      L({ voucher: "2", debit: 100_000, projectCode: "A" }), L({ voucher: "2", account: "13500", accountName: "부가세대급금", debit: 10_000, projectCode: null }),
      L({ voucher: "2", account: "25100", accountName: "외상매입금", credit: 110_000, tradeName: "가상 거래처", projectCode: null }),
    ];
    const m = projectCardVat(ls, "20261231");
    expect(Math.round(m.get("A")!)).toBe(6_000);
    expect(Math.round(m.get("B")!)).toBe(4_000);
  });
});
