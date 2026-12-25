// 업무 보고(일일·주간·월간·연간)의 문서 머리와 첫 장: 업무 총괄 · 처리 내역 · 진행 중(사용자 승인 시안 2026-12-25 「1안」).
// 결재란·대표가 정할 것은 없다. 숫자는 rolepage.ts 에서만 센다. 시각과 걸린 시간은 일일에만.
import { cnt } from "../calc/money";
import { grid, item, weekLabel } from "../report/docs";
import { esc } from "../report/format";
import { dot, hoursText, md, periodLabel } from "./aggregate";
import { DUTY_SCOPE } from "./duty";
import type { PaperWho, ReportKind, Worklog } from "./model";
import type { DayRow, RolePage } from "./rolepage";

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

export function firstPage(p: RolePage, kind: ReportKind, start: string, days?: DayRow[]): string {
  const sum = (k: "all" | "done" | "ongoing" | "kept" | "keptAll") => p.duties.reduce((n, d) => n + d[k], 0);
  const kept = (a: number, b: number) => (b ? `${cnt(a)}/${cnt(b)}회` : "—"), n = (x: number) => `<td class="n">${cnt(x)}건</td>`;
  const total = grid(["업무 구분|q", "담당 업무", "처리|n", "완료|n", "진행 중|n", "정기 업무 기한 준수|c"],
    p.duties.map((d) => `<tr><td class="q">${esc(d.duty)}</td><td>${DUTY_SCOPE[d.duty]}</td>${n(d.all)}${n(d.done)}${n(d.ongoing)}<td class="c">${kept(d.kept, d.keptAll)}</td></tr>`),
    `<tr><td class="q">계</td><td></td>${n(sum("all"))}${n(sum("done"))}${n(sum("ongoing"))}<td class="c">${kept(sum("kept"), sum("keptAll"))}</td></tr>`);
  const done = days
    ? grid(["업무 구분|q", "업무", "처리 내용", "처리 시각|c", "걸린 시간|n"], days.map((x) => `<tr class="duty"><td class="q">${esc(x.duty)}</td><td>${esc(x.title)}</td><td>${esc(x.how)}</td><td class="c">${x.to ? (x.from ? `${x.from} ~ ${x.to}` : x.to) : "—"}</td><td class="n">${x.min === null ? "—" : hoursText(x.min)}</td></tr>`),
        days.some((x) => x.min !== null) ? `<tr><td class="q">계</td><td></td><td></td><td></td><td class="n">${hoursText(days.reduce((m, x) => m + (x.min ?? 0), 0))}</td></tr>` : "")
    : grid(["업무 구분|q", "업무", "처리 내용", "완료일|c"], byDuty(p.done, (x) => `<td>${esc(x.title)}</td><td>${esc(x.how)}</td><td class="c">${span(x.first, x.last)}</td>`));
  const due = (d: string | undefined) => (!d ? "—" : d.slice(0, 4) === start.slice(0, 4) ? md(d) : dot(d));
  const going = grid(["업무 구분|q", "업무", "진행 상황", "완료 예정일|c"], byDuty(p.ongoing, (x) => `<td>${esc(x.title)}</td><td>${esc(x.how) || "진행 중"}</td><td class="c">${due(x.due)}</td>`));
  return `<div class="wl-sheet${days ? " is-day" : ""}">${item(1, "업무 총괄", total)}${item(2, days ? "업무 처리 내역" : "주요 업무 처리 내역", (days ?? p.done).length ? done : none)}${item(3, "진행 중인 업무", p.ongoing.length ? going : none)}</div>`;
}
