import { describe, expect, it } from "vitest";
import { boardCards, dropLine, finishTodo, linesToLog, logLine, moveCard } from "./board";
import { emptyWorklog, type Entry, type Todo, type Worklog } from "./model";
import { editTodo, reopenTodo } from "./todos";
import { mergeWorklog } from "./store";
import { linked } from "./testkit";

const T = "2099-03-10", A = "2099-03-05T01:00:00Z", NOW = "2099-03-10T02:00:00Z", LATER = "2099-03-10T03:00:00Z";
const en = (id: string, date: string, text: string, x: Partial<Entry> = {}): Entry => ({ id, date, area: "기타", text, qty: [], createdAt: A, updatedAt: A, ...x });
const td = (id: string, title: string, x: Partial<Todo> = {}): Todo => ({ id, title, createdAt: A, updatedAt: A, ...x });
const wl0 = (x: Partial<Worklog>): Worklog => ({ ...emptyWorklog(), ...x });
/** 다음 할 일로 이어진 일지 둘. */
const pair = (x: Partial<Entry> = {}) => linked(wl0({ entries: [en("a", "2099-03-04", "미지급 확인"), en("b", "2099-03-05", "찾음", x)] }), "a", "b");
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
    const x = logLine(w, linesToLog(w)[0]!, LATER);
    expect(x.entries).toMatchObject([{ date: T, text: "임대료 정산서: 관리사무소에 회신 요청", createdAt: NOW }]);
    expect(linesToLog(x)).toEqual([]);
    expect(boardCards(x, T)).toHaveLength(1);
    expect(boardCards(x, T)[0]!.stage).toBe("회신 기다림");
  });
  it("「빼기」를 누르면 일지 없이 줄만 사라진다", () => {
    const w = moveCard(wl, card(), "하는 중", { today: T, now: NOW });
    const x = dropLine(w, linesToLog(w)[0]!);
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
  it("끝난 건을 하는 중으로 돌렸다가 끝남으로 옮기면 끝나고, 다시 옮기면 풀린다", () => {
    const p = pair(), c = moveCard(p, boardCards(p, T)[0]!, "하는 중", { today: T, now: "2099-03-10T01:00:00Z" }), w = moveCard(c, boardCards(c, T)[0]!, "끝남", { today: T, now: NOW });
    expect(one(w)).toEqual([["미지급 확인", "끝남"]]); expect(linesToLog(w).map((l) => l.text)).toEqual(["찾음: 마침"]);
    const b = moveCard(w, boardCards(w, T)[0]!, "하는 중", { today: T, now: LATER });
    expect(one(b)).toEqual([["미지급 확인", "하는 중"]]);
  });
  it("옮긴 뒤 새 다음 할 일이 생기면 다시 계산하고, 다른 기기 것과 합쳐도 단계가 남는다", () => {
    const w = moveCard(wl, card(), "회신 기다림", { who: "총무팀", today: T, now: NOW });
    expect(one(mergeWorklog(wl, w))).toEqual([["임대료 정산서", "회신 기다림"]]);
    const x = logLine(w, linesToLog(w)[0]!, LATER);
    const y = { ...x, todos: [...x.todos, td("t9", "정산서 검산", { fromEntry: x.entries[0]!.id, createdAt: LATER })] };
    expect(boardCards(y, T)[0]!.stage).toBe("하는 중");
  });
});

describe("되돌리기·기록과 어긋남·두 창(검토 2026-12-25)", () => {
  const wl = wl0({ todos: [td("t1", "임대료 정산서")] }), card = (w: Worklog) => boardCards(w, T)[0]!;
  const put = (w: Worklog, now = LATER) => logLine(w, linesToLog(w)[0]!, now);
  const done = put(moveCard(wl, card(wl), "끝남", { today: T, now: NOW }));
  it("끝난 카드를 되돌려도 결과를 적은 일지는 지우지 않는다. 결과가 없으면 함께 거둔다", () => {
    const res = { ...done, entries: done.entries.map((e) => ({ ...e, detail: { result: "3건 정산" } })) };
    const back = (w: Worklog) => moveCard(w, card(w), "하는 중", { today: T, now: "2099-03-10T04:00:00Z" });
    expect(back(res).entries[0]!.deleted).toBeUndefined(); expect(back(res).todos[0]!.doneOn).toBeUndefined();
    expect(back(done).entries[0]!.deleted).toBe(true);
  });
  it("할 일 목록에서 완료를 풀면 카드도 끝남에 남지 않는다", () => {
    expect(one(reopenTodo(moveCard(wl, card(wl), "끝남", { today: T, now: NOW }), "t1", LATER))).toEqual([["임대료 정산서", "할 일"]]);
  });
  it("옮긴 뒤 남은 할 일이 다른 화면에서 끝나면 끝남을 따른다", () => {
    const p = pair(), c = { ...p, todos: [...p.todos, td("t9", "정리 확인", { fromEntry: "b" })] }, w = moveCard(c, card(c), "회신 기다림", { who: "총무팀", today: T, now: NOW });
    expect(one(w)).toEqual([["미지급 확인", "회신 기다림"]]);
    expect(one({ ...w, todos: w.todos.map((t) => (t.id === "t9" ? { ...t, doneOn: T, doneAt: LATER, updatedAt: LATER } : t)) })).toEqual([["미지급 확인", "끝남"]]);
  });
  it("결과가 적힌 건을 다시 회신 기다림으로 옮기면 「넣기」 뒤에도 남고, 그 뒤 결과를 적은 일지가 생기면 끝남", () => {
    const c = pair({ detail: { result: "찾아서 정리" } });
    expect(one(c)).toEqual([["미지급 확인", "끝남"]]);
    const w = put(moveCard(c, card(c), "회신 기다림", { who: "총무팀", today: T, now: NOW }));
    expect(one(w)).toEqual([["미지급 확인", "회신 기다림"]]);
    const x = linked({ ...w, entries: [...w.entries, en("z", T, "마무리", { createdAt: "2099-03-10T05:00:00Z", detail: { result: "회신 받아 정리" } })] }, "b", "z");
    expect(one(x)).toEqual([["미지급 확인", "끝남"]]);
  });
  it("두 창에서 같은 줄을 넣어도 일지는 한 건", () => {
    const w = moveCard(wl, card(wl), "끝남", { today: T, now: NOW }), a = put(w), b = put(w, "2099-03-10T03:00:05Z");
    expect(mergeWorklog(a, b).entries).toHaveLength(1);
    const m = moveCard(wl, card(wl), "하는 중", { today: T, now: NOW });
    expect(mergeWorklog(put(m), put(m, "2099-03-10T03:00:05Z")).entries).toHaveLength(1);
  });
  it("다른 창이 같은 줄을 늦게 넣어도 그 사이 고친 일지를 덮지 않는다", () => {
    const w = moveCard(wl, card(wl), "끝남", { today: T, now: NOW }), a = put(w), late = put(w, "2099-03-10T06:00:00Z");
    const fixed = { ...a, entries: a.entries.map((e) => ({ ...e, text: "고친 글", updatedAt: "2099-03-10T05:00:00Z" })) };
    for (const m of [mergeWorklog(fixed, late), mergeWorklog(late, fixed)]) expect(m.entries.map((e) => e.text)).toEqual(["고친 글"]);
  });
  it("한 창에서 다시 연 할 일을 다른 창의 늦은 「넣기」·「빼기」가 끝난 것으로 되돌리지 않는다", () => {
    const w = finishTodo(wl, "t1", T, NOW), back = reopenTodo(put(w), "t1", "2099-03-10T05:00:00Z"), l = linesToLog(w)[0]!, at = "2099-03-10T06:00:00Z";
    for (const late of [logLine(w, l, at), dropLine(w, l)]) for (const m of [mergeWorklog(back, late), mergeWorklog(late, back)]) {
      expect(m.todos[0]!.doneOn).toBeUndefined(); expect(m.entries.filter((e) => !e.deleted)).toEqual([]);
    }
  });
  it("넣거나 뺀 할 일 줄은 다른 창의 옛 것과 합쳐도 다시 묻지 않고, 한쪽이 넣었으면 넣은 것", () => {
    const w = finishTodo(wl, "t1", T, NOW), l = linesToLog(w)[0]!, made = logLine(w, l, LATER), off = dropLine(w, l);
    for (const x of [made, off]) for (const m of [mergeWorklog(x, w), mergeWorklog(w, x)]) expect(linesToLog(m)).toEqual([]);
    for (const m of [mergeWorklog(made, off), mergeWorklog(off, made)]) expect(m.todos[0]).toMatchObject({ log: "made", entryId: made.entries[0]!.id });
  });
  it("하는 중으로 옮긴 줄을 다른 창이 늦게 넣어도 그 사이 끝낸 할 일이 다시 열리지 않는다", () => {
    const w = moveCard(wl, card(wl), "하는 중", { today: T, now: NOW }), a = put(w), fin = finishTodo(a, "t1", T, "2099-03-10T05:00:00Z"), late = put(w, "2099-03-10T06:00:00Z");
    for (const m of [mergeWorklog(fin, late), mergeWorklog(late, fin)]) { expect(m.todos[0]!.doneOn).toBe(T); expect(m.todos[0]!.parts).toHaveLength(1); }
    for (const m of [mergeWorklog(a, w), mergeWorklog(w, a)]) expect(m.todos[0]!.parts).toHaveLength(1);
  });
  it("그 사이 다른 창에서 고친 할 일(끝난 채)에 늦게 답해도 고친 글과 답이 둘 다 남는다", () => {
    const w = finishTodo(wl, "t1", T, NOW), l = linesToLog(w)[0]!, ed = editTodo(w, "t1", { title: "정산서(고침)" }, "2099-03-10T05:00:00Z");
    for (const late of [logLine(w, l, "2099-03-10T06:00:00Z"), dropLine(w, l)]) for (const m of [mergeWorklog(ed, late), mergeWorklog(late, ed)]) {
      expect(m.todos[0]!.title).toBe("정산서(고침)"); expect(linesToLog(m)).toEqual([]); expect(m.todos[0]!.entryId).toBe(late.entries[0]?.id);
    }
  });
  it("답을 옮길 때 「직접 쓴 일지에 묶음」도 함께 옮긴다: 완료를 풀어도 직접 쓴 일지는 지우지 않는다", () => {
    const w = finishTodo({ ...wl, entries: [en("k", T, "직접 쓴 일지")] }, "t1", T, NOW), p = put(w),
      kept: Worklog = { ...p, entries: p.entries.map((e) => (e.id === "k" ? e : { ...e, deleted: true as const, updatedAt: "2099-03-10T04:00:00Z" })), todos: p.todos.map((x) => ({ ...x, entryId: "k", bound: true as const, updatedAt: "2099-03-10T04:00:00Z" })) }, ed = editTodo(w, "t1", { title: "고침" }, "2099-03-10T05:00:00Z");
    for (const m of [mergeWorklog(kept, ed), mergeWorklog(ed, kept)]) {
      expect(m.todos[0]).toMatchObject({ entryId: "k", bound: true });
      expect(reopenTodo(m, "t1", "2099-03-10T06:00:00Z").entries.find((e) => e.id === "k")!.deleted).toBeUndefined();
    }
  });
  it("그 사이 다른 창에서 끝낸 할 일에 옮긴 줄을 늦게 넣어도 그 일지가 할 일에 이어진다", () => {
    const w = moveCard(wl, card(wl), "하는 중", { today: T, now: NOW }), fin = finishTodo(w, "t1", T, "2099-03-10T05:00:00Z"), late = put(w, "2099-03-10T06:00:00Z");
    for (const m of [mergeWorklog(fin, late), mergeWorklog(late, fin)]) { expect(m.todos[0]!.doneOn).toBe(T); expect(m.todos[0]!.parts?.map((p) => p.entryId)).toEqual([late.entries[0]!.id]); }
  });
  it("한 창에서 넣은 줄은 다른 창의 옛 표시와 합쳐도 다시 묻지 않는다", () => {
    const m = moveCard(wl, card(wl), "하는 중", { today: T, now: NOW }), a = put(m);
    for (const x of [mergeWorklog(a, m), mergeWorklog(m, a)]) expect(linesToLog(x)).toEqual([]);
  });
});

describe("할 일 「끝남」은 한 번에(일지에 넣을지는 따로)", () => {
  const wl = wl0({ todos: [td("t1", "잔금 이체", { area: "자금·지급" })] });
  it("누르면 바로 끝나고 일지에 넣을 줄이 생긴다. 넣으면 누른 시각으로 남고 할 일과 이어진다", () => {
    const w = finishTodo(wl, "t1", T, NOW);
    expect(w.todos[0]).toMatchObject({ doneOn: T, doneAt: NOW }); expect(w.entries).toEqual([]);
    const x = logLine(w, linesToLog(w)[0]!, LATER);
    expect(x.entries[0]).toMatchObject({ text: "잔금 이체", area: "자금·지급", date: T, createdAt: NOW, endedOn: T });
    expect(x.todos[0]!.entryId).toBe(x.entries[0]!.id); expect(linesToLog(x)).toEqual([]);
  });
  it("되돌리면 줄도 사라진다. 이미 끝난 것은 다시 바꾸지 않는다", () => {
    const w = finishTodo(wl, "t1", T, NOW);
    expect(linesToLog(reopenTodo(w, "t1", LATER))).toEqual([]);
    expect(finishTodo(w, "t1", "2099-03-11", LATER)).toBe(w);
  });
  it("뺀 줄은 다시 묻지 않고, 예전에 일지 없이 끝난 할 일도 새로 묻지 않는다", () => {
    const w = finishTodo(wl, "t1", T, NOW);
    expect(linesToLog(dropLine(w, linesToLog(w)[0]!))).toEqual([]);
    expect(linesToLog(wl0({ todos: [td("old", "예전 일", { doneOn: "2099-03-01", doneAt: A })] }))).toEqual([]);
  });
});
