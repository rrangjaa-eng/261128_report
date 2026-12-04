import { describe, expect, it } from "vitest";
import { gapTodos, invoiceTodo, renderToday } from "./today";

describe("손익·프로젝트 원인 묶음(2026-12-02)", () => {
  const t = "2026-12-02";
  const base = { id: "p1", code: "26001", name: "행사 가", quote: 1000, budget: 800, revenue: 0, cost: 0 };
  it("행사 지난 매출 0은 계산서 미발행, 행사 전은 뺀다", () => {
    const past = gapTodos([{ ...base, event: "2026-11-20", parts: [{ key: "revenue_not_yet", amount: -1000 }] }], t);
    expect(past).toHaveLength(1);
    expect(past[0].grp).toBe("계산서 미발행");
    expect(past[0].sub).toContain("행사 11/20 지남");
    expect(past[0].acts[0]).toMatchObject({ label: "프로젝트 보기", hash: "#own/proj-p1" });
    expect(gapTodos([{ ...base, event: "2026-12-20", parts: [{ key: "revenue_not_yet", amount: -1000 }] }], t)).toHaveLength(0);
  });
  it("원인별 묶음과 시간이 해결하는 원인 제외", () => {
    const xs = gapTodos([{ ...base, revenue: 1000, cost: 900, event: "2026-11-01", parts: [
      { key: "paid_not_booked", amount: -50 }, { key: "cost_more", amount: -100 }, { key: "revenue_diff", amount: 20 },
      { key: "intranet_blank", amount: 0 }, { key: "pending", amount: -30 }, { key: "before", amount: 0 }, { key: "prior_missing", amount: 0 }] }], t);
    expect(xs.map((x) => x.grp)).toEqual(["장부에 원가 없음", "장부 원가가 실행가보다 많음", "매출 차이", "실행가 미입력"]);
  });
  it("원인별 작은 탭으로 한 묶음만, 탭에 건수·금액, 안에서는 금액 큰 순", () => {
    const xs = gapTodos([
      { ...base, id: "a", code: "1", parts: [{ key: "cost_more", amount: -100 }] },
      { ...base, id: "b", code: "2", parts: [{ key: "cost_more", amount: -300 }] },
      { ...base, id: "c", code: "3", parts: [{ key: "revenue_diff", amount: 50 }] },
    ], t);
    const h = renderToday(xs, t, 0, "손익·프로젝트");
    expect(h).toContain('data-tsub="장부 원가가 실행가보다 많음" aria-pressed="true"');
    expect(h).toContain("장부 원가가 실행가보다 많음 <b>2건</b><small>400원</small>");
    expect(h).toContain('data-tsub="매출 차이" aria-pressed="false"');
    expect(h).not.toContain("[3]");
    expect(h.indexOf("[2]")).toBeLessThan(h.indexOf("[1]"));
    const h2 = renderToday(xs, t, 0, "손익·프로젝트", "매출 차이");
    expect(h2).toContain("[3]"); expect(h2).not.toContain("[1]");
  });
});

describe("계산서 미발행: 일부만 낸 것도 한 줄로(사용자 2026-12-04)", () => {
  const t = "2026-12-04";
  const row = { id: "P1", code: "P1", name: "행사", quote: 1000, budget: 500, revenue: 600, cost: 500, event: "2026-11-20" };
  it("계산서 낼 것에 있는 프로젝트는 매출 차이(견적보다 적음)·매출 0·전표 없음을 원인 묶음에서 빼고 계산서 미발행 한 줄만", () => {
    const inv = invoiceTodo({ client: "[P1] 행사", date: "2026-11-20", amount: 400 }, "inv-P1", t);
    expect(inv.grp).toBe("계산서 미발행");
    expect(inv.amt).toBe(400);
    expect(gapTodos([{ ...row, parts: [{ key: "revenue_diff", amount: -400 }] }], t, new Set(["P1"]))).toHaveLength(0);
    expect(gapTodos([{ ...row, revenue: 0, parts: [{ key: "revenue_not_yet", amount: -1000 }] }], t, new Set(["P1"]))).toHaveLength(0);
  });
  it("견적보다 많은 매출, 계산서 낼 것에 없는 프로젝트는 그대로 매출 차이", () => {
    expect(gapTodos([{ ...row, revenue: 1200, parts: [{ key: "revenue_diff", amount: 200 }] }], t, new Set(["P1"]))[0]!.grp).toBe("매출 차이");
    expect(gapTodos([{ ...row, parts: [{ key: "revenue_diff", amount: -400 }] }], t)[0]!.grp).toBe("매출 차이");
  });
});
