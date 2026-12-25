import { describe, expect, it } from "vitest";
import { boardCards, dropLine, finishTodo, linesToLog, logLine, moveCard } from "./board";
import { emptyWorklog, type Entry, type Todo, type Worklog } from "./model";
import { reopenTodo } from "./todos";
import { mergeWorklog } from "./store";

const T = "2099-03-10", A = "2099-03-05T01:00:00Z", NOW = "2099-03-10T02:00:00Z", LATER = "2099-03-10T03:00:00Z";
const en = (id: string, date: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "기타", text, qty: [], caseId: null, createdAt: A, updatedAt: A, ...x });
const td = (id: string, title: string, x: Partial<Todo> = {}): Todo => ({ id, title, createdAt: A, updatedAt: A, ...x });
const wl0 = (x: Partial<Worklog>): Worklog => ({ ...emptyWorklog(), ...x });
const one = (wl: Worklog) => boardCards(wl, T).map((c) => [c.title, c.stage]);

describe("진행 건: 이어지는 일만 카드로(사용자 2026-12-25 칸반)", () => {
  it("따로 더한 할 일은 할 일, 이어진 일지가 있으면 하는 중. 혼자인 일지와 반복 업무는 카드가 아니다", () => {
    const wl = wl0({ entries: [en("a", "2099-03-05", "지원금 신청"), en("solo", "2099-03-05", "급여대장")],
      todos: [td("t1", "보완 서류 제출", { fromEntry: "a" }), td("t2", "교육 확인서 서명"), td("r", "급여대장", { fromRoutine: "r1|2099-03-25", due: "2099-03-25" })] });
    expect(one(wl)).toEqual([["지원금 신청", "하는 중"], ["교육 확인서 서명", "할 일"]]);
  });
  it("다른 사람이 할 다음 일만 남았으면 회신 기다림: 누구를 며칠째", () => {
    const wl = wl0({ entries: [en("a", "2099-03-05", "정산서 요청", { detail: { next: { what: "정산서 회신", who: "임대인", due: "" } } })], todos: [td("t1", "정산서 회신 (임대인)", { fromEntry: "a" })] });
    expect(boardCards(wl, T)[0]).toMatchObject({ stage: "회신 기다림", who: "임대인", days: 5 });
  });
  it("남은 할 일이 없으면 끝남이고, 이레가 지난 끝난 일은 보이지 않는다", () => {
    const mk = (d: string) => wl0({ entries: [en("a", "2099-02-01", "요청"), en("b", d, "정리함", { endedOn: d })], todos: [td("t", "정리", { fromEntry: "a", entryId: "b", doneOn: d, doneAt: `${d}T01:00:00Z` })] });
    expect(one(mk("2099-03-08"))).toEqual([["요청", "끝남"]]);
    expect(one(mk("2099-02-20"))).toEqual([]);
  });
});

describe("카드 옮기기", () => {
  const wl = wl0({ entries: [], todos: [td("t1", "임대료 정산서")] });
  const card = () => boardCards(wl, T)[0]!;
  it("회신 기다림으로 옮기면 상대와 날짜가 남고, 일지에 넣을 줄이 함께 생긴다", () => {
    const w = moveCard(wl, card(), "회신 기다림", { who: "관리사무소", today: T, now: NOW });
    expect(boardCards(w, "2099-03-12")[0]).toMatchObject({ stage: "회신 기다림", who: "관리사무소", days: 2 });
    expect(linesToLog(w)).toMatchObject([{ date: T, text: "임대료 정산서: 관리사무소에 회신 요청" }]);
    expect(w.entries).toHaveLength(0);   // 넣기를 누르기 전에는 일지가 아니다
  });
  it("「넣기」를 누르면 일지가 생겨 그 건에 이어지고, 줄은 사라진다. 카드는 하나 그대로", () => {
    const w = moveCard(wl, card(), "회신 기다림", { who: "관리사무소", today: T, now: NOW });
    const x = logLine(w, linesToLog(w)[0]!, "e1", LATER);
    expect(x.entries).toMatchObject([{ id: "e1", date: T, text: "임대료 정산서: 관리사무소에 회신 요청", createdAt: NOW }]);
    expect(linesToLog(x)).toEqual([]);
    expect(boardCards(x, T)).toHaveLength(1);
    expect(boardCards(x, T)[0]!.stage).toBe("회신 기다림");
  });
  it("「빼기」를 누르면 일지 없이 줄만 사라진다", () => {
    const w = moveCard(wl, card(), "하는 중", { today: T, now: NOW });
    const x = dropLine(w, linesToLog(w)[0]!, LATER);
    expect(linesToLog(x)).toEqual([]); expect(x.entries).toHaveLength(0); expect(one(x)).toEqual([["임대료 정산서", "하는 중"]]);
  });
  it("끝남으로 옮기면 할 일도 끝나고, 줄은 한 번만 생긴다. 되돌리면 할 일과 줄이 함께 돌아온다", () => {
    const w = moveCard(wl, card(), "끝남", { today: T, now: NOW });
    expect(w.todos[0]).toMatchObject({ doneOn: T, doneAt: NOW });
    expect(linesToLog(w).map((l) => l.text)).toEqual(["임대료 정산서"]);
    const b = moveCard(w, boardCards(w, T)[0]!, "할 일", { today: T, now: LATER });
    expect(b.todos[0]!.doneOn).toBeUndefined(); expect(linesToLog(b)).toEqual([]); expect(one(b)).toEqual([["임대료 정산서", "할 일"]]);
  });
  it("하루에 여러 번 옮기면 마지막 것만 줄로 남고, 할 일로 되돌리면 줄이 없다", () => {
    const a = moveCard(wl, card(), "하는 중", { today: T, now: NOW });
    const b = moveCard(a, boardCards(a, T)[0]!, "회신 기다림", { who: "총무팀", today: T, now: LATER });
    expect(linesToLog(b).map((l) => l.text)).toEqual(["임대료 정산서: 총무팀에 회신 요청"]);
    expect(linesToLog(moveCard(b, boardCards(b, T)[0]!, "할 일", { today: T, now: "2099-03-10T04:00:00Z" }))).toEqual([]);
  });
  it("사안을 끝남으로 옮기면 사안이 끝나고, 다시 옮기면 풀린다", () => {
    const c = wl0({ cases: [{ id: "c1", title: "미지급 확인", area: "기타", createdAt: A, updatedAt: A }], entries: [en("a", "2099-03-05", "찾음", { caseId: "c1" })] });
    const w = moveCard(c, boardCards(c, T)[0]!, "끝남", { today: T, now: NOW });
    expect(w.cases[0]!.endedOn).toBe(T); expect(linesToLog(w).map((l) => l.text)).toEqual(["미지급 확인: 마침"]);
    const b = moveCard(w, boardCards(w, T)[0]!, "하는 중", { today: T, now: LATER });
    expect(b.cases[0]!.endedOn).toBeUndefined(); expect(one(b)).toEqual([["미지급 확인", "하는 중"]]);
  });
  it("옮긴 뒤 새 다음 할 일이 생기면 다시 계산하고, 다른 기기 것과 합쳐도 단계가 남는다", () => {
    const w = moveCard(wl, card(), "회신 기다림", { who: "총무팀", today: T, now: NOW });
    expect(one(mergeWorklog(wl, w))).toEqual([["임대료 정산서", "회신 기다림"]]);
    const x = logLine(w, linesToLog(w)[0]!, "e1", LATER);
    const y = { ...x, todos: [...x.todos, td("t9", "정산서 검산", { fromEntry: "e1", createdAt: LATER })] };
    expect(boardCards(y, T)[0]!.stage).toBe("하는 중");
  });
});

describe("할 일 「끝남」은 한 번에(일지에 넣을지는 따로)", () => {
  const wl = wl0({ todos: [td("t1", "잔금 이체", { area: "자금·지급" })] });
  it("누르면 바로 끝나고 일지에 넣을 줄이 생긴다. 넣으면 누른 시각으로 남고 할 일과 이어진다", () => {
    const w = finishTodo(wl, "t1", T, NOW);
    expect(w.todos[0]).toMatchObject({ doneOn: T, doneAt: NOW }); expect(w.entries).toEqual([]);
    const x = logLine(w, linesToLog(w)[0]!, "e1", LATER);
    expect(x.entries[0]).toMatchObject({ id: "e1", text: "잔금 이체", area: "자금·지급", date: T, createdAt: NOW, endedOn: T });
    expect(x.todos[0]!.entryId).toBe("e1"); expect(linesToLog(x)).toEqual([]);
  });
  it("되돌리면 줄도 사라진다. 이미 끝난 것은 다시 바꾸지 않는다", () => {
    const w = finishTodo(wl, "t1", T, NOW);
    expect(linesToLog(reopenTodo(w, "t1", LATER))).toEqual([]);
    expect(finishTodo(w, "t1", "2099-03-11", LATER)).toBe(w);
  });
  it("뺀 줄은 다시 묻지 않고, 예전에 일지 없이 끝난 할 일도 새로 묻지 않는다", () => {
    const w = finishTodo(wl, "t1", T, NOW);
    expect(linesToLog(dropLine(w, linesToLog(w)[0]!, LATER))).toEqual([]);
    expect(linesToLog(wl0({ todos: [td("old", "예전 일", { doneOn: "2099-03-01", doneAt: A })] }))).toEqual([]);
  });
});
