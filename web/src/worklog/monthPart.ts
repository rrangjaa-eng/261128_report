// 이달 업무표 그리기(계산은 monthboard.ts). 업무 줄 × 날짜 칸, 휴대폰은 날짜 칸 없이 업무·기한·상태만.
import { sayHtml } from "../calc/how";
import { cnt } from "../calc/money";
import { esc } from "../report/format";
import { md, periodOf } from "./aggregate";
import { monthBoard, routineCandidates, type BoardRow, type Candidate, type Turn } from "./monthboard";
import type { Worklog } from "./model";

const WD = "월화수목금토일", EVERY = { week: "매주", month: "매월", quarter: "분기마다", year: "매년" } as const;
const span = ([a, b]: [number, number], week: boolean) => (week ? (a === b ? `${WD[a - 1]}요일` : `${WD[a - 1]}~${WD[b - 1]}요일`) : a === b ? `${a}일` : `${a}~${b}일`);

export function monthHtml(wl: Worklog, month: string, today: string): string {
  const { end } = periodOf("month", `${month}-01`), n = +end.slice(8, 10), days = Array.from({ length: n }, (_, i) => i + 1);
  const iso = (d: number) => `${month}-${String(d).padStart(2, "0")}`, dow = (d: number) => new Date(`${iso(d)}T00:00:00Z`).getUTCDay() || 7;
  const dayCls = (d: number) => `${dow(d) > 5 ? " is-off" : ""}${iso(d) === today ? " is-today" : ""}`;
  const usualOn = (u: [number, number] | null, week: boolean, d: number) => !!u && (week ? dow(d) >= u[0] && dow(d) <= u[1] : d >= u[0] && d <= u[1]);
  const mark = (ts: readonly Turn[], d: number) => (ts.some((t) => t.done === iso(d)) ? "✓" : ts.some((t) => !t.done && t.due === iso(d)) ? "○" : "");
  const cells = (ts: readonly Turn[], u: [number, number] | null, week: boolean) => days.map((d) => `<td class="wl-md${dayCls(d)}${usualOn(u, week, d) ? " is-usual" : ""}" data-day="${d}">${mark(ts, d)}</td>`).join("");
  /** 지금 볼 회차: 안 끝난 것 가운데 가장 이른 것, 다 끝났으면 마지막. */
  const now = (r: BoardRow) => r.turns.find((t) => !t.done) ?? r.turns.at(-1)!;
  const state = (r: BoardRow) => { const t = now(r), done = r.turns.filter((x) => x.done).length;
    return `<span class="${t.state === "늦음" ? "bad" : ""}">${t.state}</span>${r.turns.length > 1 ? ` <span class="meta">${done}/${r.turns.length}</span>` : ""}${!t.done && t.todoId && t.due <= periodOf("week", today).end ? ` <button type="button" class="link-btn" data-done="${esc(t.todoId)}" aria-label="끝남: ${esc(r.title)}">끝남</button>` : ""}`; };
  const row = (r: BoardRow) => `<tr${now(r).state === "늦음" ? ' class="is-look"' : ""}><td title="${esc(r.title)}">${esc(r.title)}</td><td class="d">${md(now(r).due)}</td><td class="wl-mst">${state(r)}</td>${cells(r.turns, r.usual, r.every === "week")}</tr>`;
  const cand = (c: Candidate) => `<tr class="wl-cand"><td title="${esc(c.name)}">${esc(c.name)}</td><td class="d">${EVERY[c.every]} ${span([c.from, c.to], c.every === "week")}</td><td class="wl-mst"><button type="button" class="tool-btn" data-cadd="${esc(c.name)}">등록</button><button type="button" class="link-btn" data-cskip="${esc(c.name)}">안 함</button></td>${cells([], c.every === "quarter" && c.month !== ((+month.slice(5, 7) - 1) % 3) + 1 ? null : [c.from, c.to], c.every === "week")}</tr>`;
  const rows = monthBoard(wl, month, today), cs = routineCandidates(wl, today);
  if (!rows.length && !cs.length) return `<p class="meta">${sayHtml(`이달에 돌아오는 업무가 없습니다. 「반복 업무 관리」에서 더하면 여기에 나옵니다.`)}</p>`;
  return `<table class="wl-month"><thead><tr><th>업무</th><th>기한</th><th>상태</th>${days.map((d) => `<th class="wl-md${dayCls(d)}">${d}</th>`).join("")}</tr></thead><tbody>${rows.map(row).join("")}${cs.length ? `<tr class="wl-mh"><td colspan="3">지난 기록에서 찾은 되풀이 업무 ${cnt(cs.length)}가지. 등록하면 할 일로 저절로 올라옵니다.</td><td class="wl-md" colspan="${n}"></td></tr>${cs.map(cand).join("")}` : ""}</tbody></table>
<p class="meta">✓ 끝낸 날 · ○ 기한 · <span class="wl-key"></span> 지난 기록에서 주로 하던 날(신고 기한이 아닙니다)</p>`;
}
