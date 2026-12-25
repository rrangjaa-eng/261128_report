import { describe, expect, it } from "vitest";
import { addEntryLine, addTodoLine, editLineEntry, putEntry, resultDay } from "./quick";
import { finishTodo, linesToLog, logLine } from "./board";
import { setMinutes } from "./worktime";
import { setKind } from "./kind";
import { emptyWorklog, entryProblems, type Entry, type Worklog } from "./model";

const T = "2099-03-10", NOW = "2099-03-10T02:00:00Z", LATER = "2099-03-10T03:00:00Z";
const ps = [{ id: "1203", name: "고객 초청 행사", client: "하늘전자", team: "1팀" }];
const add = (wl: Worklog, raw: string, id = "e1") => addEntryLine(wl, raw, { date: T, id, now: NOW, projects: ps });

describe("한 일 한 줄 적기", () => {
  it("글은 적은 그대로, 프로젝트·분야·구분은 시스템이 채운다", () => {
    const e = add(emptyWorklog(), " 고객 초청 행사 계산서 금요일까지 발행 요청 ").entries[0]!;
    expect(e).toMatchObject({ text: "고객 초청 행사 계산서 금요일까지 발행 요청", project: "1203", date: T, kind: "정기" });
    expect(e.areaWhy ?? e.areaCheck).toBeTruthy();
    expect(e.kindWhy).toBeTruthy();
    expect(entryProblems(e, T)).toEqual([]);
  });
  it("한 줄만 적어도 끝난 일이 된다(진행 중으로 남지 않음)", () => {
    expect(add(emptyWorklog(), "이중 지급 발견해 정정").entries[0]!.endedOn).toBe(T);
  });
  it("빈 줄은 아무것도 만들지 않는다", () => { const wl = emptyWorklog(); expect(add(wl, "   ")).toBe(wl); });
});

describe("할 일 한 줄 적기", () => {
  it("기한과 프로젝트를 읽는다", () => {
    const wl = addTodoLine(emptyWorklog(), "내일까지 고객 초청 행사 견적 받기", { today: T, id: "t1", now: NOW, projects: ps });
    expect(wl.todos[0]).toMatchObject({ title: "고객 초청 행사 견적 받기", due: "2099-03-11", project: "1203" });
  });
  it("끝낸 뒤 일지에 넣으면 프로젝트가 이어지고 구분은 시스템이 정한다", () => {
    let wl = addTodoLine(emptyWorklog(), "고객 초청 행사 견적 오류 바로잡기", { today: T, id: "t1", now: NOW, projects: ps });
    wl = finishTodo(wl, "t1", T, NOW);
    wl = logLine(wl, linesToLog(wl)[0]!, LATER);
    expect(wl.entries[0]).toMatchObject({ project: "1203" });
    expect(wl.entries[0]!.kindWhy).toBeTruthy();
  });
});

describe("결과 확인일 기본값(한 줄·큰 창 한 규칙)", () => {
  it("새 일지는 그 날짜, 적어 둔 일지에 더하면 오늘, 미래 날짜는 되지 않는다", () => {
    expect([resultDay("2099-03-05", true, T), resultDay("2099-03-05", false, T), resultDay("2099-03-20", true, T), resultDay("2099-03-20", false, T)]).toEqual(["2099-03-05", T, T, T]);
  });
});

describe("칸 셋 고치기(한 일·프로젝트·결과)", () => {
  const base = add(emptyWorklog(), "전표 정리");
  const edit = (wl: Worklog, x: Partial<{ text: string; project: string; result: string }>) => editLineEntry(wl, "e1", { text: wl.entries[0]!.text, project: wl.entries[0]!.project ?? "", result: wl.entries[0]!.detail?.result ?? "", ...x }, T, LATER).entries[0]!;
  it("결과를 적으면 확인한 날은 오늘, 지우면 결과에 딸린 칸도 함께 지운다", () => {
    const e = edit(base, { result: "12건 맞춤" });
    expect(e.detail).toMatchObject({ result: "12건 맞춤", resultDate: T });
    expect(entryProblems(e, T)).toEqual([]);
    const back = edit({ ...base, entries: [{ ...e, detail: { ...e.detail, resultBy: "본인", action: "대조" } }] }, { result: "" });
    expect(back.detail).toEqual({ action: "대조" });
    expect(back.endedOn).toBe(T);
  });
  it("직접 고친 시간과 구분은 글을 고쳐도 그대로, 시스템이 정한 것은 새 글로 다시 정한다", () => {
    const own = setKind(setMinutes(base, "e1", 40, NOW), "e1", "개선", NOW);
    expect(edit(own, { text: "급여대장 작성" })).toMatchObject({ text: "급여대장 작성", minutes: 40, kind: "개선" });
    expect(edit(base, { text: "급여대장 작성" }).area).toBe("인사·급여·복리");
  });
  it("글을 비우면 전 글을 지킨다. 바뀐 것이 없으면 그대로", () => {
    expect(edit(base, { text: " " }).text).toBe("전표 정리");
    expect(editLineEntry(base, "e1", { text: "전표 정리", project: "", result: "" }, T, LATER)).toBe(base);
  });
});

describe("큰 적기 창 저장(putEntry)", () => {
  const base = { id: "e1", date: "2099-04-15", area: "자금·지급" as const, text: "주간 자금 보고", qty: [], caseId: null, createdAt: "2099-04-15T01:00:00Z", updatedAt: "2099-04-15T01:00:00Z" };
  const NOW = "2099-04-15T03:00:00Z", put = (wl: Worklog, entry: Entry, o: Partial<Parameters<typeof putEntry>[1]> = {}) => putEntry(wl, { entry, today: "2099-04-15", now: NOW, ...o });
  it("고쳐도 직접 고친 업무 시간처럼 창에 없는 값은 남는다", () => {
    const wl = { ...emptyWorklog(), entries: [{ ...base, minutes: 40, fromEvent: "ev1", drafts: [{ id: "d", n: 2 }] }] };
    const e = put(wl, { ...base, text: "주간 자금 보고 작성", kind: "정기" }).entries[0]!;
    expect(e).toMatchObject({ text: "주간 자금 보고 작성", minutes: 40, fromEvent: "ev1", drafts: [{ id: "d", n: 2 }] });
  });
  it("창에서 비운 칸(프로젝트·재작업)은 비워진다", () => {
    const wl = { ...emptyWorklog(), entries: [{ ...base, project: "26001", redo: { cause: "기타" as never } }] };
    const e = put(wl, { ...base, kind: "정기" }).entries[0]!;
    expect(e.project).toBeUndefined(); expect(e.redo).toBeUndefined();
  });
  it("구분을 자동으로 두면 시스템이 정하고 까닭을 남긴다. 직접 고르면 그 표현을 기억한다", () => {
    const auto = put(emptyWorklog(), { ...base });
    expect(auto.entries[0]!.kindWhy).toBeTruthy(); expect(auto.kindLearn ?? {}).toEqual({});
    const own = put(emptyWorklog(), { ...base, kind: "개선" });
    expect(own.entries[0]!.kindWhy).toBeUndefined(); expect(Object.keys(own.kindLearn ?? {})).toHaveLength(1);
  });
  it("고칠 때 구분·역할을 안 바꿨으면 새로 기억하지 않는다", () => {
    const e: Entry = { ...base, kind: "개선", detail: { role: "검토" as never } }, wl = { ...emptyWorklog(), entries: [e] };
    const r = put(wl, { ...e, detail: { role: "검토" as never, scope: "48건" } });
    expect(r.kindLearn ?? {}).toEqual({}); expect(r.roleLearn ?? {}).toEqual({});
  });
  it("이어질 일이 없으면 그날 끝난 일, 다음 할 일이나 필요한 결정이 있으면 열어 둔다", () => {
    expect(put(emptyWorklog(), { ...base }).entries[0]!.endedOn).toBe("2099-04-15");
    expect(put(emptyWorklog(), { ...base, detail: { next: { what: "회신 확인", who: "", due: "" } } }).entries[0]!.endedOn).toBeUndefined();
    expect(put(emptyWorklog(), { ...base, detail: { decisionNeeded: "대표 결재" } }).entries[0]!.endedOn).toBeUndefined();
  });
});
