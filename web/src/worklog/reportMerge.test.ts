// 확정 전 보고서를 두 PC에서 따로 고친 뒤 합치기. 화면과 같은 길로 고친다: 고친 것마다 stampReport 로 때를 적는다(ui.ts setReport).
import { describe, expect, it } from "vitest";
import { copyReport, editLine, newReport, pickYear, regenerate, reportId, type YearPick } from "./draft";
import { digestFor, digestOf, takeDigest, type Digest } from "./digest";
import { digestAct } from "./digestPart";
import { emptyWorklog, storedReport, type Entry, type Report, type Worklog } from "./model";
import { stampReport } from "./reportMerge";
import { mergeWorklog } from "./store";

const T = (n: number) => `2099-03-10T00:00:${String(n).padStart(2, "0")}.000Z`;
const E = (id: string, date: string, text = `가상 업무 ${id}`): Entry => ({ id, date, text, kind: "이슈", area: "자금·지급", qty: [], createdAt: `${date}T00:00:00Z`, updatedAt: `${date}T00:00:00Z` });
const wl: Worklog = { ...emptyWorklog(), entries: ["1", "2", "3", "4"].map((n) => E(`e${n}`, `2099-02-0${n}`, ["임대료 정산", "보험 갱신", "차량 교체", "전산 점검"][+n - 1])) };
const start = (k: "month" | "year" = "year") => storedReport(newReport(wl, k, "2099-02-05", "r", T(0)));
const draft: Digest = { kind: "year", start: "2099-01-01", at: "2099-03-09T00:00:00.000Z", sum: ["첫째", "둘째"], topics: [{ name: "가", title: "가 제목", what: "가 한 일", ids: ["e1", "e2"] }, { name: "나", what: "나 한 일", ids: ["e3"] }], areas: { "자금·지급": "자금 일" }, steps: [{ id: "e1", text: "절차" }], open: [{ id: "e4", what: "남은 일", left: "확인" }] };
const shown = (r: Report): Report => { const { digest } = digestFor(r, [draft]); return digest ? { ...r, digest } : r; };
/** 화면이 저장하는 길. */
const put = (was: Report, next: Report, n: number) => storedReport(stampReport(shown(was), next, T(n)));
const fresh = (r: Report) => regenerate(r, wl, T(0)).report;
const line = (r: Report, i: number, text: string, n: number) => { const f = fresh(r); return put(r, editLine(f, f.items[i]!.key, text, T(n)), n); };
const pick = (r: Report, how: YearPick, n: number) => put(r, regenerate(pickYear(r, wl, how), wl, T(n)).report, n);
const dg = (r: Report, f: (d: Digest) => Digest, n: number, ok = !!r.digest?.ok) => put(r, takeDigest(r, f(digestFor(r, [draft]).digest!), T(n), ok), n);
const topic = (i: number, x: object) => (d: Digest): Digest => ({ ...d, topics: d.topics.map((t, j) => (j === i ? { ...t, ...x } : t)) });
/** 어느 쪽이 먼저 저장했든 결과가 같아야 한다. */
function both(a: Report, b: Report): Report {
  const [x, y] = [[a, b], [b, a]].map(([p, q]) => mergeWorklog({ ...wl, reports: [p!] }, { ...wl, reports: [q!] }).reports);
  expect(x).toEqual(y); expect(x).toHaveLength(1);
  expect(mergeWorklog({ ...wl, reports: x! }, { ...wl, reports: [a] }).reports).toEqual(x);   // 옛 쪽이 다시 와도 그대로
  return x![0]!;
}

describe("확정 전 보고서를 두 PC에서 고치면 양쪽이 다 남는다", () => {
  it("서로 다른 줄의 고친 문장", () => {
    const r = start(), m = both(line(r, 0, "한쪽 글", 1), line(r, 1, "다른 쪽 글", 2));
    expect(Object.values(m.edits).map((e) => e.text).sort()).toEqual(["다른 쪽 글", "한쪽 글"]);
    expect(m.items.map((x) => x.key).sort()).toEqual(Object.keys(m.edits).sort());
  });
  it("같은 줄은 나중에 고친 글, 원래대로 돌린 줄은 되살아나지 않는다", () => {
    const r = line(start(), 0, "처음 고침", 1), f = fresh(r), key = f.items[0]!.key;
    expect(both(line(r, 0, "먼저", 2), line(r, 0, "나중", 3)).edits[key]!.text).toBe("나중");
    const { [key]: _x, ...edits } = f.edits, back = put(r, { ...f, edits }, 5);
    expect(both(back, line(r, 1, "딴 줄", 4)).edits[key]).toBeUndefined();
    expect(both(back, line(r, 0, "그 뒤 고침", 6)).edits[key]!.text).toBe("그 뒤 고침");
  });
  it("연간에 실을 업무의 체크·풀기·차례", () => {
    const r = pick(pick(start(), { key: "e:e1", on: true }, 1), { key: "e:e2", on: true }, 2);
    const m = both(pick(r, { key: "e:e3", on: true }, 3), pick(r, { key: "e:e1", on: false }, 4));
    expect(m.picks).toEqual(["e:e2", "e:e3"]); expect(m.pickOff).toEqual(["e:e1"]);
    const moved = both(pick(r, { move: 0, to: 1 }, 3), pick(r, { key: "e:e4", on: true }, 4));
    expect(moved.picks).toEqual(["e:e2", "e:e1", "e:e4"]);
    expect(both(pick(r, "auto", 5), line(r, 0, "글", 6)).picks).toBeUndefined();
  });
  it("대표용 첫 장에 고른 업무는 역할마다", () => {
    const r = start("month"), duty = (x: Report["dutyPicks"], n: number) => put(r, { ...fresh(r), dutyPicks: x }, n);
    expect(both(duty({ 총무: ["e1"] }, 1), duty({ 회계: ["e2"] }, 2)).dutyPicks).toEqual({ 총무: ["e1"], 회계: ["e2"] });
  });
});

describe("요약 글은 칸마다 합친다", () => {
  it("처음 고칠 때부터: 손대지 않은 칸이 다른 PC에서 고친 칸을 덮지 않는다", () => {
    const r = start(), a = dg(r, topic(0, { title: "고친 제목" }), 1), b = dg(r, (d) => ({ ...topic(0, { what: "고친 한 일" })(d), sum: ["첫째", "고친 둘째"], areas: { "자금·지급": "고친 자금" } }), 2), m = digestOf(both(a, b))!;
    expect(m.topics[0]).toMatchObject({ name: "가", title: "고친 제목", what: "고친 한 일", ids: ["e1", "e2"] });
    expect(m.sum).toEqual(["첫째", "고친 둘째"]); expect(m.areas).toEqual({ "자금·지급": "고친 자금" }); expect(m.steps).toEqual(draft.steps); expect(m.open).toEqual(draft.open);
  });
  it("주제를 지운 쪽과 다른 주제를 고친 쪽 · 차례를 바꾼 쪽과 글을 고친 쪽", () => {
    const r = start(), del = dg(r, (d) => digestAct(d, { act: "del", at: "t.0" }, wl.entries), 1);
    expect(digestOf(both(del, dg(r, topic(1, { what: "나 고침" }), 2)))!.topics.map((t) => [t.name, t.what])).toEqual([["나", "나 고침"]]);
    const up = dg(r, (d) => digestAct(d, { act: "up", at: "t.1" }, wl.entries), 1);
    expect(digestOf(both(up, dg(r, topic(0, { what: "가 고침" }), 2)))!.topics.map((t) => [t.name, t.what])).toEqual([["나", "나 한 일"], ["가", "가 고침"]]);
  });
  it("지운 주제를 그 뒤에 다른 PC에서 고쳤으면 든 일지까지 통째로 남는다", () => {
    const r = start(), del = dg(r, (d) => digestAct(d, { act: "del", at: "t.0" }, wl.entries), 1), late = dg(r, topic(0, { what: "나중 고침" }), 2);
    expect(digestOf(both(del, late))!.topics[0]).toMatchObject({ name: "가", title: "가 제목", what: "나중 고침", ids: ["e1", "e2"] });
    expect(digestOf(both(dg(r, (d) => digestAct(d, { act: "del", at: "t.0" }, wl.entries), 3), late))!.topics.map((t) => t.name)).toEqual(["나"]);
  });
  it("양쪽이 더한 새 주제는 둘 다, 옮긴 일지는 한 주제에만", () => {
    const r = start(), add = (n: number) => dg(r, (d) => digestAct(d, { act: "add" }, wl.entries), n);
    expect(digestOf(both(add(1), add(2)))!.topics).toHaveLength(4);
    const move = dg(r, (d) => digestAct(d, { act: "in", at: "t.1", ids: ["e1"] }, wl.entries), 1);
    expect(digestOf(both(move, dg(r, topic(0, { what: "가 고침" }), 2)))!.topics.map((t) => [...t.ids].sort())).toEqual([["e2"], ["e1", "e3"]]);
  });
  it("확인한 표시와 다른 PC에서 고친 글이 함께 남고, 비운 칸은 비어 있다", () => {
    const r = start(), m = digestOf(both(dg(r, (d) => d, 1, true), dg(r, topic(0, { title: undefined }), 2)))!;
    expect(m.ok).toBe(T(1)); expect(m.topics[0]!.title).toBeUndefined();
  });
  it("새 초안으로 바꾼 것이 옛 초안을 고친 것보다 이긴다(두 초안을 섞지 않는다)", () => {
    const r = dg(start(), topic(0, { what: "고침" }), 1), next: Digest = { ...draft, at: "2099-03-11T00:00:00.000Z", topics: [{ name: "새것", ids: ["e4"] }], areas: {}, steps: [], open: [] };
    const m = digestOf(both(put(r, takeDigest(r, next, T(2), false), 2), dg(r, topic(1, { what: "옛것 고침" }), 3)))!;
    expect(m.topics.map((t) => t.name)).toEqual(["새것"]); expect(m.steps).toEqual([]);
  });
  it("줄 고치기 · 업무 고르기 · 요약 글을 PC마다 따로 해도 모두 남는다", () => {
    const r = start(), m = both(dg(line(r, 0, "줄 글", 1), topic(1, { mean: "뜻" }), 2), pick(r, { key: "e:e2", on: true }, 3));
    expect(Object.values(m.edits)[0]!.text).toBe("줄 글"); expect(m.picks).toEqual(["e:e2"]); expect(digestOf(m)!.topics[1]!.mean).toBe("뜻");
  });
});

describe("두 PC에서 같은 기간 보고서를 각각 만들어도 한 부다", () => {
  const make = (w: Worklog, n: number) => storedReport(newReport(w, "year", "2099-02-05", reportId(w, "year", "2099-01-01"), T(n)));
  it("새로 만든 초안과 다음 판 사본", () => {
    const m = both(line(make(wl, 1), 0, "한쪽", 2), line(make(wl, 3), 1, "다른 쪽", 4)); expect(Object.keys(m.edits)).toHaveLength(2);
    const done = { ...make(wl, 1), confirmed: { at: T(5), items: [], html: "x" } }, w = { ...wl, reports: [done] }, copy = (n: number) => copyReport(done, w, reportId(w, "year", done.start), T(n));
    expect(copy(6).version).toBe(2); expect(copy(6).id).toBe(copy(7).id); expect(copy(6).id).not.toBe(done.id);
  });
});
