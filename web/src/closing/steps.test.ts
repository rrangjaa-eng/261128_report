import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { estimateTax, pairSteps } from "./corptax";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님). 법인세 계산 줄마다 이름과 풀이가 있고, 두 계산은 이름으로 짝짓는다.
const L = (date: string, v: string, account: string, d: number, c: number): JournalLine => ({ ...line(date, v, account, d, c), accountName: "", remark: "" });
const lines = [L("20260105", "1", "10800", 500_000_000, 0), L("20260105", "1", "40100", 0, 500_000_000), L("20260110", "2", "81100", 100_000_000, 0), L("20260110", "2", "10300", 0, 100_000_000)];
const st = statementsFrom([], lines, "20260630");
const now = estimateTax(st, [], {}), ye = estimateTax(st, [], { yearEnd: true, credits: [{ id: "x", name: "고용 공제", amount: 1_000_000 }] as never });

describe("법인세 예상 항목 풀이", () => {
  it("모든 줄에 고유 이름(key)과 쉬운 풀이(plain)가 있다", () => {
    for (const e of [now, ye]) {
      const keys = e.steps.map((s) => s.key);
      expect(new Set(keys).size).toBe(keys.length);
      for (const s of e.steps) expect(s.plain.trim(), s.label).not.toBe("");
    }
    expect(now.steps.map((s) => s.key)).toEqual(ye.steps.map((s) => s.key));
  });
});

describe("두 계산의 줄은 이름(key)으로 짝짓는다", () => {
  // 익금불산입은 연말 예상에만 줄이 생긴다(build.ts). 줄 순서로 짝지으면 그 아래 줄이 한 칸씩 밀린다(리뷰 2026-12-17).
  const ex = estimateTax(st, [], { yearEnd: true, credits: [{ id: "d", name: "수입배당금", amount: 10_000_000, exclusion: true }] as never });
  it("한쪽에만 있는 줄도 그리고, 다른 줄은 제 짝 금액", () => {
    expect(ex.steps.length).toBe(now.steps.length + 1);
    const pairs = pairSteps(now, ex);
    expect(pairs.map((p) => p.key)).toEqual(ex.steps.map((s) => s.key));
    for (const p of pairs) {
      expect(p.a?.key ?? p.key).toBe(p.key);
      expect(p.b?.key ?? p.key).toBe(p.key);
    }
    const c = pairs.find((p) => p.key === "carryLoss")!;
    expect(c.b!.amount).toBe(c.a!.amount);   // 이월결손금 연말 칸에 익금불산입 금액이 찍히지 않음
  });
});
