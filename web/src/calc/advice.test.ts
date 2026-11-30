import { describe, it, expect } from "vitest";
import { advise } from "./advice";

describe("advise (규칙 조언, PC 안에서)", () => {
  const base = {
    weeks: { lowest: { date: "20261210", balance: -200 } },
    months: { lowest: { date: "20270215", balance: 5_000 } },
    suspense: 1_000,
    projects: [
      { code: "P1", name: "봄", cost: 950, budgetUse: 0.95, plan: { budget: 1_000 } },
      { code: "P2", name: "여름", cost: 1_200, budgetUse: 1.2, plan: { budget: 1_000 } },
      { code: "P3", name: "가을", cost: 10, budgetUse: 0.01, plan: { budget: 1_000 } },
    ],
    receivables: [{ tradeName: "갑", open: [{ date: "20260801", amount: 300, ageDays: 121 }, { date: "20261101", amount: 9, ageDays: 29 }] }],
    uninvoiced: [{ code: "P1", name: "봄", eventDate: "20261001", days: 60 }, { code: "P4", name: "겨울", eventDate: "20261127", days: 3 }],
    requestsNotInPlan: [{ payId: "pay:2", partner: "마", amount: 700 }],
    checks: [{ id: "trial-balance", status: "fail", title: "시산표와 계정 잔액", detail: "" }],
  };
  const r = advise(base as never, { minCash: 0 });
  const ids = r.map((a) => a.id);
  it("4주 최저 잔액이 기준 아래면 주의", () => {
    expect(r.find((a) => a.id === "cash-low")).toMatchObject({ level: "주의" });
  });
  it("실제 원가가 실행가의 90% 넘으면 확인, 100% 넘으면 주의", () => {
    expect(r.find((a) => a.id === "budget:P1")!.level).toBe("확인");
    expect(r.find((a) => a.id === "budget:P2")!.level).toBe("주의");
    expect(ids).not.toContain("budget:P3");
  });
  it("미수 60일 넘음, 계산서 7일 넘음", () => {
    expect(r.find((a) => a.id === "aging:갑")!.text).toMatch(/300/);
    expect(ids).toContain("invoice:P1");
    expect(ids).not.toContain("invoice:P4");
  });
  it("가수금을 갚아도 6개월 최저가 기준 위면 참고로 알림", () => {
    expect(r.find((a) => a.id === "suspense")).toMatchObject({ level: "참고" });
  });
  it("정합성 점검이 어긋나면 맨 앞에 주의", () => {
    expect(r[0]!.id).toBe("check:trial-balance");
  });
  it("자금계획에 없는 지급 요청은 확인", () => {
    expect(ids).toContain("unplanned-requests");
  });
  it("기준 잔액을 정하지 않았으면 잔액 규칙은 '기준 미설정'으로만", () => {
    const r2 = advise(base as never, { minCash: null });
    expect(r2.find((a) => a.id === "cash-low")).toBeUndefined();
    expect(r2.find((a) => a.id === "min-cash-unset")).toMatchObject({ level: "참고" });
  });
  it("잔액을 모르면 잔액 규칙을 건너뛴다(0 으로 보지 않음)", () => {
    const r3 = advise({ ...base, weeks: { lowest: null }, months: { lowest: null } } as never, { minCash: 0 });
    expect(r3.map((a) => a.id)).not.toContain("cash-low");
    expect(r3.map((a) => a.id)).not.toContain("suspense");
  });
});
