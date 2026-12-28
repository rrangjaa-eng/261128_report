// 요약 글 초안을 쓸 때 볼 것: 아직 초안이 없는 지난 기간과, 그 기간의 일지. 가상 자료.
import { describe, expect, it } from "vitest";
import { briefNeed, briefSource } from "./briefSource";
import { emptyWorklog, type Entry, type Report, type Worklog } from "./model";

const t = "2099-03-05T01:00:00.000Z";
const en = (id: string, date: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "기타", kind: "정기", text: `일 ${id}`, qty: [], createdAt: t, updatedAt: t, ...x });
const W = (entries: Entry[], x: Partial<Worklog> = {}): Worklog => ({ ...emptyWorklog(), entries, ...x });
const file = (...briefs: unknown[]) => ({ version: 1, items: [], briefs }), brief = (kind: string, start: string) => ({ kind, start, at: t, sum: ["글"], topics: [], areas: {}, steps: [], open: [] });
const done = (kind: string, start: string) => ({ id: "r", kind, start, end: start, version: 1, items: [], edits: {}, generatedAt: t, confirmed: { at: t, html: "" } }) as unknown as Report;

describe("초안이 없는 지난 기간", () => {
  const wl = W([en("a", "2099-12-03"), en("b", "2100-01-04")]);
  it("지난달, 그리고 1·2월에는 지난해도. 일지가 없는 기간은 뺀다", () => {
    expect(briefNeed(file(), wl, "2100-01-02")).toEqual([{ kind: "month", start: "2099-12-01" }, { kind: "year", start: "2099-01-01" }]);
    expect(briefNeed(file(), wl, "2100-02-02")).toEqual([{ kind: "month", start: "2100-01-01" }, { kind: "year", start: "2099-01-01" }]);
    expect(briefNeed(file(), wl, "2100-03-02")).toEqual([]);
  });
  it("초안이 있거나 이미 확정한 보고는 다시 쓰지 않는다", () => {
    expect(briefNeed(file(brief("month", "2099-12-01")), wl, "2100-01-02")).toEqual([{ kind: "year", start: "2099-01-01" }]);
    expect(briefNeed(file(), { ...wl, reports: [done("year", "2099-01-01")] }, "2100-01-02")).toEqual([{ kind: "month", start: "2099-12-01" }]);
  });
});
it("기간 안의 일지만, 묶는 데 쓰는 칸만 준다. 지운 일지와 보고에 안 쓰는 것은 없다", () => {
  const x = briefSource(W([en("a", "2099-12-03", { detail: { cause: "까닭", action: "방법", result: "끝" } }), en("b", "2099-11-30"), en("c", "2099-12-05", { deleted: true })]), [{ date: "2099-12-10", deptCode: "1", deptName: "관리팀", account: "9", accountName: "잡이익", amount: 10, remark: "바람개비지원금_가나다" }], "month", "2099-12-01");
  expect(x).toEqual({ kind: "month", start: "2099-12-01", end: "2099-12-31", books: ["바람개비지원금"], entries: [{ id: "a", date: "2099-12-03", area: "기타", kind: "정기", text: "일 a", cause: "까닭", action: "방법", result: "끝" }] });
  expect(() => briefSource(W([]), [], "month", "2099-12-02")).toThrow("첫날");
});
