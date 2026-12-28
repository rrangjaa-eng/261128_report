import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { badDebtHint } from "./baddebt";
import { line } from "../calc/testdata";

const mk = (allow: number) => statementsFrom(
  [{ account: "10800", name: "외상매출금", amount: 500_000_000 }, { account: "10900", name: "대손충당금", amount: allow }],
  [line("20260110", "1", "40100", 0, 400_000_000), line("20260110", "1", "10300", 400_000_000, 0)], "20261130");

describe("대손충당금: 지금까지·연말 어림에서 빼고 '쌓으면 세금 −X'", () => {
  it("받을 돈 잔액의 1% − 이미 쌓은 충당금", () => {
    const h = badDebtHint(mk(1_000_000), 300_000_000);
    expect(h.receivables).toBe(500_000_000);
    expect(h.amount).toBe(5_000_000 - 1_000_000);
  });
  it("세금 절감 = 법인세+지방세 차이", () => {
    const h = badDebtHint(mk(0), 300_000_000);
    // 2026년 2억 초과 구간 20% + 지방세 10% → 5,000,000 × 22%
    expect(h.saving).toBe(1_100_000);
    expect(h.text).toBe("대손충당금 5,000,000원을 쌓으면 세금 −1,100,000원 (지금은 쌓지 않는 것으로 계산)");
    expect(badDebtHint(mk(0), 300_000_000, true).text).toContain("설정을 선택해");
  });
  it("이미 한도만큼 쌓았으면 0", () => { expect(badDebtHint(mk(9_000_000), 1e8).amount).toBe(0); });
  it("과세표준이 0이면 절감도 0", () => { expect(badDebtHint(mk(0), 0).saving).toBe(0); });
});
