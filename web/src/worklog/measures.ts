// 채택된 제안(2026-11-30 사용자 "추천 전부"): 지킨 것(가-6), 시작 계기(가-4), 대표 결정 표(가-5), 매달 같은 지표(가-7),
// 연간 기한 격자(가-8), 반복 업무 틀(나-1), 금요일 마무리(나-2), 나중에 적음(나-3). 숫자는 일지·사이트 기록에서 다시 센 것만.
import { seoulIso } from "../calc/util";
import type { Area, Routine, Todo, Worklog, WorkKind } from "./model";
import { TRIGGERS, REDO_CAUSES, MONEY_IN, entryKind, nextsOf, type ImpactType } from "./model";
import { addDays, aggregate, nextKey, periodOf, stateAt, units, type Period, type Unit } from "./aggregate";
import { story } from "./draft";
import { deadlineRows } from "./events";
import { liveParts, nextTodoKey, todoFromNext, todoNextKey } from "./todos";
import { isOffDay, nextBizDay } from "../calc/bizday";

const seoulDay = (iso: string) => seoulIso(iso);

// ───────── 나-1 반복 업무 틀 ─────────
/** 그 틀이 이 기간(주·달)에 할 날. */
export function occurrence(r: Routine, today: string): string {
  if (r.every === "week") { const { start } = periodOf("week", today); return addDays(start, Math.min(6, Math.max(0, r.day - 1))); }
  if (r.every === "quarter" || r.every === "year") {
    const y = today.slice(0, 4), m0 = +today.slice(5, 7), mm = Math.max(1, r.month ?? 1);
    const m = r.every === "year" ? Math.min(12, mm) : Math.floor((m0 - 1) / 3) * 3 + Math.min(3, mm);
    return occurrence({ ...r, every: "month" }, `${y}-${String(m).padStart(2, "0")}-01`);
  }
  const { start, end } = periodOf("month", today);
  const last = +end.slice(8, 10);
  return start.slice(0, 8) + String(Math.min(r.day, last)).padStart(2, "0");
}
/** 반복 업무 할 일 열쇠 「틀 id|회차 날」(syncRoutineTodos)의 틀 id. */
export const routineIdOf = (t: { fromRoutine?: string }): string | null => (t.fromRoutine ? t.fromRoutine.split("|")[0]! : null);
/** 정기 업무 회차 열쇠 「틀 id|회차 날」과 그 회차 날. */
export const routineKey = (id: string, d: string) => `${id}|${d}`;
const routineDayOf = (t: { fromRoutine?: string }) => (t.fromRoutine ? t.fromRoutine.slice(t.fromRoutine.indexOf("|") + 1) : "");
/** 자료 받을 곳이 있는 반복 업무 틀(없거나 받을 곳이 비었으면 undefined). */
export const sourceRoutineOf = (wl: Worklog, t: { fromRoutine?: string }): Routine | undefined => {
  const id = routineIdOf(t), r = id ? (wl.routines ?? []).find((x) => x.id === id) : undefined;
  return r?.source?.trim() ? r : undefined;
};
/** 자료 대기: 자료 받을 곳이 있는 반복 업무인데 기한이 지나도록 받은 날·완료가 없음. 준수 판정·할 일 목록이 함께 쓴다. */
export const waitsForSource = (wl: Worklog, t: { fromRoutine?: string; due?: string; doneOn?: string; gotOn?: string }, today: string): boolean =>
  !!sourceRoutineOf(wl, t) && !t.doneOn && !t.gotOn && !!t.due && t.due < today;
/** 틀을 만든 뒤 오늘 회차까지 빠진 회차를 할 일로 올린다(한 번만). 약속한 기한 = 그날.
 *  사이트를 안 연 주·달 회차도 소급해 만든다(검토 2026-11-30 나-8). 지운 할 일은 다시 만들지 않는다. */
export function syncRoutineTodos(wl: Worklog, today: string, now: string, mkId: () => string): Worklog {
  const have = new Set(wl.todos.map((t) => t.fromRoutine).filter(Boolean));
  const add: Todo[] = [];
  for (const r of wl.routines ?? []) {
    if (r.deleted) continue;
    const made = seoulDay(r.createdAt);   // 서울 날짜(아침 9시 전에 만든 틀이 하루 앞당겨지지 않게, 코덱스 검토 업무일지 M14)
    // 이미 회차가 올라온 기간(지운 것 포함)은 기한을 바꿨어도 다시 만들지 않는다(「아직 안 올라온 회차부터 적용」, 코덱스 검토 업무일지 M14).
    const donePeriods = new Set(wl.todos.filter((t) => routineIdOf(t) === r.id).map((t) => routinePeriodEnd(r, routineDayOf(t))));
    for (let cur = made, i = 0; cur <= today && i < 400; cur = addDays(routinePeriodEnd(r, cur), 1), i++) {
      const d = occurrence(r, cur), k = routineKey(r.id, d);
      if (have.has(k) || made > d || donePeriods.has(routinePeriodEnd(r, d))) continue;
      have.add(k);
      add.push({ id: mkId(), title: r.title, due: d, area: r.area, kind: "정기", fromRoutine: k, createdAt: now, updatedAt: now });
    }
  }
  return add.length ? { ...wl, todos: [...wl.todos, ...add] } : wl;
}
/** 다음 회차를 미리 할 일로 올린다(사용자 2026-11-30: 다음 달 일을 이번 달에 미리 함). 이미 있으면 그대로. */
export function advanceRoutine(wl: Worklog, routineId: string, today: string, now: string, mkId: () => string): { wl: Worklog; due: string | null } {
  const r = (wl.routines ?? []).find((x) => x.id === routineId && !x.deleted);
  if (!r) return { wl, due: null };
  const d = occurrence(r, addDays(routinePeriodEnd(r, today), 1)), k = routineKey(r.id, d);
  if (wl.todos.some((t) => t.fromRoutine === k && !t.deleted)) return { wl, due: d };
  return { wl: { ...wl, todos: [...wl.todos, { id: mkId(), title: r.title, due: d, area: r.area, kind: "정기", fromRoutine: k, createdAt: now, updatedAt: now }] }, due: d };
}
/** 그 틀의 이번 회차 기간 끝(주·달·분기·해). */
export function routinePeriodEnd(r: Routine, today: string): string {
  if (r.every === "week" || r.every === "month") return periodOf(r.every, today).end;
  if (r.every === "year") return periodOf("year", today).end;
  const qEndMonth = Math.floor((+today.slice(5, 7) - 1) / 3) * 3 + 3;
  return periodOf("month", `${today.slice(0, 4)}-${String(qEndMonth).padStart(2, "0")}-01`).end;
}
export const routineLabel = (r: Routine) => (r.every === "week" ? `매주 ${"월화수목금토일"[r.day - 1]}요일`
  : r.every === "quarter" ? `분기마다 ${["첫째", "둘째", "셋째"][Math.min(3, r.month ?? 1) - 1]} 달 ${r.day}일`
  : r.every === "year" ? `매년 ${r.month ?? 1}월 ${r.day}일` : `매월 ${r.day}일`);

// ───────── 가-6 지킨 것 ─────────
/** kept null = 아직 기한 전(또는 자료 대기). late = 자료가 원래 기한보다 늦게 옴(그때 dueEff = 받은 날 + 처리 날수).
 *  group = 묶음 열쇠(반복 업무 id, 제목을 바꿔도 같은 업무, 검토 다-7). fixed = 판정용 처리일을 고친 회차. moved = 쉬는 날이라 다음 영업일로 판정. */
export interface KeptRow { task: string; group: string; due: string; done: string | null; kept: boolean | null; source?: string; got?: string | null; dueEff?: string; late?: boolean; waiting?: boolean; parts?: string[]; partsBeforeGot?: number; fixed?: boolean; moved?: boolean }
/** 기간 안 약속한 기한이 있는 정기 업무: 사이트 기록(이체 파일·주간 보고) + 반복 업무 틀 할 일. 못 지킨 회차도 그대로. */
export function keptRows(wl: Worklog, start: string, end: string, today: string): KeptRow[] {
  const NAME: Record<string, string> = { "이체 파일": "대량이체 파일 작성", "대표 보고 인쇄": "주간 대표 보고" };
  const ev: KeptRow[] = deadlineRows(wl, start, end).map((r) => ({ task: NAME[r.type] ?? r.type, group: `ev:${r.type}`, due: r.due, done: r.date, kept: r.onTime }));
  const rts = new Map((wl.routines ?? []).map((r) => [r.id, r]));
  const rt = wl.todos.filter((t) => !t.deleted && t.fromRoutine && t.due && t.due >= start && t.due <= end).map((t): KeptRow => {
    const rid = routineIdOf(t)!, r = rts.get(rid), due = t.due!;
    // 판정용 처리일(고친 날)이 있으면 그것, 없으면 완료를 누른 날(검토 결정 라-3).
    const done = t.doneOn ? t.doneFor ?? t.doneOn : null, fx = t.doneOn && t.doneFor && t.doneFor !== t.doneOn ? { fixed: true } : {};
    const ps = liveParts(wl, t), pp = ps.length ? { parts: ps } : {};
    const base = { task: r?.title ?? t.title, group: `rt:${rid}`, due, done, ...fx, ...pp };
    // 기한이 주말·공휴일이면 다음 영업일까지 준수(검토 결정 라-3).
    const biz = nextBizDay(due), mv = biz !== due ? { moved: true } : {};
    if (!r?.source?.trim()) return { ...base, ...mv, ...(biz !== due ? { dueEff: biz } : {}), kept: done ? done <= biz : biz < today ? false : null };
    // 자료 받을 곳이 있는 일: 자료가 기한 뒤에 왔으면 받은 날 + 처리 날수까지면 준수.
    const got = t.gotOn ?? null, late = !!got && got > due;
    const dueEff = late ? nextBizDay(addDays(got!, r.turnDays ?? 0)) : biz;
    const waiting = waitsForSource(wl, t, today);   // 자료 받은 날을 아직 안 적음(자료 대기)
    return { ...base, ...(!late ? mv : {}), source: r.source.trim(), got, dueEff, late, waiting, ...(ps.length ? { partsBeforeGot: ps.filter((d) => !got || d < got).length } : {}), kept: done ? done <= dueEff : waiting ? null : dueEff < today ? false : null };
  });
  return [...ev, ...rt].sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : a.task.localeCompare(b.task, "ko")));
}
/** 업무별 준수 n/m(기한 전·자료 대기 회차는 빼고). late = 그중 자료가 늦게 온 회차. */
export function keptSummary(rows: KeptRow[]) {
  const m = new Map<string, { task: string; kept: number; total: number; late: number }>();
  for (const r of rows) { if (r.kept === null) continue; const x = m.get(r.group) ?? { task: r.task, kept: 0, total: 0, late: 0 }; x.total++; if (r.kept) x.kept++; if (r.late) x.late++; m.set(r.group, x); }
  return [...m.values()];
}

// ───────── 할 일 처리 소요일(사용자 2026-11-30) ─────────
/** 완료까지 걸린 시간(시간 단위). 기한 없이 직접 등록·다음 조치 = 등록 시각→완료를 누른 시각(기한 있는 것은 뺌).
 *  정기 = 자료 받은 날(서울 0시)→완료를 누른 시각(자료 받을 곳·받은 날이 있을 때만). 그 밖은 null.
 *  누른 시각이 없는 옛 기록은 완료일(서울 0시)로 잰다. */
export function todoLead(wl: Worklog, t: Todo): number | null {
  if (t.deleted || !t.doneOn) return null;
  const kst = (d: string) => Date.parse(`${d}T00:00:00+09:00`);
  let from: number | null;
  if (t.fromRoutine) from = sourceRoutineOf(wl, t) && t.gotOn ? kst(t.gotOn) : null;
  else if (t.due) return null;   // 기한을 정해 둔 할 일(먼 일정)은 기다린 날까지 소요일로 잡혀 빼다(검토 나-11)
  else from = Date.parse(t.createdAt);
  if (from === null) return null;
  const to = t.doneAt ? Date.parse(t.doneAt) : kst(t.doneOn);
  return Math.max(0, (to - from) / 36e5);
}
/** 시간 → 「n시간」(하루 안) 또는 「n.n일」. */
export const leadText = (h: number) => (h < 24 ? `${Math.max(1, Math.round(h))}시간` : `${Math.round((h / 24) * 10) / 10}일`);
/** 기간 안에 완료한 할 일의 소요시간 중앙값(잰 것만, 시간). */
export function leadSummary(wl: Worklog, start: string, end: string): { n: number; median: number } | null {
  const xs = wl.todos.filter((t) => t.doneOn && t.doneOn >= start && t.doneOn <= end).map((t) => todoLead(wl, t)).filter((x): x is number => x !== null).sort((a, b) => a - b);
  if (!xs.length) return null;
  const h = xs.length >> 1;
  return { n: xs.length, median: xs.length % 2 ? xs[h]! : (xs[h - 1]! + xs[h]!) / 2 };
}

// ───────── 가-4 시작 계기 ─────────
/** 기간에 다룬 일을 계기별로: 이슈·개선은 n건 중 m건 결과 확인, 정기는 기록 건수만(계기를 고른 것만). */
export function triggerCounts(wl: Worklog, kind: "month" | "year", start: string, end: string) {
  const p = aggregate(wl, kind, start, end);
  const us = [...p.achievements, ...p.progressed.filter((u) => !p.achievements.includes(u))].filter((u) => u.kind !== "정기");
  const routine = wl.entries.filter((e) => !e.deleted && e.date >= start && e.date <= end && entryKind(e) === "정기" && e.detail?.trigger);
  return TRIGGERS.map((t) => {
    const xs = us.filter((u) => story(u, end).trigger === t);
    return { trigger: t, total: xs.length, done: xs.filter((u) => p.achievements.includes(u)).length, routine: routine.filter((e) => e.detail!.trigger === t).length };
  }).filter((x) => x.total || x.routine);
}

// ───────── 지시 없이 스스로 한 일 ─────────
export interface AheadRow { key: string; did: string; what: string; told: string | null; asked: string | null; state: string }
/** 계기 「스스로」인 일 중 기간 안에 기록이 있는 것. 판단 문구는 쓰지 않고 날짜·상태만. */
export function aheadRows(wl: Worklog, start: string, end: string): AheadRow[] {
  // 사안 없는 정기 일지는 units 에 없으므로 한 건짜리로 더한다.
  const loose: Unit[] = wl.entries.filter((e) => !e.deleted && !e.caseId && entryKind(e) === "정기" && e.detail?.trigger === "스스로")
    .map((e) => ({ key: `e:${e.id}`, title: e.text, area: e.area, kind: "정기", case: null, entries: [e], confirmedOn: null, endedOn: null }));
  return [...units(wl), ...loose].filter((u) => u.entries.some((e) => e.date >= start && e.date <= end) && story(u, end).trigger === "스스로").map((u) => {
    const es = u.entries.filter((e) => e.date <= end), last = <K extends "toldOn" | "askedOn">(k: K) => es.map((e) => e.detail?.[k]).filter((x): x is string => !!x).at(-1) ?? null;
    // 처리한 날 = 기간 끝까지의 마지막 결과 확인일, 없으면 기간 안 마지막 기록일.
    const did = es.map((e) => e.detail?.resultDate).filter((x): x is string => !!x && x <= end).at(-1) ?? es.filter((e) => e.date >= start).at(-1)?.date ?? es.at(-1)!.date;
    const st = u.kind === "정기" ? "완료" : stateAt(u, end) === "결과 확인" ? "완료" : stateAt(u, end);
    return { key: u.key, did, what: u.title.trim(), told: last("toldOn"), asked: last("askedOn"), state: st };
  }).sort((a, b) => (a.did < b.did ? -1 : a.did > b.did ? 1 : 0));
}

// ───────── 가-5 대표께서 내린 결정 ─────────
/** 결정한 날 · 대표 결정 · 내가 준비한 자료(결정 날까지의 내 조치·근거 번호). 내가 한 일과 대표가 한 일을 칸으로 나눈다. */
export function decisionRows(wl: Worklog, kind: "week" | "month" | "year", start: string, end: string) {
  return aggregate(wl, kind, start, end).decisions.map(({ unit, entry }) => {
    const d = entry.detail!.decision!;
    const s = unit ? story(unit, d.date) : null;
    // 결정일보다 뒤 날짜 일지에 적은 결정도 그 일지의 조치를 싣는다(검토 2026-11-30).
    const acts = s?.actions.length ? s.actions.slice(-1) : entry.detail?.action?.trim() ? [entry.detail.action.trim()] : [];
    const mine = [...acts, ...(s?.keys ?? [])];
    return { id: entry.id, date: d.date, what: `${d.by.trim()} ${d.what.trim() ? `「${d.what.trim()}」 ` : ""}${d.outcome}`, about: unit?.title ?? entry.text, mine: mine.join(" · ") };
  });
}

// ───────── 가-7 매달 같은 기준 지표 ─────────
/** 기간 안 다시 작업한 일지 수(원인 합). */
const redoCount = (p: Period) => p.redo.reduce((a, r) => a + r.entries, 0);
/** 달 하나 셈(월별 관리 지표·경영 살핌 업무 구분이 함께 씀): 기간 집계, 재작업 수, 할 일 처리 소요일 중앙값. */
function monthStats(wl: Worklog, start: string, end: string) {
  const p = aggregate(wl, "month", start, end);
  return { p, redo: redoCount(p), lead: leadSummary(wl, start, end) };
}
export interface MonthMetric { month: string; closeDays: number | null; redo: number; corrected: number; kept: number; keptTotal: number; dataLate: number; lead: { n: number; median: number } | null }
/** 끝 달부터 거슬러 n달. 세 달이 안 쌓였으면 값만(추세 그림 없음). */
export function monthMetrics(wl: Worklog, lastMonthStart: string, n: number, today: string, hasOther?: (ym: string) => boolean): MonthMetric[] {
  const out: MonthMetric[] = [];
  let s = lastMonthStart;
  for (let i = 0; i < n; i++) {
    const { start, end } = periodOf("month", s);
    const { p, redo, lead } = monthStats(wl, start, end);
    const ks = keptRows(wl, start, end, today).filter((r) => r.kept !== null);
    out.unshift({ month: start.slice(0, 7), closeDays: wl.months?.[start.slice(0, 7)]?.closeDays ?? null,
      redo, lead, corrected: p.achievements.filter((u) => story(u, end).impact?.type === "돈을 지킴").length,
      kept: ks.filter((r) => r.kept).length, keptTotal: ks.length, dataLate: ks.filter((r) => r.late).length });
    s = addDays(start, -1);
  }
  // 아무 값도 없는 앞쪽 달은 뺀다(기록을 시작하기 전).
  while (out.length && out[0]!.closeDays === null && !out[0]!.redo && !out[0]!.corrected && !out[0]!.keptTotal && !hasOther?.(out[0]!.month)) out.shift();
  return out;
}
export { REDO_CAUSES };

// ───────── 업무 구분별 달 흐름(경영 살핌 운영 효율 마, 2026-12-17) ─────────
export interface KindMonth { month: string; kinds: Record<WorkKind, number>; total: number; redo: number; lead: { n: number; median: number } | null }
/** 그 해 from~to 달마다: 업무 구분별 일지 수(aggregate byKind) + 월별 관리 지표와 같은 달 셈(monthStats: 재작업·할 일 처리 소요일). 기록 없는 달도 0으로 둔다. */
export function kindMonths(wl: Worklog, year: string, from: number, to: number): KindMonth[] {
  const out: KindMonth[] = [];
  for (let m = from; m <= to; m++) {
    const { start, end } = periodOf("month", `${year}-${String(m).padStart(2, "0")}-01`);
    const { p, redo, lead } = monthStats(wl, start, end);
    out.push({ month: start.slice(0, 7), kinds: p.byKind, total: p.entries.length, redo, lead });
  }
  return out;
}

// ───────── 가-8 연간 기한 격자 ─────────
/** 정기 업무 × 12개월: ● 모두 지킴 / ○ 못 지킨 회차 있음 / 빈칸 기록 없음. */
export function yearGrid(wl: Worklog, year: string, today: string) {
  const rows = keptRows(wl, `${year}-01-01`, `${year}-12-31`, today).filter((r) => r.kept !== null);
  const groups = [...new Map(rows.map((r) => [r.group, r.task])).entries()];
  return groups.map(([g, task]) => ({ task, months: Array.from({ length: 12 }, (_, i) => {
    const xs = rows.filter((r) => r.group === g && +r.due.slice(5, 7) === i + 1);
    return !xs.length ? "" : xs.every((r) => r.kept) ? "●" : "○";
  }) }));
}

// ───────── 받아 온 돈·줄어든 세금·비용(확정 금액) ─────────
export interface MoneyRow { date: string; title: string; type: ImpactType; amount: number; basis: string }
/** 기간 안 「확정」 기록만, 기록마다 그 금액(나눠 들어오면 들어온 달 것만). 결정 금액은 합계에 넣지 않는다.
 *  날짜 = 결과 확인일(입금·반영된 날), 없으면 일지 날짜(검토 나-10). */
export function moneyIn(wl: Worklog, start: string, end: string): { rows: MoneyRow[]; decided: { title: string; type: ImpactType; amount: number; rest?: boolean }[] } {
  const live = wl.entries.filter((e) => !e.deleted);
  const on = (e: (typeof live)[number]) => e.detail?.resultDate ?? e.date;
  const title = (e: (typeof live)[number]) => (e.caseId ? wl.cases.find((c) => c.id === e.caseId)?.title : null) ?? e.text;
  const rows = live.filter((e) => on(e) >= start && on(e) <= end && e.detail?.impact?.status === "확정" && MONEY_IN.includes(e.detail.impact.type) && e.detail.impact.amount != null)
    .map((e) => { const i = e.detail!.impact!; const ks = (e.detail!.evidence ?? []).filter((x) => x.key?.id.trim()).map((x) => `${x.key!.kind} ${x.key!.id.trim()}`);
      return { date: on(e), title: title(e).trim(), type: i.type, amount: i.amount!, basis: [i.basis?.trim(), ...ks].filter(Boolean).join(" · ") }; })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  // 사안별 마지막 결정 금액 − 기간 끝까지 확정된 금액 합 = 아직 안 들어온 결정 금액(일부 확정 뒤 남은 금액도 유지).
  const byUnit = new Map<string, { title: string; type: ImpactType; decided: number | null; conf: number }>();
  for (const e of live.filter((x) => on(x) <= end).sort((a, b) => (on(a) < on(b) ? -1 : 1))) {
    const i = e.detail?.impact; if (!i || !MONEY_IN.includes(i.type) || i.amount == null) continue;
    const k = e.caseId ? `c:${e.caseId}` : `e:${e.id}`, cur = byUnit.get(k) ?? { title: title(e).trim(), type: i.type, decided: null, conf: 0 };
    if (i.status === "확정") cur.conf += i.amount;
    else if (i.status === "결정") cur.decided = i.amount;
    byUnit.set(k, cur);
  }
  const decided = [...byUnit.values()].filter((x) => x.decided != null && x.decided > x.conf)
    .map((x) => ({ title: x.title, type: x.type, amount: x.decided! - x.conf, ...(x.conf ? { rest: true } : {}) }));
  return { rows, decided };
}

// ───────── 나-2 금요일 마무리 ─────────
/** 주간 초안 전에 볼 것: 기록 없는 평일, 결과 안 적은 이슈·개선(이번 주 기록 있음), 기한 지난 할 일. */
export function wrapUp(wl: Worklog, weekStart: string, today: string) {
  const days = Array.from({ length: 5 }, (_, i) => addDays(weekStart, i)).filter((d) => d <= today && !isOffDay(d));   // 공휴일은 빠진 날이 아님(제안서 2차 6-2 4번)
  const live = wl.entries.filter((e) => !e.deleted);
  const empty = days.filter((d) => !live.some((e) => e.date === d));
  const p = aggregate(wl, "week", weekStart, addDays(weekStart, 6));
  const noResult = p.progressed.filter((u: Unit) => u.kind !== "정기");
  const overdue = wl.todos.filter((t) => !t.deleted && !t.doneOn && t.due && t.due < today);
  return { empty, noResult, overdue };
}

/** 정기 일지에 결과·성과 유형을 적었을 때 「구분을 바꿀까요?」를 물을지. 반복 업무에서 온 할 일을 끝낼 때는 묻지 않는다(정기가 맞음, 제안서 2차 6-2 1번). */
export function askKindChange(wl: Worklog, e: { kind?: string; caseId?: string | null; detail?: { result?: string; impact?: unknown } }, todoId: string): boolean {
  if (e.kind !== "정기" || e.caseId || !(e.detail?.result?.trim() || e.detail?.impact)) return false;
  return !wl.todos.find((t) => t.id === todoId)?.fromRoutine;
}

/** 「무엇을 했나」 자동 완성 후보(제안서 2차 6-2 6번): 최근 일지 문구(새것부터, 겹침 없이 limit 개) + 반복 업무 이름. */
export function textSuggestions(wl: Worklog, limit = 40): string[] {
  const out: string[] = [], seen = new Set<string>();
  const put = (t: string | undefined) => { const v = t?.trim(); if (v && !seen.has(v)) { seen.add(v); out.push(v); } };
  [...wl.entries].filter((e) => !e.deleted).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)).forEach((e) => { if (out.length < limit) put(e.text); });
  for (const r of wl.routines ?? []) if (!r.deleted) put(r.title);
  return out;
}

/** 기한 지난 사안·일지의 다음 조치 중 열린 할 일로 올라 있지 않은 것(할 일을 지웠거나 예전 일지 등) — 오늘 할 일에 올린다(제안서 2차 6-2 8번).
 *  다음 조치 줄마다(일지 + 줄 번호) 따로 본다. 끝낸 다음 조치(할 일 완료)는 뺀다. */
export function lateNexts(wl: Worklog, today: string): { entryId: string; idx: number; title: string; what: string; due: string }[] {
  const open = new Set(wl.todos.filter((t) => !t.deleted && !t.doneOn && t.fromEntry).map(todoNextKey));
  const out: { entryId: string; idx: number; title: string; what: string; due: string }[] = [];
  for (const u of units(wl)) {
    const s = stateAt(u, today);
    if (s === "결과 확인" || s === "끝남") continue;
    let last = null as (typeof u.entries)[number] | null;
    for (const e of u.entries) if (e.date <= today && nextsOf(e.detail).length) last = e;
    if (!last) continue;
    for (const n of nextsOf(last.detail)) {
      if (u.nextDone?.[nextKey(last.id, n.idx)] || !n.due || n.due >= today || open.has(nextTodoKey(last.id, n.idx))) continue;
      out.push({ entryId: last.id, idx: n.idx, title: u.title, what: n.what.trim(), due: n.due });
    }
  }
  return out;
}

/** 지난 다음 조치를 끝낼 할 일(제안서 2차 6-2 8번): 지운 할 일이 있으면 되살리고, 없으면 새로 올린다. 그 할 일을 끝내면 다음 조치도 끝난 것으로 센다. */
export function reviveNextTodo(wl: Worklog, entryId: string, idx: number, now: string, mkId: () => string): { wl: Worklog; id: string | null } {
  const e = wl.entries.find((x) => x.id === entryId && !x.deleted);
  const n = e ? nextsOf(e.detail).find((x) => x.idx === idx) : undefined;
  if (!e || !n) return { wl, id: null };
  const same = (t: Todo) => !!t.fromEntry && todoNextKey(t) === nextTodoKey(entryId, idx) && !t.doneOn;
  const old = wl.todos.find(same);
  if (old) return { wl: old.deleted ? { ...wl, todos: wl.todos.map((t) => (t === old ? (({ deleted: _d, ...r }) => ({ ...r, updatedAt: now }))(t) : t)) } : wl, id: old.id };
  const id = mkId();
  const t = todoFromNext(e, n, id, now);
  return { wl: { ...wl, todos: [...wl.todos, t] }, id };
}

// ───────── 나-3 나중에 적음 ─────────
/** 적은 날(서울)이 그 일의 날짜보다 뒤면 "나중에 적음". */
export const writtenLater = (e: { date: string; createdAt: string }) => seoulDay(e.createdAt) > e.date;

export type { Area };
