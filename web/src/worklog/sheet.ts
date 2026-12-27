// 업무 보고의 문서 머리와 첫 장. 일일·주간: 업무 총괄 · 처리 내역 · 진행 중(사용자 승인 시안 2026-12-25 「1안」), 월간·연간: 1쪽 주요 업무, 2쪽 업무 처리 현황 · 진행 중(briefPage).
// 결재란·대표가 정할 것은 없다. 숫자는 rolepage.ts 에서만 센다. 처리 시각은 일일에만, 걸린 시간은 본인 화면에만.
import { cnt } from "../calc/money";
import { grid, item, weekLabel, weekName } from "../report/docs";
import { esc } from "../report/format";
import { addDays, dot, md, periodLabel, periodOf } from "./aggregate";
import { DUTY_SCOPE, type Duty } from "./duty";
import type { PaperWho, ReportKind, Worklog } from "./model";
import { clip } from "./draft";
import type { DayRow, OngoingRow, RolePage } from "./rolepage";

export const WHO_DEFAULT = { from: "재무 담당", to: "대표이사" } as const;
export const whoText = (w: PaperWho | undefined, k: "from" | "to") => [w?.dept, w?.name, w?.title].map((x) => x?.trim()).filter(Boolean).join(" ") || WHO_DEFAULT[k];
/** 보고 기간: 「2026년 12월 4주차(12. 21. ~ 12. 27.)」 꼴. */
export function paperPeriod(kind: ReportKind, start: string, end: string): string {
  if (kind === "day") return periodLabel(kind, start, end);
  return `${kind === "week" ? weekLabel(start) : periodLabel(kind, start, end)}(${md(start)} ~ ${md(end)})`;
}
/** 문서 머리(제목·문서 정보). 하루 흐름 인쇄본도 이것을 쓴다. */
export function docHead(wl: Worklog, x: { title: string; no: string; written: string; period: string; periodName?: string; draft?: boolean }): string {
  return `<header class="kdoc-head wl-head">${x.draft ? `<p class="wl-draft">초안</p>` : ""}<h1 class="kdoc-title">${x.title}</h1></header>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${x.no}</td><th>작성일</th><td>${dot(x.written)}</td></tr>
<tr><th>${x.periodName ?? "보고 기간"}</th><td>${x.period}</td><th>작성 / 수신</th><td>${esc(whoText(wl.paper?.from, "from"))} / ${esc(whoText(wl.paper?.to, "to"))}</td></tr>
</table>`;
}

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
/** 진행 중인 업무의 줄 수와 칸 글자 수. 연간은 처리 현황 줄이 많아 한 줄씩 다섯까지(2쪽을 넘지 않게). */
const GOING = { month: { max: 6, title: 36, how: 54 }, year: { max: 5, title: 22, how: 32 } };
/** 주요 내용: 칸에 들어가는 만큼 둘까지, 남으면 「등」. */
function whatText(xs: string[], max: number): string {
  const on = [clip(xs[0] ?? "", xs.length > 1 ? max - 1 : max).replace(/[\d,.]+…$/, "…")];   // 숫자가 잘려 다른 금액으로 읽히지 않게
  if (xs[1] && on[0]!.length + xs[1].length + 2 <= max) on.push(xs[1]);
  return `${on.join(", ")}${xs.length > on.length ? " 등" : ""}`;
}
/** 처리 현황의 칸: 월간은 주차(주간 보고 이름과 같은 규칙), 연간은 열두 달. 앞뒤 달의 주차에 걸친 날은 첫 주·마지막 주에 넣는다. */
function spans(kind: "month" | "year", start: string): { names: string[]; at: (day: string) => number } {
  if (kind === "year") return { names: Array.from({ length: 12 }, (_, i) => `${i + 1}월`), at: (d) => +d.slice(5, 7) - 1 };
  const month = `${+start.slice(5, 7)}월 `, nth = (d: string) => (weekName(d).startsWith(month) ? parseInt(weekName(d).slice(month.length)) : 0);
  const last = Math.max(...Array.from({ length: 7 }, (_, i) => nth(addDays(periodOf("month", start).end, -i))));
  return { names: Array.from({ length: last }, (_, i) => `${i + 1}주차`), at: (d) => (nth(d) || (+d.slice(8) < 15 ? 1 : last)) - 1 };
}
/** 업무 처리 현황: 업무 종류마다 처리한 것과 기간별 건수(rolepage.ts 의 날짜별 건수를 칸에 모으기만 한다). */
function statusTable(p: RolePage, kind: "month" | "year", start: string): string {
  const { names, at } = spans(kind, start), all = names.map(() => 0), year = kind === "year", num = (x: number) => (x ? `<td class="n">${cnt(x)}</td>` : `<td class="n z">—</td>`);
  const sum = (k: "acts" | "done" | "ongoing") => p.duties.reduce((n, d) => n + d[k], 0);
  const rows = p.duties.flatMap((d) => (d.types.length ? d.types : [null]).map((x, i, xs) => {
    const cells = names.map(() => 0);
    for (const [day, n] of x?.days ?? []) { cells[at(day)]! += n; all[at(day)]! += n; }
    const what = x ? whatText(x.what, year ? 15 : 32) : "", type = x ? esc(x.type) : "—";
    const duty = i ? "" : `<td class="q"${xs.length > 1 ? ` rowspan="${xs.length}"` : ""}>${esc(d.duty)}<br><span class="s">${cnt(d.acts)}건</span></td>`;
    return `<tr${i ? "" : ` class="duty"`}>${duty}${year ? `<td>${type}${what ? `<div class="s">${esc(what)}</div>` : ""}</td>` : `<td>${type}</td><td>${esc(what) || "—"}</td>`}${cells.map(num).join("")}<td class="n key">${cnt(x?.n ?? 0)}</td></tr>`;
  }));
  return grid(["업무 구분|q", ...(year ? ["업무 종류와 주요 내용|w"] : ["업무 종류|k", "주요 내용|w"]), ...names.map((x) => `${x}|n`), "계|n t"], rows,
    `<tr><td class="q" colspan="${year ? 2 : 3}">계 <span class="s">(완료 업무 ${cnt(sum("done"))}건, 진행 업무 ${cnt(sum("ongoing"))}건)</span></td>${all.map(num).join("")}<td class="n key">${cnt(sum("acts"))}</td></tr>`, year ? "wl-year" : "wl-weeks");
}
/** 월간·연간은 두 쪽(사용자 2026-12-27 「주요 업무를 1페이지로 하고 다른 걸 2페이지로」): 1쪽 주요 업무, 2쪽 처리 현황과 진행 중. 날짜별 내역은 본인 화면에서만 본다. */
export function briefPage(p: RolePage, main: MainRow[], kind: "month" | "year", start: string): string {
  const c = (x: string) => `<td>${esc(x) || "—"}</td>`;
  const works = grid(["업무 구분|q", "무엇을", "왜", "어떻게", "결과"], byDuty(main, (x) => c(x.what) + c(x.why) + c(x.how) + c(x.result)), "", "wl-main");
  // 많으면 기한이 가까운 것부터 싣고 나머지는 건수로.
  const g = GOING[kind], near = new Set([...p.ongoing].sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999")).slice(0, g.max)), shown = p.ongoing.filter((x) => near.has(x)), more = p.ongoing.length - shown.length;
  const going = grid(["업무 구분|q", "업무", "진행 상태"], [...byDuty(shown, (x: OngoingRow) => c(x.own.title ? x.title : clip(x.title, g.title)) + `<td>${esc(x.own.how ? x.how : clip(x.how, g.how)) || "진행 중"}</td>`), ...(more ? [`<tr class="duty"><td class="q" colspan="3">외 ${cnt(more)}건</td></tr>`] : [])], "", "wl-going");
  return `<div class="wl-sheet wl-brief"><div class="wl-pg">${item(1, "주요 업무", main.length ? works : none)}</div><div class="wl-pg">${item(2, `업무 처리 현황 <span class="u">(단위: 건)</span>`, statusTable(p, kind, start))}${item(3, "진행 중인 업무", shown.length ? going : none)}</div></div>`;
}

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
