import { describe, expect, it } from "vitest";
import { closeEntry, completeTodoWith, syncNextTodos } from "./todos";
import { doneAndLogged } from "./testkit";
import { aggregate } from "./aggregate";
import { ongoingAt } from "./matter";
import { emptyWorklog, type Entry, type Todo, type Worklog } from "./model";

// 사용자 카드 2026-12-25 「비워도 끝낼 수 있게」: 결과 없이 끝내면 그 일지는 끝난 일로 남고 성과로는 세지 않는다.
const at = "2099-01-05T01:00:00Z", now = "2099-01-06T01:00:00Z", day = "2099-01-06";
const en = (id: string, d?: Entry["detail"]): Entry => ({ id, kind: "이슈", date: "2099-01-05", area: "자금·지급", text: "가상 일", qty: [], caseId: null, createdAt: at, updatedAt: at, ...(d ? { detail: d } : {}) });
const td: Todo = { id: "t1", title: "가상 할 일", kind: "이슈", area: "자금·지급", createdAt: at, updatedAt: at };
const base = (es: Entry[] = []): Worklog => ({ ...emptyWorklog(), entries: es, todos: [td] });
const week = (w: Worklog) => aggregate(w, "week", "2099-01-05", "2099-01-11");

describe("결과를 비우고 끝내기", () => {
  it("할 일을 결과 없이 끝내면 일지가 종료로 남고 후속 관리·성과에 없다", () => {
    const w = doneAndLogged(base(), "t1", { date: day, area: "기타", now, entryId: "e1" });
    expect(w.entries[0]!.endedOn).toBe(day);
    expect(week(w).progressed).toHaveLength(0);
    expect(ongoingAt(w, "2099-01-11")).toHaveLength(0);
    expect(week(w).achievements).toHaveLength(0);
  });
  it("결과를 적으면 종료 표시 없이 성과로 센다", () => {
    const w = doneAndLogged(base(), "t1", { date: day, area: "기타", result: "가상 결과", now, entryId: "e1" });
    expect(w.entries[0]!.endedOn).toBeUndefined();
    expect(week(w).achievements.map((u) => u.key)).toEqual(["e:e1"]);
  });
  it("적어 둔 일지로 끝내도 같고, 일부만 됨은 닫지 않는다", () => {
    expect(completeTodoWith(base([en("e1")]), "t1", "e1", { date: day, now }).entries[0]!.endedOn).toBe(day);
    expect(completeTodoWith(base([en("e1")]), "t1", "e1", { date: day, now, carried: true }).entries[0]!.endedOn).toBeUndefined();
  });
  it("안 끝난 다음 할 일이 있으면 닫지 않는다", () => {
    const w = syncNextTodos(base([en("e1", { next: { what: "가상 다음", who: "", due: "" } })]), now, () => "t2");
    expect(closeEntry(w, "e1", day, now).entries[0]!.endedOn).toBeUndefined();
  });
  it("종료한 뒤 결과를 적으면 종료 표시를 지운다", () => {
    const w = base([{ ...en("e1", { result: "가상 결과", resultDate: day }), endedOn: day }]);
    expect("endedOn" in closeEntry(w, "e1", day, now).entries[0]!).toBe(false);
  });
});
