// 사안 없애기(사용자 카드 2026-12-28 「사안 없애기」): 읽을 때 한 곳(model.ts readWorklog)에서 풀고, 일지·할 일은 그대로 남긴다.
import { mergeWorklog } from "./store";
import { describe, expect, it } from "vitest";
import { readWorklog } from "./model";
import { copyReport, freshReport, lines, yearWorks } from "./draft";

const T = "2026-12-01T00:00:00.000Z";
const e = (id: string, x: object = {}) => ({ id, date: "2026-12-01", area: "회계·증빙", text: `${id} 일`, qty: [], caseId: null, createdAt: T, updatedAt: T, ...x });
const c = (id: string, x: object = {}) => ({ id, title: `${id} 묶음`, area: "회계·증빙", createdAt: T, updatedAt: T, ...x });
const raw = (x: object) => ({ version: 1, entries: [], cases: [], reports: [], todos: [], ...x });
const read = (x: object) => readWorklog(raw(x))!;

describe("예전 사안 풀기", () => {
  it("사안만 없어지고 일지·할 일은 수도 글도 고친 시각도 그대로다", () => {
    const w = read({ cases: [c("c1"), c("c2", { deleted: true })], entries: [e("a", { caseId: "c1" }), e("b", { caseId: "c2" }), e("d")], todos: [{ id: "t", title: "할 일", caseId: "c1", createdAt: T, updatedAt: T }] });
    expect(w.cases).toEqual([]);
    expect(w.entries.map((x) => [x.id, x.text, x.updatedAt])).toEqual([["a", "a 일", T], ["b", "b 일", T], ["d", "d 일", T]]);
    expect(w.todos.map((x) => x.title)).toEqual(["할 일"]);
    expect(JSON.stringify(w)).not.toContain("caseId");
  });

  it("사안을 따르던 업무 구분은 일지에 옮겨 적는다(요청·이슈, 개선 건수가 줄지 않게)", () => {
    const w = read({ cases: [c("이", {}), c("개", { kind: "개선" })], entries: [e("1", { caseId: "이" }), e("2", { caseId: "개", kind: "정기" }), e("3", { caseId: "개", kind: "이슈" }), e("4", { kind: "정기" }), e("5")] });
    expect(w.entries.map((x) => x.kind)).toEqual(["이슈", "개선", "이슈", "정기", undefined]);
  });

  it("끝낸 사안의 일지는 끝난 채로 남는다. 결과가 있거나 다음 할 일이 열린 일지는 그대로", () => {
    const w = read({ cases: [c("c", { endedOn: "2026-12-05" })], entries: [e("1", { caseId: "c" }), e("2", { caseId: "c", detail: { result: "맞춤" } }), e("3", { caseId: "c", endedOn: "2026-12-02" }), e("4", { caseId: "c", detail: { next: { what: "확인", who: "", due: "" } } })],
      todos: [{ id: "t", title: "확인", fromEntry: "4", createdAt: T, updatedAt: T }] });
    expect(w.entries.map((x) => x.endedOn)).toEqual(["2026-12-05", undefined, "2026-12-02", undefined]);
  });

  it("사안에서 온 까닭 글(분야·구분)은 지운다", () => {
    const w = read({ cases: [c("c")], entries: [e("1", { caseId: "c", areaWhy: "사안 「c 묶음」의 분야", kindWhy: "사안 「c 묶음」", kind: "이슈" }), e("2", { areaWhy: "근거 번호(전표)", kindWhy: "평소 하는 일" })] });
    expect(w.entries.map((x) => [x.areaWhy, x.kindWhy])).toEqual([[undefined, undefined], ["근거 번호(전표)", "평소 하는 일"]]);
  });

  it("다시 읽어도 같고, 배포 전 화면이 사안을 다시 써도 또 풀린다", () => {
    const once = read({ cases: [c("c")], entries: [e("1", { caseId: "c" })] });
    expect(readWorklog(once)).toEqual(once);
    expect(readWorklog({ ...once, cases: [c("c")], entries: once.entries.map((x) => ({ ...x, caseId: "c" })) })).toEqual(once);
  });

  it("사안을 끝내기 전 사본과 합쳐도 끝낸 날이 남는다", () => {
    const at = (endedOn?: string) => read({ cases: [c("c", endedOn ? { endedOn } : {})], entries: [e("1", { caseId: "c" })] });
    expect([mergeWorklog(at("2026-12-05"), at()), mergeWorklog(at(), at("2026-12-05"))].map((w) => w.entries[0]!.endedOn)).toEqual(["2026-12-05", "2026-12-05"]);
  });
  it("끝낸 날을 옮겨도 일지를 고친 시각은 그대로다(다른 기기에서 나중에 고친 글을 덮지 않게)", () => {
    const w = read({ cases: [c("c", { endedOn: "2026-12-05", updatedAt: "2026-12-05T00:00:00.000Z" })], entries: [e("1", { caseId: "c" })] });
    expect([w.entries[0]!.endedOn, w.entries[0]!.updatedAt]).toEqual(["2026-12-05", T]);
  });
});

describe("보고서에서 사안으로 고른 것·고친 것", () => {
  const items = [{ key: "w:c:c", sec: "1", text: "묶음", refs: ["1", "2"] }];
  const r = (x: object) => ({ id: "r", kind: "year", start: "2026-01-01", end: "2026-12-31", version: 1, items, edits: {}, generatedAt: T, ...x });
  const base = { cases: [c("c")], entries: [e("1", { caseId: "c" }), e("2", { caseId: "c" }), e("3", { caseId: "c" }), e("4")], todos: [{ id: "t", title: "이음", fromEntry: "2", entryId: "3", createdAt: T, updatedAt: T }] };
  it("고른 업무는 그 사안에서 가장 여러 날 이어진 업무 하나로(고른 수가 늘지 않게), 뺀 업무는 모두로 이어진다", () => {
    const w = read({ ...base, reports: [r({ picks: ["e:4", "c:c"], pickOff: ["c:c"] })] });
    expect([w.reports[0]!.picks, w.reports[0]!.pickOff]).toEqual([["e:4", "e:2"], ["e:1", "e:2"]]);
  });
  it("뺀 줄은 모두 빠지고, 고친 문장은 첫 줄에 남는다", () => {
    const hide = read({ ...base, reports: [r({ edits: { "w:c:c": { text: "묶음", orig: "묶음", at: T, hide: true } } })] }).reports[0]!.edits;
    expect(Object.entries(hide).map(([k, v]) => [k, v.hide])).toEqual([["w:e:1", true], ["w:e:2", true]]);
    // 보고서를 저장한 뒤 그 사안에 더한 일지(refs 에 없음)도 뺀다: 뺐던 사안의 나머지 일지가 다시 나오던 것(검토 지적).
    const late = read({ ...base, reports: [r({ items: [{ ...items[0]!, refs: ["1"] }], edits: { "w:c:c": { text: "묶음", orig: "묶음", at: T, hide: true } } })] });
    expect(lines(freshReport(late.reports[0]!, late, T)).filter((l) => !l.hidden && /^[wslo]:/.test(l.item.key)).flatMap((l) => l.item.refs)).toEqual(["4"]);
    const text = read({ ...base, reports: [r({ edits: { "w:c:c": { text: "고침", orig: "묶음", at: T } } })] }).reports[0]!.edits;
    expect(Object.entries(text).map(([k, v]) => [k, v.text])).toEqual([["w:e:1", "고침"]]);
  });
  it("옮길 업무가 없거나 그 줄을 이미 고쳤으면 고친 문장을 지우지 않는다", () => {
    const at = (key: string, text: string) => ({ [key]: { text, orig: "묶음", at: T } });
    const gone = read({ ...base, reports: [r({ items: [], edits: at("w:c:없음", "남김") })] }).reports[0]!.edits;
    expect(gone["w:c:없음"]?.text).toBe("남김");
    const taken = read({ ...base, entries: [e("1", { caseId: "c" })], todos: [], reports: [r({ edits: { ...at("w:c:c", "사안 글"), ...at("w:e:1", "먼저 고침") } })] }).reports[0]!.edits;
    expect([taken["w:e:1"]?.text, taken["w:c:c"]?.text]).toEqual(["먼저 고침", "사안 글"]);
  });
  it("고른 사안은 그 보고 기간에 한 업무로 잇는다", () => {
    const w = read({ ...base, entries: [e("1", { caseId: "c", date: "2026-12-01" }), e("2", { caseId: "c", date: "2027-01-05" })], todos: [], reports: [r({ picks: ["c:c"] })] });
    expect(w.reports[0]!.picks).toEqual(["e:1"]);
  });
  it("확정한 내용은 그대로 두고, 사본을 만들면 뺀 업무·고친 문장·고른 업무가 이어진다", () => {
    const copy = (x: object) => { const w = read({ ...base, reports: [r({ confirmed: { at: T, items, html: "그대로" }, ...x })] }), old = w.reports[0]!; expect([old.confirmed, old.items]).toEqual([{ at: T, items, html: "그대로" }, items]); return [copyReport(old, w, "r2", T), w] as const; };
    const [none, w] = copy({ picks: [], pickOff: ["c:c"] }), y = yearWorks(w, none.start, none.end, none.picks, none.pickAll, none.pickOff);
    expect([...y.on, ...y.fill].map((x) => x.key)).toEqual(["e:4"]);
    expect(copy({ picks: ["c:c"] })[0].picks).toEqual(["e:2"]);
    expect(lines(copy({ edits: { "w:c:c": { text: "묶음", orig: "묶음", at: T, hide: true } } })[0]).filter((l) => !l.hidden && /^[wslo]:/.test(l.item.key)).flatMap((l) => l.item.refs)).toEqual(["4"]);
  });
});
