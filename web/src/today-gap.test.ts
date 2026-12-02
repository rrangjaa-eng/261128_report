import { describe, expect, it } from "vitest";
import { gapTodos, renderToday } from "./today";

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
      { key: "cost_less", amount: 50 }, { key: "card_vat", amount: 10 }, { key: "cost_more", amount: -100 }, { key: "revenue_diff", amount: 20 },
      { key: "intranet_blank", amount: 0 }, { key: "pending", amount: -30 }, { key: "before", amount: 0 }, { key: "prior_missing", amount: 0 }] }], t);
    expect(xs.map((x) => x.grp)).toEqual(["원가 초과", "매출 차이", "실행가 미입력"]);
    expect(xs[0].sub).toContain("장부 원가가 실행가보다 100원 많음");
    expect(xs[1].sub).toContain("장부 매출이 견적보다 20원 많음");
  });
  it("못 찾은 승인 끝난 요청은 번호·요청서 금액 그대로, 실행가 차이 금액은 알리지 않음", () => {
    const xs = gapTodos([{ ...base, revenue: 1000, cost: 700, parts: [{ key: "cost_less", amount: 100 }], unfound: [{ no: "285", amount: 88000, why: "증빙을 기다리는 중으로 보임", fix: "vouchers|pay:285" }, { no: "5", amount: 100 }] }], t);
    expect(xs).toHaveLength(2);
    expect(xs[0]).toMatchObject({ grp: "원가 전표 누락", amt: 88000, level: "확인" });
    expect(xs[1].acts.map((a) => a.label)).toEqual(["보기", "프로젝트 보기"]);
    expect(xs[0].sub).toContain("285번 88,000원(요청서 금액)과 같은 금액의 장부 원가 줄을 못 찾음 · 추정: 증빙을 기다리는 중으로 보임");
    expect(xs[0].acts[0]).toMatchObject({ label: "짝 고르기", fix: "vouchers|pay:285" });
    expect(xs[0].acts[1]).toMatchObject({ label: "보기", own: { act: "look", key: "stale:pay:285" } });
  });
  it("원인별 작은 탭으로 한 묶음만, 탭에 건수·금액, 안에서는 금액 큰 순", () => {
    const xs = gapTodos([
      { ...base, id: "a", code: "1", parts: [{ key: "cost_more", amount: -100 }] },
      { ...base, id: "b", code: "2", parts: [{ key: "cost_more", amount: -300 }] },
      { ...base, id: "c", code: "3", parts: [{ key: "revenue_diff", amount: 50 }] },
    ], t);
    const h = renderToday(xs, t, 0, "손익·프로젝트");
    expect(h).toContain('data-tsub="원가 초과" aria-pressed="true"');
    expect(h).toContain("원가 초과 <b>2</b><small>400원</small>");
    expect(h).toContain('data-tsub="매출 차이" aria-pressed="false"');
    expect(h).not.toContain("[3]");
    expect(h.indexOf("[2]")).toBeLessThan(h.indexOf("[1]"));
    const h2 = renderToday(xs, t, 0, "손익·프로젝트", "매출 차이");
    expect(h2).toContain("[3]"); expect(h2).not.toContain("[1]");
  });
});
