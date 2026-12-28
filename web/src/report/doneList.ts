// 낸(확정한) 보고 목록의 줄 모양 한 곳: 대표 보고 옆 「낸 것」·휴대폰 보고서 목록(reportPage.ts)과 업무 보고의 「확정한 보고」(worklog/doneReports.ts)가 함께 쓴다.
import { esc } from "./format";

/** 낸 것 한 줄. rid = 업무 보고 번호(주소가 모두 같아 번호로 연다). */
export interface PrintedRow { label: string; date: string; href: string; at: string; rid?: string }
export const sec = (h: string, body: string) => `<h2 class="rn-h">${h}</h2>${body}`;
// is-sel: 지금 보는 줄이 뒤에 있어도 휴대폰 「더 보기」 목록이 그 줄까지 편다(pager.ts isSelectedRow).
const item = (p: PrintedRow, on: boolean) =>
  `<li${on ? ' class="is-sel"' : ""}><a class="rn-i" href="${esc(p.href)}"${p.rid ? ` data-rid="${esc(p.rid)}"` : ""}${on ? ' aria-current="page"' : ""}><span class="rn-t">${esc(p.label)}</span><span class="rn-d">${esc(p.date)}</span></a></li>`;
/** cur = 지금 보는 것의 주소(업무 보고는 번호). */
export const donePart = (title: string, rows: PrintedRow[], cur: string | null | undefined, none = "아직 제출을 확정한 보고가 없습니다.") =>
  sec(title, rows.length ? `<ul>${rows.map((p) => item(p, (p.rid ?? p.href) === cur)).join("")}</ul>` : `<p class="meta">${none}</p>`);
