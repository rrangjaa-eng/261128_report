import { describe, expect, it } from "vitest";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";
import { staffCost } from "./staffcost";

const W = (ym: string, who: string, amt: number, acct = "80200"): JournalLine => ({ ...line(`${ym}25`, ym + who, acct, amt, 0), empCode: who, empName: "" });
const cur = [W("202601", "1", 100), W("202601", "2", 200), W("202602", "1", 100), W("202602", "2", 200), W("202602", "3", 300)];

describe("staffCost (인원·급여 합계와 인상·채용 영향, 사람별 없음)", () => {
  it("아는 달의 월평균 인원·급여 합계·1인당 월 급여", () => {
    const s = staffCost(cur, "2026", "20260228")!;
    expect(s.now).toMatchObject({ heads: 2.5, total: 900, perHead: 180, months: 2, unknown: 0 });
  });
  it("연간 영향 = 달 평균 급여 × 12 × 인상률, 1명 채용 = 1인당 × 12", () => {
    const s = staffCost(cur, "2026", "20260228")!;
    expect(s.raise.map((r) => [r.rate, r.amount])).toEqual([[0.03, 162], [0.05, 270], [0.07, 378]]);
    expect(s.hire).toBe(2160);
  });
  it("작년과 견준다. 작년 줄이 없으면 비운다", () => {
    expect(staffCost([W("202501", "1", 100), ...cur], "2026", "20260228")!.before).toMatchObject({ heads: 1, total: 100 });
    expect(staffCost(cur, "2026", "20260228")!.before).toBeNull();
  });
  it("재작년 줄도 있으면 재작년도 같은 셈으로 준다", () => {
    const s = staffCost([W("202401", "1", 40), W("202501", "1", 100), ...cur], "2026", "20260228")!;
    expect(s.before2).toMatchObject({ heads: 1, total: 40 });
    expect(staffCost(cur, "2026", "20260228")!.before2).toBeNull();
  });
  it("달별 인원·급여 합계 줄을 함께 준다(사람별 없음), 줄 합 = 급여 합계", () => {
    const n = staffCost(cur, "2026", "20260331")!.now;
    expect(n.rows).toEqual([{ month: "2026-01", heads: 2, wage: 300 }, { month: "2026-02", heads: 3, wage: 600 }, { month: "2026-03", heads: null, wage: null }]);
    expect(n.rows.reduce((s, r) => s + (r.wage ?? 0), 0)).toBe(n.total);
  });
  it("급여가 없거나 사원을 모르는 달은 0명으로 세지 않고 모르는 달로 남긴다", () => {
    expect(staffCost([...cur, W("202603", "", 500)], "2026", "20260430")!.now).toMatchObject({ months: 2, unknown: 2, total: 900 });
    expect(staffCost([], "2026", "20260430")).toBeNull();
  });
});
