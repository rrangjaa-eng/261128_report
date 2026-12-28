// 인트라넷 계산서 ↔ 장부 매출(사용자 카드 2026-12-28): 모은 자료에서 화면 모델까지. 보고 숫자와 「이익이 다른 곳」은 그대로다.
import { describe, expect, it } from "vitest";
import { buildOwn } from "./fromCalc";
import { caps, j } from "./judge.test.data";
import { evidenceOffScreen } from "./selfaudit";

/** [P1] 장부 매출 500원. [P2] 는 행사 시작 전이고 매출 전표가 [P1] 이 아닌 제 코드로 90원만 있다. */
const make = (bill: string, more: Record<string, string>[] = []) => {
  const c = caps();
  c.wehago_journal!.parts.a!.rows.push(j("20261120", "8", "1", "10800", "외상매출금", 90, 0, "1", "A", "[W1][P2] 다음 행사"), j("20261120", "8", "2", "40100", "용역매출", 0, 90, "1", "A", "[W1][P2] 다음 행사"));
  Object.assign(c.intranet_projects!.parts.p!.rows[0] as Record<string, unknown>, { 계산서: bill });
  c.intranet_projects!.parts.p!.rows.push(...more);
  return buildOwn(c, "20261201", { minCash: null })!.model;
};
const P2 = (bill: string) => ({ 행사명: "[P2] 다음 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2027-02-01", 견적금액: "300", 실행가: "100", pro_num: "78", 계산서: bill });

describe("계산서가 다른 곳", () => {
  it("행사 시작 전 프로젝트도 나오고, 근거 전표 합이 장부 금액과 같다", () => {
    const m = make("500", [P2("300")]), g = m.invoiceGap!;
    expect(g.rows.map((r) => [r.code, r.event, r.invoiced, r.revenue, r.advance, r.diff])).toEqual([["P2", "2027-02-01", 300, 90, 0, -210]]);
    expect(m.evidence["bill-P2"]!.reduce((a, l) => a + l.amount, 0)).toBe(90);
    expect(evidenceOffScreen(m)).toEqual([]);
  });
  it("인트라넷 계산서 금액은 보고 숫자와 「이익이 다른 곳」을 바꾸지 않는다", () => {
    const strip = (m: ReturnType<typeof make>) => { const { invoiceGap: _g, evidence, ...rest } = m; return JSON.stringify([rest, Object.entries(evidence).filter(([k]) => !k.startsWith("bill-"))]); };
    const a = make("500", [P2("90")]), b = make("1", [P2("999")]);
    expect(b.invoiceGap!.rows).toHaveLength(2);
    expect(strip(b)).toBe(strip(a));
    expect(b.profitGap!.rows.map((r) => r.code)).not.toContain("P2");
  });
});
