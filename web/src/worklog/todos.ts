// 할 일(사용자 요청 2026-11-30): 체크하면 그날 일지 1건이 생긴다. 확인된 결과를 적으면 그 일지가 성과 사례가 된다(결과 확인일 = 완료일).
// 결과를 적지 않으면 업무 기록 1건으로만 센다. 할 일 자체는 어떤 숫자에도 들지 않는다.
import type { Area, Entry, Todo, Worklog } from "./model";
import { entryKind } from "./model";

/** 일지의 "다음 조치"를 할 일로 올린다(이미 있으면 그대로). 바뀐 일지 목록을 돌려준다. */
export function syncNextTodos(wl: Worklog, now: string, mkId: () => string): Worklog {
  const have = new Set(wl.todos.filter((t) => t.fromEntry).map((t) => t.fromEntry));
  const add: Todo[] = [];
  for (const e of wl.entries) {
    const nx = e.detail?.next;
    if (e.deleted || !nx?.what?.trim() || have.has(e.id)) continue;
    add.push({ id: mkId(), kind: entryKind(e), title: nx.what.trim() + (nx.who?.trim() ? ` (${nx.who.trim()})` : ""), ...(nx.due ? { due: nx.due } : {}), area: e.area, caseId: e.caseId, fromEntry: e.id, createdAt: now, updatedAt: now });
  }
  return add.length ? { ...wl, todos: [...wl.todos, ...add] } : wl;
}

export function completeTodo(wl: Worklog, id: string, a: { date: string; area: Area; result?: string; now: string; entryId: string }): Worklog {
  const t = wl.todos.find((x) => x.id === id && !x.deleted);
  if (!t || t.doneOn) return wl;
  const result = a.result?.trim();
  const e: Entry = { id: a.entryId, kind: t.kind ?? (t.caseId ? "이슈" : "정기"), date: a.date, area: t.area ?? a.area, text: t.title, qty: [], caseId: t.caseId ?? null,
    ...(result ? { detail: { result, resultDate: a.date } } : {}), createdAt: a.now, updatedAt: a.now };
  return { ...wl, entries: [...wl.entries, e], todos: wl.todos.map((x) => (x.id === id ? { ...x, doneOn: a.date, doneAt: a.now, entryId: e.id, updatedAt: a.now } : x)) };
}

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
    entries: keepEntry ? wl.entries : wl.entries.map((e) => (e.id === t.entryId ? { ...e, deleted: true as const, updatedAt: now } : e)),
    todos: wl.todos.map((x) => (x.id === id ? { ...x, doneOn: undefined, doneAt: undefined, entryId: undefined, updatedAt: now } : x)) };
}

/** 보이는 순서: 안 한 것(기한 지난 것 → 기한 가까운 것 → 기한 없음) 다음 최근 완료. */
export function todoList(wl: Worklog, today: string) {
  const live = wl.todos.filter((t) => !t.deleted);
  const open = live.filter((t) => !t.doneOn).sort((a, b) => (a.due ?? "9999") < (b.due ?? "9999") ? -1 : (a.due ?? "9999") > (b.due ?? "9999") ? 1 : a.createdAt < b.createdAt ? -1 : 1);
  const done = live.filter((t) => t.doneOn).sort((a, b) => (a.doneOn! < b.doneOn! ? 1 : -1));
  return { open, overdue: open.filter((t) => t.due && t.due < today), soon: open.filter((t) => t.due && t.due >= today && t.due <= addDays(today, 3)), done };
}
const addDays = (s: string, n: number) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
