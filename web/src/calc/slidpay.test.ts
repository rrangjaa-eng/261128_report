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
/** 2년 동안의 기준일. 달 가운데(17~23일)는 지급일도 밀린 날도 없어 뺀다. */
const days = Array.from({ length: 640 }, (_x, i) => addDays("20260301", i)).filter((d) => +d.slice(6, 8) < 17 || +d.slice(6, 8) > 23);
const plans = (ds: string[]) => ds.map((d, i) => ({ id: `p${i}`, date: d, direction: "out", amount: 500_000, source: "plan", label: "", tradeCode: "R" }) as unknown as PlanItem);
/** 기준일까지 낸 전표와, 달마다 아직 안 낸 날(기준월 + 2까지). */
function world(asOf: string, on: number[], acct: string) {
  const all = months.flatMap((m) => on.map((day) => ({ m, day, d: dueOn(dayIn(m, day)) }))), rest = new Map<string, string[]>();
  for (const x of all) if (x.d > asOf && x.m <= addMonths(monthOf(asOf), 2)) rest.set(x.m, [...(rest.get(x.m) ?? []), x.d]);
  return { ls: all.filter((x) => x.d <= asOf).flatMap((x) => pay(acct)(x.m, x.day)), rest: [...rest], to: dayIn(addMonths(monthOf(asOf), 2), 31) };
}
/** 자금계획에 앞 n 달 몫이 들어 있을 때 남아야 할 예상: 계획에 있는 달은 통째로 빠지고, 나머지 달은 안 낸 만큼. */
const wrongOf = (on: number[], acct: string, est: (ls: JournalLine[], p: PlanItem[], asOf: string, to: string) => { id: string; amount: number }[]) => {
  const wrong: string[] = [];
  for (const asOf of days) {
    const { ls, rest, to } = world(asOf, on, acct);
    for (const n of [0, 1, 2, 3]) {
      const got = est(ls, plans(rest.slice(0, n).flatMap(([, ds]) => ds)), asOf, to).map((e) => `${e.id.slice(-6)} ${e.amount}`), want = rest.slice(n).map(([m, ds]) => `${m} ${ds.length * 500_000}`);
      if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${asOf} 계획 ${n}달: ${got} ≠ ${want}`);
    }
  }
  return wrong.slice(0, 8);
};
const kinds = [[31], [30], [1], [15], [15, 31], [10, 25]].map((on) => ({ on }));

describe("밀린 지급: 안 낸 달마다 예상 하나", () => {
  it.each(kinds)("고정 지출 $on일", ({ on }) => {
    expect(wrongOf(on, "81900", (ls, p, asOf, to) => recurringOutflows(ls, p, asOf, to).events)).toEqual([]);
  }, 60_000);
  it.each(kinds)("차입금 분할 상환 $on일", ({ on }) => {
    const openingRows = [{ cd_acctit: "29300", cd_trade: "R", mn_amt: 90_000_000 }];
    expect(wrongOf(on, "29300", (lines, p, asOf, to) => installments(loanBooks({ lines, openingRows, loanRows: [], asOf }).loans, p, asOf, to, () => 500_000).flatMap((x) => x.events))).toEqual([]);
  }, 60_000);
  it("밀린 날부터 7일까지만 앞 달 몫", () => {
    expect(["20270131", "20270201", "20270208", "20270209"].map((d) => isSlid("20270201", d))).toEqual([false, true, true, false]);
    expect([...payMonths(["20261130", "20261231", "20270201", "20270302"]).values()]).toEqual(["202611", "202612", "202701", "202702"]);
  });
  it("7일 안에 두 번 냈으면 첫 번째만 앞 달 몫", () => {
    expect([...payMonths(["20261130", "20261231", "20270201", "20270205"]).values()]).toEqual(["202611", "202612", "202701", "202702"]);
  });
  it("한 달에 두 번 내는 곳은 모자란 횟수만 앞 달로", () => {
    const ds = ["20260715", "20260731", "20260814", "20260831", "20260915", "20260930", "20261015", "20261102", "20261116", "20261130", "20261215", "20261231", "20270115", "20270201", "20270215"];
    expect([...payMonths(ds).values()].map((m) => m.slice(4)).slice(6)).toEqual(["10", "10", "11", "11", "12", "12", "01", "01", "02"]);
  });
  it("지급일이 25일에서 말일로 바뀐 곳은 최근 석 달의 지급일로 본다", () => {
    const ds = [...["202603", "202604", "202605", "202606"].map((m) => dueOn(`${m}25`)), "20260731", "20260831", "20260930", "20261102", "20261130", "20261231"];   // 6월까지 25일
    expect(payMonths([...ds, "20270201"]).get("20270201")).toBe("202701");
    const ls = [...ds].flatMap((d): JournalLine[] => [{ ...line(d, d, "81900", 500_000, 0), tradeCode: "R", tradeName: "건물주" }, line(d, d, "10300", 0, 500_000)]);
    expect(recurringOutflows(ls, [], "20270131", "20270331").events.map((e) => e.id.slice(-6))).toEqual(["202701", "202702", "202703"]);
  });
  it("평소 횟수와 지급일은 장부의 지난 지급에서만 배운다(자금계획의 다른 지급이 섞여도)", () => {
    const paid = ["20270226", "20270331", "20270430"], plan = ["20270510", "20270531", "20270610", "20270630", "20270710", "20270802"];
    expect(payMonths([...paid, ...plan], paid).get("20270802")).toBe("202708");
  });
  it("예정일이 지난 자금계획 상환은 원래 예정일의 달 몫이다(이번 주 금요일로 옮겨 세어도 예상을 또 넣지 않음)", () => {
    const openingRows = [{ cd_acctit: "29300", cd_trade: "R", mn_amt: 90_000_000 }], lines = ["202608", "202609", "202610"].flatMap((m) => pay("29300")(m, 30));
    const late = plans(["20261204"]).map((p) => ({ ...p, planned: "20261130" }));
    expect(installments(loanBooks({ lines, openingRows, loanRows: [], asOf: "20261130" }).loans, late, "20261130", "20261231", () => 500_000).flatMap((x) => x.events).map((e) => [e.id.slice(-6), e.date])).toEqual([["202612", "20261230"]]);
  });
  it("두 번 내던 곳이 지난달 몫을 한 번에 다 냈으면 더 기다리지 않는다", () => {
    const L = (d: string, acct: string, amt: number): JournalLine[] => [{ ...line(d, `${d}${acct}`, acct, amt, 0), tradeCode: "R", tradeName: "건물주" }, line(d, `${d}${acct}`, "10300", 0, amt)];
    const two = ["202609", "202610", "202611", "202612"].flatMap((m) => [15, 31].flatMap((day) => L(dueOn(dayIn(m, day)), "81900", 500_000)));
    const at = (asOf: string) => recurringOutflows([...two, ...L("20270115", "81900", 1_400_000)], [], asOf, "20270331").events.map((e) => `${e.id.slice(-6)} ${e.amount}`);
    expect(at("20270202")).toEqual(["202702 1400000", "202703 1400000"]);
    expect(at("20270210")).toEqual(at("20270202"));
  });
  it("상환일이 되었는데 상환 전표가 없으면 이번 주 금요일의 상환 예정으로 남는다", () => {
    const openingRows = [{ cd_acctit: "29300", cd_trade: "R", mn_amt: 90_000_000 }], lines = ["202608", "202609", "202610"].flatMap((m) => pay("29300")(m, 16));
    const at = (asOf: string) => installments(loanBooks({ lines, openingRows, loanRows: [], asOf }).loans, [], asOf, "20261231", () => 500_000).flatMap((x) => x.events).map((e) => e.date);
    expect([at("20261115"), at("20261116"), at("20261118")]).toEqual([["20261116", "20261216"], ["20261120", "20261216"], ["20261120", "20261216"]]);
  });
});
