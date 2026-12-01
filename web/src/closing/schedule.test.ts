import { describe, it, expect } from "vitest";
import { corpTaxSchedule } from "./schedule";
import type { TaxEstimate } from "./corptax";

const e = { afterCredits: 20_000_000, nong: 1_000_000, prepaid: 6_000_000, local: 3_000_000, computed: 30_000_000 } as TaxEstimate;

describe("법인세 납부 일정", () => {
  it("중간예납(작년 총부담 − 원천의 절반), 다음 해 3/31 법인세, 4/30 지방소득세, 다음 해 중간예납", () => {
    const s = corpTaxSchedule(2026, e, { total: 11_000_000, paid: 1_000_000 }, null, "20261201");
    expect(s.map((x) => [x.date, x.amount, x.paid])).toEqual([
      ["20260831", 5_000_000, true], ["20270331", 15_000_000, false], ["20270430", 3_000_000, false], ["20270831", 9_500_000, false],
    ]);
  });
  it("50만 원 미만 중간예납은 없다", () => {
    expect(corpTaxSchedule(2026, { ...e, afterCredits: 6_500_000 }, null, null, "20261201").map((x) => x.id)).toEqual(["tax:corp:final:2026", "tax:corp:local:2026"]);
  });
});

import { corpTaxPaid } from "./schedule";
import type { JournalLine } from "../calc/journal";

// 손숫자: 실제 회사 금액 아님
const jl = (date: string, account: string, debit: number, tradeCode: string): JournalLine =>
  ({ date, voucher: `${date}-1`, seq: 1, account, accountName: "", debit, credit: 0, tradeCode, tradeName: "", remark: "" } as unknown as JournalLine);

describe("장부의 실제 납부로 보는 법인세", () => {
  const lines = [
    jl("20260320", "26100", 9_000_000, "T1"), jl("20260320", "26100", 1_000_000, "T2"),
    jl("20260825", "13600", 5_000_000, "T1"), jl("20260919", "13600", 9_480, "B1"),
  ];
  it("이자 원천징수 같은 작은 선납세금은 중간예납으로 보지 않는다", () => {
    const only = corpTaxSchedule(2026, e, { total: 11_000_000, paid: 1_000_000 }, null, "20260801", [jl("20260919", "13600", 9_480, "B1")]);
    expect(only[0]).toMatchObject({ date: "20260831", amount: 5_000_000, paid: false });
  });
  it("중간예납 전표가 있으면 그 금액을 쓰고 냄으로 둔다(장부가 기준)", () => {
    const s = corpTaxSchedule(2026, e, { total: 20_000_000, paid: 0 }, null, "20260801", lines);
    expect(s[0]).toMatchObject({ date: "20260831", amount: 5_000_000, paid: true });
    expect(s[0]!.how).toContain("장부 선납세금");
  });
  it("법인세와 지방소득세를 납부처 코드로 가르고 작년 신고서 값과 견준다", () => {
    const p = corpTaxPaid(2026, lines, { total: 10_000_000, nong: 0, paid: 1_000_000, local: 1_000_000 });
    expect(p.map((x) => [x.date, x.kind, x.forYear, x.amount, x.expected])).toEqual([
      ["20260320", "법인세", 2025, 9_000_000, 9_000_000], ["20260320", "법인지방소득세", 2025, 1_000_000, 1_000_000],
      ["20260825", "법인세 중간예납", 2026, 5_000_000, 4_500_000],
    ]);
  });
  it("작년 신고서가 없으면 견줄 값 없이 실제만, 중간예납 전표가 없으면 가르지 않는다", () => {
    expect(corpTaxPaid(2026, lines, null).every((x) => x.expected === null)).toBe(true);
    expect(corpTaxPaid(2026, lines.slice(0, 2), null).map((x) => x.kind)).toEqual(["미지급세금", "미지급세금"]);
  });
});
