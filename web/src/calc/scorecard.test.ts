import { describe, it, expect } from "vitest";
import { receivables } from "./receivables";
import { scorecard, lateTrades, scorecardHtml } from "./scorecard";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const AR = (d: string, v: string, dr: number, cr: number, trade: string): JournalLine => ({ ...line(d, v, "10800", dr, cr), tradeCode: trade, tradeName: `가짜${trade}` });
const REV = (d: string, v: string, cr: number, trade: string): JournalLine => ({ ...line(d, v, "40100", 0, cr), tradeCode: trade, tradeName: `가짜${trade}` });

describe("scorecard", () => {
  // 거래처 1: 5건 모두 다 받음, 마지막 3건이 많이 늦음. 거래처 2: 1건 다 받음 + 오래된 잔액. 이름뿐 거래처: 코드 없음.
  const lines: JournalLine[] = [];
  const sale = (d: string, v: string, a: number, t: string) => lines.push(AR(d, v, a, 0, t), REV(d, v + "r", a, t));
  sale("20260101", "1", 100, "001"); lines.push(AR("20260131", "p1", 0, 100, "001")); // 30일
  sale("20260201", "2", 100, "001"); lines.push(AR("20260303", "p2", 0, 100, "001")); // 30일
  sale("20260401", "3", 100, "001"); lines.push(AR("20260531", "p3", 0, 100, "001")); // 60일
  sale("20260601", "4", 100, "001"); lines.push(AR("20260831", "p4", 0, 100, "001")); // 91일
  sale("20260901", "5", 100, "001"); lines.push(AR("20261121", "p5", 0, 100, "001")); // 81일
  sale("20260301", "6", 500, "2"); lines.push(AR("20260315", "p6", 0, 200, "2")); // 일부만 받음 → 남음 300
  sale("20260501", "7", 50, ""); // 코드 없음
  const ar = receivables(lines, null, "20261130");
  const c = scorecard(ar.trades, lines, "20260101", "20261130");

  it("코드 없는 거래처는 빼고 수를 알린다", () => {
    expect(c.rows.map((r) => r.tradeCode)).not.toContain("가짜");
    expect(c.noCode).toBe(1);
  });
  it("행 계산: 건수·금액·가중 평균·최대·60일 넘김", () => {
    const r = c.rows.find((x) => x.tradeCode === "001")!;
    expect(r.sales).toBe(500);
    expect(r.settledCount).toBe(5);
    expect(r.avgDays).toBe(Math.round((30 + 30 + 60 + 91 + 81) / 5));
    expect(r.maxDays).toBe(91);
    expect(r.overRatio).toBeCloseTo(0.4);
    expect(r.openBalance).toBe(0);
    expect(r.oldestAge).toBeNull();
  });
  it("최근 느려짐: 최근 3건(61·91·81 → 가중 평균 78) 이 전체 평균 58 의 1.3배 이상", () => {
    const r = c.rows.find((x) => x.tradeCode === "001")!;
    expect(r.recentAvg).toBe(Math.round((60 + 91 + 81) / 3));
    expect(r.slowing).toBe(true);
  });
  it("건수가 적으면 판단하지 않는다", () => {
    const r = c.rows.find((x) => x.tradeCode === "2")!;
    expect(r.slowing).toBe(false);
    expect(r.recentAvg).toBeNull();
  });
  it("정렬: 남은 채권 오래된 순, 맨 아래 합계", () => {
    expect(c.rows[0]!.tradeCode).toBe("2");
    expect(c.total.openBalance).toBe(300);
    expect(c.total.settledCount).toBe(5);
    expect(c.total.avgDays).toBe(58);
    const html = scorecardHtml(c);
    expect(html).toContain("최근 느려짐");
    expect(html.indexOf("<tfoot>")).toBeGreaterThan(html.indexOf("가짜001"));
    expect(html).toContain("계산 방법");
  });
});

describe("lateTrades", () => {
  const lines: JournalLine[] = [
    AR("20260101", "1", 100, 0, "5"), AR("20260121", "p1", 0, 100, "5"), // 20일
    AR("20260201", "2", 100, 0, "5"), AR("20260223", "p2", 0, 100, "5"), // 22일 → 평균 21
    AR("20261001", "3", 400, 0, "5"),                                     // 60일 경과 > 21
    AR("20261001", "4", 70, 0, "6"),                                      // 기록 없음: 60일 가정, 60일은 넘기지 않음
    AR("20260901", "5", 90, 0, "7"),                                      // 90일 > 60
  ];
  const ar = receivables(lines, null, "20261130");
  const xs = lateTrades(ar.trades, "20260101");
  it("자기 평균(2건 이상) 또는 60일을 넘긴 거래처만", () => {
    expect(xs.map((x) => x.tradeCode)).toEqual(["7", "5"]);
    const a = xs.find((x) => x.tradeCode === "5")!;
    expect(a.limit).toBe(21);
    expect(a.amount).toBe(400);
    expect(xs.find((x) => x.tradeCode === "7")!.limit).toBe(60);
  });
});

describe("최근 느려짐 설명 문구는 규칙(14일 이상, 사용자 확정 값)과 같다(2026-12-04)", () => {
  it("「14일 이상」, 「어림 기준」이라 하지 않는다", async () => {
    const { scorecard } = await import("./scorecard");
    const c = scorecard([], [], "20260101", "20261204");
    expect(c.how).toContain("14일 이상 길 때");
    expect(c.how).not.toContain("넘게 길 때");
    expect(c.how).not.toContain("어림 기준");
  });
});
