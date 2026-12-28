// 「지난 일지」(사용자 카드 2026-12-28 「B 달력에서 날짜 고르기」): 왼쪽 찾기·달·달력, 오른쪽 고른 달(또는 고른 날)의 일지.
// 줄은 dayPart.ts logRow 하나로 그리고, 찾는 규칙은 find.ts, 찾는 글은 entryFacts.ts 에 있다.
import { cnt } from "../calc/money";
import { isoMonthEnd, weekdayOf } from "../calc/util";
import { esc } from "../report/format";
import { logList, type RowCtx } from "./dayPart";
import { entryHas } from "./entryFacts";
import { findWords } from "../find";
import type { Entry, Todo, Worklog } from "./model";
import { nextTodosOf } from "./thread";

/** q 찾는 말 · month 보는 달(YYYY-MM, ""=일지가 있는 가장 늦은 달) · day 고른 날(""=달 전체) · seeId 펼친 줄. */
export interface PastState { q: string; month: string; day: string; seeId: string | null }
export const PAST0: PastState = { q: "", month: "", day: "", seeId: null };
const WD = ["일", "월", "화", "수", "목", "금", "토"];
const monthNo = (m: string) => Number(m.slice(5, 7));

export interface PastFound { live: Entry[]; hits: Entry[]; month: string }
/** 지우지 않은 일지(늦은 것 먼저)와 그 가운데 찾는 말이 든 것. 한 번 찾아 달력과 목록이 함께 쓴다. */
export function pastFind(c: RowCtx, s: PastState): PastFound {
  const live = c.wl.entries.filter((e) => !e.deleted).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.createdAt < b.createdAt ? 1 : -1));
  const words = findWords(s.q);
  return { live, hits: words.length ? live.filter((e) => entryHas(e, c.wl, c.projects, words)) : live, month: s.month || (live[0]?.date ?? c.today).slice(0, 7) };
}

/** 누른 것에 따라 다음 상태. 달·해·찾는 말이 바뀌면 고른 날과 펼친 줄은 풀리고, 고른 날을 다시 누르면 풀린다. */
export function pastAt(c: RowCtx, s: PastState, to: { q: string } | { year: string } | { month: string } | { day: string } | { see: string | null }): PastState {
  const now = pastFind(c, s), shut = { day: "", seeId: null };
  if ("q" in to) return { ...s, q: to.q, month: now.month, ...shut };
  if ("see" in to) return { ...s, month: now.month, seeId: to.see };   // 보던 달을 굳힌다: 더 늦은 달 일지가 생겨도 옮겨 가지 않게
  if ("month" in to) return { ...s, month: to.month, ...shut };
  if ("year" in to) return { ...s, month: (now.hits.find((e) => e.date.startsWith(to.year)) ?? now.live.find((e) => e.date.startsWith(to.year)))?.date.slice(0, 7) ?? `${to.year}-01`, ...shut };
  return { ...s, month: to.day ? to.day.slice(0, 7) : now.month, day: to.day === s.day ? "" : to.day, seeId: null };
}

const countBy = (es: Entry[], key: (e: Entry) => string) => { const m = new Map<string, number>(); for (const e of es) m.set(key(e), (m.get(key(e)) ?? 0) + 1); return m; };

/** 해(둘 이상일 때만)·달 단추·그 달 달력. 건수는 찾는 말에 맞는 일지 수. */
export function calHtml(c: RowCtx, s: PastState, f: PastFound): string {
  const year = f.month.slice(0, 4), years = [...new Set([...f.live.map((e) => e.date.slice(0, 4)), year])].sort();
  const byYear = countBy(f.hits, (e) => e.date.slice(0, 4)), byMonth = countBy(f.hits, (e) => e.date.slice(0, 7)), byDay = countBy(f.hits, (e) => e.date);
  const small = (n: number | undefined) => (n ? ` <small>${cnt(n)}</small>` : "");
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);
  const len = Number(isoMonthEnd(f.month).slice(8, 10)), blank = "<i></i>".repeat(weekdayOf(`${f.month}-01`));
  const cell = (_: unknown, i: number) => {
    const day = `${f.month}-${String(i + 1).padStart(2, "0")}`, n = byDay.get(day) ?? 0;
    return `<button type="button" data-pday="${day}" aria-pressed="${day === s.day}" aria-label="${monthNo(day)}월 ${i + 1}일 ${cnt(n)}건"${n ? "" : " disabled"}>${i + 1}${n ? `<small>${cnt(n)}건</small>` : ""}</button>`;
  };
  return `${years.length > 1 ? `<div class="wl-pyears" role="group" aria-label="해">${years.map((y) => `<button type="button" data-pyear="${y}" aria-pressed="${y === year}">${y}년${small(byYear.get(y))}</button>`).join("")}</div>` : ""}
<div class="wl-pmons" role="group" aria-label="${year}년 달">${months.map((m) => `<button type="button" data-pmon="${m}" aria-pressed="${m === f.month}">${monthNo(m)}월${small(byMonth.get(m))}</button>`).join("")}</div>
<div class="wl-pcal" role="group" aria-label="${year}년 ${monthNo(f.month)}월 날짜">${WD.map((w) => `<b aria-hidden="true">${w}</b>`).join("")}${blank}${Array.from({ length: len }, cell).join("")}</div>`;
}

const NONE = "맞는 일지가 없습니다. 낱말을 줄이거나 다른 말로 찾아 보세요.";
/** 고른 달(또는 날)의 일지: 날짜마다 머리줄. */
export function listHtml(c: RowCtx, s: PastState, f: PastFound): string {
  const m = monthNo(f.month), es = f.hits.filter((e) => (s.day ? e.date === s.day : e.date.startsWith(f.month))), chk = f.live.filter((e) => e.areaCheck).length;
  const words = findWords(s.q), none = !f.live.length ? "아직 적은 일지가 없습니다." : s.day ? `${m}월 ${Number(s.day.slice(8, 10))}일에 ${words.length ? "맞는" : "적은"} 일지가 없습니다.` : !words.length ? `${m}월에 적은 일지가 없습니다.` : f.hits.length ? `${m}월에는 맞는 일지가 없습니다. 건수가 적힌 달을 눌러 보세요.` : NONE;
  return `<div class="block-head"><h2>${s.day ? "고른 날만 보는 중" : `${f.month.slice(0, 4)}년 ${m}월 전체`}</h2>${s.day ? `<button type="button" class="link-btn" data-pday="">${m}월 전체 보기</button>` : ""}<span class="count">${cnt(es.length)}건 · ${words.length ? "찾은 일지" : "전체"} ${cnt(f.hits.length)}건${chk ? ` · 분야 확인 필요 ${cnt(chk)}` : ""}</span></div>
${logList(es, { ...c, past: { words, seeId: s.seeId } }, "past") || `<p class="meta wl-pnone">${none}</p>`}`;
}

/** note = 저장 알림 줄(목록 위). */
export function pastHtml(c: RowCtx, s: PastState, note = ""): string {
  const f = pastFind(c, s);
  return `<section class="block wl-past"><div class="wl-pside"><form id="wl-past-find" data-keep="past-find" role="search"><input type="search" name="q" value="${esc(s.q)}" autocomplete="off" aria-label="지난 일지 찾기" placeholder="찾는 말 (맞는 날만 남습니다)"></form><div class="wl-pcalbox">${calHtml(c, s, f)}</div></div><div class="wl-plist">${note}${listHtml(c, s, f)}</div></section>`;
}

/** 「이어서 적기」: 안 끝난 다음 할 일이 있으면 그 할 일을 적고 끝내는 창(저장하면 한 줄기로 이어짐), 없으면 한 일·프로젝트를 채운 새 일지. */
export function continueOf(wl: Worklog, id: string): { todo: Todo } | { pre: Partial<Entry> } | null {
  const e = wl.entries.find((x) => x.id === id); if (!e) return null;
  const todo = nextTodosOf(wl, id).find((t) => !t.doneOn);
  return todo ? { todo } : { pre: { text: e.text, ...(e.project ? { project: e.project } : {}) } };
}
