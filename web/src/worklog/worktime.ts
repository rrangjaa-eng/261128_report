// 업무 시간(사용자 2026-12-25 「일일 업무에서는 전부 시간까지 표시되서 나오잖아. 그 시간으로 계산하면 되는 거 아냐?」).
// 하루 흐름(flow.ts)에 찍힌 시각만 쓴다: 앞 기록부터 이번 기록까지가 이번 업무의 시간. 따로 적게 하지 않고, 어림값도 넣지 않는다.
// 점심시간은 기록이 없을 때만 빼고, 오래 빈 곳은 어느 업무에도 넣지 않는다(「기록 없는 시간」). 직접 고친 시간(Entry.minutes)이 이긴다.
import { onlyVoucherDraft } from "./drafts";
import { dayFlow } from "./flow";
import type { Ledger } from "./ledger";
import type { Entry, Worklog } from "./model";
import { addDays } from "./aggregate";
import { cnt } from "../calc/money";
import { guessType, WORK_TYPES, type WorkType } from "./worktype";

/** 이보다 길게 비면(점심 뺀 뒤) 무엇을 했는지 알 수 없는 시간. */
export const BLANK_OVER = 60;
/** 점심시간 12:30~13:30(사용자 2026-12-25). */
export const LUNCH = [12 * 60 + 30, 13 * 60 + 30] as const;
const VOUCHER: WorkType = "전표 입력·장부 정리";
const mm = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5);
/** 두 기록 사이 분. 점심시간에 기록이 하나도 없을 때(통째로 건너뜀)만 점심을 뺀다 — 기록이 있으면 그때도 일한 것. */
const span = (a: number, b: number) => b - a - (a <= LUNCH[0] && b >= LUNCH[1] ? LUNCH[1] - LUNCH[0] : 0);

/** 찍힌 시각이 일한 시각이 아닌 일지: 다른 날 적음 · 파일로 넣음(모두 09:00) · 초안을 그대로 넣음(넣은 시각일 뿐). */
const stamped = (e: Entry, day: string) => e.date === day && !e.id.startsWith("imp26-") && !e.drafts?.some((d) => d.made);

/** 하루를 시각 순서로: 일지마다 분, 일지가 아닌 기록(전표·할 일 완료·처리)은 종류별 분, 빈 시간. */
export function dayTimes(wl: Worklog, lg: Ledger | null, day: string) {
  const byId = new Map(wl.entries.map((e) => [e.id, e]));
  const pts: { t: number; entry?: string; type?: WorkType }[] = [];
  for (const x of dayFlow(wl, lg, day).items) {
    if (x.kind === "전표") for (const v of x.list ?? []) pts.push({ t: mm(v.time), type: VOUCHER });
    else if (x.entry) { if (stamped(byId.get(x.entry)!, day)) pts.push({ t: mm(x.time), entry: x.entry }); }
    // 할 일 등록은 일이 아니고, 전표 고침은 분개장을 받은 시각이라 뺀다.
    else if (x.kind === "할 일 완료" || x.kind === "처리") pts.push({ t: mm(x.time), type: guessType({ text: x.text }, wl).type });
  }
  pts.sort((a, b) => a.t - b.t);
  const byEntry = new Map<string, number>(), byType = new Map<WorkType, number>();
  let blank = 0;
  pts.forEach((p, i) => {
    if (!i) return;
    const m = span(pts[i - 1]!.t, p.t);
    if (m > BLANK_OVER) { blank += m; return; }
    if (p.entry) byEntry.set(p.entry, m); else byType.set(p.type!, (byType.get(p.type!) ?? 0) + m);
  });
  return { byEntry, byType, blank };
}

export interface TimeLine { entry: Entry; min: number | null; why: string }   // min null = 찍힌 시각으로 알 수 없음
export interface TimeRow { type: WorkType; count: number; vouchers: number; min: number; fixed: number; unknown: number; lines: TimeLine[] }
export interface TimeTable { rows: TimeRow[]; min: number; blank: number; unknown: number; count: number; vouchers: number }

/** 기간의 업무 종류별 건수와 시간. 시간 많은 것 먼저. */
export function timeTable(wl: Worklog, lg: Ledger | null, start: string, end: string): TimeTable {
  const by = new Map<WorkType, TimeRow>();
  const row = (type: WorkType) => { let r = by.get(type); if (!r) by.set(type, r = { type, count: 0, vouchers: 0, min: 0, fixed: 0, unknown: 0, lines: [] }); return r; };
  const auto = new Map<string, number>();
  let blank = 0;
  for (let d = start; d <= end; d = addDays(d, 1)) {
    const x = dayTimes(wl, lg, d);
    blank += x.blank;
    for (const [id, m] of x.byEntry) auto.set(id, m);
    for (const [type, m] of x.byType) row(type).min += m;
  }
  for (const v of lg?.vouchers ?? []) if (v.inserted && v.inserted >= start && v.inserted <= end) row(VOUCHER).vouchers++;
  for (const e of wl.entries) {
    if (e.deleted || e.date < start || e.date > end || (lg && onlyVoucherDraft(e))) continue;   // 전표 초안 그대로인 일지 = 위에서 센 전표
    const r = row(guessType(e, wl).type), min = e.minutes ?? auto.get(e.id) ?? null;
    r.count++; r.min += min ?? 0;
    if (e.minutes !== undefined) r.fixed++; else if (min === null) r.unknown++;
    r.lines.push({ entry: e, min, why: e.minutes !== undefined ? "직접 고침" : min === null ? "시각으로 알 수 없음" : "찍힌 시각" });
  }
  const rows = [...by.values()].sort((a, b) => b.min - a.min || b.count + b.vouchers - a.count - a.vouchers || WORK_TYPES.indexOf(a.type) - WORK_TYPES.indexOf(b.type));
  for (const r of rows) r.lines.sort((a, b) => (a.entry.date + a.entry.createdAt < b.entry.date + b.entry.createdAt ? -1 : 1));
  const sum = (f: (r: TimeRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  return { rows, min: sum((r) => r.min), blank, unknown: sum((r) => r.unknown), count: sum((r) => r.count), vouchers: sum((r) => r.vouchers) };
}

/** 시간 직접 고치기. null = 자동으로 되돌림. */
export function setMinutes(wl: Worklog, id: string, min: number | null, now: string): Worklog {
  const e = wl.entries.find((x) => x.id === id);
  if (!e || (e.minutes ?? null) === min) return wl;
  const { minutes: _, ...rest } = e;
  const next: Entry = { ...rest, ...(min === null ? {} : { minutes: min }), updatedAt: now };
  return { ...wl, entries: wl.entries.map((x) => (x === e ? next : x)) };
}

export function hoursText(min: number): string {
  const h = Math.floor(min / 60), m = min % 60;
  return h ? `${cnt(h)}시간${m ? ` ${m}분` : ""}` : `${m}분`;
}
