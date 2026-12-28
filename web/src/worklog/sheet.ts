// 업무 보고의 문서 머리와 첫 장. 일일·주간: 업무 총괄 · 처리 내역 · 진행 중(사용자 승인 시안 2026-12-25 「1안」), 월간·연간: 1쪽 주요 업무, 2쪽 업무 처리 현황 · 진행 중(briefPage).
// 결재란·대표가 정할 것은 없다. 숫자는 rolepage.ts 에서만 센다. 처리 시각은 일일에만, 걸린 시간은 본인 화면에만.
import { cnt } from "../calc/money";
import { grid, item, weekLabel, weekName } from "../report/docs";
import { esc } from "../report/format";
import { addDays, dot, md, periodLabel, periodOf } from "./aggregate";
import { DUTY_SCOPE, type Duty } from "./duty";
import type { PaperWho, ReportKind, Worklog } from "./model";
import { clip } from "./draft";
import { fitPick, fitLevel, HEAD, linesOf, MAIN, ROOM, rowHeight, STATUS, YEAR, type Level } from "./pagefit";
import type { DayRow, OngoingRow, RolePage } from "./rolepage";

export const WHO_DEFAULT = { from: "재무 담당", to: "대표이사" } as const;
export const whoText = (w: PaperWho | undefined, k: "from" | "to") => [w?.dept, w?.name, w?.title].map((x) => x?.trim()).filter(Boolean).join(" ") || WHO_DEFAULT[k];
/** 보고 기간: 「2026년 12월 4주차(12. 21. ~ 12. 27.)」 꼴. */
export function paperPeriod(kind: ReportKind, start: string, end: string): string {
  if (kind === "day") return periodLabel(kind, start, end);
  return `${kind === "week" ? weekLabel(start) : periodLabel(kind, start, end)}(${md(start)} ~ ${md(end)})`;
}
/** 문서 머리(제목·문서 정보). */
export function docHead(wl: Worklog, x: { title: string; no: string; written: string; period: string; dayOff?: string; draft?: boolean }): string {
  return `<header class="kdoc-head wl-head">${x.draft ? `<p class="wl-draft">초안</p>` : ""}<h1 class="kdoc-title">${x.title}</h1></header>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${x.no}</td><th>작성일</th><td>${dot(x.written)}</td></tr>
<tr><th>보고 기간</th><td>${x.period}</td><th>작성 / 수신</th><td>${esc(whoText(wl.paper?.from, "from"))} / ${esc(whoText(wl.paper?.to, "to"))}</td></tr>${x.dayOff ? `
<tr><th>근무 사항</th><td colspan="3">${esc(x.dayOff)}</td></tr>` : ""}
</table>`;
}

/** 문서 머리 「근무 사항」 줄의 인쇄 높이. 월간은 1쪽 주요 업무의 자리에서 이만큼 뺀다. */
export const dayOffHeight = (text: string) => rowHeight([[text, 86]], HEAD);

/** 업무 구분이 같은 줄은 구분 칸을 합친다. */
function byDuty<T extends { duty: string }>(xs: T[], cells: (x: T) => string): string[] {
  return xs.map((x, i) => {
    if (xs[i - 1]?.duty === x.duty) return `<tr>${cells(x)}</tr>`;
    let n = 1; while (xs[i + n]?.duty === x.duty) n++;
    return `<tr class="duty"><td class="q"${n > 1 ? ` rowspan="${n}"` : ""}>${esc(x.duty)}</td>${cells(x)}</tr>`;
  });
}
const span = (a: string, b: string) => (a === b ? md(a) : a.slice(0, 7) === b.slice(0, 7) ? `${md(a)} ~ ${+b.slice(8)}.` : `${md(a)} ~ ${md(b)}`);
const none = `<p class="plain">해당 없음</p>`;

/** 월간·연간의 주요 업무 한 줄(paper.ts 가 업무 줄에서 만든다). */
export interface MainRow { duty: Duty; what: string; why: string; how: string; result: string }
/** 주요 업무 한 줄의 인쇄 높이(칸 너비는 07-worklog.css .wl-main). */
export const mainHeight = (x: MainRow) => rowHeight([[x.duty, 12], [x.what, 19], [x.why, 26], [x.how, 26], [x.result, 17]], MAIN);
/** 주요 내용: 칸에 들어가는 만큼, 남으면 「등」. 단계가 길수록 여러 줄(연간은 칸이 좁아 한 줄에 하나씩). */
function whatLines(xs: string[], year: boolean, level: Level): string[] {
  const one = (s: string, max: number, more: boolean) => `${clip(s, more ? max - 1 : max).replace(/[\d,.]+…$/, "…")}`;   // 숫자가 잘려 다른 금액으로 읽히지 않게
  if (year) { const on = xs.slice(0, level).map((x, i) => one(x, 15, i === level - 1 && xs.length > level)); return on.map((x, i) => x + (i === on.length - 1 && xs.length > on.length ? " 등" : "")); }
  const max = 32 * level, on = [one(xs[0] ?? "", max, xs.length > 1)];
  for (const x of xs.slice(1)) { if (on.length >= 2 * level || on.join(", ").length + x.length + 2 > max) break; on.push(x); }
  return [`${on.join(", ")}${xs.length > on.length ? " 등" : ""}`];
}
/** 처리 현황의 칸: 월간은 주차(주간 보고 이름과 같은 규칙), 연간은 열두 달. 앞뒤 달의 주차에 걸친 날은 첫 주·마지막 주에 넣는다. */
function spans(kind: "month" | "year", start: string): { names: string[]; at: (day: string) => number } {
  if (kind === "year") return { names: Array.from({ length: 12 }, (_, i) => `${i + 1}월`), at: (d) => +d.slice(5, 7) - 1 };
  const month = `${+start.slice(5, 7)}월 `, nth = (d: string) => (weekName(d).startsWith(month) ? parseInt(weekName(d).slice(month.length)) : 0);
  const last = Math.max(...Array.from({ length: 7 }, (_, i) => nth(addDays(periodOf("month", start).end, -i))));
  return { names: Array.from({ length: last }, (_, i) => `${i + 1}주차`), at: (d) => (nth(d) || (+d.slice(8) < 15 ? 1 : last)) - 1 };
}
/** 업무 처리 현황: 업무 종류마다 처리한 것과 기간별 건수(rolepage.ts 의 날짜별 건수를 칸에 모으기만 한다). */
function statusTable(p: RolePage, kind: "month" | "year", start: string, level: Level): string {
  const { names, at } = spans(kind, start), all = names.map(() => 0), year = kind === "year", num = (x: number) => (x ? `<td class="n">${cnt(x)}</td>` : `<td class="n z">—</td>`);
  const sum = (k: "acts" | "done" | "ongoing") => p.duties.reduce((n, d) => n + d[k], 0);
  const rows = p.duties.flatMap((d) => (d.types.length ? d.types : [null]).map((x, i, xs) => {
    const cells = names.map(() => 0);
    for (const [day, n] of x?.days ?? []) { cells[at(day)]! += n; all[at(day)]! += n; }
    const what = whatLines(x?.what ?? [], year, level), type = x ? esc(x.type) : "—";
    const duty = i ? "" : `<td class="q"${xs.length > 1 ? ` rowspan="${xs.length}"` : ""}>${esc(d.duty)}<br><span class="s">${cnt(d.acts)}건</span></td>`;
    return `<tr${i ? "" : ` class="duty"`}>${duty}${year ? `<td>${type}${what.map((v) => `<div class="s">${esc(v)}</div>`).join("")}</td>` : `<td>${type}</td><td>${esc(what[0] ?? "") || "—"}</td>`}${cells.map(num).join("")}<td class="n key">${cnt(x?.n ?? 0)}</td></tr>`;
  }));
  return grid(["업무 구분|q", ...(year ? ["업무 종류와 주요 내용|w"] : ["업무 종류|k", "주요 내용|w"]), ...names.map((x) => `${x}|n`), "계|n t"], rows,
    `<tr><td class="q" colspan="${year ? 2 : 3}">계 <span class="s">(완료 업무 ${cnt(sum("done"))}건, 진행 업무 ${cnt(sum("ongoing"))}건)</span></td>${all.map(num).join("")}<td class="n key">${cnt(sum("acts"))}</td></tr>`, year ? "wl-year" : "wl-weeks");
}
/** 처리 현황 표의 줄 높이 합(인쇄). 종류가 하나뿐인 구분은 구분 칸의 건수까지 두 줄. */
const statusHeight = (p: RolePage, year: boolean, level: Level) => p.duties.flatMap((d) => (d.types.length ? d.types : [null]).map((x, _i, xs) => {
  const what = whatLines(x?.what ?? [], year, level), least = xs.length > 1 ? 1 : 2;
  return year ? (Math.max(least, linesOf(x?.type ?? "", 25.5, YEAR) + what.length)) * YEAR.line + YEAR.pad : rowHeight([[x?.type ?? "", 21], [what[0] ?? "", 31]], STATUS, least);
})).reduce((a, b) => a + b, 0);
/** 진행 중인 업무 한 줄. 직접 고친 글은 그대로. */
const goingRow = (x: OngoingRow, year: boolean, level: Level) => ({ duty: x.duty, title: x.own.title ? x.title : clip(x.title, (year ? 22 : 36) * level), how: (x.own.how ? x.how : clip(x.how, (year ? 32 : 54) * level)) || "진행 중" });
const goingHeight = (x: ReturnType<typeof goingRow>) => rowHeight([[x.duty, 14], [x.title, 36], [x.how, 50]], STATUS);
const sumOf = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
/** 2쪽에 싣는 진행 중 업무와 글 길이: 한 줄씩 넣어 들어가는 만큼(기한이 가까운 것부터), 다 싣고도 남으면 글을 길게. */
function secondPage(p: RolePage, year: boolean) {
  const room = year ? ROOM.year : ROOM.month, more1 = STATUS.line + STATUS.pad;
  const near = [...p.ongoing].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999")), hs = near.map((x) => goingHeight(goingRow(x, year, 1))), left = room - statusHeight(p, year, 1);
  const ids = fitPick(hs, sumOf(hs) <= left ? left : left - more1, near.map((x) => !!(x.own.title || x.own.how))), on = new Set(ids.map((i) => near[i]!)), rows = p.ongoing.filter((x) => on.has(x)), more = hs.length - ids.length;
  const level = fitLevel((l) => statusHeight(p, year, l) + sumOf(rows.map((x) => goingHeight(goingRow(x, year, l)))) + (more ? more1 : 0), room);
  return { level, rows: rows.map((x) => goingRow(x, year, level)), more };
}
/** 월간·연간은 두 쪽(사용자 2026-12-27 「주요 업무를 1페이지로 하고 다른 걸 2페이지로」 「페이지를 다 채워야 될거 아냐」): 1쪽 문서 머리와 주요 업무, 2쪽 처리 현황과 진행 중. 쪽마다 아래까지 찬다(남는 높이는 줄 수(data-rows)만큼 항목에 나눔: growParts·07-worklog.css). 날짜별 내역은 본인 화면에서만 본다. */
export function briefPage(head: string, p: RolePage, main: MainRow[], kind: "month" | "year", start: string): string {
  const c = (x: string) => `<td>${esc(x) || "—"}</td>`, year = kind === "year", two = secondPage(p, year), types = sumOf(p.duties.map((d) => d.types.length || 1));
  const works = grid(["업무 구분|q", "무엇을", "왜", "어떻게", "결과"], byDuty(main, (x) => c(x.what) + c(x.why) + c(x.how) + c(x.result)), "", "wl-main");
  const going = grid(["업무 구분|q", "업무", "진행 상태"], [...byDuty(two.rows, (x) => c(x.title) + c(x.how)), ...(two.more ? [`<tr class="duty"><td class="q" colspan="3">외 ${cnt(two.more)}건</td></tr>`] : [])], "", "wl-going");
  const part = (n: number, html: string) => `<div class="wl-part" data-rows="${n}">${html}</div>`;
  return `<div class="wl-sheet wl-brief"><div class="wl-pg">${head}${part(main.length, item(1, "주요 업무", main.length ? works : p.done.length || p.ongoing.length || p.duties.some((d) => d.acts) ? none : `<p class="plain">이 기간 기록 없음</p>`))}</div><div class="wl-pg">${part(types, item(2, `업무 처리 현황 <span class="u">(단위: 건)</span>`, statusTable(p, kind, start, two.level)))}${part(two.rows.length + Number(two.more > 0), item(3, "진행 중인 업무", two.rows.length ? going : none))}</div></div>`;
}

/** 항목마다 줄 수만큼 자란다(줄이 없는 「없음」 항목은 안 자람). 사이트 보안 설정이 HTML 안의 style 을 막으므로(style-src 'self') 그린 뒤 여기서 넣는다. */
export const growParts = (root: ParentNode): void => root.querySelectorAll<HTMLElement>(".wl-part[data-rows]").forEach((x) => { x.style.flexGrow = x.dataset.rows!; });

export function firstPage(p: RolePage, kind: ReportKind, start: string, days?: DayRow[]): string {
  const sum = (k: "acts" | "done" | "ongoing" | "kept" | "keptAll") => p.duties.reduce((n, d) => n + d[k], 0);
  const kept = (a: number, b: number) => (b ? `${cnt(a)}/${cnt(b)}회` : "—"), n = (x: number) => `<td class="n">${cnt(x)}건</td>`;
  const total = grid(["업무 구분|q", "담당 업무", "처리 건수|n", "완료 업무|n", "진행 업무|n", "정기 업무 기한 준수|c"],
    p.duties.map((d) => `<tr><td class="q">${esc(d.duty)}</td><td>${DUTY_SCOPE[d.duty]}</td>${n(d.acts)}${n(d.done)}${n(d.ongoing)}<td class="c">${kept(d.kept, d.keptAll)}</td></tr>`),
    `<tr><td class="q">계</td><td></td>${n(sum("acts"))}${n(sum("done"))}${n(sum("ongoing"))}<td class="c">${kept(sum("kept"), sum("keptAll"))}</td></tr>`);
  const done = days
    ? grid(["업무 구분|q", "업무", "처리 내용", "처리 시각|c"], days.map((x) => `<tr class="duty"><td class="q">${esc(x.duty)}</td><td>${esc(x.title)}</td><td>${esc(x.how)}</td><td class="c">${x.to ? (x.from ? `${x.from} ~ ${x.to}` : x.to) : "—"}</td></tr>`))
    : grid(["업무 구분|q", "업무", "처리 내용", "완료일|c"], byDuty(p.done, (x) => `<td>${esc(x.title)}</td><td>${esc(x.how)}</td><td class="c">${span(x.first, x.last)}</td>`));
  const due = (d: string | undefined) => (!d ? "—" : d.slice(0, 4) === start.slice(0, 4) ? md(d) : dot(d));
  const going = grid(["업무 구분|q", "업무", "진행 상황", "완료 예정일|c"], byDuty(p.ongoing, (x) => `<td>${esc(x.title)}</td><td>${esc(x.how) || "진행 중"}</td><td class="c">${due(x.due)}</td>`));
  return `<div class="wl-sheet">${item(1, "업무 총괄", total)}${item(2, days ? "업무 처리 내역" : "주요 업무 처리 내역", (days ?? p.done).length ? done : none)}${item(3, "진행 중인 업무", p.ongoing.length ? going : none)}</div>`;
}
