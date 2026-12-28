// 확정 전 보고서를 두 PC에서 따로 고친 뒤 합치기. 화면과 같은 길로 고친다: 고친 것마다 stampReport 로 때를 적는다(ui.ts setReport).
import { describe, expect, it } from "vitest";
import { confirm, copyReport, editLine, newReport, pickYear, regenerate, reportId, type YearPick } from "./draft";
import { blankDigest, digestFor, digestOf, takeDigest, type Digest, type ReportDigest } from "./digest";
import { digestAct, type DigestAct } from "./digestPart";
import { emptyWorklog, storedReport, type Entry, type Report, type Worklog } from "./model";
import { mergeDrafts, putReport, shownReport, stampReport } from "./reportMerge";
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
const line = (r: Report, i: number, text: string, n: number) => { const f = fresh(r); return put(r, editLine(f, f.items[i % f.items.length]!.key, text, T(n)), n); };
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
    expect(m.sum).toEqual(["첫째", "고친 둘째"]); expect(m.areas).toEqual({ "자금·지급": "고친 자금" }); expect(m.steps).toEqual([{ k: "0", ...draft.steps[0] }]); expect(m.open).toEqual([{ k: "0", ...draft.open[0] }]);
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

/** 요약 글을 단추로 고친다. */
const act = (r: Report, a: DigestAct, n: number) => dg(r, (d) => digestAct(d, a, wl.entries), n);
const read = (r: Report) => digestOf(r)!, names = (r: Report) => read(r).topics.map((t) => t.name);

describe("코드 검토(2026-12-28)에서 나온 경우", () => {
  it("I-1 앞 요약 문장을 비워도 뒤 문장이 당겨지지 않아 다른 PC에서 고친 문장이 제자리에 남는다", () => {
    const r = start(), m = read(both(dg(r, (d) => ({ ...d, sum: ["", "둘째"] }), 1), dg(r, (d) => ({ ...d, sum: ["첫째", "고친 둘째"] }), 2))); expect(m.sum).toEqual(["", "고친 둘째"]);
    expect(read(dg(r, (d) => ({ ...d, sum: ["첫째", ""] }), 1)).sum).toEqual(["첫째"]);
  });
  it("I-1 절차와 남은 일도 줄마다: 한쪽이 지우고 다른 쪽이 고치고 더한다", () => {
    const two: Digest = { ...draft, steps: [{ id: "e1", text: "절차 하나" }, { id: "e2", text: "절차 둘" }], open: [{ id: "e3", what: "일 하나", left: "" }, { id: "e4", what: "일 둘", left: "" }] };
    const r = put(start(), takeDigest(start(), two, T(1), false), 1);
    for (const [g, f] of [["s", "text"], ["o", "what"]] as const) {
      const key = g === "s" ? "steps" : "open", fix = dg(r, (d) => ({ ...d, [key]: d[key].map((x, i) => (i ? { ...x, [f]: "둘 고침" } : x)) }), 3);
      const m = read(both(act(r, { act: "del", at: `${g}.0` }, 2), act(fix, { act: "in", at: g, ids: ["e1"] }, 4)))[key] as readonly Record<string, unknown>[];
      expect(m.map((x) => x.id)).toEqual([g === "s" ? "e2" : "e4", "e1"]); expect(m[0]![f]).toBe("둘 고침");
    }
  });
  it("I-2 초안 없이 직접 쓴 글: 처음 저장부터 때가 있고, 다른 PC에 초안이 와 있어도 사라지지 않는다", () => {
    const r = start("month"), own = (f: (d: Digest) => Digest, n: number) => storedReport(stampReport(r, takeDigest(r, f(blankDigest("month", r.start)), T(n), false), T(n)));
    const a = own((d) => ({ ...d, sum: ["직접 쓴 요약"] }), 1), b = own((d) => ({ ...d, areas: { "자금·지급": "직접 쓴 분야" } }), 2); expect(a.cells?.["my/sum/0"]).toEqual({ at: T(1) });
    expect(read(both(a, b))).toMatchObject({ sum: ["직접 쓴 요약"], areas: { "자금·지급": "직접 쓴 분야" } });
    const came: Digest = { ...draft, kind: "month", start: r.start }, c = storedReport(stampReport({ ...r, digest: { ...came, touched: "" } }, takeDigest(r, topic(0, { what: "초안 고침" })(came), T(3), false), T(3)));
    const m = read(both(a, c)); expect(m.at).toBe(came.at); expect(m.sum).toEqual(["직접 쓴 요약", "둘째"]); expect(m.topics[0]!.what).toBe("초안 고침");
  });
  it("I-3 다른 주제로 옮긴 일지는, 옮겨 간 주제를 지운 뒤 옛 주제로 돌아오지 않는다", () => {
    const r = start(), moved = act(r, { act: "in", at: "t.1", ids: ["e1"] }, 1), gone = act(moved, { act: "del", at: "t.1" }, 2);
    expect(read(both(gone, dg(r, topic(0, { what: "가 고침" }), 3))).topics.map((t) => t.ids)).toEqual([["e2"]]);
    expect(read(both(gone, dg(moved, topic(1, { what: "나 고침" }), 3))).topics.map((t) => [t.name, t.ids])).toEqual([["가", ["e2"]], ["나", ["e1", "e3"]]]);
  });
  it("I-4 지운 주제를 다른 PC에서 그 뒤에 비우거나 일지를 뺐어도 되살아난다", () => {
    const r = start(), del = act(r, { act: "del", at: "t.0" }, 1);
    expect(names(both(del, dg(r, topic(0, { title: undefined }), 2)))).toEqual(["가", "나"]);
    expect(read(both(del, act(r, { act: "out", at: "t.0", ids: ["e1"] }, 2))).topics[0]).toMatchObject({ name: "가", ids: ["e2"] });
    expect(names(both(act(r, { act: "del", at: "t.0" }, 3), act(r, { act: "out", at: "t.0", ids: ["e1"] }, 2)))).toEqual(["나"]);
  });
  it("M-1 열쇠 없이 저장한 예전 글은 섞지 않고 나중에 고친 쪽을 통째로 쓴다", () => {
    const old = (n: number, topics: Digest["topics"]): Report => ({ ...start(), generatedAt: T(n), digest: { ...draft, topics, touched: T(n) } as ReportDigest });
    expect(read(both(old(1, [{ name: "가", ids: ["e1"] }]), old(2, [{ name: "나", ids: ["e3"] }, { name: "가", ids: ["e2"] }]))).topics.map((t) => [t.name, t.ids])).toEqual([["나", ["e3"]], ["가", ["e2"]]]);
  });
  it("M-2 업무를 풀었다 다시 체크하면 맨 뒤, 차례를 바꾼 것은 나중 것", () => {
    const r = pick(pick(pick(start(), { key: "e:e1", on: true }, 1), { key: "e:e2", on: true }, 2), { key: "e:e3", on: true }, 3);
    const again = pick(pick(r, { key: "e:e1", on: false }, 4), { key: "e:e1", on: true }, 5); expect(again.picks).toEqual(["e:e2", "e:e3", "e:e1"]);
    expect(both(again, line(r, 0, "글", 6)).picks).toEqual(["e:e2", "e:e3", "e:e1"]);
    expect(both(pick(r, { move: 2, to: 0 }, 6), pick(r, { move: 0, to: 2 }, 5)).picks).toEqual(pick(r, { move: 2, to: 0 }, 6).picks);
  });
  it("M-3 시계가 느린 PC에서 나중에 고친 것도 앞서 받은 것을 이긴다", () => {
    const fast = dg(line(start(), 0, "빠른 시계", 50), topic(0, { what: "빠른 시계" }), 50), f = fresh(fast), key = Object.keys(fast.edits)[0]!;
    const slow = dg(put(fast, editLine(f, key, "느린 시계", T(10)), 10), topic(0, { what: "느린 시계" }), 10), m = both(fast, slow);
    expect(m.edits[key]!.text).toBe("느린 시계"); expect(read(m).topics[0]!.what).toBe("느린 시계");
    const { [key]: _x, ...edits } = f.edits; expect(both(fast, put(fast, { ...f, edits }, 10)).edits[key]).toBeUndefined();
  });
  it("M-4 줄 열쇠만 바뀐 고친 문장은 원래 때를 지닌다", () => {
    const r = line(start(), 0, "한쪽 글", 5), key = Object.keys(r.edits)[0]!, f = fresh(r), e = f.edits[key]!, moved = put(r, { ...f, edits: { "w:딴열쇠": e } }, 9);
    expect(moved.edits["w:딴열쇠"]).toEqual(e); expect(moved.cells![`edit/${key}`]).toEqual({ at: e.at, del: true });
    expect(both(moved, line(r, 0, "그 사이 고침", 7)).edits[key]!.text).toBe("그 사이 고침");
  });
  it("M-4 다른 초안으로 바꾸면 앞 초안의 칸 기록은 버리고, 확정하면 기록을 모두 뗀다", () => {
    const r = act(dg(start(), topic(0, { what: "고침" }), 1), { act: "del", at: "t.1" }, 2); expect(r.hold).toBeDefined(); expect(Object.keys(r.cells!)).toContain("dg/t/1");
    const next = put(r, takeDigest(r, { ...draft, at: "2099-03-11T00:00:00.000Z" }, T(3), false), 3); expect(next.hold).toBeUndefined(); expect(Object.keys(next.cells ?? {}).filter((k) => k.startsWith("dg/"))).toEqual(["dg/touched"]);   // 새 초안으로 바꾼 때만
    const done = stampReport(r, confirm(fresh(r), "문서", T(4)), T(4)); for (const k of ["cells", "hold", "seen"]) expect(done).not.toHaveProperty(k); expect(done.confirmed!.html).toBe("문서");
  });
  it("M-4 만든 때와 고친 때는 나중 것, 「쓰지 않기」와 「확인했음」은 나중에 누른 것", () => {
    const r = start(), off = (n: number, x = r) => put(x, takeDigest(x, digestFor(x, [draft]).digest!, T(n), false, true), n), m = both(line(r, 0, "글", 1), pick(r, { key: "e:e2", on: true }, 7)); expect(m.generatedAt).toBe(T(7));
    expect(read(both(off(3), dg(r, topic(0, { what: "고침" }), 4)))).toMatchObject({ off: true, touched: T(4) }); expect(read(both(off(3), dg(r, (d) => d, 5, true)))).toMatchObject({ ok: T(5) });
    expect(read(both(off(6), dg(r, (d) => d, 5, true)))).toMatchObject({ off: true }); expect(read(both(off(6), dg(r, (d) => d, 5, true)))).not.toHaveProperty("ok");
  });
  it("M-4 칸마다의 때가 없던 저장본끼리는 대표용 첫 장을 저장한 때(dutyAt)도 본다", () => {
    const old = (n: number, ids: string[], dutyAt?: string) => ({ ...start("month"), generatedAt: T(n), dutyPicks: { 총무: ids }, ...(dutyAt ? { dutyAt } : {}) }) as Report;
    expect(both(old(3, ["e1"]), old(2, ["e2"])).dutyPicks).toEqual({ 총무: ["e1"] }); expect(both(old(3, ["e1"]), old(2, ["e2"], T(5))).dutyPicks).toEqual({ 총무: ["e2"] });
  });
  it("M-5 화면이 저장하는 길(putReport)이 받은 초안과 견주어 고친 칸에만 때를 적는다", () => {
    const r = start(), x = takeDigest(fresh(r), topic(0, { what: "고침" })(draft), T(3), false), out = putReport({ ...wl, reports: [r] }, x, [draft], T(3)).reports;
    expect(out).toHaveLength(1); expect(out[0]!.items).toEqual([]); expect(out[0]!.cells).toEqual({ "dg/f/t/0/what": { at: T(3) }, "dg/t/0": { at: T(3) }, "dg/touched": { at: T(3), del: true } });
    expect(putReport(wl, newReport(wl, "week", "2099-02-05", "새", T(1)), [], T(1)).reports.map((y) => y.id)).toEqual(["새"]);
  });
});

describe("두 번째 코드 검토(2026-12-28)에서 나온 경우", () => {
  const off = (r: Report, n: number) => { const was = shown(r); return put(r, takeDigest(was, digestOf(was)!, T(n), false, true), n); };
  it("「쓰지 않기」는 보고서에 대한 것이라 다른 PC가 더 나중 초안을 고쳤어도 풀리지 않는다. 그 뒤 「확인했음」이나 「다시 쓰기」를 누르면 풀린다", () => {
    const r = start(), newer = (n: number, ok = false) => { const { digest: _d, ...none } = fresh(r), was = shownReport(none, [later2]); return storedReport(stampReport(was, takeDigest(was, topic(0, { what: "새 초안 고침" })(digestOf(was)!), T(n), ok), T(n))); };
    expect(read(both(off(r, 3), newer(5)))).toMatchObject({ off: true, at: later2.at }); expect(read(both(off(r, 3), newer(5, true)))).not.toHaveProperty("off"); expect(read(both(off(r, 6), newer(5, true)))).toHaveProperty("off");
    const x = off(r, 3); expect(read(both(x, put(x, takeDigest(x, digestOf(x)!, T(4), false), 4)))).not.toHaveProperty("off");
  });
  it("뺀 줄이 있을 때 남기는 줄 표시는 어떤 차례로 합쳐도 같다", () => {
    const f = fresh(start()), key = f.items[0]!.key, other = f.items.find((x) => x.refs[0] !== f.items[0]!.refs[0])!.key, hide = (r: Report, k: string, n: number, h: boolean) => put(r, editLine(fresh(r), k, "글", T(n), h), n);
    const a = hide(start(), key, 1, true), b = hide(a, key, 2, false), c0 = hide(start(), other, 3, true), c = { ...c0, items: c0.items.filter((x) => x.key === other) };
    expect(both(both(a, b), c)).toEqual(both(a, both(b, c)));
  });
});

/** 배포 전에 열어 둔 옛 창이 요약 글을 고친 것: 열쇠(k)는 버리고, 모르는 칸(cells·hold)은 그대로 되돌려 준다. */
const oldWindow = (r: Report, f: (d: Digest) => Digest, n: number): Report => {
  const { ok: _ok, off, ...d } = f(digestOf(shown(r))!) as ReportDigest, bare = <R extends { k?: string }>(xs: R[]) => xs.map(({ k: _k, ...x }) => x);
  return { ...r, digest: { ...d, topics: bare(d.topics), steps: bare(d.steps), open: bare(d.open), touched: T(n), ...(off ? { off } : {}) } as ReportDigest };
};
describe("세 번째 코드 검토(2026-12-28)에서 나온 경우", () => {
  const off = (r: Report, n: number) => { const was = shown(r); return put(r, takeDigest(was, digestOf(was)!, T(n), false, true), n); };
  it("확인한 보고서에서 다른 PC가 글만 고친 것은 「확인했음」을 누른 것이 아니다: 「쓰지 않기」가 남는다", () => {
    const r = dg(start(), (d) => d, 1, true); expect(read(r).ok).toBe(T(1));
    expect(read(both(off(r, 7), dg(r, topic(0, { what: "나중 고침" }), 8)))).toMatchObject({ off: true, topics: [{ what: "나중 고침" }, {}] });
  });
  it("「쓰지 않기」를 모른 채 새 초안으로 바꿔도 「쓰지 않기」는 남는다. 같은 보고서에서 이어 눌렀을 때만 풀린다", () => {
    const r = dg(start(), topic(0, { what: "고침" }), 1), swap = (x: Report, n: number) => put(x, takeDigest(x, later2, T(n), false), n);
    expect(read(both(off(r, 7), swap(r, 9)))).toMatchObject({ off: true, at: later2.at }); expect(read(swap(off(r, 7), 9))).not.toHaveProperty("off");
  });
  it("예전 저장본을 고치거나 합쳐도 손대지 않은 칸의 때를 칸마다 적지 않는다", () => {
    const big = { ...draft, topics: [{ name: "가", what: "가 한 일", ids: Array.from({ length: 300 }, (_, i) => `n${i}`) }] } as Digest, r: Report = { ...start(), digest: { ...big, touched: T(1) } };
    const edit = (n: number, x: object) => put(r, takeDigest(r, topic(0, x)(digestOf(r)!), T(n), false), n), a = edit(3, { what: "고침" }), b = edit(4, { title: "제목" });
    for (const x of [a, b, both(a, b)]) expect(Object.keys(x.cells!).length).toBeLessThan(12);
    expect(read(both(a, b)).topics[0]).toMatchObject({ what: "고침", title: "제목" }); expect(read(both(a, b)).topics[0]!.ids).toHaveLength(300);
  });
  it("옛 창에서 고친 글은 섞지 않는다: 그 글이 통째로 남고, 지운 주제의 일지가 다른 주제에 붙지 않는다", () => {
    const r = act(dg(start(), topic(0, { what: "고침" }), 1), { act: "del", at: "t.0" }, 2), old = oldWindow(r, topic(0, { what: "옛 창에서 고침" }), 6), m = read(both(old, line(r, 0, "딴 줄", 5)));
    expect(m.topics.map((t) => [t.name, t.what, t.ids])).toEqual([["나", "옛 창에서 고침", ["e3"]]]);
    const next = dg(old, (d) => ({ ...d, sum: ["그 뒤 고침"] }), 7); expect(read(both(old, next))).toMatchObject({ sum: ["그 뒤 고침"], topics: [{ what: "옛 창에서 고침" }] });
  });
  it("옛 창에서 주제 없이 요약 문장만 고친 것도 알아본다", () => {
    const r = dg(start(), (d) => ({ ...d, topics: [], steps: [], open: [], sum: ["처음"] }), 1), old = oldWindow(r, (d) => ({ ...d, sum: ["옛 창"] }), 6);
    expect(read(both(old, dg(r, (d) => ({ ...d, sum: ["앞서 고침"] }), 5))).sum).toEqual(["옛 창"]);
  });
  it("직접 쓴 주제와 초안 주제가 섞인 보고서를 옛 창이 고쳐도, 직접 쓴 주제가 둘이 되거나 지운 것이 돌아오지 않는다", () => {
    const mix = both(wrote((d) => ({ ...d, topics: [{ name: "내 주제", ids: ["e4"], k: "@e4" }] }), 1), from(draft, topic(0, { what: "고침" }), 2)), other = line(mix, 0, "딴 줄", 5), names = (r: Report) => read(r).topics.map((t) => t.name).sort();
    expect(names(mix)).toEqual(["가", "나", "내 주제"]);
    expect(names(both(oldWindow(mix, (d) => ({ ...d, sum: ["옛 창"] }), 6), other))).toEqual(["가", "나", "내 주제"]);
    expect(names(both(oldWindow(mix, (d) => ({ ...d, topics: d.topics.filter((t) => t.name !== "내 주제") }), 6), other))).toEqual(["가", "나"]);
  });
  it("예전 글에 체크만 해도 그 뒤 옛 창에서 고친 글로 보지 않는다", () => {
    const { digest: _d, ...none } = start(), r: Report = { ...none, digest: { ...draft, touched: T(1) } as ReportDigest }, a = pick(r, { key: "e:e1", on: true }, 2);
    expect(read(both(a, dg(start(), topic(0, { what: "새 창" }), 3))).topics[0]!.what).toBe("새 창");
  });
});

/** 되풀이해도 같은 난수. */
function dice(seed: number) { let s = seed; return (n: number) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; }; }
const later2: Digest = { ...draft, at: "2099-03-20T00:00:00.000Z", sum: ["새 첫째", "새 둘째"] };
/** 받은 초안 없이 직접 쓰기 시작한 보고서. */
const wrote = (f: (d: Digest) => Digest, n: number): Report => { const r = fresh(start()); const { digest: _d, ...none } = r; return storedReport(stampReport(none, takeDigest(none, f(blankDigest("year", r.start)), T(n), false), T(n))); };
/** 받은 초안 d 를 고친 보고서. */
const from = (x: Digest, f: (d: Digest) => Digest, n: number): Report => { const { digest: _d, ...none } = fresh(start()), was = shownReport(none, [x]); return storedReport(stampReport(was, takeDigest(was, f(digestOf(was)!), T(n), false), T(n))); };
describe("직접 쓴 글과 서로 다른 초안 둘이 PC 세 대에 따로 있을 때", () => {
  const own = wrote((d) => ({ ...d, sum: ["직접 쓴 첫째"], areas: { 기타: "직접 쓴 분야" } }), 5), a = from(draft, (d) => ({ ...d, sum: ["앞 초안 고침", d.sum[1]!] }), 9), b = from(later2, (d) => ({ ...d, sum: [d.sum[0]!, "새 초안 고침"] }), 7);
  const all = (x: Report, y: Report, z: Report) => [both(both(x, y), z), both(x, both(y, z)), both(both(x, z), y)];
  it("어떤 차례로 합쳐도 직접 쓴 글과 나중 초안이 남고, 앞 초안의 글은 남지 않는다", () => {
    for (const m of all(own, a, b)) expect(read(m)).toMatchObject({ at: later2.at, sum: ["직접 쓴 첫째", "새 초안 고침"], areas: { 기타: "직접 쓴 분야" } });
  });
  it("직접 쓴 글을 새 초안으로 바꾸면, 다른 PC의 직접 쓴 글이 되돌아오지 않는다", () => {
    const was = fresh(own), swapped = put(own, takeDigest(was, later2, T(8), false), 8);
    expect(read(both(swapped, own)).sum).toEqual(later2.sum);
  });
  it("직접 쓴 글을 확인했어도 함께 실린 초안까지 확인한 것이 되지 않는다", () => {
    const ok = wrote((d) => ({ ...d, sum: ["직접"] }), 5), done = dg(ok, (d) => d, 6, true); expect(read(done).ok).toBe(T(6));
    expect(read(both(done, a))).not.toHaveProperty("ok");
  });
});

/** 이 고침 앞에 저장한 보고서: 칸마다의 때도, 요약 글의 열쇠도 없다. */
const oldOne = (d: (n: number) => number, n: number): Report => {
  const pick = <T,>(xs: T[]) => xs.filter(() => d(2)), picks = pick(["e:e3", "e:e1", "e:e2"]), f = fresh(start()), i = f.items[d(3)]!, topics = pick(draft.topics.map((t) => ({ ...t, what: `옛 글 ${d(3)}` })));
  return storedReport({ ...f, generatedAt: T(d(4)), ...(picks.length ? { picks, pickOff: ["e:e4"] } : {}), ...(d(2) ? { dutyPicks: { 총무: [`e${d(4) + 1}`] } } : {}), ...(d(2) ? { edits: { [i.key]: { text: `옛 고침 ${n}`, orig: i.text, at: T(d(4)) } } } : {}),
    ...(d(3) ? { digest: { ...[draft, blankDigest("year", start().start), later2][d(3)]!, topics, sum: [`옛 문장 ${d(3)}`], touched: T(d(4) + 1), ...(d(3) ? {} : { ok: T(1) }), ...(d(5) ? {} : { off: true as const }) } as ReportDigest } : {}) });
};
describe.each([["같은 초안", 0], ["직접 쓴 글과 서로 다른 초안 둘", 1], ["칸마다의 때가 없는 예전 저장본", 2], ["예전 저장본과 새것", 3], ["배포 전에 열어 둔 옛 창", 4]] as const)("여러 PC에서 아무렇게나 고치고 아무 차례로 합쳐도 같은 보고서가 된다: %s", (_n, mixed) => it.each([0, 1, 2, 3, 4, 5])("%i", (part) => {
  for (let seed = part * 50 + 1; seed <= part * 50 + 50; seed++) {
    const d = dice(seed), pcs = mixed === 4 ? [start(), d(2) ? wrote((x) => ({ ...x, topics: [{ name: "내 주제", ids: ["e1", "e4"], k: "@e1" }] }), 1) : start(), d(2) ? oldOne(d, 1) : start()] : mixed === 3 ? [oldOne(d, 1), d(2) ? oldOne(d, 2) : wrote((x) => ({ ...x, sum: ["직접"] }), 1), from([draft, later2][d(2)]!, topic(0, { what: "고침" }), 1)] : mixed === 2 ? [oldOne(d, 1), oldOne(d, 2), oldOne(d, 3)] : mixed ? [wrote((x) => ({ ...x, sum: ["직접"], topics: [{ name: "내 주제", ids: ["e1", "e4"], k: "@e1" }] }), 1), from(draft, topic(0, { what: "고침" }), 1), from(later2, topic(1, { what: "새 고침" }), 1)] : [start(), start(), start()]; let n = 1;
    const acts: ((r: Report, n: number) => Report)[] = [
      (r, n) => line(r, d(4), `글 ${n}`, n), (r, n) => pick(r, { key: `e:e${d(4) + 1}`, on: d(2) === 0 }, n), (r, n) => (r.picks && r.picks.length > 1 ? pick(r, { move: 0, to: 1 }, n) : r),
      (r, n) => dg(r, topic(d(3), { [["title", "what", "mean"][d(3)]!]: d(3) ? `글 ${n}` : undefined }), n), (r, n) => dg(r, (x) => ({ ...x, sum: [d(2) ? `문장 ${n}` : "", x.sum[1] ?? ""] }), n),
      (r, n) => act(r, { act: "del", at: `t.${d(3)}` }, n), (r, n) => act(r, { act: "up", at: "t.1" }, n), (r, n) => act(r, { act: "in", at: `t.${d(2)}`, ids: [`e${d(4) + 1}`] }, n), (r, n) => act(r, { act: "out", at: "t.0", ids: [`e${d(4) + 1}`] }, n),
      (r, n) => (d(4) ? r : put(r, takeDigest(shown(r), digestOf(shown(r))!, T(n), false, true), n)), (r, n) => act(r, { act: "add" }, n), (r, n) => act(r, { act: "in", at: "s", ids: [`e${d(4) + 1}`] }, n), (r, n) => act(r, { act: "del", at: "s.0" }, n), (r, n) => act(r, { act: "del", at: "o.0" }, n), (r, n) => dg(r, (x) => x, n, d(2) === 0),
      (r, n) => { const f = fresh(r); return put(r, editLine(f, f.items[d(f.items.length)]!.key, "", T(n), d(3) > 0), n); }, (r, n) => put(r, { ...fresh(r), dutyPicks: { ...r.dutyPicks, [["총무", "회계"][d(2)]!]: [`e${d(4) + 1}`] } }, n),
      (r, n) => (d(6) ? r : put(r, takeDigest(r, { ...draft, at: "2099-03-11T00:00:00.000Z", sum: ["새 초안"] }, T(n), false), n)),
      ...(mixed === 4 ? [1, 2, 3].map(() => (r: Report, n: number) => oldWindow(r, d(2) ? (x) => ({ ...x, sum: [`옛 창 ${n}`] }) : (x) => ({ ...x, topics: x.topics.slice(d(2)) }), n)) : []),
    ];
    for (let i = 0; i < 18; i++) { const p = d(3); if (d(5) === 0) pcs[p] = mergeDrafts(pcs[p]!, pcs[d(3)]!); else pcs[p] = acts[d(acts.length)]!(pcs[p]!, Math.max(1, n++ - d(3))); }   // 가끔 중간에 맞추고, 시계도 조금씩 어긋난다
    const [a, b, c] = pcs as [Report, Report, Report], m = mergeDrafts(mergeDrafts(a, b), c);
    for (const x of [mergeDrafts(a, mergeDrafts(b, c)), mergeDrafts(c, mergeDrafts(b, a)), mergeDrafts(mergeDrafts(c, a), b), mergeDrafts(m, a), mergeDrafts(b, m), mergeDrafts(m, m)]) expect(x, `${seed}`).toEqual(m);
  }
}));
