import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { estimateTax } from "./corptax";
import { estimateHtml } from "./estview";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님). 법인세 예상 표의 줄을 누르면 오른쪽에 그 항목 풀이(코덱스 04, 디자인 개선 6단계).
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
  it("표 줄은 고를 수 있고, 오른쪽 풀이는 줄마다 하나, 처음엔 추가 납부세액", () => {
    const h = estimateHtml(now, ye, 6, "연말 추정 = 장부 + 남은 달 예상입니다.");
    const rows = h.match(/<tr class="pick[^"]*" data-step="([^"]+)"/g) ?? [];
    expect(rows.length).toBe(now.steps.length);
    for (const s of now.steps) expect(h).toContain(`<div class="est-help" data-step="${s.key}"`);
    expect(h).toMatch(/<tr class="pick[^"]*is-sel[^"]*" data-step="payable"/);
    expect(h).toMatch(/<div class="est-help" data-step="payable">/);   // 고른 것만 보임(hidden 없음)
    expect(h).toMatch(/<div class="est-help" data-step="pretax" hidden>/);
  });
  it("계산식(연말 추정 메모)은 표 칸이 아니라 풀이 칸에만 — 한 곳", () => {
    const h = estimateHtml(now, ye, 6, "연말 추정 = 장부 + 남은 달 예상입니다.");
    const table = h.slice(0, h.indexOf("</table>"));
    expect(table).not.toContain("연말 추정:");
    expect(table).not.toContain('class="meta"');
    expect(h).toContain("계산에 쓴 자료");
    expect(h).toContain("연말 추정 = 장부 + 남은 달 예상입니다.");
  });
});
