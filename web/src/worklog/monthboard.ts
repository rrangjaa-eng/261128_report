// 이달 업무표(사용자 2026-12-25 승인): 매달·매주 돌아오는 일을 한 장에서 본다. 빠진 회차와 기한이 보이고,
// 아직 등록하지 않은 일은 지난 기록에서 찾아 제안한다(「등록」만 누름). 「주로 하던 날」은 지난 기록의 날이지 신고 기한이 아니다.
import { guessArea } from "./area";
import { addDays, periodOf } from "./aggregate";
import { keptRows, occurrence, routineIdOf, routineKey, routinePeriodEnd } from "./measures";
import type { Entry, Routine, Worklog } from "./model";
import { addMonths, seoulIso } from "../calc/util";

type Every = Routine["every"];
/** 되풀이하는 일의 이름과 표현(2026년 실제 일지에 대어 보고 고른 것). 앞 줄이 먼저다. */
const WORKS: [string, Every, RegExp][] = [
  ["주간 자금 보고", "week", /주간.{0,4}(?:자금|보고)|자금\s?보고서|자금\s?현황/],
  ["급여대장", "month", /급여\s?대장/],
  ["사업소득 확인증", "month", /(?:사업|기타)소득.{0,8}(?:확인증|신고|자료)/],
  ["카드 증빙 정리", "month", /카드.{0,10}(?:내역|명세|증빙|영수증)/],
  ["원천세 신고", "month", /원천세/],
  ["퇴직연금 납입", "month", /퇴직연금.{0,6}(?:납입|이체)/],
  ["월간 보고", "month", /월간\s?(?:보고|업무)/],
  ["부가세 신고", "quarter", /부가세.{0,6}(?:신고|납부|자료)/],
];
export interface Candidate { name: string; every: Every; from: number; to: number; day: number; month?: number; months: number; count: number }
const NEED: Record<Every, number> = { week: 4, month: 3, quarter: 2, year: 2 };   // 이만큼 되풀이했을 때만 제안
const LOOK: Record<Every, number> = { week: 2, month: 12, quarter: 12, year: 36 };   // 몇 달 전부터 보나
const weekday = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay() || 7;
const workOf = (title: string) => WORKS.find(([n, , re]) => n === title || re.test(title));

/** 주로 하던 날: 기록 열에 여섯이 드는 가장 좁은 날짜 묶음(드문 날 하나 때문에 한 달로 넓어지지 않게). 매주 하는 일은 요일(1=월). */
function usualDays(es: readonly Entry[], every: Every): [number, number] {
  const ds = es.map((e) => (every === "week" ? weekday(e.date) : +e.date.slice(8, 10))).sort((a, b) => a - b), n = Math.ceil(ds.length * 0.6);
  let best: [number, number] = [ds[0]!, ds.at(-1)!];
  for (let i = 0; i + n <= ds.length; i++) if (ds[i + n - 1]! - ds[i]! < best[1] - best[0]) best = [ds[i]!, ds[i + n - 1]!];
  return best;
}
const most = (xs: readonly number[]) => [...new Set(xs)].map((x) => [x, xs.filter((y) => y === x).length] as const).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0]![0];
/** 그 일의 지난 기록(보는 기간 안, 오늘까지). */
function past(wl: Worklog, [name, every]: (typeof WORKS)[number], today: string): Entry[] {
  const since = `${addMonths(today.slice(0, 7), -LOOK[every])}-01`;
  return wl.entries.filter((e) => !e.deleted && e.date >= since && e.date <= today && workOf(e.text)?.[0] === name);
}

export function routineCandidates(wl: Worklog, today: string): Candidate[] {
  const have = new Set((wl.routines ?? []).filter((r) => !r.deleted).map((r) => workOf(r.title)?.[0] ?? r.title));
  return WORKS.filter(([name]) => !have.has(name) && !wl.routineOff?.[name]).flatMap((w): Candidate[] => {
    const [name, every] = w, es = past(wl, w, today);
    const turns = new Set(es.map((e) => (every === "week" ? periodOf("week", e.date).start : every === "quarter" ? `${e.date.slice(0, 4)}-${Math.ceil(+e.date.slice(5, 7) / 3)}` : e.date.slice(0, 7))));
    if (turns.size < NEED[every]) return [];
    const [from, to] = usualDays(es, every);
    return [{ name, every, from, to, day: every === "week" ? most(es.map((e) => weekday(e.date))) : to,
      ...(every === "quarter" ? { month: most(es.map((e) => ((+e.date.slice(5, 7) - 1) % 3) + 1)) } : {}), months: turns.size, count: es.length }];
  });
}
/** 제안을 반복 업무로 등록한다(같은 일이 이미 있으면 그대로). */
export function addCandidate(wl: Worklog, c: Candidate, id: string, now: string): Worklog {
  if ((wl.routines ?? []).some((r) => !r.deleted && (workOf(r.title)?.[0] ?? r.title) === c.name)) return wl;
  const r: Routine = { id, title: c.name, area: guessArea({ text: c.name }, wl).area ?? "기타", every: c.every, day: c.day, ...(c.month ? { month: c.month } : {}), createdAt: now, updatedAt: now };
  return { ...wl, routines: [...(wl.routines ?? []), r] };
}
export const skipCandidate = (wl: Worklog, name: string, now: string): Worklog => ({ ...wl, routineOff: { ...(wl.routineOff ?? {}), [name]: { at: now } } });

export type TurnState = "끝남" | "늦음" | "자료 대기" | "이번 주" | "기한 전";
export interface Turn { due: string; done: string | null; state: TurnState; todoId?: string }
export interface BoardRow { id: string; title: string; every: Every; usual: [number, number] | null; turns: Turn[] }
/** 그 달의 회차들. 지난 회차의 판정은 정기 업무 기한 판정(keptRows)과 같은 값이고, 아직 할 일로 안 올라온 회차는 기한만 보인다. */
export function monthBoard(wl: Worklog, month: string, today: string): BoardRow[] {
  const { start, end } = periodOf("month", `${month}-01`), weekEnd = periodOf("week", today).end;
  const kept = new Map(keptRows(wl, start, end, today).map((k) => [`${k.group}|${k.due}`, k]));
  return (wl.routines ?? []).filter((r) => !r.deleted).flatMap((r): BoardRow[] => {
    const mine = wl.todos.filter((t) => routineIdOf(t) === r.id), turns: Turn[] = [], made = seoulIso(r.createdAt);
    const ahead = (d: string): TurnState => (d >= today && d <= weekEnd ? "이번 주" : "기한 전");
    for (const t of mine) {
      const k = !t.deleted && t.due ? kept.get(`rt:${r.id}|${t.due}`) : undefined;
      if (k) turns.push({ due: k.due, done: k.done, todoId: t.id, state: k.done ? "끝남" : k.waiting ? "자료 대기" : k.kept === false ? "늦음" : ahead(k.due) });
    }
    const upPeriods = new Set(mine.filter((t) => t.fromRoutine).map((t) => routinePeriodEnd(r, t.fromRoutine!.slice(routineKey(r.id, "").length))));
    for (let cur = start; cur <= end; cur = addDays(routinePeriodEnd(r, cur), 1)) {
      const d = occurrence(r, cur);
      if (d >= start && d <= end && d >= made && !upPeriods.has(routinePeriodEnd(r, d))) turns.push({ due: d, done: null, state: ahead(d) });
    }
    if (!turns.length) return [];
    const w = workOf(r.title), es = w ? past(wl, w, today) : [];
    return [{ id: r.id, title: r.title, every: r.every, usual: es.length ? usualDays(es, r.every) : null, turns: turns.sort((a, b) => (a.due < b.due ? -1 : 1)) }];
  }).sort((a, b) => (a.turns[0]!.due < b.turns[0]!.due ? -1 : 1));
}
