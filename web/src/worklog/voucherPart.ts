// 전표 내역 표(본인 화면에만. 업무 보고 인쇄에는 안 나오고, 「전표 내역 인쇄」로 따로 뽑는다): 확인할 줄의 근거와, 일일 업무 보고 아래 「전표 내역」이 함께 쓴다. 모두 분개장 원문 값 그대로.
import { sayHtml } from "../calc/how";
import type { Ledger, LedgerVoucher } from "./ledger";
import { byTime } from "./drafts";
import type { LedgerEdit, Worklog } from "./model";
import { esc } from "../report/format";
import { mdDot } from "../calc/util";
import { grid } from "../report/docs";
import { periodLabel } from "./aggregate";
import { amt, cnt } from "../calc/money";
import { seoul } from "./flow";

const BASIS = "계정 = 차변 중 가장 큰 줄(부가세대급금 제외), 금액 = 차변 합계.";
const noOf = (key: string) => `${mdDot(key)} ${+key.slice(9)}번`;
/** 전표 한 건에 한 줄(입력 시각 차례). 입력 시각이 없는 전표도 「—」로 보인다. */
const table = (xs: LedgerVoucher[], lg: Ledger | null) => grid(["입력 시각", "전표(일자·번호)", "계정", "거래처", "금액|n"], [...xs].sort(byTime).map((v) => { const f = v.key ? lg?.facts?.get(v.key) : undefined; return `<tr><td class="d">${esc(v.time || "—")}</td><td class="d">${v.key ? noOf(v.key) : "—"}</td><td>${esc(f?.account || "—")}</td><td>${esc(f?.trade || "—")}</td><td class="n">${f ? amt(f.amount) : "—"}</td></tr>`; }))
  + `<p class="note">${BASIS} 분개장 원문 값 그대로.</p>`;

/** 확인할 줄(전표 초안) 아래 펼쳐 보는 전표별 목록. */
export const voucherList = (xs: LedgerVoucher[], lg: Ledger | null): string => `<details class="wl-vlist no-print"><summary>전표 ${cnt(xs.length)}건 보기</summary>${table(xs, lg)}</details>`;

/** 고친·지운 전표. 분개장엔 고친 시각이 없어 분개장을 받은 시각으로(사용자 2026-12-09). */
function editTable(es: LedgerEdit[]): string {
  const rest = (t: string) => esc(t.replace(/^전표 [^·]+· /, ""));
  const rows = es.flatMap((e) => { const hm = seoul(e.at)[1], row = (key: string, kind: string, was: string, now: string) => `<tr><td class="d">${hm}</td><td class="d">${noOf(key)}</td><td>${kind}</td><td>${was}</td><td>${now}</td></tr>`;
    return [...e.changed.map((x) => row(x.key, "고침", rest(x.was), x.now === x.was ? "계정·거래처·금액 같음(다른 칸 바뀜)" : rest(x.now))), ...e.removed.map((x) => row(x.key, "지움", rest(x.was), "-"))]; });
  return grid(["받은 시각", "전표(일자·번호)", "구분", "전 값", "지금 값"], rows)
    + `<p class="note">${sayHtml(`고친 시각이 분개장에 없어 분개장을 받은 날에 모읍니다. 계정·차변·대변·거래처·프로젝트·적요 중 하나라도 다르면 고침. ${BASIS}`)}</p>`;
}

/** 일일 업무 보고 아래 그날의 전표 내역: 입력한 전표와 고친·지운 전표. 둘 다 없으면 빈 글자. */
export function dayVouchersHtml(wl: Worklog, lg: Ledger | null, day: string): string {
  const xs = (lg?.vouchers ?? []).filter((v) => v.inserted === day);
  const es = (wl.ledgerEdits ?? []).filter((e) => seoul(e.at)[0] === day), sum = (k: "changed" | "removed") => es.reduce((n, e) => n + e[k].length, 0), fixed = sum("changed"), gone = sum("removed");
  return (xs.length ? `<h3 class="wl-h3">입력한 전표 ${cnt(xs.length)}건</h3>${table(xs, lg)}` : "")
    + (fixed + gone ? `<h3 class="wl-h3">고친·지운 전표 ${cnt(fixed + gone)}건(고침 ${cnt(fixed)}건, 지움 ${cnt(gone)}건)</h3>${editTable(es)}` : "");
}

/** 「전표 내역 인쇄」 종이: 화면과 같은 표의 모든 줄. 단추·설명 문구는 싣지 않는다. 전표가 없으면 빈 글자. */
export function dayVouchersSheet(wl: Worklog, lg: Ledger | null, day: string): string {
  const body = dayVouchersHtml(wl, lg, day).replace(/<p class="note">.*?<\/p>/g, "");
  return body && `<article class="kdoc wl-vsheet"><header class="kdoc-head"><h1 class="kdoc-title">전표 내역</h1></header><p>${periodLabel("day", day, day)} 입력 기준</p>${body}</article>`;
}
