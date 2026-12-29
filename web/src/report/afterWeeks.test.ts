// 주간 보고 4주 표가 끝난 바로 뒤의 큰 세금 한 줄(사용자 카드 2026-12-29 「한 줄 적기」).
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { isoAddDays } from "../calc/util";
import { projection, renderCeoWeek } from "./docs";
import { corpTaxSchedule } from "../closing/schedule";
import type { ReportModel } from "./model";

const st = { added: new Set<string>() };
const end = (m: ReportModel) => projection(m, st).weeks.at(-1)!.to;
const vat = (after: number, amount: number, how: "정해짐" | "쌓이는 중" = "쌓이는 중"): ReportModel => {
  const m = makeSample(), date = isoAddDays(end(m), after);
  m.sixMonths = m.sixMonths.map((f) => ({ ...f, events: [] })); m.expectedAll = [];
  if (how === "정해짐") m.sixMonths[0]!.events = [{ date, kind: "세금", label: "부가세 2026Q4", amount }];
  else m.expectedAll = [{ id: "tax:vat:2026Q4:accrued", date, kind: "나감", label: "부가세 2026Q4 (기간 중, 지금까지 쌓인 금액)", amount, cat: "세금", basis: "soFar" }];
  return m;
};
const line = (m: ReportModel) => /<p class="remark">※ 4주 이후[^<]*/.exec(renderCeoWeek(m, st))?.[0] ?? "";

describe("주간 보고: 4주 표 바로 뒤의 큰 세금", () => {
  it.each(["정해짐", "쌓이는 중"] as const)("끝난 뒤 7일 안의 1,000만 원 이상 세금은 날짜와 금액 한 줄(%s)", (how) => {
    const m = vat(1, 30_000_000, how), d = isoAddDays(end(m), 1);
    expect(line(m)).toContain(`4주 이후 ${+d.slice(5, 7)}/${+d.slice(8)} 부가세 `);
    expect(line(m)).toContain("납부 예정");
    expect(line(m)).not.toContain("Q4");
  });
  it("쌓이는 중인 금액과 앞 달로 어림한 금액을 다르게 적는다", () => {
    const m = vat(1, 30_000_000); expect(line(m)).toContain("납부 예정(지금까지 장부 기준)");
    m.expectedAll![0]!.basis = "rough"; expect(line(m)).toContain("납부 예정(추정)");
    expect(line(vat(1, 30_000_000, "정해짐"))).toMatch(/납부 예정\.$/);
  });
  // 재검토 지적(2026-12-29): 연말 예상 세액으로 낸 법인세에도 「(추정)」이 붙어야 한다.
  it("연말 예상으로 낸 법인세 예상은 어림으로 표시된다", () => {
    const e = { afterCredits: 50_000_000, computed: 60_000_000, local: 6_000_000, nong: 0, prepaid: 5_000_000 } as never;
    expect(corpTaxSchedule(2026, e, { total: 11_000_000, paid: 1_000_000 }, null, "20260701").map((x) => [x.id, x.basis])).toEqual([
      ["tax:corp:interim:2026", undefined], ["tax:corp:final:2026", "rough"], ["tax:corp:local:2026", "rough"], ["tax:corp:interim:2027", "rough"]]);
    expect(corpTaxSchedule(2026, e, null, null, "20260701", [], { amount: 20_000_000, how: [] as never })[0]).toMatchObject({ id: "tax:corp:interim:2026", basis: "rough" });
  });
  it("8일 뒤이거나 4주 안이거나 1,000만 원보다 작으면 적지 않는다", () => {
    expect(line(vat(7, 10_000_000))).not.toBe("");
    for (const m of [vat(8, 30_000_000), vat(0, 30_000_000), vat(1, 9_999_999)]) expect(line(m)).toBe("");
  });
});
