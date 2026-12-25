// 할 일(사용자 요청 2026-11-30): 체크하면 그날 일지 1건이 생긴다. 확인된 결과를 적으면 그 일지가 성과 사례가 된다(결과 확인일 = 완료일).
// 결과를 적지 않으면 업무 기록 1건으로만 센다. 할 일 자체는 어떤 숫자에도 들지 않는다.
import type { Area, Entry, Next, Todo, Worklog } from "./model";
import { entryKind, nextsOf } from "./model";
import { isoAddDays } from "../calc/util";

/** 다음 할 일 줄의 열쇠 = 일지 + 줄 번호(사용자 2026-12-07 줄마다 할 일 하나). 할 일이 맡은 줄인지는 이것으로만 본다. */
export const nextTodoKey = (entryId: string, idx: number) => `${entryId}#${idx}`;
/** nextTodoKey 를 거꾸로 읽음(첫 화면 「이어서」 단추). */
export const splitNextKey = (k: string) => { const i = k.lastIndexOf("#"); return i < 0 ? { entryId: k, idx: 0 } : { entryId: k.slice(0, i), idx: Number(k.slice(i + 1)) || 0 }; };
/** 할 일이 맡은 다음 할 일 줄의 열쇠(첫 줄은 예전처럼 fromIdx 없음 = 0). */
export const todoNextKey = (t: Pick<Todo, "fromEntry" | "fromIdx">) => nextTodoKey(t.fromEntry ?? "", t.fromIdx ?? 0);
/** 할 일이 아직 맡지 않은 다음 할 일 줄(지운 일지는 뺌). 저장(syncNextTodos)과 파일 가져오기 미리 알림이 함께 쓴다. */
export function unclaimedNexts(wl: Worklog, entries: readonly Entry[] = wl.entries): { e: Entry; nx: Next & { idx: number } }[] {
  const have = new Set(wl.todos.filter((t) => t.fromEntry).map(todoNextKey));
  return entries.filter((e) => !e.deleted).flatMap((e) => nextsOf(e.detail).filter((nx) => !have.has(nextTodoKey(e.id, nx.idx))).map((nx) => ({ e, nx })));
}
/** 다음 할 일 줄 → 할 일(담당은 괄호). 저장 때 올리기·지난 다음 조치 되살리기가 함께 쓴다. */
export const todoFromNext = (e: Entry, nx: Next & { idx: number }, id: string, now: string): Todo => ({
  id, kind: entryKind(e), title: nx.what.trim() + (nx.who?.trim() ? ` (${nx.who.trim()})` : ""), ...(nx.due ? { due: nx.due } : {}),
  area: e.area, caseId: e.caseId, fromEntry: e.id, ...(nx.idx ? { fromIdx: nx.idx } : {}), createdAt: now, updatedAt: now,
});

/** 일지의 "다음 조치"를 할 일로 올린다(이미 있으면 그대로). 바뀐 일지 목록을 돌려준다. */
export function syncNextTodos(wl: Worklog, now: string, mkId: () => string): Worklog {
  const add = unclaimedNexts(wl).map(({ e, nx }) => todoFromNext(e, nx, mkId(), now));
  return add.length ? { ...wl, todos: [...wl.todos, ...add] } : wl;
}

/** 끝난 일지로 닫기(사용자 카드 2026-12-25 「비워도 끝낼 수 있게」). 결과가 있으면 결과 확인이 끝을 말하므로 종료 표시를 두지 않고, 안 끝난 다음 할 일이 있으면 닫지 않는다. */
export function closeEntry(wl: Worklog, entryId: string, on: string, now: string): Worklog {
  const waits = wl.todos.some((t) => t.fromEntry === entryId && !t.deleted && !t.doneOn);
  return { ...wl, entries: wl.entries.map((e) => {
    if (e.id !== entryId || e.deleted) return e;
    const { endedOn, ...rest } = e;
    if (e.detail?.result?.trim()) return endedOn ? { ...rest, updatedAt: now } : e;
    return waits || endedOn ? e : { ...e, endedOn: on, updatedAt: now };
  }) };
}

export function completeTodo(wl: Worklog, id: string, a: { date: string; area: Area; result?: string; resultBy?: string; now: string; entryId: string }): Worklog {
  const t = wl.todos.find((x) => x.id === id && !x.deleted);
  if (!t || t.doneOn) return wl;
  const result = a.result?.trim();
  const e: Entry = { id: a.entryId, kind: t.kind ?? (t.caseId ? "이슈" : "정기"), date: a.date, area: t.area ?? a.area, text: t.title, qty: [], caseId: t.caseId ?? null,
    ...(result ? { detail: { result, resultDate: a.date, ...(a.resultBy?.trim() ? { resultBy: a.resultBy.trim() } : {}) } } : {}), createdAt: a.now, updatedAt: a.now };
  return closeEntry({ ...wl, entries: [...wl.entries, e], todos: wl.todos.map((x) => (x.id === id ? { ...x, doneOn: a.date, doneAt: a.now, entryId: e.id, updatedAt: a.now } : x)) }, e.id, a.date, a.now);
}

// ───────── 한 일은 한 번만(사용자 2026-12-01 「이어서 한 일과 할 일 완료가 중복」) ─────────
/** 이 할 일을 묶을 수 있는 이미 적은 일지: 같은 사안, 할 일 등록 뒤에 적음, 다음 조치를 낸 일지 아님, 다른 할 일에 안 묶임. 최근 것부터. */
export function bindCandidates(wl: Worklog, t: Todo): Entry[] {
  if (!t.caseId) return [];
  const used = new Set(wl.todos.filter((x) => !x.deleted && x.id !== t.id).flatMap((x) => [x.entryId, ...(x.parts ?? []).map((p) => p.entryId)]).filter(Boolean));
  return wl.entries.filter((e) => !e.deleted && e.caseId === t.caseId && e.id !== t.fromEntry && e.id !== t.entryId && !used.has(e.id)
    && e.createdAt >= t.createdAt).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}
/** 할 일을 이미 적은 일지로 완료(새 일지 없음). 결과를 적었고 그 일지에 결과가 없으면 그 일지에 남긴다. */
/** carried = 일부만 됨: 남은 일을 그 일지의 「다음 할 일」로 넘기고 이 할 일은 「이어짐」으로 닫는다(사용자 2026-12-02). */
export function completeTodoWith(wl: Worklog, id: string, entryId: string, a: { date: string; result?: string; resultBy?: string; now: string; carried?: boolean }): Worklog {
  const t = wl.todos.find((x) => x.id === id && !x.deleted), e = wl.entries.find((x) => x.id === entryId && !x.deleted);
  if (!t || t.doneOn || !e) return wl;
  const result = a.result?.trim();
  const entries = result && !e.detail?.result?.trim() ? wl.entries.map((x) => (x.id === entryId ? { ...x, detail: { ...x.detail, result, resultDate: a.date, ...(a.resultBy?.trim() ? { resultBy: a.resultBy.trim() } : {}) }, updatedAt: a.now } : x)) : wl.entries;
  const next: Worklog = { ...wl, entries, todos: wl.todos.map((x) => (x.id === id ? { ...x, doneOn: a.date, doneAt: a.now, entryId, bound: true as const, ...(a.carried ? { carried: true as const } : {}), updatedAt: a.now } : x)) };
  return a.carried ? next : closeEntry(next, entryId, a.date, a.now);
}
/** 이미 생긴 중복: 할 일 완료로 생긴 일지를 지움 표시하고 적어 둔 일지(keepId)에 묶는다. 결과는 옮긴다. */
export function mergeDone(wl: Worklog, id: string, keepId: string, now: string): Worklog {
  const t = wl.todos.find((x) => x.id === id && !x.deleted);
  if (!t?.doneOn || !t.entryId || t.bound || t.entryId === keepId) return wl;
  const gen = wl.entries.find((x) => x.id === t.entryId), keep = wl.entries.find((x) => x.id === keepId && !x.deleted);
  if (!keep) return wl;
  const r = gen?.detail?.result?.trim();
  const entries = wl.entries.map((x) => x.id === t.entryId ? { ...x, deleted: true as const, updatedAt: now }
    : x.id === keepId && r && !x.detail?.result?.trim() ? { ...x, detail: { ...x.detail, result: r, resultDate: gen!.detail!.resultDate ?? t.doneOn! }, updatedAt: now } : x);
  return { ...wl, entries, todos: wl.todos.map((x) => (x.id === id ? { ...x, entryId: keepId, bound: true as const, updatedAt: now } : x)) };
}
/** 완료한 할 일과 겹쳐 보이는 일지: 할 일 등록 뒤 같은 사안에 적었고 일한 날이 완료일과 같은 것(완료 앞뒤 어느 쪽에 적었든). 없으면 []. 고르는 것은 본인. */
export const dupOf = (wl: Worklog, t: Todo): Entry[] => (t.doneOn && t.entryId && !t.bound ? bindCandidates(wl, t).filter((e) => e.date === t.doneOn) : []);

/** 일부 처리(사용자 2026-11-30 「월 중간마다 카드 전표를 미리 입력」): 완료 전에 나눠 한 날을 그 회차에 붙이고 일지 1건을 남긴다. */
export function partTodo(wl: Worklog, id: string, a: { date: string; area: Area; note?: string; now: string; entryId: string }): Worklog {
  const t = wl.todos.find((x) => x.id === id && !x.deleted);
  if (!t || t.doneOn) return wl;
  const note = a.note?.trim();
  const e: Entry = { id: a.entryId, kind: t.kind ?? "정기", date: a.date, area: t.area ?? a.area, text: `${t.title} 일부 처리${note ? `: ${note}` : ""}`, qty: [], caseId: t.caseId ?? null, createdAt: a.now, updatedAt: a.now };
  return { ...wl, entries: [...wl.entries, e], todos: wl.todos.map((x) => (x.id === id ? { ...x, parts: [...(x.parts ?? []), { date: a.date, entryId: e.id }], updatedAt: a.now } : x)) };
}
/** 지우지 않은 일지가 남아 있는 일부 처리 날(오래된 순). */
export function liveParts(wl: Worklog, t: Todo): string[] {
  const gone = new Set(wl.entries.filter((e) => e.deleted).map((e) => e.id));
  return (t.parts ?? []).filter((x) => !gone.has(x.entryId)).map((x) => x.date).sort();
}

/** 체크를 풀 때 그 일지를 지우면 안 되는 까닭(결과가 적혔거나 확정본 근거). 없으면 null(검토 반영 2026-11-30). */
export function reopenGuard(wl: Worklog, id: string): string | null {
  const t = wl.todos.find((x) => x.id === id), e = t?.entryId ? wl.entries.find((x) => x.id === t.entryId) : undefined;
  if (!e || e.deleted) return null;
  const inConf = wl.reports.some((r) => !r.deleted && r.confirmed?.items.some((x) => x.refs.includes(e.id)));
  return inConf ? "확정한 보고서의 근거입니다" : e.detail?.result?.trim() ? "결과가 적힌 일지입니다" : null;
}
/** 체크 풀기: keepEntry 면 일지는 그대로, 아니면 지움 표시(확정 보고서 근거가 사라지지 않게 실제로 지우지는 않음). */
export function reopenTodo(wl: Worklog, id: string, now: string, keepEntry = false): Worklog {
  const t = wl.todos.find((x) => x.id === id);
  if (!t?.doneOn) return wl;
  return { ...wl,
    entries: keepEntry || t.bound ? wl.entries : wl.entries.map((e) => (e.id === t.entryId ? { ...e, deleted: true as const, updatedAt: now } : e)),
    todos: wl.todos.map((x) => (x.id === id ? (({ bound: _b, carried: _c, ...rest }) => ({ ...rest, doneOn: undefined, doneAt: undefined, entryId: undefined, updatedAt: now }))(x) : x)) };
}

/** 「곧 할 일」 = 기한 7일 전부터(사용자 카드 2026-12-17). 오늘 일지·첫 화면·반복 업무 보이기가 이것 하나. */
export const SOON_DAYS = 7;

/** 보이는 순서: 안 한 것(기한 지난 것 → 기한 가까운 것 → 기한 없음) 다음 최근 완료.
 *  shown = 보일 안 한 것: 반복 업무는 기한이 SOON_DAYS 안에 들어올 때부터. */
export function todoList(wl: Worklog, today: string) {
  const live = wl.todos.filter((t) => !t.deleted);
  const open = live.filter((t) => !t.doneOn).sort((a, b) => (a.due ?? "9999") < (b.due ?? "9999") ? -1 : (a.due ?? "9999") > (b.due ?? "9999") ? 1 : a.createdAt < b.createdAt ? -1 : 1);
  const done = live.filter((t) => t.doneOn).sort((a, b) => (a.doneOn! < b.doneOn! ? 1 : -1));
  const soonEnd = isoAddDays(today, SOON_DAYS);
  const shown = open.filter((t) => !t.fromRoutine || !t.due || t.due <= soonEnd);
  return { open, shown, overdue: open.filter((t) => t.due && t.due < today), soon: open.filter((t) => t.due && t.due >= today && t.due <= soonEnd), done };
}

/** 할 일 고치기(제안서 2차 6-2 5번): 제목(빈 칸이면 그대로)·기한(빈 칸이면 기한 없음). 반복 업무에서 온 할 일은 기한이 약속한 날이라 바꾸지 않는다. */
export function editTodo(wl: Worklog, id: string, a: { title?: string; due?: string }, now: string): Worklog {
  return { ...wl, todos: wl.todos.map((t) => {
    if (t.id !== id) return t;
    const title = a.title?.trim() || t.title;
    const { due: _old, ...rest } = t;
    const due = t.fromRoutine ? t.due : a.due === undefined ? t.due : a.due || undefined;
    return { ...rest, title, ...(due ? { due } : {}), updatedAt: now };
  }) };
}
