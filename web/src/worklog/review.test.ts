// 검토 스레드가 요청한 시험 4개(2026-11-30). 테스트용 가상 자료만.
import { describe, expect, it } from "vitest";
import { emptyWorklog, type Worklog } from "./model";
import { aggregate, confirmedWith } from "./aggregate";
import { reopenGuard, reopenTodo } from "./todos";
import { doneAndLogged } from "./testkit";
import { buildHtml } from "./paper";
import { confirm, draftItems, newReport } from "./draft";

const t = "2099-01-02T00:00:00Z";
const base = (): Worklog => ({ ...emptyWorklog(), todos: [{ id: "t1", title: "중복 요청 정리", kind: "이슈", area: "자금·지급", createdAt: t, updatedAt: t }] });

describe("검토 반영(테스트 자료)", () => {
  it("할 일에서 생긴 성과는 월간·연간에서 한 번만", () => {
    const wl = doneAndLogged(base(), "t1", { date: "2099-01-10", area: "자금·지급", result: "1건 취소", now: t, entryId: "e1" });
    expect(aggregate(wl, "month", "2099-01-01", "2099-01-31").achievements.length).toBe(1);
    expect(aggregate(wl, "month", "2099-02-01", "2099-02-28").achievements.length).toBe(0);
    expect(aggregate(wl, "year", "2099-01-01", "2099-12-31").achievements.length).toBe(1);
  });
  it("확정 뒤 확인일을 고쳐도 다른 달에서 다시 세지 않는다", () => {
    let wl = doneAndLogged(base(), "t1", { date: "2099-01-10", area: "자금·지급", result: "1건 취소", now: t, entryId: "e1" });
    const r = newReport(wl, "month", "2099-01-10", "r1", t);
    wl = { ...wl, reports: [confirm(r, buildHtml(r, wl, "2099-01-31", false), t)] };
    wl = { ...wl, entries: wl.entries.map((e) => ({ ...e, detail: { ...e.detail, result: "1건 취소", resultDate: "2099-02-03" } })) };
    expect(aggregate(wl, "month", "2099-02-01", "2099-02-28").achievements.length).toBe(0);
    expect(draftItems(wl, "month", "2099-02-01", "2099-02-28").filter((x) => x.key.startsWith("w:"))).toEqual([]);
    expect(confirmedWith(wl, { key: "e:e1", entries: wl.entries })).toHaveLength(1);
  });
  it("결과 없이 확정한 업무는 결과가 확인된 달에 센다", () => {
    let wl: Worklog = { ...emptyWorklog(), entries: [{ id: "n", date: "2099-01-10", kind: "이슈", area: "자금·지급", text: "가상 확인", qty: [], caseId: null, createdAt: t, updatedAt: t }] };
    const r = newReport(wl, "month", "2099-01-10", "r1", t);
    wl = { ...wl, reports: [confirm(r, buildHtml(r, wl, "2099-01-31", false), t)] };
    wl = { ...wl, entries: wl.entries.map((e) => ({ ...e, detail: { result: "정리", resultDate: "2099-02-03" } })) };
    expect(aggregate(wl, "month", "2099-02-01", "2099-02-28").achievements.length).toBe(1);
    expect(draftItems(wl, "month", "2099-02-01", "2099-02-28").find((x) => x.key === "w:e:n")!.text).toContain("결과: 정리");
  });
  it("이름만 비슷한 처리량 항목은 합치지 않는다", () => {
    const e = (id: string, item: string) => ({ id, date: "2099-01-05", area: "회계·증빙" as const, text: "검토", qty: [{ item, amount: 10, unit: "건" }], caseId: null, createdAt: t, updatedAt: t });
    const wl: Worklog = { ...emptyWorklog(), entries: [e("a", "전표"), e("b", "전표 검토"), e("c", "전표")] };
    const q = aggregate(wl, "month", "2099-01-01", "2099-01-31").qty;
    expect(q.map((x) => [x.item, x.amount])).toEqual([["전표", 20], ["전표 검토", 10]]);
  });
  it("결과 적은 할 일의 체크를 풀면 묻고, 일지는 남긴다", () => {
    let wl = doneAndLogged(base(), "t1", { date: "2099-01-10", area: "자금·지급", result: "1건 취소", now: t, entryId: "e1" });
    expect(reopenGuard(wl, "t1")).toBe("결과가 적힌 일지입니다");
    wl = reopenTodo(wl, "t1", t);
    expect(wl.entries[0]!.deleted).toBeUndefined();
    expect(wl.todos[0]!.doneOn).toBeUndefined();
  });
});
