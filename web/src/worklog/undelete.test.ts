// 지운 직후 되돌리기(문제 분석 3-3, 2026-12-29).
import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { mergeWorklog } from "./store";
import { justDeleted, revive, syncNextTodos } from "./todos";

const T0 = "2026-12-29T01:00:00.000Z", T1 = "2026-12-29T01:01:00.000Z", T2 = "2026-12-29T01:02:00.000Z";
const e = (id: string, more: Partial<Entry> = {}): Entry => ({ id, kind: "정기", date: "2026-12-29", area: "회계", text: id, qty: [], createdAt: T0, updatedAt: T0, ...more } as Entry);
const before: Worklog = { ...emptyWorklog(), entries: [e("e1"), e("e2", { deleted: true })] };
const after: Worklog = { ...before, entries: before.entries.map((x) => (x.id === "e1" ? { ...x, deleted: true as const, updatedAt: T1 } : x)) };

describe("지운 직후 되돌리기", () => {
  it("방금 지운 것만 되살리고, 그 전에 지운 것은 그대로 둔다", () => {
    const ids = justDeleted(before, after), back = revive(after, ids, T2);
    expect([...ids]).toEqual(["e1"]);
    expect(back.entries).toEqual([e("e1", { updatedAt: T2 }), before.entries[1]]);
  });
  it("지운 것이 이미 올라간 다른 기기와 합쳐도 되돌린 것이 이긴다", () => {
    expect(mergeWorklog(after, revive(after, new Set(["e1"]), T2)).entries.find((x) => x.id === "e1")!.deleted).toBeUndefined();
  });
  it("일지와 함께 지워진 다음 할 일도 같이 돌아온다", () => {
    let n = 0; const sync = (wl: Worklog, at: string) => syncNextTodos(wl, at, () => `t${++n}`);
    const was = sync({ ...emptyWorklog(), entries: [e("e1", { detail: { next: { what: "세금계산서 확인", who: "", due: "2026-12-31" } } as unknown as Entry["detail"] })] }, T0);
    expect(was.todos.filter((t) => !t.deleted)).toHaveLength(1);
    const del = sync({ ...was, entries: was.entries.map((x) => ({ ...x, deleted: true as const, updatedAt: T1 })) }, T1);
    const back = sync(revive(del, justDeleted(was, del), T2), T2);
    expect(back.todos.filter((t) => !t.deleted).map((t) => t.id)).toEqual(was.todos.map((t) => t.id));
  });
});
