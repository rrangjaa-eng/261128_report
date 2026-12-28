// 저장하는 보고서의 크기: 확정 전에는 줄 글을 저장하지 않는다(사용자 2026-12-28 「사이트 움직임이 왜 이렇게 느린데?」). 가상 자료.
import { describe, expect, it } from "vitest";
import { confirm, editLine, freshReport, isNewIn, lines, newReport, orphanEdits } from "./draft";
import { emptyWorklog, readWorklog, storedReport, type Entry, type Report, type Worklog } from "./model";
import { buildHtml } from "./paper";

const T = "2099-03-05T01:00:00Z", NOW = "2099-12-28T01:00:00Z";
const E = (id: string, date: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, kind: "개선", date, area: "기타", text, qty: [], createdAt: T, updatedAt: T, ...x });
const wl: Worklog = { ...emptyWorklog(), entries: Array.from({ length: 80 }, (_, i) => E(`n${i}`, `2099-03-${String(1 + (i % 28)).padStart(2, "0")}`, `업무 ${String.fromCharCode(0xac00 + i * 28)}`)) };
const size = (r: Report) => JSON.stringify(r.items).length, kinds = ["day", "week", "month", "year"] as const;
const keyOf = (r: Report, id: string) => r.items.find((x) => /^[ws]:/.test(x.key) && x.refs.includes(id))!.key;

describe("확정 전 보고서는 줄을 저장하지 않고 볼 때 만든다", () => {
  it.each(kinds)("%s: 저장한 것에서 다시 연 문서가 꼭 같다", (k) => {
    const r = newReport(wl, k, "2099-03-05", "r", T), s = storedReport(r); expect(s.items).toEqual([]);
    const back = freshReport(s, wl, NOW); expect(back.items).toEqual(r.items); expect(buildHtml(back, wl, "2099-12-28", true)).toBe(buildHtml(r, wl, "2099-12-28", true));
  });
  it("예전에 줄까지 저장한 것도 읽을 때 덜어 낸다. 확정본은 그대로", () => {
    const r = newReport(wl, "year", "2099-03-05", "r", T), done = confirm(r, "문서", NOW), got = readWorklog({ ...wl, reports: [r, { ...done, id: "c" }] })!.reports;
    expect(got[0]!.items).toEqual([]); expect(got[1]).toEqual({ ...done, id: "c" });
  });
  it("고친 줄은 근거 일지까지 남아, 열쇠가 바뀌어도 고친 글이 따라간다", () => {
    // 월간은 같은 글의 일지를 한 줄로 모으고 열쇠는 첫 일지다: 더 앞날의 같은 일을 적으면 열쇠가 바뀐다.
    let r = newReport(wl, "month", "2099-03-05", "r", T); const k = keyOf(r, "n3"); r = storedReport(editLine(r, k, "고친 글", NOW)); expect(r.items.map((x) => x.key)).toEqual([k]);
    const more = { ...wl, entries: [...wl.entries, E("앞", "2099-03-01", wl.entries[3]!.text)] }, f = freshReport(r, more, NOW);
    expect(keyOf(f, "n3")).not.toBe(k); expect(lines(f).filter((l) => l.text === "고친 글").map((l) => l.item.key)).toEqual([keyOf(f, "n3")]); expect(orphanEdits(f)).toEqual([]);
  });
  it("뺀 줄이 있으면 모든 줄의 근거 번호는 남긴다(글은 비움): 빼지 않은 줄과 한 줄로 모이면 뺀 것이 옮겨 가지 않게", () => {
    const r = newReport(wl, "year", "2099-03-05", "r", T), s = storedReport(editLine(r, keyOf(r, "n3"), "", NOW, true));
    expect(s.items.map((x) => [x.key, x.refs])).toEqual(r.items.map((x) => [x.key, x.refs])); expect(size(s)).toBeLessThan(size(r)); expect(lines(freshReport(s, wl, NOW)).filter((l) => l.hidden)).toHaveLength(lines(freshReport(editLine(r, keyOf(r, "n3"), "", NOW, true), wl, NOW)).filter((l) => l.hidden).length);
  });
  it("「새 항목」은 초안을 저장한 뒤에 적은 일지의 줄", () => {
    const s = storedReport(newReport(wl, "week", "2099-03-05", "r", T)), more = { ...wl, entries: [...wl.entries, E("새", "2099-03-05", "나중에 적은 업무", { createdAt: NOW })] };
    const xs = lines(freshReport(s, more, NOW), isNewIn(s, more)); expect(xs.filter((l) => l.state === "새 항목").map((l) => l.item.refs)).toEqual([["새"]]);
  });
  it("다른 기기에서 먼저 적고 늦게 합쳐진 일지, 적은 때를 지난 날로 가져온 일지에도 「새 항목」이 붙는다", () => {
    for (const k of kinds) {
      const s = storedReport(newReport(wl, k, "2099-03-05", "r", NOW)), more = { ...wl, entries: [...wl.entries, E("늦음", "2099-03-05", "먼저 적은 업무", { createdAt: "2099-01-01T00:00:00Z" })] };
      const got = lines(freshReport(s, more, NOW), isNewIn(s, more)).filter((l) => l.state === "새 항목").map((l) => l.item.refs); expect(got.every((x) => x.includes("늦음")), k).toBe(true); expect(got.length, k).toBeGreaterThan(0);
      expect(lines(freshReport(s, wl, NOW), isNewIn(s, wl)).some((l) => l.state === "새 항목"), k).toBe(false);
    }
  });
  it("끝낸 할 일로만 된 줄: 보고서를 저장한 뒤에 끝냈으면 「새 항목」, 저장하기 전에 끝냈으면 아니다", () => {
    const td = (id: string, done = true) => ({ id, title: `할 일 ${id}`, createdAt: T, updatedAt: T, ...(done ? { doneOn: "2099-03-05", doneAt: T } : { date: "2099-03-05" }) }), w = (...todos: unknown[]) => ({ ...wl, todos }) as Worklog;
    for (const k of ["week", "year"] as const) { const s = storedReport(newReport(w(td("전"), td("뒤", false)), k, "2099-03-05", "r", T)), now = w(td("전"), td("뒤")); expect(lines(freshReport(s, now, NOW), isNewIn(s, now)).filter((l) => l.state === "새 항목").map((l) => l.item.refs), k).toEqual([["뒤"]]); }
  });
  it("줄을 적어 두지 않은 예전 저장본은 적은 때로 가린다", () => {
    const { seen: _, ...s } = storedReport(newReport(wl, "week", "2099-03-05", "r", T)), more = { ...wl, entries: [...wl.entries, E("새", "2099-03-05", "나중에 적은 업무", { createdAt: NOW })] };
    expect(lines(freshReport(s, more, NOW), isNewIn(s, more)).filter((l) => l.state === "새 항목").map((l) => l.item.refs)).toEqual([["새"]]);
  });
});
