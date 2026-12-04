import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import type { Captures } from "../localstore";
import { renderCeoMonth, renderCeoYear } from "./docs";

// 1월에 12월 월간 보고(사용자 2026-12-04): 확장은 1월부터 올해 분개장만 모으고 작년 것은 「작년 분개장」으로 둔다.
// 줄 고유번호(sq_acttax2)는 장부 전체에서 하나뿐이다. 손숫자: 2026년 11/10 매출 500, 12/15 매출 700, 12/20 외주 200. 2027년 1/5 접대비 10.
const at = "2027-01-12T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: `${d}-${no}-${seq}`, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: "", nm_remark: "" });
const y2026 = [
  j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A"),
  j("20261215", "2", "1", "10800", "외상매출금", 700, 0, "1", "A"), j("20261215", "2", "2", "40100", "용역매출", 0, 700, "1", "A"),
  j("20261220", "3", "1", "45500", "외주용역비", 200, 0, "2", "B"), j("20261220", "3", "2", "10300", "보통예금", 0, 200, "2", "B"),
];
const y2027 = [j("20270105", "1", "1", "81300", "접대비", 10, 0, "2", "B"), j("20270105", "1", "2", "10300", "보통예금", 0, 10, "2", "B")];
const trial = (asOf: string, cash: number, ar: number) => ({ label: "시산표", parts: { t: { at, rows: [
  { cd_acctit: "10300", nm_acctit: "보통예금", llp: cash, rrp: 0 }, { cd_acctit: "10800", nm_acctit: "외상매출금", llp: ar, rrp: 0 },
], info: { 기준일: asOf } } } });
const plan = { label: "자금계획", parts: { "date=202701&cd_fitem=1": { at, rows: [
  { date: "20270115", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
] } } };
// 12월 31일에 본 자료(기준)
const dec: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: y2026 } } },
  wehago_trial_balance: trial("20261231", 800, 1200),
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: plan,
} as Captures;
// 1월 12일에 본 자료: 올해 분개장 + 작년 분개장·작년 말 시산표
const jan: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: y2027 } } },
  wehago_journal_prev: { label: "작년 분개장", parts: { a: { at, rows: y2026 } } },
  wehago_trial_balance: trial("20270112", 790, 1200),
  wehago_trial_balance_prev: trial("20261231", 800, 1200),
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 800 }, { cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 1200 }] } } },
  wehago_plan_detail: plan,
} as Captures;

describe("1월에 여는 12월 월간 보고는 작년 분개장으로 센다", () => {
  const ref = buildOwn(dec, "20261231", { minCash: null, focus: "month" })!.model;
  const m = buildOwn(jan, "20270112", { minCash: null, focus: "month" })!.model;
  it("12월 매출·이익·누계가 12월 31일에 본 것과 같다", () => {
    expect(m.monthSales.month).toBe("2026-12");
    expect(m.monthSales.sales).toBe(700);
    expect(m.monthSales.sales).toBe(ref.monthSales.sales);
    expect(m.profit.month).toMatchObject({ revenue: ref.profit.month.revenue, cost: ref.profit.month.cost });
    expect(m.profit.ytd).toMatchObject({ revenue: 1200, cost: ref.profit.ytd.cost });
    expect(m.yearMonths.map((f) => f.month)).toEqual(ref.yearMonths.map((f) => f.month));
  });
  it("앞으로의 숫자(이번 금요일 출금·잔액)는 지금 장부로", () => {
    expect(m.past).toBeUndefined();
    expect(m.asOf).toBe("2027-01-12");
    expect(m.fourWeeks.opening).toBe(790);
    expect(m.payouts.map((p) => p.amount)).toEqual([300]);
    const own = buildOwn(jan, "20270112", { minCash: null })!.model;   // 본인 확인표와 같은 앞날 숫자
    expect(m.sixMonths).toEqual(own.sixMonths);
    expect(m.nextYear.map((f) => f.month)).toEqual(own.sixMonths.filter((f) => f.month <= "2027-06").map((f) => f.month));
  });
  it("1월에 지난 달(11월)을 골라도 작년 분개장으로 센다", () => {
    const n = buildOwn(jan, "20270112", { minCash: null, focus: "month", until: "20261130" })!.model;
    expect(n.monthSales).toMatchObject({ month: "2026-11", sales: 500 });
    expect(n.past).toBeDefined();
  });
  it("작년 분개장이 없으면 예전과 같다(작년 달은 0)", () => {
    const { wehago_journal_prev: _p, ...noPrev } = jan;
    const n = buildOwn(noPrev as Captures, "20270112", { minCash: null, focus: "month" })!.model;
    expect(n.monthSales.sales).toBe(0);
  });
  it("연간 작년 보고: 작년 12월 31일까지 다시 센 지난 보고(앞날 숫자는 비움)", () => {
    const y = buildOwn(jan, "20270112", { minCash: null, focus: "month", until: "20261231" })!.model;
    expect(y.past).toBeDefined();
    expect(y.asOf).toBe("2026-12-31");
    expect(y.profit.ytd.revenue).toBe(1200);
    expect(y.sixMonths).toEqual([]);
  });
  it("문서로 그려진다: 1월의 12월 월간 보고·작년 연간 보고", () => {
    const st = { added: new Set<string>() };
    const mo = renderCeoMonth(buildOwn(jan, "20270112", { minCash: null, focus: "month" })!.model, st);
    expect(mo).toContain("12월");
    const yr = renderCeoYear(buildOwn(jan, "20270112", { minCash: null, focus: "month", until: "20261231" })!.model, st);
    expect(yr).toContain("2026년 연간 경영 보고");
  });
  it("지난 달·작년을 골랐는데 그 해 자료(작년 분개장)가 없으면 0원 보고 대신 자료 없음", () => {
    const { wehago_journal_prev: _p, ...noPrev } = jan;
    expect(buildOwn(noPrev as Captures, "20270112", { minCash: null, focus: "month", until: "20261130" })).toBeNull();
    expect(buildOwn(jan, "20270112", { minCash: null, focus: "month", until: "20251231" })).toBeNull();   // 2년 전 해
  });
});
