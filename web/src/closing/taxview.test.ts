// 회계·세법 나란히 화면에 보일 값(결과 표·항목 표·요약)을 한 번에 만든다. 손자료(실제 금액 아님).
import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { taxAdjustments, estimateTax } from "./corptax";
import { taxBook } from "./taxview";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

const L = (date: string, v: string, account: string, d: number, c: number, accountName = "", remark = ""): JournalLine =>
  ({ ...line(date, v, account, d, c), accountName, remark });
const lines = [
  L("20260105", "1", "10800", 1_000_000_000, 0), L("20260105", "1", "40100", 0, 1_000_000_000, "용역매출"),
  L("20260110", "2", "81300", 60_000_000, 0, "접대비"), L("20260110", "2", "10300", 0, 60_000_000),
  L("20260111", "3", "81700", 200_000, 0, "세금과공과", "주정차 과태료"), L("20260111", "3", "10300", 0, 200_000),
  L("20260112", "4", "93300", 1_000_000, 0, "기부금"), L("20260112", "4", "10300", 0, 1_000_000),
  L("20260105", "7", "20800", 120_000_000, 0, "차량운반구"), L("20260105", "7", "10300", 0, 120_000_000),
];
const st = statementsFrom([], lines, "20261231");
const car = { dep: 24_000_000, months: [12], kind: "승용차" as const, log: "예" as const, assets: [{ cost: 120_000_000, acquired: "20251001", life: 5 }] };
const adj = taxAdjustments(st, lines, { car }, { yearEnd: true });
const e = estimateTax(st, adj, { yearEnd: true });
const book = estimateTax(st, [], { yearEnd: true });
const tb = taxBook(adj, e, book);
const row = (k: string) => tb.rows.find((r) => r.key === k)!;

describe("항목 표", () => {
  it("세금에 주는 영향 = 더한 금액이 올해 걸리는 세율 구간(법인세+지방소득세)에서 늘린 세금", () => {
    // 과세표준 2억 넘는 구간(2026년 20%) × 지방소득세 1.1 = 22%
    expect(row("entertain").effect).toBe(4_620_000);
    expect(row("car-dep").effect).toBe(3_520_000);
    expect(row("penalty").effect).toBe(44_000);
  });
  it("묶음 순서: 확인 필요 → 세금에 영향 있음(영향 큰 순) → 영향 없음. 숨기는 항목 없음", () => {
    expect(tb.rows.map((r) => r.group)).toEqual([...tb.rows.map((r) => r.group)].sort((a, b) => ["확인 필요", "세금에 영향 있음", "세금에 영향 없음"].indexOf(a) - ["확인 필요", "세금에 영향 있음", "세금에 영향 없음"].indexOf(b)));
    expect(row("donation").group).toBe("확인 필요");
    const hit = tb.rows.filter((r) => r.group === "세금에 영향 있음").map((r) => r.key);
    expect(hit).toEqual(["entertain", "car-dep", "penalty"]);
    expect(tb.rows.length).toBe(adj.reduce((n, a) => n + a.side.length, 0) + 2); // 이월결손금·세액공제 이월 줄까지
  });
  it("언제 비용 인정: 올해로 끝은 「다시 인정 안 됨」, 승용차는 장부 상각이 끝난 해부터 해마다 한도만큼", () => {
    expect(row("entertain").when).toBe("다시 인정 안 됨");
    expect(row("car-dep").when).toBe("2031년부터 해마다 8,000,000원씩");
    expect(row("car-dep").close).toBe(20_000_000);
  });
  it("누르면 보이는 풀이는 짧은 문장 둘(「돌려받」 말 없음)", () => {
    expect(row("car-dep").explain).toBe("장부 비용 24,000,000원 중 세법은 8,000,000원까지만 인정해 16,000,000원을 이익에 더했습니다. 이 금액은 2031년부터 해마다 8,000,000원씩 비용으로 인정됩니다.");
    expect(tb.rows.map((r) => r.explain + r.when).join("")).not.toContain("돌려받");
  });
});

describe("결과 표와 요약", () => {
  it("세법 기준 칸은 법인세 예상과 같은 값, 장부대로라면 칸은 세무조정 없이 센 값", () => {
    const t = (label: string) => tb.result.find((r) => r.label === label)!;
    expect(t("= 세법 이익").tax).toBe(e.pretax + e.added);
    expect(t("법인세 등").tax).toBe(e.taxTotal);
    expect(t("법인세 등").book).toBe(book.taxTotal);
    expect(t("당기순이익").tax).toBe(e.netIncome);
    expect(t("+ 세법이 비용으로 안 받아 더한 금액").tax).toBe(21_000_000 + 200_000 + 16_000_000);
  });
  it("요약: 더 내는 세금 = 뒤 해에 비용으로 인정될 몫 + 다시 인정 안 되는 몫", () => {
    expect(tb.summary.more).toBe(e.taxTotal - book.taxTotal);
    expect(tb.summary.later).toBe(3_520_000);
    expect(tb.summary.never).toBe(tb.summary.more - tb.summary.later);
    expect(tb.summary.laterFrom).toBe(2031);
  });
  it("합계 줄: 더한 금액 합 = 법인세 「+ 세무조정」", () => {
    expect(tb.total.diff).toBe(e.added);
  });
});

describe("익금불산입은 법인세 계산 값 그대로", () => {
  it("손실이어도 「= 세법 이익」에서 익금불산입을 뺀다", () => {
    const ls = [L("20260105", "1", "10800", 10_000_000, 0), L("20260105", "1", "40100", 0, 10_000_000, "용역매출"),
      L("20260110", "2", "81100", 30_000_000, 0, "복리후생비"), L("20260110", "2", "10300", 0, 30_000_000)];
    const s2 = statementsFrom([], ls, "20261231");
    const a2 = taxAdjustments(s2, ls, {}, { yearEnd: true });
    const o = { yearEnd: true, credits: [{ id: "x", amount: 5_000_000, minTax: false, exclusion: true }] };
    const t = taxBook(a2, estimateTax(s2, a2, o), estimateTax(s2, [], o));
    const net = t.result.find((r) => r.label === "= 세법 이익")!;
    expect(net.tax).toBe(s2.pretax + 0 - 5_000_000);
  });
});

describe("수익 쪽 세무조정(가지급금 인정이자)", () => {
  it("풀이가 「장부 비용 중 세법 인정」이 아니라 장부에 없는 수익을 더했다고 말한다", () => {
    const a = { id: "officer-loan", name: "가지급금 인정이자", plain: "p", amount: 1_000_000, include: true, status: "넣음" as const, why: "w", ref: null, lines: [],
      side: [{ key: "officer-loan", name: "가지급금 인정이자", plain: "p", book: 0, tax: 1_000_000, diff: 1_000_000, nature: "올해로 끝" as const, income: true }] };
    const t = taxBook([a] as any, e, book);
    expect(t.rows.find((r) => r.key === "officer-loan")!.explain).toBe("장부에 없는 수익 1,000,000원을 세법은 받은 것으로 봐 이익에 더했습니다. 이 금액은 올해로 끝납니다.");
  });
});
