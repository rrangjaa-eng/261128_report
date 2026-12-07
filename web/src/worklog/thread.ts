// 한 가지 일 = 한 줄기(사용자 2026-12-01 「입력과 다음 할 일 처리가 깨끗하게 이어지게」).
// 줄기는 저장하지 않고 늘 원본에서 다시 묶는다: 같은 사안(caseId) · 일지의 「다음 할 일」로 생긴 할 일(fromEntry)과
// 그 할 일을 끝낸 일지(entryId) · 일부 처리 일지(parts). 이름·글자로는 잇지 않는다(코드 키만).
import type { Case, Entry, Todo, Worklog } from "./model";

export interface Thread {
  key: string;            // 사안이 있으면 c:<사안 id>, 없으면 e:<처음 일지 id>
  root: Entry | null;     // 가장 먼저 적은 일지(사안만 있고 일지가 없으면 null)
  entries: Entry[];       // 일한 날·적은 시각 순
  case: Case | null;
  todos: Todo[];          // 이 줄기의 할 일(지운 것 빼고)
}

const byDate = (a: Entry, b: Entry) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1);

/** 일지 id → 줄기 열쇠. 혼자인 일지도 자기 열쇠(e:<id>)를 받는다. */
export function threadKeys(wl: Worklog): Map<string, string> {
  const live = wl.entries.filter((e) => !e.deleted);
  const ids = new Set(live.map((e) => e.id));
  const up = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (up.get(r) !== r) r = up.get(r)!; let y = x; while (up.get(y) !== r) { const n = up.get(y)!; up.set(y, r); y = n; } return r; };
  const add = (x: string) => { if (!up.has(x)) up.set(x, x); };
  const join = (a: string, b: string) => { add(a); add(b); const ra = find(a), rb = find(b); if (ra !== rb) up.set(rb, ra); };
  const cases = new Set(wl.cases.filter((c) => !c.deleted).map((c) => c.id));
  for (const e of live) { add(e.id); if (e.caseId && cases.has(e.caseId)) join(`case:${e.caseId}`, e.id); }
  for (const t of wl.todos) {
    if (t.deleted) continue;
    const xs = [t.fromEntry, t.entryId, ...(t.parts ?? []).map((p) => p.entryId)].filter((x): x is string => !!x && ids.has(x));
    for (const x of xs.slice(1)) join(xs[0]!, x);
  }
  // 열쇠: 묶음에 사안이 있으면 그 사안, 없으면 가장 먼저 적은 일지.
  const groups = new Map<string, Entry[]>();
  for (const e of live) { const r = find(e.id); groups.set(r, [...(groups.get(r) ?? []), e]); }
  const caseOfRoot = new Map<string, string>();
  for (const c of cases) if (up.has(`case:${c}`)) { const r = find(`case:${c}`); if (!caseOfRoot.has(r)) caseOfRoot.set(r, c); }
  const out = new Map<string, string>();
  for (const [r, es] of groups) {
    const c = caseOfRoot.get(r), k = c ? `c:${c}` : `e:${[...es].sort(byDate)[0]!.id}`;
    for (const e of es) out.set(e.id, k);
  }
  return out;
}

export function threads(wl: Worklog): Thread[] {
  const keys = threadKeys(wl), by = new Map<string, Entry[]>();
  for (const e of wl.entries) if (!e.deleted) { const k = keys.get(e.id)!; by.set(k, [...(by.get(k) ?? []), e]); }
  const out: Thread[] = [];
  const tk = (t: Todo) => (t.caseId && wl.cases.some((c) => c.id === t.caseId && !c.deleted) ? `c:${t.caseId}` : [t.fromEntry, t.entryId].map((x) => (x ? keys.get(x) : undefined)).find(Boolean));
  const todos = new Map<string, Todo[]>();
  for (const t of wl.todos) if (!t.deleted) { const k = tk(t); if (k) todos.set(k, [...(todos.get(k) ?? []), t]); }
  for (const c of wl.cases) if (!c.deleted && !by.has(`c:${c.id}`)) by.set(`c:${c.id}`, []);
  for (const [k, es] of by) {
    es.sort(byDate);
    const c = k.startsWith("c:") ? wl.cases.find((x) => x.id === k.slice(2)) ?? null : null;
    out.push({ key: k, root: es[0] ?? null, entries: es, case: c, todos: todos.get(k) ?? [] });
  }
  return out;
}

/** 이 일지가 든 줄기(일지가 둘 이상이거나 할 일이 이어진 것). 혼자인 일지면 null. */
export function threadOf(wl: Worklog, e: Entry): Thread | null {
  const k = threadKeys(wl).get(e.id);
  const th = k ? threads(wl).find((x) => x.key === k) : undefined;
  return th && (th.entries.length > 1 || th.case) ? th : null;
}
/** 원래 건 = 줄기에서 가장 먼저 적은 일지(자기 자신이면 null). */
export function rootOfThread(wl: Worklog, e: Entry): Entry | null {
  const th = threadOf(wl, e);
  return th?.root && th.root.id !== e.id ? th.root : null;
}
/** 같은 줄기는 처음 나온 자리에 날짜순으로 모은다(목록 순서는 그대로 두고). */
export function nestByThread(wl: Worklog, xs: Entry[]): Entry[] {
  const keys = threadKeys(wl), out: Entry[] = [], seen = new Set<string>();
  for (const e of xs) {
    const k = keys.get(e.id) ?? `e:${e.id}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(...xs.filter((x) => (keys.get(x.id) ?? `e:${x.id}`) === k).sort(byDate));
  }
  return out;
}
/** 이 일지로 끝낸 할 일들. */
export const doneBy = (wl: Worklog, entryId: string) => wl.todos.filter((t) => !t.deleted && t.doneOn && t.entryId === entryId);
/** 이 일지의 「다음 할 일」로 생긴 할 일. */
export const nextOf = (wl: Worklog, entryId: string) => wl.todos.find((t) => !t.deleted && t.fromEntry === entryId);
/** 이 일지의 「다음 할 일」로 생긴 할 일 전부(줄 차례대로). */
export const nextTodosOf = (wl: Worklog, entryId: string) => wl.todos.filter((t) => !t.deleted && t.fromEntry === entryId).sort((a, b) => (a.fromIdx ?? 0) - (b.fromIdx ?? 0));
