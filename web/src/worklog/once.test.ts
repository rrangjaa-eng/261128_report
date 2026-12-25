import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { bindCandidates, completeTodoWith, dupOf, mergeDone, reopenTodo } from "./todos";
import { doneAndLogged } from "./testkit";
import { aggregate } from "./aggregate";
import { dayFlow } from "./flow";

// 테스트용 가상 자료(사용자 2026-12-01: 이어서 한 일과 할 일 완료가 일지에 두 번 나옴)
const t = "2099-01-01T00:00:00Z";
const en = (id: string, text: string, at: string, d: Entry["detail"] = undefined): Entry =>
  ({ id, kind: "이슈", date: "2099-01-06", area: "자금·지급", text, qty: [], caseId: "c1", createdAt: at, updatedAt: at, ...(d ? { detail: d } : {}) });
const base: Worklog = { ...emptyWorklog(),
  cases: [{ id: "c1", title: "가상 금액 오류", area: "자금·지급", createdAt: t, updatedAt: t }],
  entries: [en("a", "가상 금액 오류 수정 요청", "2099-01-06T01:00:00Z", { action: "담당자에게 요청", next: { what: "수정 확인", who: "", due: "" } }),
            en("b", "가상 수정 확인", "2099-01-06T03:00:00Z", { action: "수정된 금액 대조" })],
  todos: [{ id: "t1", title: "수정 확인", caseId: "c1", kind: "이슈", area: "자금·지급", fromEntry: "a", createdAt: "2099-01-06T01:00:00Z", updatedAt: t }] };
const live = (w: Worklog) => w.entries.filter((e) => !e.deleted).map((e) => e.id);

describe("한 일은 한 번만", () => {
  it("묶을 후보 = 같은 사안·할 일 등록 뒤에 적은 일지(다음 조치를 낸 일지는 아님)", () => {
    expect(bindCandidates(base, base.todos[0]!).map((e) => e.id)).toEqual(["b"]);
  });
  it("적어 둔 일지로 완료하면 새 일지가 없고 처리 건수도 한 번", () => {
    const w = completeTodoWith(base, "t1", "b", { date: "2099-01-06", result: "차이 없음", now: "2099-01-06T04:00:00Z" });
    expect(live(w)).toEqual(["a", "b"]);
    expect(w.todos[0]).toMatchObject({ doneOn: "2099-01-06", entryId: "b", bound: true });
    expect(w.entries.find((e) => e.id === "b")!.detail!.result).toBe("차이 없음");
    expect(aggregate(w, "week", "2099-01-05", "2099-01-11").entries.length).toBe(2);
    const f = dayFlow(w, null, "2099-01-06");
    expect(f.items.filter((x) => x.kind === "일지" || x.kind === "할 일 완료").map((x) => [x.kind, x.text])).toEqual([["일지", "가상 금액 오류 수정 요청"], ["할 일 완료", "가상 수정 확인"]]);   // 완료는 그 일지 줄 하나
    // 완료를 풀어도 적어 둔 일지는 남는다
    expect(live(reopenTodo(w, "t1", "2099-01-06T05:00:00Z"))).toEqual(["a", "b"]);
  });
  it("이미 생긴 중복은 하나로 합친다(완료로 생긴 일지만 지움, 결과는 옮김)", () => {
    const w0 = doneAndLogged(base, "t1", { date: "2099-01-06", area: "자금·지급", result: "확인 끝", now: "2099-01-06T04:00:00Z", entryId: "g" });
    expect(dupOf(w0, w0.todos[0]!).map((e) => e.id)).toEqual(["b"]);
    expect(aggregate(w0, "week", "2099-01-05", "2099-01-11").entries.length).toBe(3);
    const w = mergeDone(w0, "t1", "b", "2099-01-06T05:00:00Z");
    expect(live(w)).toEqual(["a", "b"]);
    expect(w.entries.find((e) => e.id === "b")!.detail!.result).toBe("확인 끝");
    expect(dupOf(w, w.todos[0]!)).toEqual([]);
    expect(aggregate(w, "week", "2099-01-05", "2099-01-11").entries.length).toBe(2);
  });
  it("완료한 뒤 같은 날 따로 적어도 중복으로 알리고, 다른 날 일은 알리지 않는다", () => {
    const w0 = doneAndLogged({ ...base, entries: [base.entries[0]!] }, "t1", { date: "2099-01-06", area: "자금·지급", now: "2099-01-06T02:00:00Z", entryId: "g" });
    const w = { ...w0, entries: [...w0.entries, base.entries[1]!] };
    expect(dupOf(w, w.todos[0]!).map((e) => e.id)).toEqual(["b"]);
    const w2 = { ...w0, entries: [...w0.entries, { ...base.entries[1]!, date: "2099-01-07" }] };
    expect(dupOf(w2, w2.todos[0]!)).toEqual([]);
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
