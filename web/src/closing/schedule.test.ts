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
