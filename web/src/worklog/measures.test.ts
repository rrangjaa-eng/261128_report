// 채택 제안(가-1~8, 나-1~3) 시험. 테스트용 가상 자료만.
import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { completeTodo } from "./todos";
import { decisionRows, keptRows, monthMetrics, occurrence, syncRoutineTodos, triggerCounts, wrapUp, writtenLater, yearGrid } from "./measures";
import { draftItems, newReport, setFacts } from "./draft";
import { buildHtml } from "./paper";

const t = "2099-01-01T00:00:00Z";
let n = 0;
const mk = () => `t${++n}`;
const E = (o: Partial<Entry> & { id: string; date: string }): Entry => ({ area: "자금·출납", text: o.id, qty: [], caseId: null, createdAt: t, updatedAt: t, ...o });

describe("반복 업무 틀·지킨 것(나-1·가-6)", () => {
  const base: Worklog = { ...emptyWorklog(), routines: [{ id: "r1", title: "주간 자금계획", area: "자금·출납", every: "week", day: 4, createdAt: t, updatedAt: t }, { id: "r2", title: "월 마감", area: "회계·마감", every: "month", day: 31, createdAt: t, updatedAt: t }] };
  it("이번 주·이번 달 할 날을 한 번만 할 일로", () => {
    expect(occurrence(base.routines![0]!, "2099-01-06")).toBe("2099-01-08");   // 2099-01-05 월요일 → 목
    expect(occurrence(base.routines![1]!, "2099-02-10")).toBe("2099-02-28");
    const a = syncRoutineTodos(base, "2099-01-06", t, mk);
    expect(a.todos.map((x) => [x.title, x.due])).toEqual([["주간 자금계획", "2099-01-08"], ["월 마감", "2099-01-31"]]);
    expect(syncRoutineTodos(a, "2099-01-07", t, mk)).toBe(a);
  });
  it("기한 안에 하면 지킴, 지나도 안 했으면 못 지킴, 기한 전은 셈에서 뺌", () => {
    let w = syncRoutineTodos(base, "2099-01-06", t, mk);
    const id = w.todos[0]!.id;
    w = completeTodo(w, id, { date: "2099-01-09", area: "자금·출납", now: t, entryId: "e1" });
    expect(keptRows(w, "2099-01-05", "2099-01-11", "2099-01-12").map((r) => [r.task, r.kept])).toEqual([["주간 자금계획", false]]);
    expect(keptRows(w, "2099-01-01", "2099-01-31", "2099-01-12").find((r) => r.task === "월 마감")!.kept).toBeNull();
    expect(yearGrid(w, "2099", "2099-02-01").map((g) => [g.task, g.months[0]])).toEqual([["주간 자금계획", "○"], ["월 마감", "○"]]);
  });
});

describe("계기·결정·지표(가-4·5·7)", () => {
  const wl: Worklog = { ...emptyWorklog(), entries: [
    E({ id: "a", kind: "이슈", date: "2099-01-10", detail: { trigger: "대표 지시", result: "정리", resultDate: "2099-01-12", impact: { type: "돈을 지킴", amount: 1000 } } }),
    E({ id: "b", kind: "개선", date: "2099-01-11", detail: { trigger: "대표 지시", action: "비교표 작성", decision: { by: "대표이사", what: "절차 바꿈", outcome: "승인", date: "2099-01-20" } } }),
    E({ id: "c", date: "2099-01-15", redo: { cause: "다른 담당자·부서" } }),
  ], months: { "2099-01": { closeDays: 5, updatedAt: t } } };
  it("대표 지시 2건 중 1건 결과 확인", () => expect(triggerCounts(wl, "month", "2099-01-01", "2099-01-31")).toEqual([{ trigger: "대표 지시", total: 2, done: 1 }]));
  it("결정 표는 대표 결정과 내가 준비한 자료를 나눈다", () =>
    expect(decisionRows(wl, "month", "2099-01-01", "2099-01-31")).toEqual([{ date: "2099-01-20", what: "대표이사 「절차 바꿈」 승인", about: "b", mine: "01. 11. 비교표 작성".replace("01. 11.", "1. 11.") }]));
  it("매달 같은 기준 지표", () => expect(monthMetrics(wl, "2099-01-01", 3, "2099-02-01")).toEqual([{ month: "2099-01", closeDays: 5, redo: 1, corrected: 1, kept: 0, keptTotal: 0 }]));
});

describe("보고서(가-1·2·3)", () => {
  it("요지 세 줄, 돈을 지킴 묶음과 지급 전에 바로잡은 금액, 예정돼 있던 사실", () => {
    setFacts((k, id) => (k === "지급요청" && id === "R-9" ? "지급요청 R-9: 1. 15. 지급 예정 1,000원" : null));
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "a", kind: "이슈", text: "중복 요청", date: "2099-01-12", detail: { result: "취소", resultDate: "2099-01-12", impact: { type: "돈을 지킴", amount: 1000, basis: "R-9" }, evidence: [{ label: "요청", url: "", key: { kind: "지급요청", id: "R-9" } }] } })] };
    const items = draftItems(wl, "week", "2099-01-12", "2099-01-18");
    expect(items.find((x) => x.key === "a:e:a")!.text).toContain("예정돼 있던 사실: 지급요청 R-9: 1. 15. 지급 예정 1,000원");
    const h = buildHtml(newReport(wl, "week", "2099-01-12", "r", t), wl, "2099-01-16", true);
    expect(h).toContain("돈을 지킴 1건");
    expect(h).toContain("지급 전에 바로잡은 금액 1,000원");
    expect(h).toContain("대표께 필요한 것");
    setFacts(null);
  });
  it("성과가 없으면 '이번 주 확인된 성과 없음'", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "x", date: "2099-01-12" })] };
    expect(buildHtml(newReport(wl, "week", "2099-01-12", "r", t), wl, "2099-01-16", true)).toContain("이번 주 확인된 성과 없음");
  });
});

describe("금요일 마무리·나중에 적음(나-2·3)", () => {
  it("기록 없는 평일, 결과 안 적은 이슈, 기한 지난 할 일", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "a", kind: "이슈", date: "2099-01-05" })], todos: [{ id: "t", title: "x", due: "2099-01-06", createdAt: t, updatedAt: t }] };
    const w = wrapUp(wl, "2099-01-05", "2099-01-09");
    expect(w.empty).toEqual(["2099-01-06", "2099-01-07", "2099-01-08", "2099-01-09"]);
    expect(w.noResult.length).toBe(1);
    expect(w.overdue.length).toBe(1);
  });
  it("적은 날이 뒤면 나중에 적음", () => {
    expect(writtenLater({ date: "2099-01-05", createdAt: "2099-01-07T01:00:00Z" })).toBe(true);
    expect(writtenLater({ date: "2099-01-05", createdAt: "2099-01-04T16:00:00Z" })).toBe(false);   // 서울 1/5 01시
  });
});
