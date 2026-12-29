// 업무 기록이 없는 평일과 그 사유(사용자 2026-12-28 「업무가 없는 날은 연차, 혹은 어떤 사유가 있는지 확인하게 해」).
// 받은 자료에는 연차 기록이 없어 시스템이 사유를 정하지 않는다. 기록이 없는 날을 찾아 묻고, 본인이 고른 것만 적는다.
import { isOffDay } from "../calc/bizday";
import { cnt } from "../calc/money";
import { seoulIso } from "../calc/util";
import { addDays, md, weekday } from "./aggregate";
import { firstDay, type InboxItem } from "./inbox";
import { gotFor, type Ledger } from "./ledger";
import type { Worklog } from "./model";

/** 이날부터 묻는다(사용자 승인 설계 2026-12-28). 그 앞은 「한 주」에서 직접 적을 수 있다. */
export const DAYOFF_FROM = "2026-12-01";
export const DAYOFF_WHY = ["연차", "반차", "병가", "재택", "외근·출장", "교육", "기타"] as const;
export const DAYOFF_ETC = "기타";

/** 그날 적은 사유(「기타」는 적은 글). 없으면 "". */
export const dayOffText = (wl: Worklog, day: string): string => { const x = wl.dayOff?.[day]; return x ? x.note || x.why : ""; };
/** 사유 적기·고치기. why 가 비면 지움(지운 것도 때를 남겨 다른 기기의 옛 값이 되살아나지 않는다). */
export function setDayOff(wl: Worklog, day: string, why: string, note: string, now: string): Worklog {
  const n = why === DAYOFF_ETC ? note.trim() : "";
  return { ...wl, dayOff: { ...(wl.dayOff ?? {}), [day]: { why, ...(n ? { note: n } : {}), at: now } } };
}

const workdays = (start: string, end: string): string[] => { const out: string[] = []; for (let d = start; d <= end; d = addDays(d, 1)) if (!isOffDay(d)) out.push(d); return out; };
/** 일지도 사유도 없는 평일. 「오늘」의 물음과 주간 업무 보고의 「기록 없는 날」이 함께 쓴다. */
export function blankDays(wl: Worklog, start: string, end: string): string[] {
  const has = new Set(wl.entries.filter((e) => !e.deleted).map((e) => e.date));
  return workdays(start, end).filter((d) => !has.has(d) && !dayOffText(wl, d));
}
/** 지급요청·프로젝트 목록을 해마다 받은 때(calc/yearLists.ts yearAt). 해마다 따로 받으므로 그날이 든 해의 것을 본다. */
export type ListTimes = Record<"project" | "payment", Record<string, string>>;
let current: ListTimes | null = null;
export const setListTimes = (x: ListTimes | null) => { current = x; };
export const getListTimes = () => current;
const dayOf = (at: string | undefined) => (at ? seoulIso(at) : "");
/** 사유를 물을 날, 최근 날부터: 지난 평일 가운데 일지·전표·승인·끝낸 할 일·사이트 기록·확인할 줄(뺀 줄도)이 모두 없는 날.
 *  확인할 줄은 최근 30일만 보이므로 그 앞은 묻지 않는다. 장부·지급요청·프로젝트 목록·메일과 드라이브 가운데 하나라도 그날 뒤에 받지 않았으면 기록이 없다고 할 수 없어 묻지 않는다. */
export function askDays(wl: Worklog, x: { today: string; lg: Ledger | null; lists: ListTimes | null; inbox: { items: readonly Pick<InboxItem, "date">[]; readAt?: string }; asks: readonly { date: string }[] }): string[] {
  const { lg } = x, first = firstDay(x.today), read = x.inbox.readAt;
  if (!lg || !x.lists || !read) return [];
  const got = (d: string) => [gotFor(lg, d), ...[x.lists!.payment, x.lists!.project].map((m) => dayOf(m[d.slice(0, 4)])), dayOf(read)].map((g) => g || "").sort()[0]!;
  const seen = new Set<string | undefined>([...lg.vouchers.map((v) => v.inserted), ...[wl.payApproved, wl.paidSeen, wl.projSeen].flatMap((m) => Object.values(m ?? {})),
    ...(wl.events ?? []).map((e) => e.date), ...wl.todos.filter((t) => !t.deleted).map((t) => t.doneOn), ...x.asks.map((r) => r.date), ...x.inbox.items.map((i) => i.date)]);
  return blankDays(wl, first > DAYOFF_FROM ? first : DAYOFF_FROM, addDays(x.today, -1)).filter((d) => !seen.has(d) && d < got(d)).reverse();
}

/** 주간·월간 업무 보고 머리의 「근무 사항」(사용자 카드 2026-12-28 「주간·월간에 한 줄 싣기」). 사이에 다른 근무일이 없는 같은 사유는 한 번에. 적은 날이 없으면 "".
 *  그날 처리한 업무가 있으면 그날만 떼어 건수를 붙인다(사용자 카드 2026-12-28 「자동으로 붙이기」). acts = 보고서의 날짜별 처리 건수(rolepage.ts actsByDay). 여기서 따로 세지 않는다. */
export function dayOffLine(wl: Worklog, start: string, end: string, acts: ReadonlyMap<string, number> = new Map()): string {
  const runs: { from: string; to: string; text: string; n: number }[] = [], name = (d: string) => `${md(d)}\u2060(${weekday(d)})`.replace(/ /g, "\u00a0");   // 날짜와 사유가 줄 끝에서 쪼개지지 않게
  for (const d of Object.keys(wl.dayOff ?? {}).filter((d) => d >= start && d <= end && dayOffText(wl, d)).sort()) {
    const text = dayOffText(wl, d), n = acts.get(d) ?? 0, last = runs.at(-1);
    if (!n && last && !last.n && last.text === text && !workdays(addDays(last.to, 1), addDays(d, -1)).length) last.to = d; else runs.push({ from: d, to: d, text, n });
  }
  return runs.map((r) => `${name(r.from)}${r.to === r.from ? "" : ` ~ ${name(r.to)}`}\u00a0${r.text}${r.n ? `(업무\u00a0${cnt(r.n)}건\u00a0처리)` : ""}`).join(", ");
}
