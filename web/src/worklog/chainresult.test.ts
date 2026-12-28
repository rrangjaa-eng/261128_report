// 다음 할 일로 이어진 업무의 결과는 적은 일지마다 센다. 앞 일지의 결과가 뒤 일지의 결과·금액·남은 일을 가리지 않게(2026-12-28 코드 검토). 가상 자료만.
import { describe, expect, it } from "vitest";
import { aggregate, periodOf, shownIn, stateAt, units } from "./aggregate";
import { draftItems, priorityCheck } from "./draft";
import { lateNexts, monthMetrics, wrapUp } from "./measures";
import { emptyWorklog, type Entry, type Item, type Report, type Worklog } from "./model";
import { linked } from "./testkit";

const E = (id: string, date: string, detail: Entry["detail"] = {}, o: Partial<Entry> = {}): Entry => ({ id, date, area: "자금·지급", kind: "이슈", text: `${id} 일`, qty: [], detail, createdAt: `${date}T01:00:00Z`, updatedAt: `${date}T01:00:00Z`, ...o });
const kept = (amount: number) => ({ type: "돈을 지킴" as const, amount, basis: "요청서" });
const chain = (...es: Entry[]): Worklog => linked({ ...emptyWorklog(), entries: es }, ...es.map((e) => e.id));
const agg = (w: Worklog, kind: "week" | "month" | "year", d: string) => { const p = periodOf(kind, d); return aggregate(w, kind, p.start, p.end); };
const conf = (kind: "week" | "month", d: string, at: string, items: Item[]): Report => { const { start, end } = periodOf(kind, d); return { id: `r-${start}`, kind, start, end, version: 1, items, edits: {}, generatedAt: at, confirmed: { at, items, html: "" } }; };

describe("이어진 업무의 결과를 하나씩 센다", () => {
  const w = chain(E("가", "2099-03-03", { result: "첫 결과", resultDate: "2099-03-03", impact: kept(100) }), E("나", "2099-04-07", { result: "둘째 결과", resultDate: "2099-04-07", impact: kept(200) }));
  it("달마다 그 달 결과를 싣고, 금액도 하나씩 센다", () => {
    expect(agg(w, "month", "2099-03-01").achievements.map((u) => u.confirmedOn)).toEqual(["2099-03-03"]);
    expect(agg(w, "month", "2099-04-01").achievements.map((u) => u.confirmedOn)).toEqual(["2099-04-07"]);
    expect(agg(w, "year", "2099-04-01").achievements).toHaveLength(2);
    expect(monthMetrics(w, "2099-04-01", 2, "2099-05-01").map((m) => m.corrected)).toEqual([1, 1]);
  });
  it("앞 결과가 확정본에 실렸어도 뒤 결과는 실리고, 결과가 같은 일지에 두 번 실리지 않는다", () => {
    const x = { ...w, reports: [conf("month", "2099-03-01", "2099-04-01T00:00:00Z", [{ key: "w:e:가", sec: "2", text: "", refs: ["가"], res: ["가"] }])] };
    expect(agg(x, "month", "2099-04-01").achievements).toHaveLength(1);
    expect(shownIn(x, "month", "2099-04-01").entries).toEqual(new Set(["가"]));
  });
  it("늦게 적은 둘째 결과도 다음 보고에 한 줄로 실린다", () => {
    const late = chain(E("가", "2099-03-03", { result: "첫 결과", resultDate: "2099-03-03" }), E("나", "2099-03-10", { result: "둘째", resultDate: "2099-03-10" }, { updatedAt: "2099-04-02T01:00:00Z" }), E("다", "2099-03-11", { result: "셋째", resultDate: "2099-03-11" }, { updatedAt: "2099-04-03T01:00:00Z" }));
    const x = { ...late, reports: [conf("month", "2099-03-01", "2099-04-01T00:00:00Z", [{ key: "w:e:가", sec: "2", text: "", refs: ["가", "나", "다"], res: ["가"] }])] };
    const p = agg(x, "month", "2099-04-01"), lines = draftItems(x, "month", p.start, p.end).filter((i) => i.key.startsWith("l:"));
    expect(p.late).toHaveLength(2);
    expect(lines.map((i) => [i.key, i.res])).toEqual([["l:e:가", ["나", "다"]]]);
    expect(lines[0]!.text).toContain("둘째");
    expect(lines[0]!.text).toContain("셋째");
    expect(lines[0]!.text).not.toContain("첫 결과");
  });
  it("이 기간에 적은 일지의 결과는 그 업무 줄에 있으므로 늦은 결과 줄로 또 싣지 않는다", () => {
    const x = { ...chain(E("가", "2099-03-03"), E("나", "2099-04-04", { result: "됨", resultDate: "2099-03-10" })), reports: [conf("month", "2099-03-01", "2099-04-01T00:00:00Z", [])] };
    expect(draftItems(x, "month", "2099-04-01", "2099-04-30").filter((i) => i.res?.includes("나")).map((i) => i.key)).toEqual(["w:e:가"]);
  });
});

describe("앞 일지에 결과가 있어도 뒤에 남은 일은 남은 일이다", () => {
  const w0 = chain(E("가", "2099-03-03", { result: "됨", resultDate: "2099-03-03" }), E("나", "2099-03-04", { next: { what: "회신 확인", who: "", due: "2099-03-05" } }));
  it("기한 지난 다음 조치가 오늘에 뜬다", () => expect(lateNexts(w0, "2099-03-06").map((x) => x.what)).toEqual(["회신 확인"]));
  it("뒤 일지는 진행 중이고, 아직 안 끝난 일에 든다", () => {
    const of = (id: string) => stateAt(units(w0).find((u) => u.entries.some((e) => e.id === id))!, "2099-03-06");
    expect([of("가"), of("나")]).toEqual(["결과 확인", "진행 중"]);
    expect(wrapUp(w0, "2099-03-02", "2099-03-06").noResult.map((u) => u.title)).toEqual(["나 일"]);
  });
  it("뒤 일지에 결과를 적으면 앞 일지도 끝난 일이다", () => {
    const w = chain(E("가", "2099-03-03"), E("나", "2099-03-04", { result: "됨", resultDate: "2099-03-04" }));
    expect(units(w).map((u) => [u.key, u.entries.length, u.confirmedOn])).toEqual([["e:가", 2, "2099-03-04"]]);
  });
});

describe("사안 열쇠로 확정한 지난 보고", () => {
  const w = chain(E("가", "2099-03-03", { result: "됨", resultDate: "2099-03-03" }, { updatedAt: "2099-04-02T01:00:00Z" }), E("나", "2099-04-07"));
  it("그때 실린 결과를 다시 싣지 않는다", () => {
    const x = { ...w, reports: [conf("month", "2099-03-01", "2099-04-01T00:00:00Z", [{ key: "a:c:옛", sec: "2", text: "", refs: ["가"] }])] };
    expect(agg(x, "month", "2099-04-01").late).toEqual([]);
    expect(agg({ ...w, reports: [conf("month", "2099-03-01", "2099-04-01T00:00:00Z", [])] }, "month", "2099-04-01").late).toHaveLength(1);
  });
  it("지난 계획이 어떻게 됐는지도 그 일지로 찾는다", () => {
    const x = { ...w, reports: [conf("month", "2099-03-01", "2099-04-01T00:00:00Z", [{ key: "o:c:옛", sec: "5", text: "", refs: ["가"] }])] };
    expect(priorityCheck(x, agg(x, "month", "2099-04-01")).map((r) => [r.key, r.result])).toEqual([["e:가", "결과 확인"]]);
  });
});
