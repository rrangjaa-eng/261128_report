import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { completeTodoWith, reopenTodo } from "./todos";
import { aggregate } from "./aggregate";
import { dayFlow } from "./flow";

// 테스트용 가상 자료(사용자 2026-12-01: 이어서 한 일과 할 일 완료가 일지에 두 번 나옴)
const t = "2099-01-01T00:00:00Z";
const en = (id: string, text: string, at: string, d: Entry["detail"] = undefined): Entry =>
  ({ id, kind: "이슈", date: "2099-01-06", area: "자금·지급", text, qty: [], createdAt: at, updatedAt: at, ...(d ? { detail: d } : {}) });
const base: Worklog = { ...emptyWorklog(),
  entries: [en("a", "가상 금액 오류 수정 요청", "2099-01-06T01:00:00Z", { action: "담당자에게 요청", next: { what: "수정 확인", who: "", due: "" } }),
            en("b", "가상 수정 확인", "2099-01-06T03:00:00Z", { action: "수정된 금액 대조" })],
  todos: [{ id: "t1", title: "수정 확인", kind: "이슈", area: "자금·지급", fromEntry: "a", createdAt: "2099-01-06T01:00:00Z", updatedAt: t }] };
const live = (w: Worklog) => w.entries.filter((e) => !e.deleted).map((e) => e.id);

describe("한 일은 한 번만", () => {
  it("적어 둔 일지로 완료하면 새 일지가 없고 처리 건수도 한 번", () => {
    const w = completeTodoWith(base, "t1", "b", { date: "2099-01-06", result: "차이 없음", now: "2099-01-06T04:00:00Z" });
    expect(live(w)).toEqual(["a", "b"]);
    expect(w.todos[0]).toMatchObject({ doneOn: "2099-01-06", entryId: "b", bound: true });
    expect(w.entries.find((e) => e.id === "b")!.detail!.result).toBe("차이 없음");
    expect(aggregate(w, "week", "2099-01-05", "2099-01-11").entries.length).toBe(2);
    const f = dayFlow(w, null, "2099-01-06");
    expect(f.map((x) => [x.kind, x.text])).toEqual([["일지", "가상 금액 오류 수정 요청"], ["일지", "가상 수정 확인"]]);   // 완료는 그 일지 줄 하나
    // 완료를 풀어도 적어 둔 일지는 남는다
    expect(live(reopenTodo(w, "t1", "2099-01-06T05:00:00Z"))).toEqual(["a", "b"]);
  });
});

import { dueOf } from "./ui";
describe("일지 기한 칩(2026-12-01 시안)", () => {
  it("내일·이번 주(금)·다음 주(금)", () => {
    expect(dueOf("1", "2026-12-01")).toBe("2026-12-02");      // 화
    expect(dueOf("week", "2026-12-01")).toBe("2026-12-04");
    expect(dueOf("next", "2026-12-01")).toBe("2026-12-11");
    expect(dueOf("week", "2026-12-05")).toBe("2026-12-05");   // 토요일이면 오늘
    expect(dueOf("next", "2026-12-06")).toBe("2026-12-11");   // 일요일
  });
});
