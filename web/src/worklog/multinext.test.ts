import { describe, expect, it } from "vitest";
import { emptyWorklog, entryProblems, nextsOf, packNexts, type Entry, type Worklog } from "./model";
import { completeTodoWith, syncNextTodos } from "./todos";
import { nextTodosOf, threads } from "./thread";
import { latestNext, units } from "./aggregate";
import { entryDetailSegs } from "./draft";

// 다음 할 일 여러 개(사용자 2026-12-07 「이어진 할 일을 미리 여러 개 등록」). 테스트용 가상 자료.
const t = "2099-01-05T01:00:00Z";
const entry = (detail: Entry["detail"]): Entry => ({ id: "e1", kind: "이슈", date: "2099-01-05", area: "자금·지급", text: "증빙 요청 메일 발송", qty: [], caseId: "c1", createdAt: t, updatedAt: t, detail });
const three = { next: { what: "증빙 수령 확인", who: "담당자 회신", due: "2099-01-09" },
  nextMore: [{ what: "카드사 승인 내역과 대조", who: "나", due: "2099-01-16" }, { what: "대표 결재 올리기", who: "대표 결재", due: "" }, { what: "  ", who: "", due: "" }] };
const base: Worklog = { ...emptyWorklog(), cases: [{ id: "c1", title: "법인카드 증빙", area: "자금·지급", kind: "이슈", createdAt: t, updatedAt: t } as Worklog["cases"][number]], entries: [entry(three)] };
let n = 0;
const wl = syncNextTodos(base, t, () => `t${++n}`);

describe("다음 할 일 여러 개", () => {
  it("nextsOf: 첫 칸과 더한 칸을 차례대로, 빈 줄은 뺀다", () => {
    expect(nextsOf(three).map((x) => x.what)).toEqual(["증빙 수령 확인", "카드사 승인 내역과 대조", "대표 결재 올리기"]);
    expect(nextsOf({})).toEqual([]);
    expect(nextsOf({ next: { what: "하나", who: "", due: "" } }).length).toBe(1);
  });
  it("저장하면 줄마다 할 일이 따로 올라가고 모두 그 일지에서 온 것", () => {
    expect(wl.todos.map((x) => x.title)).toEqual(["증빙 수령 확인 (담당자 회신)", "카드사 승인 내역과 대조 (나)", "대표 결재 올리기 (대표 결재)"]);
    expect(wl.todos.every((x) => x.fromEntry === "e1" && x.caseId === "c1")).toBe(true);
    expect(wl.todos.map((x) => x.fromIdx ?? 0)).toEqual([0, 1, 2]);
    expect(wl.todos[2]!.due).toBeUndefined();
  });
  it("다시 맞춰도 같은 할 일을 또 만들지 않고, 나중에 더한 줄만 올린다", () => {
    expect(syncNextTodos(wl, t, () => "x").todos.length).toBe(3);
    const more = { ...wl, entries: [entry({ ...three, nextMore: [...three.nextMore, { what: "세무사에 전달", who: "", due: "" }] })] };
    const w2 = syncNextTodos(more, t, () => "t9");
    expect(w2.todos.length).toBe(4);
    expect(w2.todos[3]!.title).toBe("세무사에 전달");
  });
  it("예전 일지(첫 칸만)는 지금과 같게 한 건", () => {
    const old = syncNextTodos({ ...emptyWorklog(), entries: [entry({ next: { what: "하나", who: "", due: "" } })] }, t, () => "o1");
    expect(old.todos.map((x) => [x.title, x.fromIdx])).toEqual([["하나", undefined]]);
  });
  it("한 줄기로 묶이고, 이 일지의 다음 할 일 목록에 모두 보인다", () => {
    expect(nextTodosOf(wl, "e1").map((x) => x.id)).toEqual(["t1", "t2", "t3"]);
    const th = threads(wl).find((x) => x.entries.some((e) => e.id === "e1"))!;
    expect(th.todos.map((x) => x.id).sort()).toEqual(["t1", "t2", "t3"]);
  });
  it("보고의 남은 일: 안 끝난 것 중 기한 빠른 것 + 「외 N건」, 다 끝나면 없음", () => {
    const u = () => units(w).find((x) => x.key === "c:c1")!;
    let w = wl;
    expect(latestNext(u(), "2099-01-31")).toMatchObject({ what: "증빙 수령 확인 외 2건", due: "2099-01-09" });
    w = completeTodoWith(w, "t1", "e1", { date: "2099-01-08", now: t });
    expect(latestNext(u(), "2099-01-31")).toMatchObject({ what: "카드사 승인 내역과 대조 외 1건", due: "2099-01-16" });
    w = completeTodoWith(completeTodoWith(w, "t2", "e1", { date: "2099-01-09", now: t }), "t3", "e1", { date: "2099-01-09", now: t });
    expect(latestNext(u(), "2099-01-31")).toBeNull();
  });
  it("일지 내용 줄에 다음 조치가 모두 나온다", () => {
    const segs = entryDetailSegs(entry(three)).filter((s) => s.startsWith("다음 조치"));
    expect(segs).toEqual(["다음 조치: 증빙 수령 확인 · 담당자 회신 · 1. 9.까지", "다음 조치: 카드사 승인 내역과 대조 · 나 · 1. 16.까지", "다음 조치: 대표 결재 올리기 · 대표 결재"]);
  });
  it("더한 줄도 기한만 있고 할 일이 비면 저장하지 않는다", () => {
    const bad = entry({ next: { what: "하나", who: "", due: "" }, nextMore: [{ what: "", who: "", due: "2099-01-09" }] });
    expect(entryProblems(bad).join(" ")).toContain("기한만 있고");
  });
  it("고칠 때 줄을 지우고 더해도 줄 번호가 밀리지 않는다(이미 올라간 할 일과 섞이지 않음)", () => {
    // 줄 0·1·2 로 할 일이 올라간 일지에서 줄 1을 지우고 새 줄(번호 3)을 더함
    const d = packNexts([{ idx: 0, what: "증빙 수령 확인", who: "", due: "" }, { idx: 2, what: "대표 결재 올리기", who: "", due: "" }, { idx: 3, what: "세무사에 전달", who: "", due: "" }]);
    expect(nextsOf(d).map((x) => [x.idx, x.what])).toEqual([[0, "증빙 수령 확인"], [2, "대표 결재 올리기"], [3, "세무사에 전달"]]);
    const w = syncNextTodos({ ...wl, entries: [entry(d)] }, t, () => "t9");
    expect(w.todos.length).toBe(4);
    expect(w.todos.find((x) => x.id === "t9")).toMatchObject({ title: "세무사에 전달", fromIdx: 3 });
    // 줄 0을 지우면 줄 1이 0으로 당겨지지 않는다(끝낸 할 일의 완료가 남은 일에 붙지 않게)
    expect(nextsOf(packNexts([{ idx: 1, what: "B", who: "", due: "" }])).map((x) => x.idx)).toEqual([1]);
    expect(packNexts([{ idx: 0, what: "  ", who: "", due: "2099-01-09" }])).toEqual({});
  });
});
