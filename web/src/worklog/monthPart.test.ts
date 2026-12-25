// 「이달 업무표」·「진행 건」 화면 그리기(2026-12-25 승인 설계). 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { boardHtml } from "./boardPart";
import { monthHtml } from "./monthPart";
import { emptyWorklog, type Entry, type Routine, type Todo, type Worklog } from "./model";
import { syncRoutineTodos } from "./measures";

const T = "2099-04-15", at = (d: string) => `${d}T01:00:00Z`;
const E = (id: string, date: string, text: string, o: Partial<Entry> = {}): Entry => ({ id, date, area: "자금·지급", text, qty: [], caseId: null, createdAt: at(date), updatedAt: at(date), ...o });
const D = (o: Partial<Todo> & { id: string }): Todo => ({ title: o.id, createdAt: at(T), updatedAt: at(T), ...o });
const W = (o: Partial<Worklog>): Worklog => ({ ...emptyWorklog(), ...o });
const pay = ["2099-01-24", "2099-02-25", "2099-03-24"].map((d, i) => E(`p${i}`, d, "급여대장 정리"));

describe("이달 업무표", () => {
  it("업무 줄마다 그달 날수만큼 칸이 있고, 끝낸 날에 ✓", () => {
    const r: Routine = { id: "r1", title: "급여대장", area: "인사·급여·복리", every: "month", day: 10, createdAt: at("2099-01-01"), updatedAt: at("2099-01-01") };
    let n = 0, wl = syncRoutineTodos(W({ entries: pay, routines: [r] }), "2099-04-08", at("2099-04-08"), () => `t${n++}`);
    wl = { ...wl, todos: wl.todos.map((t) => ({ ...t, doneOn: "2099-04-09", doneAt: at("2099-04-09") })) };
    const h = monthHtml(wl, "2099-04", T);
    expect(h.match(/<th class="wl-md[ "]/g)).toHaveLength(30);
    expect(h).toMatch(/data-day="9"[^>]*>✓/);
    expect(h).toContain("끝남");
    expect(h).toContain("신고 기한이 아닙니다");
  });
  it("등록하지 않은 되풀이 업무는 등록·안 함만 묻는다", () => {
    const h = monthHtml(W({ entries: pay }), "2099-04", T);
    expect(h).toContain('data-cadd="급여대장"');
    expect(h).toContain('data-cskip="급여대장"');
    expect(h).toMatch(/is-usual/);
  });
  it("아무것도 없으면 어디서 등록하는지 한 줄", () => expect(monthHtml(W({}), "2099-04", T)).toContain("반복 업무 관리"));
});

describe("진행 건", () => {
  it("네 칸에 카드가 들어가고, 회신 기다림은 누구를 며칠째인지 보인다", () => {
    const e = E("e1", "2099-04-10", "증빙 요청", { detail: { next: { what: "증빙 수령", who: "영업팀", due: "" } } });
    const wl = W({ entries: [e], todos: [D({ id: "t1", title: "증빙 수령", fromEntry: "e1", fromIdx: 0 }), D({ id: "t2", title: "새 할 일 <b>" })] });
    const h = boardHtml(wl, T);
    for (const s of ["할 일", "하는 중", "회신 기다림", "끝남"]) expect(h).toContain(`data-stage="${s}"`);
    expect(h).toContain("영업팀 · 5일째");
    expect(h).toContain("새 할 일 &lt;b&gt;");
    expect(h.match(/<select data-move=/g)).toHaveLength(2);
  });
});
