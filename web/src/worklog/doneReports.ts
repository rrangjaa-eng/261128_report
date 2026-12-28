// 확정한 업무 보고만 모아 보는 목록(사용자 2026-12-28 「넣어」): 일일·주간·월간·연간 넷으로 나눠 늦은 기간 먼저. 줄 모양은 대표 보고 「낸 것」과 같은 report/doneList.ts.
// 확정본은 그때 문서 그대로 열린다. 초안은 기간 칸에서 연다.
import { sayHtml } from "../calc/how";
import { cnt } from "../calc/money";
import { seoulDayOf } from "../calc/util";
import { donePart, type PrintedRow } from "../report/doneList";
import { md, periodLabel } from "./aggregate";
import { KIND_LABEL, type Report, type ReportKind } from "./model";

const KINDS = Object.keys(KIND_LABEL) as ReportKind[];
/** cur = 지금 보는 보고서 번호. open = 펼쳐 두었나. */
export function doneReportsHtml(reports: Report[], cur: string | null, open = false): string {
  const done = reports.filter((r) => !r.deleted && r.confirmed).sort((a, b) => b.start.localeCompare(a.start) || b.version - a.version);
  const row = (r: Report): PrintedRow => ({ label: `${r.version > 1 ? `${r.version}판 · ` : ""}${periodLabel(r.kind, r.start, r.end)}`, date: `${md(seoulDayOf(r.confirmed!.at))} 확정`, href: "#log/report", at: r.confirmed!.at, rid: r.id });
  const part = (k: ReportKind) => { const rows = done.filter((r) => r.kind === k).map(row); return `<div>${donePart(`${KIND_LABEL[k]} ${cnt(rows.length)}건`, rows, cur, "확정한 보고가 없습니다.")}</div>`; };
  return `<details class="wl-done no-print" data-fold="확정"${open ? " open" : ""}><summary>확정한 보고 ${cnt(done.length)}건</summary>${done.length ? `<nav class="rep-nav" aria-label="확정한 업무 보고">${KINDS.map(part).join("")}</nav>` : `<p class="meta">${sayHtml(`아직 없습니다. 보고서에서 「확정」을 누르면 여기에 모입니다.`)}</p>`}</details>`;
}
