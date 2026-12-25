import { describe, expect, it } from "vitest";
import { addCandidate, monthBoard, routineCandidates, skipCandidate } from "./monthboard";
import { syncRoutineTodos } from "./measures";
import { emptyWorklog, type Entry, type Routine, type Worklog } from "./model";
import { mergeWorklog } from "./store";

const NOW = "2099-06-10T01:00:00Z", T = "2099-06-10";
let n = 0;
const en = (date: string, text: string): Entry => ({ id: `e${++n}`, date, area: "기타", text, qty: [], caseId: null, createdAt: NOW, updatedAt: NOW });
const rt = (x: Partial<Routine> = {}): Routine => ({ id: "r1", title: "급여대장", area: "인사·급여·복리", every: "month", day: 25, createdAt: "2099-04-01T01:00:00Z", updatedAt: NOW, ...x });
const pay = ["01-24", "02-25", "03-26", "04-25", "05-27"].map((d) => en(`2099-${d}`, `${+d.slice(0, 2)}월 급여대장 작성`));

describe("이달 업무표: 지난 기록에서 되풀이하는 일 찾기(사용자 2026-12-25)", () => {
  it("여러 달에 되풀이한 일을 주로 하던 날과 함께 제안한다", () => {
    const c = routineCandidates({ ...emptyWorklog(), entries: pay }, T);
    expect(c).toEqual([{ name: "급여대장", every: "month", from: 24, to: 25, day: 25, months: 5, count: 5 }]);
  });
  it("두 달뿐이면 제안하지 않고, 이미 등록했거나 「안 함」을 누른 것도 뺀다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: pay };
    expect(routineCandidates({ ...wl, entries: pay.slice(3) }, T)).toEqual([]);
    expect(routineCandidates({ ...wl, routines: [rt()] }, T)).toEqual([]);
    const off = skipCandidate(wl, "급여대장", NOW);
    expect(routineCandidates(off, T)).toEqual([]);
    expect(routineCandidates(mergeWorklog(wl, off), T)).toEqual([]);
  });
  it("지난 기록이 1년보다 오래되면 보지 않는다", () => {
    expect(routineCandidates({ ...emptyWorklog(), entries: pay }, "2101-01-10")).toEqual([]);
  });
  it("매주 하던 일은 요일로 제안한다", () => {
    const fr = ["2099-04-24", "2099-05-01", "2099-05-08", "2099-05-15", "2099-05-22", "2099-05-29"].map((d) => en(d, "주간 자금보고서 작성"));
    const [c] = routineCandidates({ ...emptyWorklog(), entries: fr }, T);
    expect([c!.name, c!.every, c!.day]).toEqual(["주간 자금 보고", "week", 5]);
  });
  it("「등록」을 누르면 반복 업무가 되고, 같은 이름을 두 번 등록하지 않는다", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: pay }, c = routineCandidates(wl, T)[0]!;
    const one = addCandidate(wl, c, "r9", NOW);
    expect(one.routines).toMatchObject([{ id: "r9", title: "급여대장", every: "month", day: 25, area: "인사·급여·복리" }]);
    expect(addCandidate(one, c, "r8", NOW).routines).toHaveLength(1);
  });
});

describe("이달 업무표의 줄", () => {
  const wl = syncRoutineTodos({ ...emptyWorklog(), entries: pay, routines: [rt(), rt({ id: "r2", title: "주간 자금 보고", every: "week", day: 5 }), rt({ id: "r3", title: "부가세 신고", every: "quarter", month: 1, day: 25 }), rt({ id: "r4", title: "지움", deleted: true })] }, T, NOW, () => `t${++n}`);
  it("등록한 일의 이달 회차와 주로 하던 날. 이달에 없는 분기 업무와 지운 것은 빼고, 아직 안 올라온 회차도 보인다", () => {
    const rows = monthBoard(wl, "2099-06", T);
    expect(rows.map((r) => r.title)).toEqual(["주간 자금 보고", "급여대장"]);
    expect(rows[1]).toMatchObject({ usual: [24, 25], turns: [{ due: "2099-06-25", state: "기한 전" }] });
    expect(rows[0]!.turns.map((t) => [t.due, t.state])).toEqual([["2099-06-05", "늦음"], ["2099-06-12", "이번 주"], ["2099-06-19", "기한 전"], ["2099-06-26", "기한 전"]]);
  });
  it("끝낸 회차는 한 날과 함께 끝남으로 보인다", () => {
    const w = { ...wl, todos: wl.todos.map((t) => (t.due === "2099-06-05" ? { ...t, doneOn: "2099-06-04" } : t)) };
    expect(monthBoard(w, "2099-06", T)[0]!.turns[0]).toMatchObject({ state: "끝남", done: "2099-06-04" });
  });
  it("틀을 만들기 전 달은 비어 있다", () => { expect(monthBoard(wl, "2099-03", T)).toEqual([]); });
});
