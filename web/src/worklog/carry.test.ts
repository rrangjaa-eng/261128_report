import { describe, expect, it } from "vitest";
import { emptyWorklog, type Worklog } from "./model";
import { completeTodoWith, reopenTodo, syncNextTodos } from "./todos";
import { threads } from "./thread";

// 할 일 끝내기 「일부만 됨 · 이어서」(사용자 2026-12-02). 테스트용 가상 자료.
const t = "2099-01-05T01:00:00Z";
const base: Worklog = { ...emptyWorklog(),
  todos: [{ id: "t1", title: "증빙 받기", due: "2099-01-09", createdAt: t, updatedAt: t }],
  entries: [{ id: "e1", kind: "이슈", date: "2099-01-05", area: "자금·지급", text: "증빙 1차분 받음", qty: [], caseId: null, createdAt: t, updatedAt: t,
    detail: { next: { what: "나머지 증빙 받기", who: "거래처 회신", due: "2099-01-12" } } }] };

describe("일부만 됨 · 이어서", () => {
  const done = completeTodoWith(base, "t1", "e1", { date: "2099-01-05", now: t, carried: true });
  const wl = syncNextTodos(done, t, () => "t2");
  it("원래 할 일은 「이어짐」으로 닫히고 결과는 없음", () => {
    const t1 = wl.todos.find((x) => x.id === "t1")!;
    expect(t1.doneOn).toBe("2099-01-05");
    expect(t1.carried).toBe(true);
    expect(wl.entries[0]!.detail?.result).toBeUndefined();
  });
  it("남은 일이 새 할 일로 올라가고 같은 줄기로 이어짐", () => {
    const t2 = wl.todos.find((x) => x.id === "t2")!;
    expect(t2.title).toBe("나머지 증빙 받기 (거래처 회신)");
    expect(t2.due).toBe("2099-01-12");
    expect(t2.doneOn).toBeUndefined();
    const th = threads(wl).find((x) => x.todos.some((y) => y.id === "t1"))!;
    expect(th.todos.map((x) => x.id).sort()).toEqual(["t1", "t2"]);
  });
  it("다 끝남은 carried 없이", () => {
    expect(completeTodoWith(base, "t1", "e1", { date: "2099-01-05", now: t }).todos[0]!.carried).toBeUndefined();
  });
  it("완료를 풀면 「이어짐」 표시도 지움", () => {
    expect(reopenTodo(wl, "t1", t).todos.find((x) => x.id === "t1")!.carried).toBeUndefined();
  });
});
