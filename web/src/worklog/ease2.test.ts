// 제안서 2차 6-2 업무일지 작은 것 5~8(2026-12-11).
import { describe, it, expect } from "vitest";
import { editTodo } from "./todos";
import { lateNexts, reviveNextTodo, textSuggestions } from "./measures";
import { emptyWorklog, type Worklog, type Entry } from "./model";

const ent = (o: Partial<Entry>): Entry => ({ id: "e1", kind: "이슈", date: "2026-12-01", area: "기타", text: "거래처 확인", qty: [], caseId: null, createdAt: "", updatedAt: "", ...o } as Entry);

describe("할 일 고치기·미루기(5번)", () => {
  const wl: Worklog = { ...emptyWorklog(), todos: [
    { id: "a", title: "옛 제목", due: "2026-12-10", createdAt: "", updatedAt: "" },
    { id: "r", title: "부가세", due: "2026-12-25", fromRoutine: "rt|2026-12-25", createdAt: "", updatedAt: "" },
  ] };
  it("제목과 기한을 바꾼다", () => {
    const t = editTodo(wl, "a", { title: " 새 제목 ", due: "2026-12-14" }, "N").todos[0]!;
    expect([t.title, t.due, t.updatedAt]).toEqual(["새 제목", "2026-12-14", "N"]);
  });
  it("기한을 비우면 기한 없음, 빈 제목은 그대로", () => {
    const t = editTodo(wl, "a", { title: "  ", due: "" }, "N").todos[0]!;
    expect([t.title, t.due]).toEqual(["옛 제목", undefined]);
  });
  it("반복 업무 할 일은 기한(약속한 날)을 바꾸지 않는다", () => {
    expect(editTodo(wl, "r", { title: "부가세 신고", due: "2026-12-31" }, "N").todos[1]).toMatchObject({ title: "부가세 신고", due: "2026-12-25" });
  });
});

describe("「무엇을 했나」 자동 완성(6번)", () => {
  it("최근 일지 문구(새것부터, 겹침 없음)와 반복 업무 이름", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [ent({ id: "1", text: "A", date: "2026-12-01" }), ent({ id: "2", text: "B", date: "2026-12-03" }), ent({ id: "3", text: "A", date: "2026-12-04" }), ent({ id: "4", text: "지운 것", date: "2026-12-05", deleted: true })],
      routines: [{ id: "rt", title: "부가세 신고", area: "세무", every: "quarter", day: 25, createdAt: "", updatedAt: "" } as never] };
    expect(textSuggestions(wl)).toEqual(["A", "B", "부가세 신고"]);
  });
});

describe("기한 지난 사안 다음 조치를 오늘 할 일로(8번)", () => {
  const e = ent({ detail: { next: { what: "회신 받기", due: "2026-12-05" } } as never });
  it("열린 할 일이 없는 지난 다음 조치만", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [e] };
    expect(lateNexts(wl, "2026-12-11")).toEqual([{ entryId: "e1", idx: 0, title: "거래처 확인", what: "회신 받기", due: "2026-12-05" }]);
    expect(lateNexts(wl, "2026-12-05")).toEqual([]);
  });
  it("같은 일지에서 온 열린 할 일이 있으면 겹치지 않게 뺀다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [e], todos: [{ id: "t", title: "회신 받기", fromEntry: "e1", due: "2026-12-05", createdAt: "", updatedAt: "" }] };
    expect(lateNexts(wl, "2026-12-11")).toEqual([]);
  });
  it("다음 조치 줄마다 본다(한 줄 할 일이 열려 있어도 다른 지난 줄은 올림)", () => {
    const e2 = ent({ detail: { next: { what: "회신 받기", due: "2026-12-05" }, nextMore: [{ what: "결재", due: "2026-12-04" }] } as never });
    const wl: Worklog = { ...emptyWorklog(), entries: [e2], todos: [{ id: "t", title: "회신 받기", fromEntry: "e1", due: "2026-12-05", createdAt: "", updatedAt: "" }] };
    expect(lateNexts(wl, "2026-12-11").map((x) => [x.idx, x.what])).toEqual([[1, "결재"]]);
  });
  it("「완료 처리」는 지운 할 일을 되살리고, 그 할 일을 끝내면 목록에서 빠진다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [e], todos: [{ id: "t", title: "회신 받기", fromEntry: "e1", due: "2026-12-05", deleted: true, createdAt: "", updatedAt: "" }] };
    const r = reviveNextTodo(wl, "e1", 0, "N", () => "new");
    expect(r.id).toBe("t");
    expect(r.wl.todos[0]!.deleted).toBeUndefined();
    expect(lateNexts(r.wl, "2026-12-11")).toEqual([]);
    expect(reviveNextTodo({ ...emptyWorklog(), entries: [e] }, "e1", 0, "N", () => "new").wl.todos[0]).toMatchObject({ id: "new", fromEntry: "e1", title: "회신 받기" });
  });
});
