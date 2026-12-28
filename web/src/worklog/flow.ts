// 하루에 시각이 남은 기록(시간순): 전표 입력(분개장 입력 일시, 전표마다 한 줄) · 할 일 완료(누른 시각) · 일지(적은 시각) · 처리(이체 파일·대표 보고 인쇄 등 사이트 기록).
// 업무 시간(worktime.ts)과 일일 업무 보고의 처리 시각(rolepage.ts)이 함께 쓴다. 이 자료만 보여 주던 화면은 없앴다(사용자 2026-12-28, 일일 업무 보고와 겹침).
import { evDismissed, forReport, type Worklog } from "./model";
import { onlyVoucherDraft } from "./drafts";
import type { Ledger } from "./ledger";
import { seoulClock } from "../calc/util";

export interface FlowItem { time: string; kind: "전표" | "할 일 완료" | "일지" | "처리"; text: string; ev?: string; entry?: string; todo?: string }   // entry = 일지 id · todo = 할 일 id · ev = 사이트 기록 id
/** ISO 시각 → 서울 [YYYY-MM-DD, HH:MM](calc/util seoulClock 에서 자름). */
export function seoul(iso: string): [string, string] {
  const c = seoulClock(iso);
  return [c.slice(0, 10), c.slice(11, 16)];
}

/** 그날 입력한 전표(입력 시각과 전표 열쇠가 있는 것). 처리 시각과 전표 내역 표가 함께 쓴다. */
export const dayVouchers = (lg: Ledger | null, day: string) => (lg?.vouchers ?? []).flatMap((v) => (v.inserted === day && v.time && v.key ? [{ time: v.time, key: v.key }] : []));

export function dayFlow(wl0: Worklog, lg: Ledger | null, day: string): FlowItem[] {
  const wl = forReport(wl0), items: FlowItem[] = [];
  const at = (iso: string | undefined) => { const c = iso ? seoul(iso) : null; return c && c[0] === day ? c[1] : null; };
  for (const v of dayVouchers(lg, day)) items.push({ time: v.time, kind: "전표", text: "전표 입력" });
  // 전표 초안을 그대로 확인한 일지는 위 전표 줄과 같은 일이라 또 적지 않는다(장부를 못 읽었으면 일지로 센다).
  const entries = wl.entries.filter((e) => !e.deleted && !(lg && onlyVoucherDraft(e))), live = new Set(entries.map((e) => e.id));
  // 완료 줄은 끝낸 일지가 없을 때만(일지가 있으면 그 일지 줄 하나).
  for (const t of wl.todos) { const d = t.deleted ? null : at(t.doneAt); if (d && !(t.entryId && live.has(t.entryId))) items.push({ time: d, kind: "할 일 완료", text: t.title, todo: t.id }); }
  for (const e of entries) { const c = at(e.createdAt); if (c) items.push({ time: c, kind: "일지", text: e.text, entry: e.id }); }
  // 「처리」 = 사이트에서 한 일 자동 기록. 「안 씀」은 뺀다(사용자 2026-12-08).
  for (const ev of wl.events ?? []) { const c = at(ev.at); if (c && !evDismissed(wl, ev.id)) items.push({ time: c, kind: "처리", text: ev.label, ev: ev.id }); }
  return items.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}
