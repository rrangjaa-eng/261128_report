import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import type { Captures } from "../localstore";
import { makeSample } from "../mock/sample";
import { lowestDay, planWindow, withBooked, withExpected } from "./derive";
import type { ReportModel } from "./model";

// 월간 보고의 날짜별 잔액(사용자 카드 2026-12-25: 3개월 최저 잔액 = 날짜별 가장 낮은 날).
const at = "2026-12-10T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "2", tn = "B") =>
  ({ da_date: d, no_acct: no, sq_acttax2: `${d}-${no}-${seq}`, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: "", nm_remark: "" });
const pair = (d: string, no: string, dr: string, cr: string, amt: number) => [j(d, no, "1", dr, "", amt, 0), j(d, no, "2", cr, "", 0, amt)];
// 손숫자(원): 11/10 입금 500, 11/20 출금 200, 12/5 출금 100. 12/10 잔액 1,200.
const rows = [...pair("20261110", "1", "10300", "40100", 500), ...pair("20261120", "2", "45500", "10300", 200), ...pair("20261205", "3", "45500", "10300", 100), ...pair("20261210", "4", "10800", "40100", 1)];
const plan = (d: string, yn: string, amt: string) => ({ date: d, yn_inout: yn, nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: amt });
const caps = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 1200, rrp: 0 }], info: { 기준일: "20261210" } } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [plan("20261215", "지급", "900"), plan("20261228", "입금", "700")] }, "date=202701&cd_fitem=1": { at, rows: [plan("20270115", "지급", "300")] } } },
} as unknown as Captures;
const on = (m: ReportModel, d: string) => m.cashDays.find((x) => x.date === d)!.bal;

describe("날짜별 잔액", () => {
  const m = buildOwn(caps, "20261210", { minCash: null, focus: "month" })!.model;
  it("보고 달 1일부터 장부일까지는 장부 잔액이다", () => {
    expect(m.lastMonth.month).toBe("2026-11");
    expect(m.cashDays[0]!.date).toBe("2026-11-01");
    expect([on(m, "2026-11-01"), on(m, "2026-11-10"), on(m, "2026-11-30"), on(m, "2026-12-05"), on(m, "2026-12-10")]).toEqual([1000, 1500, 1300, 1200, 1200]);
    expect(on(m, "2026-11-30")).toBe(m.lastMonth.end);
  });
  it("장부일 다음 날부터는 자금계획을 하루씩 더하고, 달 말일은 표의 월말 잔액과 같다", () => {
    expect([on(m, "2026-12-14"), on(m, "2026-12-15"), on(m, "2026-12-28"), on(m, "2027-01-15")]).toEqual([1200, 300, 1000, 700]);
    for (const f of m.sixMonths) expect(m.cashDays.filter((d) => d.date.startsWith(f.month)).at(-1)!.bal).toBe(f.end);
  });
  it("빠진 날이 없다", () => {
    m.cashDays.forEach((d, i) => { if (i) expect(+new Date(d.date) - +new Date(m.cashDays[i - 1]!.date)).toBe(86400000); });
  });
  it("3개월 최저 잔액은 월말이 아니라 가장 낮은 날이다(지난 날은 세지 않는다)", () => {
    expect(lowestDay(m)).toEqual({ date: "2026-12-15", balance: 300 });
  });
  it("지난 보고는 앞날이 없다", () => {
    const p = buildOwn(caps, "20261210", { minCash: null, focus: "month", until: "20261130" })!.model;
    expect(p.cashDays.at(-1)!.date).toBe("2026-11-30");
    expect(lowestDay(p)).toBeNull();
  });
  it("통장 잔액을 모르면 최저 잔액도 모른다", () => {
    const { wehago_trial_balance: _, ...c } = caps as unknown as Record<string, unknown>;
    const n = buildOwn(c as unknown as Captures, "20261210", { minCash: null, focus: "month" })!.model;
    expect(n.fourWeeks.noBalance).toBe(true);
    expect(lowestDay(n)).toBeNull();
  });
});

describe("가짜 자료의 날짜별 잔액", () => {
  it("말일은 월말 잔액, 추정 포함 말일은 추정까지 넣은 월말 잔액", () => {
    const m = makeSample();
    for (const f of withExpected(m.sixMonths)) {
      const e = m.cashDays.filter((d) => d.date.startsWith(f.month)).at(-1)!;
      expect(Math.round(e.bal)).toBe(Math.round(f.end)); expect(Math.round(e.balExp)).toBe(Math.round(f.endExp));
    }
    expect(m.cashDays.filter((d) => d.date.startsWith(m.lastMonth.month)).at(-1)!.bal).toBe(m.lastMonth.end);
    expect(lowestDay(m)!.balance).toBeLessThanOrEqual(Math.min(...planWindow(m).map((f) => f.end)));
  });
});

describe("withBooked", () => {
  const plan = { month: "2026-12", in: 0, out: 30, end: 0, expIn: 0, expOut: 0, noIn: true } as Parameters<typeof withBooked>[0];
  it("이번 달 장부에 입금이 있으면 「계획 없음」이 아니라 그 금액이고, 장부에도 없으면 그대로 「계획 없음」이다", () => {
    expect(withBooked(plan, { in: 50, out: 20 })).toMatchObject({ in: 50, out: 50 });
    expect(withBooked(plan, { in: 50, out: 20 })).not.toHaveProperty("noIn");
    expect(withBooked(plan, { in: 0, out: 20 })).toMatchObject({ in: 0, noIn: true });
  });
});
