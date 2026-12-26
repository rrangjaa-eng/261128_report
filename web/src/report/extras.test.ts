import { describe, expect, it } from "vitest";
import { EXTRAS, chosenExtras, extrasPanel, readExtras, setExtra, type ExtraCtx } from "./extras";
import type { ReportModel } from "./model";

const m = {
  asOf: "2026-12-27", lastMonth: { month: "2026-11" }, teams: [{ id: "t1", name: "가팀" }], projects: [], loans: [],
  usable: { balance: 860_000_000, advance: { total: 550_000_000, prepaid: 40_000_000, pending: 0, held: 510_000_000 }, tax: 110_000_000, taxRough: 1, taxUnknown: 0, until: "2027-01-31", amount: 240_000_000, fixed: 90_000_000, months: 240 / 90 },
  workload: { fixed: 90_000_000, noDate: 0, months: [{ month: "2027-01", count: 4, unknown: 0, profit: 50_000_000, rate: 5 / 9 }, { month: "2027-02", count: 6, unknown: 1, profit: 120_000_000, rate: 12 / 9 }, { month: "2027-03", count: 1, unknown: 0, profit: 10_000_000, rate: 1 / 9 }] },
  cardTeams: { month: "2026-11", amount: 30_000_000, before: 20_000_000, depts: [{ code: "1", name: "가팀", amount: 30_000_000, before: 20_000_000, up: { name: "<b>여비</b>", diff: 9_000_000 } }] },
  clientChange: null, staffCost: { year: "2026", now: { heads: 8.5, total: 330_000_000, perHead: 3_000_000, months: 11, unknown: 0 }, before: null, raise: [{ rate: 0.03, amount: 10_000_000 }], hire: 36_000_000 },
} as unknown as ReportModel;
const ctx: ExtraCtx = { filings: [{ date: "20270125", what: "부가세 2기 확정", who: "세무사" }] as unknown as ExtraCtx["filings"], dates: [{ id: "d1", date: "2027-02-28", what: "임대차 계약 만료", todo: "연장 여부 결정" }], hints: [] };

describe("보고서에 넣을 항목", () => {
  it("일곱 항목이고, 실제로 쓸 수 있는 자금만 주간·월간 둘 다에 있다", () => {
    expect(EXTRAS.map((x) => [x.id, x.screens.join()])).toEqual([["usable", "week,month"], ["workload", "month"], ["deadlines", "month"], ["ended", "month"], ["card", "month"], ["clients", "year"], ["staff", "year"]]);
  });
  it("처음에는 아무것도 보고서에 넣지 않는다", () => {
    expect(chosenExtras(readExtras(undefined), "month", m, ctx)).toEqual([]);
  });
  it("고른 항목만, 고른 보고에만 넣는다(주간·월간 따로)", () => {
    const s = setExtra(readExtras(null), "usable", "month", true);
    expect(chosenExtras(s, "month", m, ctx).map(([t]) => t)).toEqual(["실제로 쓸 수 있는 자금"]);
    expect(chosenExtras(s, "week", m, ctx)).toEqual([]);
    expect(chosenExtras(setExtra(s, "usable", "month", false), "month", m, ctx)).toEqual([]);
  });
  it("자금 표: 잔액에서 선수금·세금을 빼고 고정비 개월 수로 끝난다", () => {
    const [, html] = chosenExtras(setExtra(readExtras(null), "usable", "month", true), "month", m, ctx)[0]!;
    for (const s of ["8억 6,000만", "−5억 1,000만", "−1억 1,000만", "2억 4,000만", "2.7개월분", "추정 1건"]) expect(html).toContain(s);
  });
  it("모양이 깨진 저장 값은 버린다", () => {
    expect(readExtras({ on: { "usable:week": true, "nope:week": true, "card:week": true, "card:month": 1 }, dates: [{ id: "a", date: "2027-02-28", what: "x", todo: "" }, { id: "b", date: "글", what: "x" }, null] }))
      .toEqual({ on: { "usable:week": true }, dates: [{ id: "a", date: "2027-02-28", what: "x", todo: "" }] });
  });
  it("옆 칸: 넣지 않은 항목도 지금 값과 표·계산 방법이 보이고, 고른 것만 표시된다", () => {
    const html = extrasPanel(setExtra(readExtras(null), "card", "month", true), "month", m, ctx, { open: new Set(), readonly: false });
    const rows = html.split("<li data-extra=").slice(1);
    expect(rows.map((r) => [/^"(\w+)"/.exec(r)![1], / checked/.test(r), /<b>(.*?)<\/b><\/summary>/.exec(r)![1]])).toEqual([
      ["usable", false, "2억 4,000만"], ["workload", false, "1월·3월 부족"], ["deadlines", false, "2건"], ["ended", false, "0건"], ["card", true, "3,000만"]]);
    expect(rows[0]).toContain("<table");
    expect(/class="ex-how">(.*?)</.exec(rows[0]!)![1]).toContain("선수금");
    expect(html).not.toContain("<b>여비</b>");
  });
  it("자료가 없으면 「자료 없음」이고 골라 두었어도 보고서에 빈 표를 넣지 않는다", () => {
    const s = setExtra(readExtras(null), "clients", "year", true);
    expect(chosenExtras(s, "year", m, ctx)).toEqual([]);
    expect(extrasPanel(s, "year", m, ctx, { open: new Set(), readonly: false })).toContain("자료 없음");
    expect(chosenExtras(setExtra(readExtras(null), "deadlines", "month", true), "month", m, { ...ctx, filings: null })).toEqual([]);
  });
  it("회사 기한 칸에서 날짜를 넣고 지울 수 있고, 업무일지에서 찾은 후보를 짚어 준다. 보기 전용이면 고칠 수 없다", () => {
    const c = { ...ctx, hints: [{ kind: "보험 만기", id: "w1", date: "2026-03-02", text: "화재보험 갱신" }] };
    const html = extrasPanel(readExtras(null), "month", m, c, { open: new Set(["deadlines"]), readonly: false });
    expect(html).toContain('data-date-del="d1"'); expect(html).toContain('data-date-fill="보험 만기"'); expect(html).toContain('type="date"');
    const ro = extrasPanel(readExtras(null), "month", m, c, { open: new Set(), readonly: true });
    expect(ro).not.toContain("<form"); expect(ro).not.toContain("data-date-del"); expect(ro).toMatch(/<input type="checkbox"[^>]*disabled/);
  });
  it("인원: 회사 합계만, 급여에 들지 않은 것을 밝힌다", () => {
    const [, html] = chosenExtras(setExtra(readExtras(null), "staff", "year", true), "year", m, ctx)[0]!;
    expect(html).toContain("8.5명"); expect(html).toContain("임원 급여"); expect(html).toContain("3% 인상");
  });
});
