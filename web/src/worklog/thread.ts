// 한 가지 일 = 한 줄기(사용자 2026-12-01 「입력과 다음 할 일 처리가 깨끗하게 이어지게」).
// 줄기는 저장하지 않고 늘 원본에서 다시 묶는다: 일지의 「다음 할 일」로 생긴 할 일(fromEntry)과
// 그 할 일을 끝낸 일지(entryId) · 일부 처리 일지(parts). 이름·글자로는 잇지 않는다(코드 키만).
import { entryOrder } from "./model";
import type { Entry, Todo, Worklog } from "./model";

export interface Thread {
  key: string;            // e:<처음 일지 id>
  root: Entry;            // 가장 먼저 적은 일지
  entries: Entry[];       // 일한 날·적은 시각 순
  todos: Todo[];          // 이 줄기의 할 일(지운 것 빼고)
}

/** 일지 id → 줄기 열쇠. 혼자인 일지도 자기 열쇠(e:<id>)를 받는다. */
export function threadKeys(wl: Pick<Worklog, "entries" | "todos">): Map<string, string> {
  const live = wl.entries.filter((e) => !e.deleted);
  const ids = new Set(live.map((e) => e.id));
  const up = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (up.get(r) !== r) r = up.get(r)!; let y = x; while (up.get(y) !== r) { const n = up.get(y)!; up.set(y, r); y = n; } return r; };
  const add = (x: string) => { if (!up.has(x)) up.set(x, x); };
  const join = (a: string, b: string) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) up.set(rb, ra); };
  for (const e of live) add(e.id);
  for (const t of wl.todos) {
    if (t.deleted) continue;
    const xs = [t.fromEntry, t.entryId, ...(t.parts ?? []).map((p) => p.entryId)].filter((x): x is string => !!x && ids.has(x));
    for (const x of xs.slice(1)) join(xs[0]!, x);
  }
  // 열쇠: 가장 먼저 적은 일지.
  const groups = new Map<string, Entry[]>();
  for (const e of live) { const r = find(e.id); groups.set(r, [...(groups.get(r) ?? []), e]); }
  const out = new Map<string, string>();
  for (const es of groups.values()) {
    const k = `e:${[...es].sort(entryOrder)[0]!.id}`;
    for (const e of es) out.set(e.id, k);
  }
  return out;
}

export function threads(wl: Worklog, keys = threadKeys(wl)): Thread[] {
  const by = new Map<string, Entry[]>();
  for (const e of wl.entries) if (!e.deleted) { const k = keys.get(e.id)!; by.set(k, [...(by.get(k) ?? []), e]); }
  const out: Thread[] = [];
  const tk = (t: Todo) => [t.fromEntry, t.entryId].map((x) => (x ? keys.get(x) : undefined)).find(Boolean);
  const todos = new Map<string, Todo[]>();
  for (const t of wl.todos) if (!t.deleted) { const k = tk(t); if (k) todos.set(k, [...(todos.get(k) ?? []), t]); }
  for (const [k, es] of by) {
    es.sort(entryOrder);
    out.push({ key: k, root: es[0]!, entries: es, todos: todos.get(k) ?? [] });
  }
  return out;
}

/** 한 번 그리는 동안 줄기 연결을 공유한다. 일지를 바꾼 다음에는 새로 만든다. */
export function threadIndex(wl: Worklog) {
  const keys = threadKeys(wl);
  const byKey = new Map(threads(wl, keys).map((x) => [x.key, x]));
  return { keys, byKey };
}

/** 이 일지가 든 줄기(일지가 둘 이상). 혼자인 일지면 null. */
export function threadOf(wl: Worklog, e: Entry, index = threadIndex(wl)): Thread | null {
  const k = index.keys.get(e.id);
  const th = k ? index.byKey.get(k) : undefined;
  return th && th.entries.length > 1 ? th : null;
}
/** 원래 건 = 줄기에서 가장 먼저 적은 일지(자기 자신이면 null). */
export function rootOfThread(wl: Worklog, e: Entry, index = threadIndex(wl)): Entry | null {
  const th = threadOf(wl, e, index);
  return th && th.root.id !== e.id ? th.root : null;
}
/** 같은 줄기는 처음 나온 자리에 날짜순으로 모은다(목록 순서는 그대로 두고). */
export function nestByThread(wl: Worklog, xs: Entry[], keys = threadKeys(wl)): Entry[] {
  const groups = new Map<string, Entry[]>();
  for (const e of xs) {
    const k = keys.get(e.id) ?? `e:${e.id}`;
    const group = groups.get(k);
    if (group) group.push(e);
    else groups.set(k, [e]);
  }
  return [...groups.values()].flatMap((group) => group.sort(entryOrder));
}
/** 이 일지로 끝낸 할 일들. */
export const doneBy = (wl: Worklog, entryId: string) => wl.todos.filter((t) => !t.deleted && t.doneOn && t.entryId === entryId);
/** 이 일지의 「다음 할 일」로 생긴 할 일 전부(줄 차례대로). */
export const nextTodosOf = (wl: Worklog, entryId: string) => wl.todos.filter((t) => !t.deleted && t.fromEntry === entryId).sort((a, b) => (a.fromIdx ?? 0) - (b.fromIdx ?? 0));
