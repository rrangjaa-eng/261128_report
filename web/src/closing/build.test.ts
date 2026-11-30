import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import type { Captures } from "../localstore";

// 손자료(실제 금액 아님)
const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "" });
const caps: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at: "2026-11-30T00:00:00Z", rows: [
    j("20260105", "1", "10800", "외상매출금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
    j("20260110", "2", "81300", "접대비", 10_000_000, 0), j("20260110", "2", "10300", "보통예금", 0, 10_000_000),
  ] } } },
};

describe("결산 칸 모델", () => {
  it("분개장이 없으면 null", () => { expect(buildClosing({}, {}, "20261130")).toBeNull(); });
  it("지금까지·연말 어림 두 가지 법인세 예상, 감면·공제, 대손충당금", () => {
    const m = buildClosing(caps, {}, "20261130")!;
    expect(m.now.base).toBeGreaterThan(0);
    expect(m.yearEnd.pretax).toBeGreaterThan(m.now.pretax);
    expect(m.credits.results.length).toBeGreaterThan(10);
    expect(m.badDebt.amount).toBe(5_000_000);
  });
  it("'해당' 감면은 연말 어림 법인세에서 뺀다", () => {
    const m = buildClosing(caps, { founded: "2025-03-02", industry: "전시·행사 대행업", region: "수도권 밖", youngFounder: "예", independent: "아니오" }, "20261130")!;
    expect(m.yearEnd.credits).toBeGreaterThan(0);
  });
});
