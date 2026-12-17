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
    receivables: [{ tradeCode: "0000000007", tradeName: "갑", open: [{ date: "20260801", amount: 300, ageDays: 121 }, { date: "20261101", amount: 9, ageDays: 29 }] }],
    uninvoiced: [{ code: "P1", name: "봄", eventDate: "20261001", days: 60 }, { code: "P4", name: "겨울", eventDate: "20261127", days: 3 }],
    requestsNotInPlan: [{ payId: "pay:2", partner: "마", amount: 700 }],
    checks: [{ id: "trial-balance", status: "fail", title: "시산표와 계정 잔액", detail: "" }],
  };
  const r = advise(base as never, { minCash: 0 });
  const ids = r.map((a) => a.id);
  it("문구: 계산서는 「미발행」, 점검 이름 뒤 조사는 받침에 맞게(2026-12-07 제안서 20번)", () => {
    expect(r.find((a) => a.id === "invoice:P1")!.text).toContain("(계산서 미발행으로 보임)");
    expect(r.find((a) => a.id === "check:trial-balance")!.text).toContain("「시산표와 계정 잔액」이 맞지 않습니다");
    const v = advise({ ...base, checks: [{ id: "x", status: "fail", title: "잇는 키 · 거래처", detail: "" }] } as never, { minCash: 0 });
    expect(v.find((a) => a.id === "check:x")!.text).toContain("「잇는 키 · 거래처」가 맞지 않습니다");
  });
  it("4주 최저 잔액이 기준 아래면 주의", () => {
    expect(r.find((a) => a.id === "cash-low")).toMatchObject({ level: "주의" });
  });
  it("예산(실행가) 넘음은 조언하지 않는다(예산은 어림값)", () => {
    expect(ids.some((i) => i.startsWith("budget:"))).toBe(false);
  });
  it("미수 60일 넘음, 계산서 7일 넘음", () => {
    expect(r.find((a) => a.id === "aging:7")!.text).toMatch(/300/);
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
  it("최소 보유현금을 정하지 않았으면(빈칸) 「정하지 않음」을 알리고, 잔액이 0 아래로 갈 때만 경고(보고서 「부족」과 같은 기준, 사용자 카드 2026-12-17)", () => {
    const r2 = advise(base as never, { minCash: null });
    expect(r2.find((a) => a.id === "min-cash-unset")).toMatchObject({ level: "참고" });
    expect(r2.find((a) => a.id === "cash-low")).toMatchObject({ level: "주의" });   // base 의 4주 최저 −200
    expect(r2.find((a) => a.id === "cash-low")!.text).toContain("모자랍니다");
    const r4 = advise({ ...base, weeks: { lowest: { date: "20261210", balance: 0 } } } as never, { minCash: null });
    expect(r4.find((a) => a.id === "cash-low")).toBeUndefined();
  });
  it("잔액을 모르면 잔액 규칙을 건너뛴다(0 으로 보지 않음)", () => {
    const r3 = advise({ ...base, weeks: { lowest: null }, months: { lowest: null } } as never, { minCash: 0 });
    expect(r3.map((a) => a.id)).not.toContain("cash-low");
    expect(r3.map((a) => a.id)).not.toContain("suspense");
  });
});
