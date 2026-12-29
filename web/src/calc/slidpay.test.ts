// 말일이 쉬는 날이라 밀린 지급: 2년 동안 날마다 기준일을 바꿔 가며, 안 낸 달마다 예상이 꼭 하나씩인지 본다(재검토 지적 2026-12-29).
import { describe, expect, it } from "vitest";
import { dueOn } from "./bizday";
import type { PlanItem } from "./cashflow";
import type { JournalLine } from "./journal";
import { installments, loanBooks } from "./loans";
import { recurringOutflows } from "./recurring";
import { dayIn, isSlid, payMonths } from "./slidpay";
import { line } from "./testdata";
import { addDays, addMonths, monthOf } from "./util";

const months = Array.from({ length: 34 }, (_x, i) => addMonths("202507", i));
const pay = (acct: string) => (m: string, day: number): JournalLine[] => { const d = dueOn(dayIn(m, day)); return [{ ...line(d, m, acct, 500_000, 0), tradeCode: "R", tradeName: "건물주" }, line(d, m, "10300", 0, 500_000)]; };
const days = Array.from({ length: 640 }, (_x, i) => addDays("20260301", i));
const plan = (d: string) => [{ id: "p", date: d, direction: "out", amount: 500_000, source: "plan", label: "", tradeCode: "R" } as unknown as PlanItem];

describe("밀린 지급: 안 낸 달마다 예상 하나", () => {
  it.each([31, 30, 1, 15])("고정 지출(%i일)", (day) => {
    const wrong: string[] = [];
    for (const asOf of days) {
      const paid = months.filter((m) => dueOn(dayIn(m, day)) <= asOf), rest = months.filter((m) => !paid.includes(m) && m <= addMonths(monthOf(asOf), 2)), to = dayIn(addMonths(monthOf(asOf), 2), 31), ls = paid.flatMap((m) => pay("81900")(m, day));
      const got = (p: PlanItem[]) => recurringOutflows(ls, p, asOf, to).events.map((e) => e.id.slice(-6));
      if (JSON.stringify(got([])) !== JSON.stringify(rest)) wrong.push(`${asOf} ${got([])} ≠ ${rest}`);
      // 첫 남은 달 지급이 자금계획에 있으면 그 달만 빠진다.
      const p = got(plan(dueOn(dayIn(rest[0]!, day))));
      if (JSON.stringify(p) !== JSON.stringify(rest.slice(1))) wrong.push(`${asOf} 계획 ${p} ≠ ${rest.slice(1)}`);
    }
    expect(wrong.slice(0, 8)).toEqual([]);
  });
  it.each([31, 30, 1, 15])("차입금 분할 상환(%i일)", (day) => {
    const wrong: string[] = [], opening = [{ cd_acctit: "29300", cd_trade: "R", mn_amt: 90_000_000 }];
    for (const asOf of days) {
      const paid = months.filter((m) => dueOn(dayIn(m, day)) <= asOf), rest = months.filter((m) => !paid.includes(m) && m <= addMonths(monthOf(asOf), 2)), to = dayIn(addMonths(monthOf(asOf), 2), 31);
      const loans = loanBooks({ lines: paid.flatMap((m) => pay("29300")(m, day)), openingRows: opening, loanRows: [], asOf }).loans;
      const got = (p: PlanItem[]) => installments(loans, p, asOf, to, () => 500_000).flatMap((x) => x.events).length;
      if (got([]) !== rest.length) wrong.push(`${asOf} ${got([])} ≠ ${rest}`);
      if (got(plan(dueOn(dayIn(rest[0]!, day)))) !== rest.length - 1) wrong.push(`${asOf} 계획 ${got(plan(dueOn(dayIn(rest[0]!, day))))} ≠ ${rest.length - 1}`);
    }
    expect(wrong.slice(0, 8)).toEqual([]);
  });
  it("밀린 날부터 7일까지만 앞 달 몫", () => {
    expect(["20270131", "20270201", "20270208", "20270209"].map((d) => isSlid("20270201", d))).toEqual([false, true, true, false]);
    expect([...payMonths(["20261130", "20261231", "20270201", "20270302"]).values()]).toEqual(["202611", "202612", "202701", "202702"]);
  });
});
