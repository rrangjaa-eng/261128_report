// 지급 요청 화면 한 장(사용자 승인 2026-12-26): 인트라넷 지급요청서를 이번 출금에 넣는 것 · 안 넣은 것 · 그 뒤에 낼 것 · 이미 낸 것으로 묶는다.
// 읽기만 한다: 이번 출금 = 대표 주간 보고의 출금(payoutsOf), 노란 줄 = 현황 확인표와 같은 판정(readiness.ts waitingPays·금액을 못 읽은 요청).
import type { ReportModel, RequestRow } from "./model";
import { payoutsOf, type ViewState } from "./docs";
import { waitingPays } from "./readiness";
import { esc, md } from "./format";
import { ftAttrs, ftSort, ftWrap } from "./filterTable";
import { caret, dTd, day, ghName, nTd, pair, projLinks, sheetBox, sumTd, tTd, th } from "./sheet";
import { amt, cnt, wonT } from "../calc/money";
import { isoAddDays, mdKo } from "../calc/util";
import { sum } from "./derive";

const COLS = 9;
/** 처음 보이는 기간. 승인 전 요청은 언제 등록했든 늘 보인다. */
const RECENT_DAYS = 90;

export type RequestGroup = 0 | 1 | 2 | 3 | 4;
/** 승인 전이라도 장부에 이미 있는 요청(calc/requestjudge.ts 규칙 이름). */
const BOOKED = new Set(["booked", "paid-unbooked", "paid-unclear"]);
/** 요청 하나가 들어갈 묶음: 0 이번 출금 · 1 낼 날이 됐는데(또는 날짜가 없는데) 이번 출금에 없음 · 2 그 뒤에 낼 것 · 3 이미 낸 것 · 4 대표가 반려한 것. */
export const requestGroup = (r: RequestRow, picked: ReadonlySet<string>, payDate: string): RequestGroup =>
  picked.has(r.id) ? 0 : r.rule === "rejected" ? 4 : r.state === "승인 끝남" || BOOKED.has(r.rule ?? "") ? 3 : r.due && r.due > payDate ? 2 : 1;

export function renderRequests(m: ReportModel, st: ViewState): string {
  const rs = m.requests ?? [], payDate = m.fourWeeks.payDate, year = m.asOf.slice(0, 4), from = isoAddDays(m.asOf, -RECENT_DAYS), pays = payoutsOf(m, st).filter((p) => p.checked && p.request);
  const picked = new Set(pays.map((p) => p.request!.id)), wait = new Set(waitingPays(m, st).map((p) => p.request!.id)), unread = new Set((m.unreadRequests ?? []).map((q) => q.id));
  const NAMES = [`${mdKo(payDate)}에 낼 것`, "이번 출금에 안 넣은 것", "그 뒤에 낼 것", "이미 낸 것", "대표가 반려한 것"] as const, key = (g: RequestGroup) => `${g}|${NAMES[g]}`;
  const row = (r: RequestRow): string => {
    const g = requestGroup(r, picked, payDate), x = `rq-${esc(r.id)}`, done = r.state === "승인 끝남", out = done || g === 3;
    const bold = unread.has(r.id) ? "금액을 못 읽었습니다." : wait.has(r.id) ? "아직 관리팀 승인 전입니다." : "", why = unread.has(r.id) ? "출금 합계에 없습니다." : wait.has(r.id) ? "이번에 안 내면 이체 파일에서 체크를 뺍니다." : "";
    const attrs = ` id="r-rq-${esc(r.id)}"${ftAttrs({ k: [done ? "done" : "open"], g: ["all", ...(!done || r.date >= from ? ["recent"] : []), ...(!done || r.date.startsWith(year) ? ["year"] : [])].join(" "), q: `${r.client} ${r.project?.code ?? ""} ${r.project?.name ?? ""} ${r.what}`,
      s: { date: r.date, name: r.client, proj: r.project?.code ?? null, what: r.what, due: r.due, st: r.approval || r.state, amt: r.amount }, by: { when: key(g) } })}`;
    const tr = (l: string, v: string) => `<tr><td>${l}</td><td>${v}</td></tr>`;
    const body = `<div class="cs-calc"><table><tbody>${tr("프로젝트", projLinks(r.project ? [r.project] : []))}${tr("내용", esc(r.what) || "—")}${tr("등록일", md(r.date))}${tr("지급 요청일", day(r.due ?? undefined))}${tr("승인", esc(r.approval || r.state))}${out ? "" : tr("자금계획", r.inPlan ? "있음" : "없음")}</tbody></table></div>`;
    return pair(x, `<td>${caret(esc(r.client), x)}</td>${dTd("등록일", md(r.date))}${tTd("프로젝트", r.project ? r.project.name || r.project.code : "—")}${tTd("내용", r.what || "—")}${dTd("낼 날", day(r.due ?? undefined), " now")}${tTd("승인", done ? "끝남" : r.approval || r.state)}${tTd("자금계획", out ? "나감" : g === 4 ? "—" : r.inPlan ? "있음" : "없음")}${nTd("금액", amt(r.amount, "모름"), " tot")}<td class="wy">${bold ? `<b>${bold}</b> ` : ""}${why}</td>`, COLS, body, attrs, `kid${bold ? " nd" : ""}`);
  };
  const sums = `<td></td><td></td><td></td><td></td><td></td><td></td>${sumTd("금액", "amt", " tot")}<td class="wy"></td>`;
  const doneN = rs.filter((r) => r.state === "승인 끝남").length;
  const html = ftWrap("rq", { find: "거래처·프로젝트 번호·이름", ph: "거래처·프로젝트", limit: 40, chips: [{ k: "open", label: "승인 전", n: rs.length - doneN }, { k: "done", label: "승인 완료", n: doneN }, { k: "all", label: "전부", n: rs.length }], group: { label: "등록한 때", def: "recent", options: [["recent", `최근 ${RECENT_DAYS}일`], ["year", "올해"], ["all", "모두"]] },
    by: { options: [{ k: "when", label: "낼 때" }], shut: [key(3), ...(rs.some((r) => r.rule === "rejected") ? [key(4)] : [])], always: [key(0)], head: `<tr class="ft-gh sum">${ghName("건")}${sums}</tr>` } },
  `<table class="csh csh-t csh-rq"><thead><tr>${th(ftSort("거래처", "name", 1))}${th(ftSort("등록일", "date"), "d")}${th(ftSort("프로젝트", "proj", 1), "t")}${th(ftSort("내용", "what", 1), "t")}${th(ftSort("낼 날", "due", 1), "d now")}${th(ftSort("승인", "st", 1), "t")}${th("자금계획", "t")}${th(ftSort("금액", "amt"), "n tot")}${th("확인할 것", "wy")}</tr></thead><tbody>${rs.map(row).join("")}</tbody>
<tfoot><tr class="sum"><td>모두<small><span data-ft-n></span>건</small></td>${sums}</tr></tfoot></table>`);
  const now = rs.filter((r) => picked.has(r.id)), n = now.filter((r) => wait.has(r.id)).length, u = unread.size;
  const lead = [now.length ? `${cnt(now.length)}건, ${wonT(sum(now.filter((r): r is RequestRow & { amount: number } => r.amount !== null)))}입니다.` : "이번 출금에 넣은 요청이 없습니다.",
    n ? `관리팀 승인 전인 ${cnt(n)}건을 이번에 낼지 정하면 됩니다.` : now.length ? "모두 관리팀 승인이 끝났습니다." : "", u ? `금액을 못 읽은 요청이 ${cnt(u)}건 있습니다.` : ""].filter(Boolean).join(" ");
  return sheetBox("r-o-req", [{ k: "req", name: "지급 요청", title: `주간 보고의 ${mdKo(payDate)} 출금에 들어가는 지급 요청`, lead, html: rs.length ? html : `<p class="meta">지급 요청 자료가 없습니다.</p>` }],
    `<a class="btn pri" href="#money/pay">이체 파일로 가기</a>`, `<p class="meta">대표 승인이 완료된 요청은 이미 출금된 것으로 봅니다.</p>`);
}
