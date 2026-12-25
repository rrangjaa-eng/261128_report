// 기간 집계. 보고서는 늘 원본 일지·사안에서 그 기간만 다시 센다(주간을 이어 붙이거나 월간을 합치지 않음).
// 결과 확인 건 = "업무 단위"(사안, 또는 사안 없이 결과까지 적은 개선·이슈 일지 1건. 정기 업무는 결과를 적어도 운영 실적)의 결과 확인일이 기간 안에 있는 것. 한 단위는 확인일이 든 기간에서 한 번만.
import { dottedDate as dot, seoulIso, isoAddDays, weekdayOf, mondayOf, toIso, isoMonthEnd } from "../calc/util";
import type { Case, Detail, Entry, Item, Worklog, ReportKind, Area, WorkKind, RedoCause } from "./model";
import { REDO_CAUSES, entryOrder } from "./model";
import { AREAS, EVENT_AREA, KINDS, evDismissed, entryKind, forReport, nextsOf } from "./model";
import { cnt } from "../calc/money";

// ───────── 기간 ─────────
export const addDays = isoAddDays;
const WD = ["일", "월", "화", "수", "목", "금", "토"];
export const weekday = (s: string) => WD[weekdayOf(s)]!;

/** 그 날짜가 든 기간(주 = 월~일). */
export function periodOf(kind: ReportKind, date: string): { start: string; end: string } {
  if (kind === "week") { const start = toIso(mondayOf(date)); return { start, end: addDays(start, 6) }; }
  if (kind === "month") return { start: date.slice(0, 8) + "01", end: isoMonthEnd(date.slice(0, 7)) };
  return { start: date.slice(0, 4) + "-01-01", end: date.slice(0, 4) + "-12-31" };
}
/** 바로 앞 기간. */
export const prevPeriod = (kind: ReportKind, start: string) => periodOf(kind, addDays(start, -1));
export { dot };
export const md = (d: string) => `${+d.slice(5, 7)}. ${+d.slice(8, 10)}.`;
export function periodLabel(kind: ReportKind, start: string, end: string): string {
  if (kind === "week") return `${dot(start)}(${weekday(start)}) ~ ${md(end)}(${weekday(end)})`;
  if (kind === "month") return `${start.slice(0, 4)}년 ${+start.slice(5, 7)}월`;
  return `${start.slice(0, 4)}년`;
}
const inP = (d: string | undefined, s: string, e: string) => !!d && d >= s && d <= e;

// ───────── 업무 단위 ─────────
export interface Unit {
  key: string;                    // c:<사안 id> 또는 e:<일지 id>
  title: string; area: Area; kind: WorkKind;
  case: Case | null;
  entries: Entry[];               // 날짜순, 지운 것 빼고
  confirmedOn: string | null;     // 결과가 처음 확인된 날
  endedOn: string | null;         // 결과 없이 끝낸 날
  nextDone?: Record<string, string>;   // 일지 id(둘째 줄부터는 「id#줄」) → 그 「다음 조치」 할 일을 완료한 날(검토 2026-11-30: 끝낸 조치는 기한 지남으로 안 셈)
}

const live = <T extends { deleted?: true }>(xs: T[]) => xs.filter((x) => !x.deleted);
const hasResult = (e: Entry) => !!e.detail?.result?.trim() && !!e.detail?.resultDate;

export function units(wl: Worklog): Unit[] {
  const entries = live(wl.entries).sort(entryOrder);
  const out: Unit[] = [];
  const done: Record<string, string> = {};
  for (const t of live(wl.todos)) if (t.fromEntry && t.doneOn) done[nextKey(t.fromEntry, t.fromIdx ?? 0)] = t.doneOn;
  const nd = (es: Entry[]) => { const o: Record<string, string> = {}; for (const e of es) for (const n of nextsOf(e.detail)) { const k = nextKey(e.id, n.idx); if (done[k]) o[k] = done[k]!; } return Object.keys(o).length ? { nextDone: o } : {}; };
  for (const c of live(wl.cases)) {
    const es = entries.filter((e) => e.caseId === c.id);
    out.push({ key: `c:${c.id}`, title: c.title, area: c.area, kind: c.kind && c.kind !== "정기" ? c.kind : "이슈", case: c, entries: es, confirmedOn: firstResult(es), endedOn: c.endedOn ?? null, ...nd(es) });
  }
  const caseIds = new Set(live(wl.cases).map((c) => c.id));
  for (const e of entries) if ((!e.caseId || !caseIds.has(e.caseId)) && entryKind(e) !== "정기") {
    out.push({ key: `e:${e.id}`, title: e.text, area: e.area, kind: entryKind(e), case: null, entries: [e], confirmedOn: hasResult(e) ? e.detail!.resultDate! : null, endedOn: e.endedOn ?? null, ...nd([e]) });
  }
  return out;
}
/** 「이어서 기록」한 일지의 원래 건: 같은 사안에서 가장 먼저 적은 일지(지운 것 빼고). 자기가 원래 건이거나 사안이 없으면 null. */
export function rootOf(wl: Worklog, e: Entry): Entry | null {
  if (!e.caseId) return null;
  const r = live(wl.entries).filter((x) => x.caseId === e.caseId).sort(entryOrder)[0];
  return r && r.id !== e.id ? r : null;
}
/** 원래 건 한 칸(「원래 건: m.d 제목」). */
export const rootSeg = (r: Entry) => `원래 건: ${md(r.date)} ${r.text.trim().length > 40 ? `${r.text.trim().slice(0, 40)}…` : r.text.trim()}`;
/** 같은 사안 일지를 처음 나온 자리에 모아 날짜순으로(원래 건 다음에 이어서 한 것). 순서 xs가 기준. */
export function nestByCase(xs: Entry[]): Entry[] {
  const out: Entry[] = [], seen = new Set<string>();
  for (const e of xs) {
    if (!e.caseId) { out.push(e); continue; }
    if (seen.has(e.caseId)) continue;
    seen.add(e.caseId);
    out.push(...xs.filter((x) => x.caseId === e.caseId).sort(entryOrder));
  }
  return out;
}
/** 대표께 알린 날·대표가 지시한 날이 있는 일(같은 사안의 앞선 일지 포함). 결과를 적으면 확인해 준 사람이 있어야 한다. */
export function ceoInvolved(wl: Worklog, e: { caseId?: string | null; date?: string; detail?: Detail }): boolean {
  if (e.detail?.toldOn || e.detail?.askedOn) return true;
  return !!e.caseId && wl.entries.some((x) => !x.deleted && x.caseId === e.caseId && (!e.date || x.date <= e.date) && !!(x.detail?.toldOn || x.detail?.askedOn));
}
/** 결과를 적었는데 확인해 준 사람이 빈 대표 관련 일. */
export const needsResultBy = (wl: Worklog, e: Entry) => !!e.detail?.result?.trim() && !e.detail.resultBy?.trim() && ceoInvolved(wl, e);
/** 결과 뒤 괄호: 「12. 1. 대표이사 확인」. */
export const confirmedText = (d: Detail) => `${d.resultDate ? `${md(d.resultDate)} ` : ""}${d.resultBy?.trim() ? `${d.resultBy.trim()} ` : ""}확인`;
function firstResult(es: Entry[]): string | null {
  const ds = es.filter(hasResult).map((e) => e.detail!.resultDate!).sort();
  return ds[0] ?? null;
}

/** 기간 끝날 기준 상태. */
export type UnitState = "결과 확인" | "결정 대기" | "진행 중" | "끝남";
export function stateAt(u: Unit, end: string): UnitState {
  if (u.confirmedOn && u.confirmedOn <= end) return "결과 확인";
  if (u.endedOn && u.endedOn <= end) return "끝남";
  return pendingDecision(u, end) ? "결정 대기" : "진행 중";
}
/** 기간 끝까지의 마지막 '결정 필요' 뒤에 받은 결정이 없으면 결정 대기. */
export function pendingDecision(u: Unit, end: string): string | null {
  let need: string | null = null;
  for (const e of u.entries) {
    if (e.date > end) break;
    const d = e.detail;
    // 같은 일지에 「필요한 결정」과 「받은 결정」을 함께 적으면 받은 것으로 본다(검토 2026-11-30).
    if (d?.decisionNeeded?.trim()) need = d.decisionNeeded.trim();
    if (d?.decision && d.decision.date <= end) need = null;
  }
  return need;
}
/** 끝낸 다음 조치 기록(nextDone)의 열쇠: 첫 줄은 일지 id, 둘째 줄부터 일지#줄 번호. */
export const nextKey = (id: string, idx: number) => (idx ? `${id}#${idx}` : id);
/** 가장 늦게 적은 일지의 다음 할 일 중 아직 안 끝난 것. 여러 개면 기한 빠른 것 하나 + 「외 N건」(사용자 2026-12-07). */
export function latestNext(u: Unit, end: string) {
  let last: Entry | null = null;
  for (const e of u.entries) if (e.date <= end && nextsOf(e.detail).length) last = e;
  if (!last) return null;
  const open = nextsOf(last.detail).filter((n) => { const d = u.nextDone?.[nextKey(last!.id, n.idx)]; return !(d && d <= end); });   // 할 일로 끝낸 다음 조치는 뺀다
  if (!open.length) return null;
  const first = [...open].sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || a.idx - b.idx)[0]!;
  return { what: first.what + (open.length > 1 ? ` 외 ${cnt(open.length - 1)}건` : ""), who: first.who, due: first.due, date: last.date, id: last.id };
}

// ───────── 기간 집계 ─────────
/** site = 그중 사이트 기록(「일지로」를 누르지 않은 이체 파일·인쇄·대조·수집)에서 온 양(검토 결정 라-2). */
export interface QtyTotal { item: string; unit: string; amount: number; areas: Area[]; entries: number; site?: number }
export interface Period {
  kind: ReportKind; start: string; end: string;
  entries: Entry[];               // 기간 안 일지(업무 기록 수 = 길이)
  qty: QtyTotal[];                // 처리량: 항목·단위가 같은 것끼리만 합침
  achievements: Unit[];           // 결과 확인일이 기간 안
  late: Unit[];                   // 지난 보고 뒤 확인된 결과: 결과 확인일은 앞 기간인데, 그 기간을 확정한 뒤 이 기간에 적은 것(주간·월간만, 검토 결정 라-1)
  followUps: Unit[];              // 기간 안 기록이 있지만 이미 결과 확인됐거나 끝낸 사안(후속 기록, 검토 나-3)
  progressed: Unit[];             // 기간 안에 기록이 있으나 기간 끝까지 결과 확인 전(발견·진행)
  open: Unit[];                   // 기간 끝날 기준 진행 중·결정 대기(후속 관리)
  decisions: { unit: Unit | null; entry: Entry }[];   // 기간 안에 받은 경영진 결정
  byArea: { area: Area; entries: number }[];
  byKind: Record<WorkKind, number>;   // 업무 구분별 일지 수(entryKind, 사안 구분 따름)
  redo: RedoTotal[];              // 다시 작업: 원인별 기록 수·처리량
}
export interface RedoTotal { cause: RedoCause; entries: number; qty: { item: string; unit: string; amount: number }[]; depts: string[] }

const kindCounts = (wl: Worklog, es: Entry[]): Record<WorkKind, number> => {
  const cs = new Map(wl.cases.map((c) => [c.id, c])), out = Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<WorkKind, number>;
  for (const e of es) out[entryKind(e, e.caseId ? cs.get(e.caseId) : null)]++;
  return out;
};

export function aggregate(wl0: Worklog, kind: ReportKind, start: string, end: string): Period {
  const wl = forReport(wl0);
  const all = units(wl), shown = shownIn(wl, kind, start);
  const entries = live(wl.entries).filter((e) => inP(e.date, start, end)).sort(entryOrder);
  const qmap = new Map<string, QtyTotal>();
  const addQ = (q: { item: string; unit: string; amount: number }, area: Area, site: boolean) => {
    const k = `${q.item.trim()}|${q.unit.trim()}`;
    const t = qmap.get(k) ?? { item: q.item.trim(), unit: q.unit.trim(), amount: 0, areas: [], entries: 0 };
    t.amount += q.amount; t.entries++;
    if (site) t.site = (t.site ?? 0) + q.amount;
    if (!t.areas.includes(area)) t.areas.push(area);
    qmap.set(k, t);
  };
  for (const e of entries) for (const q of e.qty) addQ(q, e.area, false);
  // 사이트 기록: 일지로 옮긴 것(같은 기록에서 만든 일지가 있음)·「안 씀」은 빼고 그대로 더한다(두 번 세지 않게).
  const used = new Set(live(wl.entries).map((e) => e.fromEvent).filter(Boolean));
  for (const ev of wl.events ?? []) {
    if (!inP(ev.date, start, end) || used.has(ev.id) || evDismissed(wl, ev.id)) continue;
    if (ev.qty) addQ(ev.qty, EVENT_AREA[ev.type], true);
    if (ev.amount != null && ev.qty) addQ({ item: `${ev.qty.item} 금액`, unit: "원", amount: ev.amount }, EVENT_AREA[ev.type], true);
  }
  const touched = (u: Unit) => u.entries.some((e) => inP(e.date, start, end));
  const started = (u: Unit) => (u.entries[0]?.date ?? u.case?.createdAt.slice(0, 10) ?? "9999") <= end;
  const unitOf = new Map<string, Unit>();
  for (const u of all) for (const e of u.entries) unitOf.set(e.id, u);
  return {
    kind, start, end, entries,
    qty: [...qmap.values()].sort((a, b) => AREAS.indexOf(a.areas[0]!) - AREAS.indexOf(b.areas[0]!) || a.item.localeCompare(b.item, "ko")),
    achievements: all.filter((u) => inP(u.confirmedOn ?? undefined, start, end) && !isShown(shown, u)),
    late: kind === "year" ? [] : lateUnits(wl, all, kind, start, end),
    followUps: all.filter((u) => touched(u) && !inP(u.confirmedOn ?? undefined, start, end) && ((u.confirmedOn && u.confirmedOn < start) || (u.endedOn && u.endedOn <= end))),
    progressed: all.filter((u) => touched(u) && !(u.confirmedOn && u.confirmedOn <= end) && !(u.endedOn && u.endedOn <= end)),
    open: all.filter((u) => started(u) && ["진행 중", "결정 대기"].includes(stateAt(u, end))),
    decisions: live(wl.entries).filter((e) => e.detail?.decision && inP(e.detail.decision.date, start, end)).sort((a, b) => (a.detail!.decision!.date < b.detail!.decision!.date ? -1 : 1))
      .map((e) => ({ unit: unitOf.get(e.id) ?? null, entry: e })),
    redo: redoTotals(entries),
    byArea: AREAS.map((area) => ({ area, entries: entries.filter((e) => e.area === area).length })).filter((x) => x.entries),
    byKind: kindCounts(wl, entries),
  };
}

/** 확정한 보고 줄에 결과가 실린 것: 줄이 남긴 일지 번호(res). 그 칸이 없던 때 확정한 줄(a·s·l)은 열쇠가 곧 결과를 실은 단위다. */
interface Shown { units: Set<string>; entries: Set<string> }
function resultsIn(items: Item[], out: Shown = { units: new Set(), entries: new Set() }): Shown {
  for (const x of items) {
    if (x.res) { for (const id of x.res) out.entries.add(id); continue; }
    const m = /^(?:a|s|l):(.+)$/.exec(x.key);
    if (m) { out.units.add(m[1]!); if (m[1]!.startsWith("e:")) out.entries.add(m[1]!.slice(2)); }
  }
  return out;
}
const isShown = (s: Shown, u: Pick<Unit, "key" | "entries">) => s.units.has(u.key) || u.entries.some((e) => s.entries.has(e.id));
/** 같은 종류의 다른 기간 확정본에 이미 결과가 실린 것(확인일을 나중에 고쳐도 다시 세지 않게, 검토 반영 2026-11-30). 지난 보고 뒤 확인된 결과(l:)도 포함. */
export function shownIn(wl: Worklog, kind: ReportKind, start: string): Shown {
  const out: Shown = { units: new Set(), entries: new Set() };
  for (const r of wl.reports) if (!r.deleted && r.kind === kind && r.start !== start && r.confirmed) resultsIn(r.confirmed.items, out);
  return out;
}
/** 이 단위가 실린 확정본(종류·기간). 고칠 때 알림용. */
export function confirmedWith(wl: Worklog, u: Pick<Unit, "key" | "entries">) {
  return wl.reports.filter((r) => !r.deleted && r.confirmed && isShown(resultsIn(r.confirmed.items), u)).map((r) => ({ kind: r.kind, start: r.start, end: r.end, version: r.version }));
}
export const resultOrder = (a: Entry, b: Entry) => (a.detail!.resultDate! < b.detail!.resultDate! ? -1 : 1);
/** 결과를 적은 날(서울): 결과가 처음 확인된 일지를 마지막으로 저장한 날. */
export function resultWrittenAt(u: Unit): string | null {
  const e = u.entries.filter(hasResult).sort(resultOrder)[0];
  return e ? e.updatedAt : null;
}
/** 지난 보고 뒤 확인된 결과(검토 결정 라-1): 결과 확인일이 든 앞 기간이 이미 확정됐고(확정 시각 뒤에 결과를 적음) 그 확정본에 없으며, 결과를 적은 날이 이 기간인 것.
 *  확정본은 건드리지 않는다. 다른 기간 확정본에 이미 실린 것은 다시 싣지 않는다(연간은 결과 확인일 기준 한 번만 세므로 여기서 빼지 않음). */
function lateUnits(wl: Worklog, all: Unit[], kind: ReportKind, start: string, end: string): Unit[] {
  const shown = shownIn(wl, kind, start);
  return all.filter((u) => {
    if (!u.confirmedOn || u.confirmedOn >= start || isShown(shown, u)) return false;
    const at = resultWrittenAt(u);
    if (!at || !inP(seoulIso(at), start, end)) return false;
    const pp = periodOf(kind, u.confirmedOn);
    return wl.reports.some((r) => !r.deleted && r.kind === kind && r.start === pp.start && r.confirmed && r.confirmed.at < at);
  });
}

/** 전월 대비: 두 기간 모두 같은 항목·단위가 있는 처리량만(없으면 비교하지 않는다). */
export function compareQty(now: QtyTotal[], prev: QtyTotal[]) {
  return now.flatMap((t) => {
    const p = prev.find((x) => x.item === t.item && x.unit === t.unit);
    return p ? [{ item: t.item, unit: t.unit, now: t.amount, prev: p.amount }] : [];
  });
}

function redoTotals(entries: Entry[]): RedoTotal[] {
  return REDO_CAUSES.flatMap((cause) => {
    const es = entries.filter((e) => e.redo?.cause === cause);
    if (!es.length) return [];
    const q = new Map<string, { item: string; unit: string; amount: number }>();
    for (const e of es) for (const x of e.qty) { const k = `${x.item.trim()}|${x.unit.trim()}`; const t = q.get(k) ?? { item: x.item.trim(), unit: x.unit.trim(), amount: 0 }; t.amount += x.amount; q.set(k, t); }
    return [{ cause, entries: es.length, qty: [...q.values()], depts: [...new Set(es.map((e) => e.redo!.dept?.trim()).filter((x): x is string => !!x))] }];
  });
}
