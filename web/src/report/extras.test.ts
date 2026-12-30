import { describe, expect, it } from "vitest";
import { EXTRAS, chosenExtras, extrasPanel, moveExtra, readExtras, setExtra, type ExtraCtx } from "./extras";
import type { Project, ReportModel } from "./model";

const m = {
  asOf: "2026-12-27", lastMonth: { month: "2026-11" }, teams: [{ id: "t1", name: "가팀" }], projects: [], loans: [],
  usable: { balance: 860_000_000, advance: { total: 550_000_000, cost: 500_000_000, prepaid: 40_000_000, pending: 60_000_000, held: 460_000_000, rows: [] }, held: 400_000_000,
    outs: [{ id: "p1", date: "20270110", name: "가 외주", from: "자금계획", tax: false, amount: 100_000_000, state: "확정" }, { id: "t1", date: "20270125", name: "부가세", from: "세금", tax: true, amount: 110_000_000, state: "추정" }],
    out: 100_000_000, tax: 110_000_000, taxRough: 1, taxUnknown: 0, until: "2027-01-31", amount: 250_000_000, fixed: 90_000_000, months: 250 / 90 },
fixedAvg: 90_000_000,
  cardTeams: { month: "2026-11", amount: 30_000_000, before: 20_000_000, depts: [{ code: "1", name: "가팀", amount: 30_000_000, before: 20_000_000, up: { name: "<b>여비</b>", diff: 9_000_000 } }] },
  clientChange: null, staffCost: { year: "2026", now: { heads: 8.5, total: 330_000_000, perHead: 3_000_000, months: 11, unknown: 0 }, before: null, raise: [{ rate: 0.03, amount: 10_000_000 }], hire: 36_000_000 },
} as unknown as ReportModel;
const P = (id: string, event: string, x: Partial<Project>): Project => ({ id, name: id, teamId: "t1", client: "", planRevenue: 0, planCost: 0, actualRevenue: 0, actualCost: 0, requested: 0, done: false, event, ...x }) as Project;
const projects = [P("a", "2027-01-10", { planRevenue: 150_000_000, planCost: 100_000_000 }), P("b", "2027-02-10", { planRevenue: 220_000_000, planCost: 100_000_000 }), P("c", "2027-03-10", { planRevenue: 20_000_000, planCost: 10_000_000 })];
const ctx: ExtraCtx = { projects, filings: [{ date: "20270125", what: "부가세 2기 확정", who: "세무사" }] as unknown as ExtraCtx["filings"], dates: [{ id: "d1", date: "2027-02-28", what: "임대차 계약 만료", todo: "연장 여부 결정" }], hints: [] };

describe("보고서에 넣을 항목", () => {
  it("일곱 항목이고, 쓸 수 있는 자금은 월간에만 있다(주간에서 뺌, 2026-12-30)", () => {
    expect(EXTRAS.map((x) => [x.id, x.screens.join()])).toEqual([["usable", "month"], ["workload", "month"], ["deadlines", "month"], ["ended", "month"], ["card", "month"], ["clients", "year"], ["staff", "year"]]);
  });
  it("처음에는 아무것도 보고서에 넣지 않는다", () => {
    expect(chosenExtras(readExtras(undefined), "month", m, ctx)).toEqual([]);
  });
  it("고른 항목만, 고른 보고에만 넣는다", () => {
    const s = setExtra(readExtras(null), "usable", "month", true);
    expect(chosenExtras(s, "month", m, ctx).map(([t]) => t)).toEqual(["실제로 쓸 수 있는 자금"]);
    expect(chosenExtras(s, "year", m, ctx)).toEqual([]);
    expect(chosenExtras(setExtra(s, "usable", "month", false), "month", m, ctx)).toEqual([]);
  });
  it("자금 표: 잔액에서 다음 달 말까지 예정 출금·세금·선수금 원가 몫을 빼고 고정비 개월 수로 끝난다", () => {
    const [, html] = chosenExtras(setExtra(readExtras(null), "usable", "month", true), "month", m, ctx)[0]!;
    expect(chosenExtras(setExtra(readExtras(null), "usable", "month", true), "month", { ...m, usable: { ...m.usable!, amount: -1, months: -0.1 } }, ctx)[0]![1]).not.toContain("개월분");
    for (const s of ["8억 6,000만", "−1억", "−1억 1,000만", "−4억", "2억 5,000만", "2.8개월분", "추정 1건", "1/31까지 확정 1건", "예정 출금에 든 6,000만"]) expect(html.replace(/<[^>]+>/g, "")).toContain(s);
  });
  it("끝난 행사 결산은 보고 달에서 끊은 장부가 아니라 지금 장부의 원가를 쓴다(승인 상태도 지금 것)", () => {
    const at = (cost: number) => [P("e", "2026-11-05", { done: true, actualRevenue: 200_000_000, actualCost: cost })];
    const [, html] = chosenExtras(setExtra(readExtras(null), "ended", "month", true), "month", { ...m, projects: at(50_000_000) }, { ...ctx, projects: at(230_000_000) })[0]!;
    expect(html).toContain("−3,000만"); expect(html).not.toContain("1억 5,000만");
  });
  it("지난 보고에는 일감 표를 만들지 않는다", () => {
    const old = { ...m, past: { latest: "2026-12-27" }, fixedAvg: null } as unknown as ReportModel;
    expect(chosenExtras(setExtra(readExtras(null), "workload", "month", true), "month", old, ctx)).toEqual([]);
  });
  it("기한을 적던 글은 다시 그려도 남는다", () => {
    const html = extrasPanel(readExtras(null), "month", m, ctx, { open: new Set(), readonly: false, draft: { date: "2027-03-01", what: '보험 "갱신"' } });
    expect(html).toContain('name="date" required value="2027-03-01"'); expect(html).toContain('value="보험 &quot;갱신&quot;"');
  });
  it("모양이 깨진 저장 값은 버린다", () => {
    expect(readExtras({ on: { "usable:month": true, "usable:week": true, "nope:week": true, "card:week": true, "card:month": 1 }, dates: [{ id: "a", date: "2027-02-28", what: "x", todo: "" }, { id: "b", date: "글", what: "x" }, null] }))
      .toEqual({ on: { "usable:month": true }, dates: [{ id: "a", date: "2027-02-28", what: "x", todo: "" }] });
  });
  it("옆 칸: 넣지 않은 항목도 지금 값과 표·계산 방법이 보이고, 고른 것만 표시된다", () => {
    const html = extrasPanel(setExtra(readExtras(null), "card", "month", true), "month", m, ctx, { open: new Set(), readonly: false });
    const rows = html.split("<li data-extra=").slice(1);
    expect(rows.map((r) => [/^"(\w+)"/.exec(r)![1], / checked/.test(r), /<b>(.*?)<\/b><\/summary>/.exec(r)![1]])).toEqual([
      ["usable", false, "2억 5,000만"], ["workload", false, "1월·3월 부족"], ["deadlines", false, "2건"], ["ended", false, "0건"], ["card", true, "3,000만"]]);
    expect(rows[0]).toContain("<table");
    expect(/class="ex-how">(.*?)<\/div>/.exec(rows[0]!)![1]).toContain("선수금");
    expect(html).not.toContain("<b>여비</b>");
  });
  it("자료가 없으면 「자료 없음」이고 골라 두었어도 보고서에 빈 표를 넣지 않는다", () => {
    const s = setExtra(readExtras(null), "clients", "year", true);
    expect(chosenExtras(s, "year", m, ctx)).toEqual([]);
    expect(extrasPanel(s, "year", m, ctx, { open: new Set(), readonly: false })).toContain("자료 없음");
    expect(chosenExtras(setExtra(readExtras(null), "deadlines", "month", true), "month", m, { ...ctx, filings: null })).toEqual([]);
  });
  it("회사 기한 칸에서 날짜를 넣고 지울 수 있고, 업무일지에서 찾은 후보를 짚어 준다. 보기 전용이면 기한은 못 고치지만 항목은 고를 수 있다", () => {
    const c = { ...ctx, hints: [{ kind: "보험 만기", id: "w1", date: "2026-03-02", text: "화재보험 갱신" }] };
    const html = extrasPanel(readExtras(null), "month", m, c, { open: new Set(["deadlines"]), readonly: false });
    expect(html).toContain('data-date-del="d1"'); expect(html).toContain('data-date-fill="보험 만기"'); expect(html).toContain('type="date"');
    const ro = extrasPanel(readExtras(null), "month", m, c, { open: new Set(), readonly: true });
    expect(ro).not.toContain("<form"); expect(ro).not.toContain("data-date-del"); expect(ro).not.toContain("disabled"); expect(ro).toContain("저장되지 않습니다"); expect(ro).toContain("수집 확장이 있는 PC에서 넣습니다"); expect(html).not.toContain("저장되지 않습니다");
  });
  it("순서를 바꾸면 옆 칸과 보고서에 바꾼 차례대로 나온다. 보고마다 따로이고 끝에서는 그대로다", () => {
    let s = setExtra(setExtra(readExtras(null), "usable", "month", true), "deadlines", "month", true);
    const names = () => chosenExtras(s, "month", m, ctx).map(([t]) => t), ids = (ordering = false) => [...extrasPanel(s, "month", m, ctx, { open: new Set(), readonly: false, ordering }).matchAll(/data-extra="(\w+)"/g)].map((x) => x[1]).join();
    expect(names()).toEqual(["실제로 쓸 수 있는 자금", "회사 기한"]);
    s = moveExtra(moveExtra(s, "deadlines", "month", -1), "deadlines", "month", -1);
    expect(names()).toEqual(["회사 기한", "실제로 쓸 수 있는 자금"]);
    expect(ids()).toBe("deadlines,usable,workload,ended,card"); expect(ids(true)).toBe(ids());
    expect(moveExtra(s, "deadlines", "month", -1)).toEqual(s);
    expect(moveExtra(s, "staff", "month", 1)).toEqual(s);   // 그 보고에 없는 항목
    expect(readExtras(JSON.parse(JSON.stringify(s)))).toEqual(s);
    expect(s.order!.year).toBeUndefined();
  });
  it("저장된 순서에 모르는 이름·겹친 이름이 있으면 버리고, 빠진 항목은 원래 차례로 뒤에 잇는다", () => {
    const s = readExtras({ on: {}, dates: [], order: { month: ["card", "nope", "card", "staff", "usable"], team: ["card"], week: 3 } });
    expect(s.order).toEqual({ month: ["card", "usable"] });
    expect([...extrasPanel(s, "month", m, ctx, { open: new Set(), readonly: false }).matchAll(/data-extra="(\w+)"/g)].map((x) => x[1])).toEqual(["card", "usable", "workload", "deadlines", "ended"]);
  });
  it("순서 바꾸기를 누르면 줄마다 위로·아래로가 나오고, 맨 위·맨 아래는 막힌다. 고를 항목이 없는 주간에는 칸이 없다", () => {
    const html = extrasPanel(readExtras(null), "month", m, ctx, { open: new Set(), readonly: false, ordering: true });
    expect(html.match(/data-ex-move="-1"/g)).toHaveLength(5); expect(html.match(/ disabled/g)).toHaveLength(2); expect(html).toContain("순서 바꾸기 끝내기");
    expect(extrasPanel(readExtras(null), "week", m, ctx, { open: new Set(), readonly: false, ordering: true })).toBe("");
  });
  it("인원: 회사 합계만, 급여에 들지 않은 것을 밝힌다", () => {
    const [, html] = chosenExtras(setExtra(readExtras(null), "staff", "year", true), "year", m, ctx)[0]!;
    expect(html).toContain("8.5명"); expect(html).toContain("임원 급여"); expect(html).toContain("3% 인상");
  });
  it("재작년 자료가 있으면 고객 변화와 인원에 재작년 칸이 앞에 붙는다", () => {
    const g = (n: number, now: number, before: number, before2: number) => ({ n, now, before, before2, names: n ? ["가"] : [] }), y = (heads: number) => ({ heads, total: 100_000_000, perHead: 3_000_000, months: 12, unknown: 0 });
    const x = { ...m, clientChange: { year: "2027", added: g(1, 100_000_000, 0, 0), kept: g(1, 0, 0, 0), gone: g(0, 0, 0, 0), old: g(1, 0, 0, 300_000_000), now: 100_000_000, before: 0, before2: 300_000_000, rest: { now: 0, before: 0, before2: 0 } },
      staffCost: { ...m.staffCost!, year: "2027", before: y(7), before2: y(6) } } as typeof m;
    const html = (id: "clients" | "staff") => chosenExtras(setExtra(readExtras(null), id, "year", true), "year", x, ctx)[0]![1];
    const c = html("clients"), s = html("staff"), at = (h: string) => ["2025년", "2026년", "2027년"].map((t) => h.indexOf(t));
    for (const h of [c, s]) { expect(at(h).every((i) => i >= 0)).toBe(true); expect(at(h)).toEqual([...at(h)].sort((p, q) => p - q)); }
    expect(c).toContain("작년부터 매출 없음"); expect(c).toContain("3억"); expect(s).toContain("6.0명");
  });
});
