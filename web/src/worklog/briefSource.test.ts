// 요약 글 초안을 쓸 때 볼 것: 아직 초안이 없는 지난 기간과, 그 기간의 일지. 가상 자료.
import { describe, expect, it } from "vitest";
import { briefNeed, briefSource } from "./briefSource";
import { emptyWorklog, type Entry, type Report, type Todo, type Worklog } from "./model";

const t = "2099-03-05T01:00:00.000Z";
const en = (id: string, date: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "기타", kind: "정기", text: `일 ${id}`, qty: [], createdAt: t, updatedAt: t, ...x });
const W = (entries: Entry[], x: Partial<Worklog> = {}): Worklog => ({ ...emptyWorklog(), entries, ...x });
const file = (...briefs: unknown[]) => ({ version: 1, items: [], briefs }), brief = (kind: string, start: string) => ({ kind, start, at: t, sum: ["글"], topics: [], areas: {}, steps: [], open: [] });
const done = (kind: string, start: string) => ({ id: "r", kind, start, end: start, version: 1, items: [], edits: {}, generatedAt: t, confirmed: { at: t, items: [], html: "" } }) as unknown as Report;

describe("초안이 없는 지난 기간", () => {
  const wl = W([en("a", "2099-12-03"), en("b", "2100-01-04")]);
  it("지난달, 그리고 1·2월에는 지난해도. 일지가 없는 기간은 뺀다", () => {
    expect(briefNeed(file(), wl, "2100-01-02")).toEqual([{ kind: "month", start: "2099-12-01" }, { kind: "year", start: "2099-01-01" }]);
    expect(briefNeed(file(), wl, "2100-02-02")).toEqual([{ kind: "month", start: "2100-01-01" }, { kind: "year", start: "2099-01-01" }]);
    expect(briefNeed(file(), wl, "2100-03-02")).toEqual([]);
  });
  const wrote = (w: Worklog, kind: "month" | "year", start: string) => ({ ...brief(kind, start), src: briefSource(w, [], kind, start).src });
  it("초안이 있거나, 확정했거나, 요약 글을 쓰지 않기로 한 보고는 나오지 않는다", () => {
    expect(briefNeed(file(wrote(wl, "month", "2099-12-01")), wl, "2100-01-02")).toEqual([{ kind: "year", start: "2099-01-01" }]);
    expect(briefNeed(file(), { ...wl, reports: [done("year", "2099-01-01")] }, "2100-01-02")).toEqual([{ kind: "month", start: "2099-12-01" }]);
    const { confirmed: _, ...open } = done("year", "2099-01-01"), off = { ...open, digest: { ...brief("year", "2099-01-01"), touched: t, off: true } } as unknown as Report;
    expect(briefNeed(file(), { ...wl, reports: [off] }, "2100-01-02")).toEqual([{ kind: "month", start: "2099-12-01" }]);
  });
  it("초안을 쓴 뒤 그 기간의 일지가 더해지거나 고쳐지거나 지워지면 다시 쓴다. 확정 전이면 언제까지나", () => {
    const f = file(wrote(wl, "month", "2099-12-01"), wrote(wl, "year", "2099-01-01")), both = [{ kind: "month", start: "2099-12-01" }, { kind: "year", start: "2099-01-01" }], [a, b] = wl.entries as [Entry, Entry];
    const need = (entries: Entry[], x: Partial<Worklog> = {}, day = "2100-06-02") => briefNeed(f, W([...entries, en("오월", "2100-05-02")], x), day).filter((r) => r.start < "2100");
    expect(need([a, b])).toEqual([]); expect(need([b, a])).toEqual([]);
    expect(need([a, b, en("늦음", "2099-12-31")])).toEqual(both); expect(need([{ ...a, detail: { result: "끝" } }, b])).toEqual(both);
    expect(need([a, b, en("앞달", "2099-11-01")])).toEqual([both[1]]);
    expect(need([{ ...a, updatedAt: "2100-06-01T00:00:00Z" }, b])).toEqual([]);   // 고친 때만 바뀐 것은 아니다
    const two = W([a, b, en("둘", "2099-12-04")]); expect(briefNeed(file(wrote(two, "month", "2099-12-01")), { ...two, entries: two.entries.map((e) => (e.id === "둘" ? { ...e, deleted: true } : e)) }, "2100-06-02")).toEqual([{ kind: "month", start: "2099-12-01" }]);
    expect(need([a, b, en("늦음", "2099-12-31")], { reports: [done("month", "2099-12-01")] })).toEqual([both[1]]);
  });
  it("일지 없이 끝낸 할 일도 일지처럼 본다: 더하거나 고치거나 지우면 다시 쓰고, 그것만 있는 달도 쓴다", () => {
    const td = (x: Partial<Todo> = {}): Todo => ({ id: "할일", title: "할 일만 끝냄", doneOn: "2099-12-09", createdAt: t, updatedAt: t, ...x }) as Todo, month = [{ kind: "month", start: "2099-12-01" }], need = (f: unknown, w: Worklog) => briefNeed(f, w, "2100-06-02");
    const none = W([en("a", "2099-12-03")]), one = { ...none, todos: [td()] }, was = file(wrote(none, "month", "2099-12-01")), now = file(wrote(one, "month", "2099-12-01"));
    expect(need(was, one)).toEqual(month); expect(need(now, one)).toEqual([]); expect(need(now, none)).toEqual(month); expect(need(now, { ...none, todos: [td({ title: "고침" })] })).toEqual(month);
    for (const x of [{ log: "off" as const }, { entryId: "a" }, { doneOn: "2099-11-30" }, { deleted: true as const }]) expect(need(was, { ...none, todos: [td(x)] })).toEqual([]);   // 보고서에 안 싣는 할 일
    expect(briefNeed(file(), W([], { todos: [td()] }), "2100-03-02").concat(briefNeed(file(), W([], { todos: [td()] }), "2100-01-02"))).toEqual([...month, { kind: "year", start: "2099-01-01" }]);
    expect(briefSource(one, [], "month", "2099-12-01").todos).toEqual([{ date: "2099-12-09", text: "할 일만 끝냄" }]);
  });
  it("지문 없이 적은 초안은 기간이 끝난 뒤 한 번 다시 쓴다", () => {
    const f = file(brief("year", "2099-01-01"), brief("month", "2099-12-01"));
    expect(briefNeed(f, W([en("a", "2099-12-03")]), "2099-12-31")).toEqual([]);
    expect(briefNeed(f, W([en("a", "2099-12-03")]), "2100-01-01")).toHaveLength(2);
  });
});
it("기간 안의 일지만, 묶는 데 쓰는 칸만 준다. 지운 일지와 보고에 안 쓰는 것은 없다", () => {
  const x = briefSource(W([en("a", "2099-12-03", { detail: { cause: "까닭", action: "방법", result: "끝" } }), en("b", "2099-11-30"), en("c", "2099-12-05", { deleted: true })]), [{ date: "2099-12-10", deptCode: "1", deptName: "관리팀", account: "9", accountName: "잡이익", amount: 10, remark: "바람개비지원금_가나다" }], "month", "2099-12-01");
  expect(x).toEqual({ kind: "month", start: "2099-12-01", end: "2099-12-31", src: expect.stringMatching(/^1-\w+-\w+$/), books: ["바람개비지원금"], todos: [], entries: [{ id: "a", date: "2099-12-03", area: "기타", kind: "정기", text: "일 a", cause: "까닭", action: "방법", result: "끝" }] });
  expect(() => briefSource(W([]), [], "month", "2099-12-02")).toThrow("첫날");
});
