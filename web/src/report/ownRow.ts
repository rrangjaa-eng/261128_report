// 본인 화면 표의 한 줄과 근거 전표 줄(자금·입금 예정·매출·이익 표가 함께 씀).
import type { ReportModel } from "./model";
import { esc, md } from "./format";
import { amt, cnt } from "../calc/money";

export function evBtn(m: ReportModel, r: string) {
  const n = m.evidence[r]?.length ?? 0;
  return n ? `<button type="button" class="ev-btn" data-ev="${esc(r)}" aria-expanded="false">전표 ${cnt(n)}행</button>` : "";
}
export function evRow(m: ReportModel, r: string, cols: number) {
  const ls = m.evidence[r];
  if (!ls?.length) return "";
  const body = ls.map((l) => `<tr><td>${md(l.date)}</td><td>${esc(l.no)}</td><td>${esc(l.account)}<span class="sub">${esc([l.client, l.memo].filter(Boolean).join(" · "))}</span></td><td class="n">${amt(l.amount)}</td></tr>`).join("");
  return `<tr class="ev-row" id="ev-${esc(r)}" hidden><td colspan="${cols}"><table class="ev"><thead><tr><th>일자</th><th>전표</th><th>계정 · 내용</th><th class="n">금액</th></tr></thead><tbody>${body}</tbody><tfoot><tr><th colspan="3">합계</th><td class="n">${amt(ls.reduce((a, l) => a + l.amount, 0))}</td></tr></tfoot></table></td></tr>`;
}
/** 본인 표의 한 줄: id 를 달고, 근거 전표가 있으면 바로 아래 펼칠 줄을 붙인다. */
export const row = (m: ReportModel, r: string, cells: string, cols: number) => `<tr id="r-${esc(r)}">${cells}</tr>${evRow(m, r, cols)}`;
