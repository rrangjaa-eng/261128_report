// 업무 한 건이 그 기간 끝에 진행 중인지 정하는 한 곳. 업무 보고의 첫 장(rolepage.ts)과 붙임 줄(draft.ts)이 함께 쓴다.
// 규칙은 진행 건 카드(board.ts)와 같다: 남은 할 일이 있거나, 결과를 적지도 끝내지도 않은 사안이면 진행 중. 이어지는 것이 없는 일지는 처리한 일이다.
import { seoulIso } from "../calc/util";
import { boardCards, type Card } from "./board";
import { DUTIES, dutyOf } from "./duty";
import type { Entry, Todo, Worklog } from "./model";
import { forReport } from "./model";

/** 그날까지의 기록만: 뒤에 적은 일지·할 일을 빼고, 뒤에 끝난 것은 아직 안 끝난 것으로(지난 기간 보고가 그 기간 기준으로 나오게). */
export function asOf(wl: Worklog, end: string): Worklog {
  const entries = wl.entries.filter((e) => !e.deleted && e.date <= end).map((e): Entry => {
    const { endedOn, ...rest } = e, x: Entry = endedOn && endedOn > end ? rest : e;
    if (!x.detail?.resultDate || x.detail.resultDate <= end) return x;
    const { result: _r, resultDate: _d, resultBy: _b, ...detail } = x.detail;
    return { ...x, detail };
  });
  const have = new Set(entries.map((e) => e.id));
  const todos = wl.todos.filter((t) => !t.deleted && (t.fromEntry && have.has(t.fromEntry) || seoulIso(t.createdAt) <= end || (t.doneOn && t.doneOn <= end))).map((t): Todo => {
    if (!t.doneOn || t.doneOn <= end) return t;
    const { doneOn: _o, doneAt: _a, entryId: _e, ...rest } = t;
    return rest;
  });
  const cases = wl.cases.filter((c) => !c.deleted && (seoulIso(c.createdAt) <= end || entries.some((e) => e.caseId === c.id))).map((c) => {
    if (!c.endedOn || c.endedOn <= end) return c;
    const { endedOn: _e, ...rest } = c;
    return rest;
  });
  return { ...wl, entries, todos, cases, ...(wl.stages ? { stages: Object.fromEntries(Object.entries(wl.stages).filter(([, m]) => m.on <= end)) } : {}) };
}

/** end 기준 진행 중인 업무(시작하지 않은 할 일은 뺀다), 업무 구분 차례. 열쇠는 업무 줄(draft.ts works)과 같다. */
export function ongoingAt(wl0: Worklog, end: string): Card[] {
  const wl = asOf(forReport(wl0), end), at = (c: Card) => DUTIES.indexOf(dutyOf(c.entries[0] ?? { text: c.title }, wl));
  return boardCards(wl, end).filter((c) => c.stage !== "끝남" && (c.entries.length > 0 || c.stage !== "할 일")).sort((a, b) => at(a) - at(b));
}
