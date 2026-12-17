import { describe, expect, it } from "vitest";
import { emptyWorklog, type Todo } from "./model";
import { SOON_DAYS, todoList } from "./todos";

const td = (id: string, due: string, fromRoutine?: string): Todo => ({ id, title: id, due, fromRoutine, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z" } as Todo);

describe("「곧 할 일」 = 기한 7일 전부터(사용자 카드 2026-12-17), 오늘 일지·첫 화면 한 판정", () => {
  const wl = { ...emptyWorklog(), todos: [td("a", "2026-12-08"), td("b", "2026-12-09"), td("r1", "2026-12-08", "x|2026-12-08"), td("r2", "2026-12-09", "x|2026-12-09")] };
  const L = todoList(wl, "2026-12-01");
  it("7일 뒤까지가 곧 할 일", () => {
    expect(SOON_DAYS).toBe(7);
    expect(L.soon.map((x) => x.id)).toEqual(["a", "r1"]);
  });
  it("반복 업무는 7일 안에 들어올 때부터 보인다(보이는 목록 shown)", () => {
    expect(L.shown.map((x) => x.id)).toEqual(["a", "r1", "b"]);
  });
});
