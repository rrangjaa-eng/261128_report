// 한 줄 적기와 칸 셋 고치기(사용자 2026-12-25 「기재해야 할 항목이 너무 많아」): 적는 사람은 글만, 나머지 칸은 시스템이 채운다.
// 화면(ui.ts)이 무엇으로 적든(한 줄·펼친 줄) 일지·할 일은 여기서만 만들고 고친다.
import { autoArea, guessArea, learnArea } from "./area";
import { setRole, setTrigger } from "./duty";
import { autoKind, learnKind } from "./kind";
import { nextsOf, type Case, type Detail, type Entry, type Worklog } from "./model";
import { readLine } from "./oneline";
import type { PickProject } from "./projpick";
import { closeEntry } from "./todos";

/** 한 일 한 줄 → 일지. 글은 적은 그대로 두고 프로젝트만 읽는다. 이어질 일을 안 적었으므로 그날 끝난 일이다. */
export function addEntryLine(wl: Worklog, raw: string, a: { date: string; id: string; now: string; projects: readonly PickProject[] }): Worklog {
  const text = raw.trim();
  if (!text) return wl;
  const { project } = readLine(text, a.date, a.projects);
  const e: Entry = { id: a.id, date: a.date, area: "기타", text, qty: [], caseId: null, ...(project ? { project } : {}), createdAt: a.now, updatedAt: a.now };
  return closeEntry(autoKind(autoArea({ ...wl, entries: [...wl.entries, e] }, a.id), a.id), a.id, a.date, a.now);
}

/** 할 일 한 줄 → 할 일. 「금요일까지」 같은 기한과 프로젝트를 읽는다. */
export function addTodoLine(wl: Worklog, raw: string, a: { today: string; id: string; now: string; projects: readonly PickProject[] }): Worklog {
  if (!raw.trim()) return wl;
  const { text, due, project } = readLine(raw, a.today, a.projects);
  return { ...wl, todos: [...wl.todos, { id: a.id, title: text, ...(due ? { due } : {}), ...(project ? { project } : {}), createdAt: a.now, updatedAt: a.now }] };
}

/** 결과 확인일을 안 적었을 때: 새로 적는 일지는 그 날짜, 적어 둔 일지에 더하면 오늘. 오늘 뒤 날짜는 되지 않는다. */
export const resultDay = (date: string, isNew: boolean, today: string): string => (isNew && date <= today ? date : today);

/** 펼친 줄의 칸 셋을 저장한다. 시스템이 정한 분야·구분은 새 글로 다시 정하고, 직접 고친 것(시간·구분·분야)은 그대로 둔다. */
export function editLineEntry(wl: Worklog, id: string, x: { text: string; project: string; result: string }, today: string, now: string): Worklog {
  const old = wl.entries.find((e) => e.id === id);
  if (!old) return wl;
  const text = x.text.trim() || old.text, project = x.project.trim(), result = x.result.trim(), was = old.detail?.result?.trim() ?? "";
  if (text === old.text && project === (old.project ?? "") && result === was) return wl;
  const { result: _r, resultDate, resultBy, impact, ...kept } = old.detail ?? {};
  const detail: Detail = result ? { ...kept, result, resultDate: resultDate ?? resultDay(old.date, false, today), ...(resultBy ? { resultBy } : {}), ...(impact ? { impact } : {}) } : kept;
  const { project: _p, detail: _d, ...rest } = old;
  let next: Worklog = { ...wl, entries: wl.entries.map((e) => (e.id === id ? { ...rest, text, ...(project ? { project } : {}), ...(Object.keys(detail).length ? { detail } : {}), updatedAt: now } : e)) };
  if (old.areaWhy || old.areaCheck) next = autoArea(next, id);
  if (old.kindWhy) next = autoKind(next, id);
  return result === was ? next : closeEntry(next, id, today, now);
}

/** 큰 적기 창(보고에 쓸 내용 더 적기) 저장. entry.kind 가 없으면 시스템이 정하고, areaPicked 가 없으면 분야도 시스템이 정한다.
 *  창에 없는 값(직접 고친 시간·사이트 기록·붙인 초안)은 전 일지 것을 그대로 잇는다. */
export function putEntry(wl: Worklog, a: { entry: Entry; newCase?: Case | null; areaPicked?: boolean; today: string; now: string }): Worklog {
  const { entry: e, now } = a, old = wl.entries.find((x) => x.id === e.id), cases = a.newCase ? [...wl.cases, a.newCase] : wl.cases;
  const { kind: _k, kindWhy: _kw, areaWhy: _aw, areaCheck: _ac, project: _p, redo: _r, detail: _d, ...kept } = old ?? ({} as Partial<Entry>);
  const kase = e.caseId ? cases.find((c) => c.id === e.caseId) : undefined, kind = kase ? (e.kind && e.kind !== "정기" ? e.kind : kase.kind ?? "이슈") : e.kind;
  const row = { ...kept, ...e, ...(kind ? { kind } : {}), createdAt: old?.createdAt ?? e.createdAt, updatedAt: now };
  const more = nextsOf(e.detail).length > 0 || !!e.detail?.decisionNeeded?.trim();
  if (more) delete row.endedOn;
  let next: Worklog = { ...wl, cases, entries: old ? wl.entries.map((x) => (x.id === e.id ? row : x)) : [...wl.entries, row] };
  if (!a.areaPicked) next = autoArea(next, e.id);
  else if (!kase && old?.area !== e.area && guessArea(e, wl).area !== e.area) next = learnArea(next, e.text, e.area, now);
  if (!kind) next = autoKind(next, e.id);
  else if (!kase && old?.kind !== kind) next = learnKind(next, e.text, kind, now);
  const d = e.detail ?? {}, was = old?.detail ?? {};
  if (d.role && d.role !== was.role) next = setRole(next, e.id, d.role, now);
  if (d.trigger && d.trigger !== was.trigger) next = setTrigger(next, e.id, d.trigger, now);
  return old || more || kase ? next : closeEntry(next, e.id, a.today, now);
}
