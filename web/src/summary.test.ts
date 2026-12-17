import { describe, expect, it } from "vitest";
import { gapRows, renderSummary, type SummaryIn } from "./summary";
import { restoreHash } from "./shell";
import type { ProfitGapModel } from "./report/model";

const row = (id: string, iProfit: number, bProfit: number, parts: [string, number][]) => ({ id, code: id, name: `프로젝트 ${id}`, quote: 0, budget: 0, revenue: 0, cost: 0, iProfit, bProfit, diff: bProfit - iProfit, parts: parts.map(([name, amount]) => ({ key: name, name, amount })), note: "", closed: false, approval: "승인 전" });
const gap = { excluded: { n: 0, diffN: 0, iProfit: 0, bProfit: 0 }, rows: [row("A", 100, 100, []), row("B", 100, 400, [["매출 다름", 500], ["원가 많음", -200]]), row("C", 900, 100, [["원가 많음", -800]])],
  summary: [{ key: "r", name: "매출 다름", stays: "", todo: "", n: 1, amount: 500 }, { key: "c", name: "원가 많음", stays: "", todo: "", n: 2, amount: -1000 }], uncompared: [], unassigned: { revenue: 0, cost: 0, lines: 0 } } as unknown as ProfitGapModel;
const base: SummaryIn = { gap, reports: [], tax: null, week: null, req: { n: 0, amount: 0 }, todo: 3 };

describe("회사 현황 요약", () => {
  it("차이가 있는 프로젝트만, 차이 큰 순으로, 가장 큰 까닭과 함께", () => {
    expect(gapRows(gap).map((r) => [r.code, r.diff, r.why])).toEqual([["C", -800, "원가 많음"], ["B", 300, "매출 다름"]]);
  });
  it("합계는 견준 프로젝트 전체, 까닭은 금액 큰 순", () => {
    const h = renderSummary(base);
    expect(h).toContain("3개 중 2개 다름");
    expect(h).toContain("인트라넷 이익 <b>1,100</b>");
    expect(h).toContain("차이 <b>−500</b>");
    expect(h.indexOf("원가 많음 <b>−1,000</b>")).toBeLessThan(h.indexOf("매출 다름 <b>+500</b>"));
    expect(h).toContain('href="#today/todo">3건');
  });
  it("대표 보고 상태·법인세 예상·이번 주 자금", () => {
    const h = renderSummary({ ...base, reports: [{ kind: "대표 주간 보고", period: "12/4 지급 주", status: "제출 전", tone: "warn", open: "#report/week" }, { kind: "업무 보고", period: "", status: "", tone: "info", open: "#log/report" }],
      tax: { nowPretax: 1000, yearPretax: 2000, nowPay: 100, yearPay: null, lawNeeds: 2 }, week: { from: "2026-12-03", to: "2026-12-09", in: 5, out: 3, end: 12, opening: 10, expIn: 0, expOut: 0 }, req: { n: 2, amount: 700 } });
    expect(h).toContain("<b>주간</b>");
    expect(h).not.toContain("업무 보고");
    expect(h).toContain("1,000 / 2,000");
    expect(h).toContain("<b>모름</b>");
    expect(h).toContain("12/3 ~ 12/9");
    expect(h).toContain("2건 · 700");
  });
  it("자료가 없으면 빈 숫자 대신 안내", () => {
    expect(renderSummary({ ...base, gap: null })).toContain("수집하면 나옵니다");
  });
  it("링크는 지난번 본 탭이 아니라 그 숫자가 있는 곳으로 간다(2026-12-17)", () => {
    const h = renderSummary({ ...base, tax: { nowPretax: 1, yearPretax: 2, nowPay: 1, yearPay: 1, lawNeeds: 0 } });
    expect(h).toContain('href="#own/gap-rows">전부 보기');
    expect(h).toContain('href="#closing/tax">계산 근거');
    const hrefs = [...h.matchAll(/href="#([a-z]*)"/g)].map((m) => m[1]!);
    for (const b of hrefs) expect(restoreHash(b, `#${b}/x`), `#${b}`).toBeNull();
  });
  it("다른 프로젝트가 없으면 전부 보기는 프로젝트 표로", () => {
    const one = { ...gap, rows: [gap.rows[0]!] } as ProfitGapModel;
    expect(renderSummary({ ...base, gap: one })).toContain('href="#results/proj">전부 보기');
  });
});
