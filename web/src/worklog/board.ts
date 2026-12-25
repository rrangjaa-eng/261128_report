// 진행 건(사용자 2026-12-25 승인, 칸반): 하루에 끝나지 않고 이어지는 일만 카드로 본다. 매일 하는 일·반복 업무는 오늘·이달에서 본다.
// 카드 = 줄기(thread.ts: 사안·다음 할 일로 이어진 일지) 또는 따로 더한 할 일. 단계는 기록에서 먼저 읽고, 직접 옮긴 것(stages)이 더 나중이면 그것을 따른다.
// 옮기거나 할 일을 끝내면 일지에 넣을 줄이 함께 생긴다. 「넣기」를 눌러야 일지가 된다(본인이 확인한 것만 일지).
import { isoAddDays, seoulIso } from "../calc/util";
import type { Entry, Stage, StageMark, Todo, Worklog } from "./model";
import { nextsOf, putRow } from "./model";
import { autoArea } from "./area";
import { autoKind } from "./kind";
import { threads } from "./thread";
import { reopenTodo } from "./todos";

/** 끝난 카드를 보여 주는 날수. */
export const DONE_DAYS = 7;
export interface Card { key: string; title: string; stage: Stage; who?: string; days?: number; due?: string; caseId?: string; todos: Todo[]; entries: Entry[]; last: string }

const isMe = (who: string) => !who.trim() || /^(?:나|본인|직접)$/.test(who.trim());
/** 이 할 일을 다른 사람이 해야 하면 그 사람과 부탁한 날. */
function waitsOn(t: Todo, wl: Worklog): { who: string; since: string } | null {
  const e = t.fromEntry ? wl.entries.find((x) => x.id === t.fromEntry && !x.deleted) : undefined;
  const n = nextsOf(e?.detail).find((x) => x.idx === (t.fromIdx ?? 0));
  return e && n && !isMe(n.who) ? { who: n.who.trim(), since: e.date } : null;
}
const dayGap = (from: string, to: string) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 864e5));
/** 단계 표시는 할 일 id(있으면) 또는 사안 id 에 남긴다: 일지가 더해져 줄기 열쇠가 바뀌어도 남는다. */
const markIds = (c: Pick<Card, "todos" | "caseId">) => [...c.todos.map((t) => t.id), ...(c.caseId ? [c.caseId] : [])];
const latestMark = (wl: Worklog, ids: string[]) => ids.map((id) => wl.stages?.[id]).filter((m): m is StageMark => !!m).sort((a, b) => (a.at < b.at ? 1 : -1))[0];

type Facts = Pick<Card, "caseId" | "todos" | "entries">;
/** 기록(할 일·일지·사안)에서 읽은 단계. */
function recorded(wl: Worklog, x: Facts): { stage: Stage; who?: string; since?: string } {
  const open = x.todos.filter((t) => !t.doneOn), c = x.caseId ? wl.cases.find((y) => y.id === x.caseId) : undefined;
  const last = x.entries.at(-1), closed = !!c?.endedOn || !!last?.endedOn || !!last?.detail?.result?.trim();
  const waits = open.map((t) => waitsOn(t, wl)), first = waits.every(Boolean) ? waits.filter((w) => w !== null).sort((a, b) => (a.since < b.since ? -1 : 1))[0] : undefined;
  return { stage: open.length ? (first ? "회신 기다림" : x.entries.length ? "하는 중" : "할 일") : closed || !c ? "끝남" : "하는 중", ...first };
}
/** 직접 옮긴 표시를 아직 따를지: 옮긴 뒤 할 일이 새로 생기거나 끝났으면, 또는 끝났는지가 그때와 달라졌으면 기록을 따른다. */
function holds(m: StageMark, x: Facts, ended: boolean): boolean {
  if (m.at < (x.todos.map((t) => t.doneAt ?? t.createdAt).sort().at(-1) ?? "")) return false;
  if (m.to === "끝남") return ended;
  return m.ended ? !x.entries.some((e) => e.createdAt > m.at && e.detail?.result?.trim()) : !ended;
}

function toCard(wl: Worklog, today: string, x: Pick<Card, "key" | "title" | "caseId" | "todos" | "entries">): Card {
  const open = x.todos.filter((t) => !t.doneOn), moved = latestMark(wl, markIds(x));
  let { stage, who, since } = recorded(wl, x);
  if (moved && holds(moved, x, stage === "끝남")) { stage = moved.to; who = moved.who; since = moved.on; }
  const last = [...x.entries.map((e) => e.date), ...x.todos.map((t) => t.doneOn ?? seoulIso(t.createdAt)), ...(moved ? [moved.on] : [])].sort().at(-1) ?? today;
  const due = open.map((t) => t.due).filter((d): d is string => !!d).sort()[0];
  return { ...x, stage, last, ...(due ? { due } : {}), ...(stage === "회신 기다림" ? { who: who ?? "", days: dayGap(since ?? last, today) } : {}) };
}

export function boardCards(wl: Worklog, today: string): Card[] {
  const routine = (t: Todo) => !!t.fromRoutine, used = new Set<string>(), xs: Card[] = [];
  for (const th of threads(wl)) {
    const todos = th.todos.filter((t) => !routine(t));
    for (const t of todos) used.add(t.id);
    if (!th.case && !todos.length) continue;
    // 할 일 하나를 끝내며 남긴 일지뿐이면 그 할 일이 카드다.
    xs.push(toCard(wl, today, { key: th.key, title: th.case?.title ?? (todos.length && todos.every((t) => !t.fromEntry) ? todos[0]!.title : th.root?.text ?? todos[0]!.title), ...(th.case ? { caseId: th.case.id } : {}), todos, entries: th.entries }));
  }
  for (const t of wl.todos) if (!t.deleted && !routine(t) && !used.has(t.id)) xs.push(toCard(wl, today, { key: `t:${t.id}`, title: t.title, todos: [t], entries: [] }));
  const since = isoAddDays(today, -DONE_DAYS), far = "9999";
  return xs.filter((c) => c.stage !== "끝남" || c.last >= since)
    .sort((a, b) => ((a.due ?? far) < (b.due ?? far) ? -1 : (a.due ?? far) > (b.due ?? far) ? 1 : a.last > b.last ? -1 : a.last < b.last ? 1 : a.key < b.key ? -1 : 1));
}

/** 할 일을 끝낸다: 일지는 만들지 않고 「일지에 넣을 줄」만 생긴다(linesToLog). */
export function finishTodo(wl: Worklog, id: string, today: string, now: string): Worklog {
  const t = wl.todos.find((x) => x.id === id && !x.deleted);
  if (!t || t.doneOn) return wl;
  return { ...wl, todos: wl.todos.map((x) => (x.id === id ? { ...x, doneOn: today, doneAt: now, log: "ask" as const, updatedAt: now } : x)) };
}

export function moveCard(wl: Worklog, c: Card, to: Stage, a: { who?: string; today: string; now: string }): Worklog {
  if (to === c.stage && to !== "회신 기다림") return wl;
  const id = (c.todos.find((t) => !t.doneOn) ?? c.todos[0])?.id ?? c.caseId;
  if (!id) return wl;
  const before = latestMark(wl, markIds(c));
  let next = wl;
  if (to === "끝남") for (const t of c.todos) next = finishTodo(next, t.id, a.today, a.now);
  // 끝남에서 되돌리면 그 옮기기로 끝낸 할 일만 다시 연다.
  if (c.stage === "끝남" && before?.to === "끝남") for (const t of c.todos) if (t.doneAt === before.at) next = reopenTodo(next, t.id, a.now);
  const tellByTodo = next.todos.some((t) => t.doneAt === a.now && t.log === "ask" && c.todos.some((x) => x.id === t.id));
  next = !c.caseId ? next : { ...next, cases: next.cases.map((x) => {
    if (x.id !== c.caseId || (to === "끝남") === !!x.endedOn) return x;
    const { endedOn: _e, ...rest } = x;
    return { ...rest, ...(to === "끝남" ? { endedOn: a.today } : {}), updatedAt: a.now };
  }) };
  const ended = recorded(next, { ...c, todos: c.todos.map((t) => next.todos.find((x) => x.id === t.id)!) }).stage === "끝남";
  const mark: StageMark = { to, on: a.today, at: a.now, ...(to === "회신 기다림" && a.who?.trim() ? { who: a.who.trim() } : {}), ...(to === "할 일" || tellByTodo ? { log: "off" as const } : {}), ...(ended ? { ended: true as const } : {}) };
  // 앞서 옮기고 아직 안 넣은 줄은 거둔다(마지막 옮긴 것만 남김).
  const stages = { ...(next.stages ?? {}) };
  for (const m of markIds(c)) if (stages[m] && !stages[m].log) stages[m] = { ...stages[m], log: "off" };
  return { ...next, stages: { ...stages, [id]: mark } };
}

/** 일지에 넣을지 물을 줄: 끝낸 할 일, 옮긴 카드. */
export interface LogLine { key: string; date: string; at: string; text: string; todoId?: string; markId?: string }
export function linesToLog(wl: Worklog): LogLine[] {
  const live = new Set(wl.entries.filter((e) => !e.deleted).map((e) => e.id));
  const done = wl.todos.filter((t) => !t.deleted && t.doneOn && t.log === "ask" && !(t.entryId && live.has(t.entryId)))
    .map((t): LogLine => ({ key: `todo:${t.id}`, date: t.doneOn!, at: t.doneAt ?? t.updatedAt, text: t.title, todoId: t.id }));
  const moved = Object.entries(wl.stages ?? {}).filter(([, m]) => !m.log).flatMap(([id, m]): LogLine[] => {
    const name = wl.todos.find((t) => t.id === id && !t.deleted)?.title ?? wl.cases.find((c) => c.id === id && !c.deleted)?.title;
    const what = m.to === "회신 기다림" ? `${m.who ? `${m.who}에 ` : ""}회신 요청` : m.to === "하는 중" ? "처리 시작" : "마침";
    return name ? [{ key: `stage:${id}`, date: m.on, at: m.at, text: `${name}: ${what}`, markId: id }] : [];
  });
  return [...done, ...moved].sort((a, b) => (a.at < b.at ? -1 : 1));
}
/** 줄에 답한 표시. 할 일의 고친 시각은 그대로 둔다: 늦은 답이 다른 창에서 그 사이 고치거나 다시 연 할 일을 덮지 않게(model.ts mergeTodo). */
const answer = (wl: Worklog, l: LogLine, v: "made" | "off"): Worklog => ({ ...wl,
  todos: l.todoId ? wl.todos.map((t) => (t.id === l.todoId ? { ...t, log: v } : t)) : wl.todos,
  ...(l.markId && wl.stages?.[l.markId] ? { stages: { ...wl.stages, [l.markId]: { ...wl.stages[l.markId]!, log: v } } } : {}) });
/** 「빼기」: 일지 없이 줄만 거둔다. */
export const dropLine = (wl: Worklog, l: LogLine): Worklog => answer(wl, l, "off");
/** 줄이 될 일지의 번호: 줄에서 정해지므로 두 창에서 같은 줄을 넣어도 한 건이다. */
export const lineEntryId = (l: LogLine) => `e-${`${l.key}-${l.at}`.replace(/[^\p{L}\d-]/gu, "")}`;
/** 「넣기」: 일지 한 건이 되고 그 할 일·사안에 이어진다. 시각은 누른 때가 아니라 끝내거나 옮긴 때. */
export function logLine(wl: Worklog, l: LogLine, now: string): Worklog {
  const entryId = lineEntryId(l);
  const t = wl.todos.find((x) => x.id === (l.todoId ?? l.markId)), c = wl.cases.find((x) => x.id === (t?.caseId ?? l.markId) && !x.deleted);
  const from = t?.fromEntry ? wl.entries.find((e) => e.id === t.fromEntry) : undefined, project = t?.project ?? from?.project;
  const e: Entry = { id: entryId, ...(t?.kind ? { kind: t.kind } : {}), date: l.date, area: t?.area ?? "기타", text: l.text, qty: [], caseId: c?.id ?? null,
    ...(project ? { project } : {}), ...(l.todoId ? { endedOn: l.date } : {}), createdAt: l.at, updatedAt: now };
  const next = answer(wl, l, "made");
  const put: Worklog = { ...putRow(next, e), todos: next.todos.map((x) => (x.id !== t?.id ? x : l.todoId ? { ...x, entryId } : { ...x, parts: [...(x.parts ?? []), { date: l.date, entryId }] })) };
  const areaed = t?.area ? put : autoArea(put, entryId);
  return t?.kind ? areaed : autoKind(areaed, entryId);
}
