import { describe, expect, it } from "vitest";
import { gapRows, renderSummary, type SummaryIn } from "./summary";
import { restoreHash } from "./shell";
import type { ProfitGapModel } from "./report/model";

const row = (id: string, iProfit: number, bProfit: number, parts: [string, number][]) => ({ id, code: id, name: `프로젝트 ${id}`, quote: 0, budget: 0, revenue: 0, cost: 0, iProfit, bProfit, diff: bProfit - iProfit, parts: parts.map(([name, amount]) => ({ key: name, name, amount })), note: "", closed: false, approval: "승인 전" });
const gap = { excluded: { n: 0, diffN: 0, iProfit: 0, bProfit: 0 }, rows: [row("A", 100, 100, []), row("B", 100, 400, [["매출 다름", 500], ["원가 많음", -200]]), row("C", 900, 100, [["원가 많음", -800]])],
  summary: [{ key: "r", name: "매출 다름", stays: "", todo: "", n: 1, amount: 500 }, { key: "c", name: "원가 많음", stays: "", todo: "", n: 2, amount: -1000 }], uncompared: [], unassigned: { revenue: 0, cost: 0, lines: 0 } } as unknown as ProfitGapModel;
const base: SummaryIn = { gap, reports: [], tax: null, week: null, req: { n: 0, amount: 0 } };

describe("회사 현황 요약", () => {
  it("차이가 있는 프로젝트만, 차이 큰 순으로, 가장 큰 까닭과 함께", () => {
    expect(gapRows(gap).map((r) => [r.code, r.diff, r.why])).toEqual([["C", -800, "원가 많음"], ["B", 300, "매출 다름"]]);
  });
  it("오른쪽 칸은 대표 보고·법인세·이번 주 자금 세 묶음만(프로젝트 차이는 왼쪽 「확인할 것」 첫 묶음, 2026-12-17)", () => {
    const h = renderSummary(base);
    expect([...h.matchAll(/<section>/g)]).toHaveLength(3);
    expect(h).not.toContain("3개 중 2개 다름");
  });
  it("대표 보고 상태·법인세 예상·이번 주 자금", () => {
    const h = renderSummary({ ...base, reports: [{ kind: "대표 주간 보고", period: "12/4 지급 주", status: "제출 전", tone: "warn", open: "#report/week" }, { kind: "업무 보고", period: "", status: "", tone: "info", open: "#log/report" }],
      tax: { nowPretax: 1000, yearPretax: 2000, nowPay: 100, yearPay: null, lawNeeds: 2 }, week: { from: "2026-12-03", to: "2026-12-09", in: 5, out: 3, end: 12, opening: 10, expIn: 0, expOut: 0 }, req: { n: 2, amount: 700 } });
    expect(h).toContain("<b>주간</b>");
    expect(h).not.toContain("업무 보고");
    // 요약 칸 금액은 억·만 꼴 하나, 한 칸에 값 하나(3-나 2026-12-17)
    expect(h).toMatch(/<td>세금 계산용 세전이익 <span class="sum-mut">결산 조정 포함 · 지금까지<\/span><\/td><td>1,000원<\/td>/);
    expect(h).toMatch(/<td>세금 계산용 세전이익 <span class="sum-mut">연말 추정<\/span><\/td><td>2,000원<\/td>/);
    expect(h).not.toMatch(/<td>[^<]* \/ [^<]*<\/td>/);
    expect(h).toContain("<b>모름</b>");
    expect(h).toContain("12/3 ~ 12/9");
    expect(h).toContain("2건 · 700원");
    const big = renderSummary({ ...base, week: { from: "2026-12-03", to: "2026-12-09", in: 3.5e8, out: 1.2e8, end: 4.4e8, opening: 2.1e8, expIn: 0, expOut: 0 }, req: { n: 1, amount: 2.5e7 } });
    expect(big).toContain("<td>3억 5,000만</td>");
    expect(big).toContain("<b>4억 4,000만</b>");
    expect(big).toContain("1건 · 2,500만");
  });
  it("자료가 없으면 빈 숫자 대신 안내", () => {
    expect(renderSummary(base)).toContain("수집하면 나옵니다");
  });
  it("링크는 지난번 본 탭이 아니라 그 숫자가 있는 곳으로 간다(2026-12-17)", () => {
    const h = renderSummary({ ...base, tax: { nowPretax: 1, yearPretax: 2, nowPay: 1, yearPay: 1, lawNeeds: 0 } });
    expect(h).toContain('href="#closing/tax">계산 근거');
    expect(h).toContain('href="#money/cash">자금 현황');
    const hrefs = [...h.matchAll(/href="#([a-z]*)"/g)].map((m) => m[1]!);
    for (const b of hrefs) expect(restoreHash(b, `#${b}/x`), `#${b}`).toBeNull();
  });
});
