// 보고 화면 다섯 개의 HTML. 모두 ReportModel 하나만 받아 그린다(가짜든 실제든).
// 본인 화면 항목에는 id="r-<ref>"가 붙고, 대표·팀장 보고의 숫자·글자는 #own/<ref> 로 이어진다.
import { say } from "../calc/how";
import type { ReportModel } from "./model";
import { esc, isCashRef } from "./format";

import { ftAttrs, ftSort, ftWrap } from "./filterTable";
import { renderCash } from "./cashSheet";
import { renderPl } from "./plSheet";
import { renderProj } from "./projSheet";
import { renderIncome } from "./incomeSheet";
import { renderRequests } from "./requestSheet";
import { renderClients } from "./clientSheet";
import { renderChecks } from "./checkSheet";
import { table, type ViewState } from "./docs";
import { openFails } from "../calc/advice";
import { amt, wonT } from "../calc/money";
export { payoutsOf, projection, renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, type ViewState } from "./docs";

// ───────── 본인 확인표: 모든 숫자 + 근거 전표 + 조언 ─────────

const own = (r: string, html: string) => `<a class="ref" href="#own/${esc(r)}">${html}</a>`;

/** 본인 확인표의 네 부분. 한 번에 하나만 보이고(버튼), #own/<항목> 으로 오면 그 항목이 든 부분으로 바뀐다. */
export const OWN_PARTS = [["todo", "할 일"], ["cash", "자금"], ["in", "입금 예정"], ["pl", "매출·이익"], ["proj", "프로젝트"], ["client", "거래처"], ["req", "지급 요청"], ["check", "점검"]] as const;
export type OwnPart = (typeof OWN_PARTS)[number][0];
const LEVEL_ORDER = { 주의: 0, 확인: 1, 참고: 2 } as const;

/** cash: 자금 부분(cashSheet.ts), pl: 월별 손익(plSheet.ts), proj: 프로젝트(projSheet.ts), income: 입금 예정(incomeSheet.ts), req: 지급 요청(requestSheet.ts), client: 거래처(clientSheet.ts), check: 자료 점검(checkSheet.ts). 사이트는 주간·월간 보고와 같은 모델로 그린 것을 넘긴다. */
export function renderOwn(m: ReportModel, st: ViewState, part: OwnPart = "todo", cash = renderCash(m, st), pl = renderPl(m, m, null), proj = renderProj(m, m), income = renderIncome(m), req = renderRequests(m, st), client = renderClients(m), check = renderChecks(m)): string {
  const fails = openFails(m.checks);

  // ── 확인할 것: 표(구분·분야·내용·금액). 주의 → 확인 → 참고 순, 앞 5건만 보이고 「더 보기」, 구분 버튼·분야·찾기로 거른다 ──
  const adv = [...m.advice].sort((a, b) => LEVEL_ORDER[a.level ?? "확인"] - LEVEL_ORDER[b.level ?? "확인"]);
  const areaOf = (r: string) => (isCashRef(r) || /^ar/.test(r) ? ["cash", "자금"] : r.startsWith("proj-") ? ["proj", "프로젝트"] : r === "o-check" || r.startsWith("chk-") || r.startsWith("hold-") ? ["check", "점검"] : r === "o-advice" ? ["etc", "기타"] : ["pl", "매출·이익"]) as [string, string];
  const lvCls = (l?: string) => (l === "주의" ? "bad" : l === "참고" ? "info" : "warn");
  const advTr = (a: (typeof adv)[number]) => { const [ak, al] = areaOf(a.ref), lv = a.level ?? "확인";
    return `<tr${ftAttrs({ k: [lv], g: ak, q: `${lv} ${al} ${a.text}`, s: { lv: LEVEL_ORDER[lv], area: al, txt: a.text, amt: a.figure } })} class="todo-row is-${lvCls(lv)}"><td class="c-tag"><span class="todo-tag">${esc(lv)}</span></td><td class="c-area">${esc(al)}</td><td class="todo-text">${say(a.text)}</td><td class="n c-go">${a.ref.startsWith("hold-") ? `<a class="ref" href="#data/sources">수집 자료</a>` : own(a.ref, a.figure === null ? "보기" : `${wonT(a.figure)}`)}</td></tr>`; };
  const lvN = (l: string) => adv.filter((a) => (a.level ?? "확인") === l).length;
  const areas = [...new Map(adv.map((a) => areaOf(a.ref))).entries()];
  const todo = adv.length ? `<section class="own-todo" id="r-o-advice"><h2>확인할 것</h2>${ftWrap("advice", { chips: [{ k: "all", label: "전체", n: adv.length }, ...(["주의", "확인", "참고"] as const).filter(lvN).map((l) => ({ k: l, label: l, n: lvN(l) }))], group: areas.length > 1 ? { label: "분야", options: areas } : undefined, find: "내용·거래처·코드", stack: true },
    table([ftSort("구분", "lv", 1), ftSort("분야", "area", 1), ftSort("내용", "txt", 1), `${ftSort("금액", "amt")}|n`], adv.map(advTr)))}</section>` : "";

  const seg = OWN_PARTS.map(([k, t]) => `<button type="button" class="seg-btn" data-opart="${k}" aria-pressed="${k === part}">${t}${k === "todo" && adv.length ? ` <span class="seg-n">${adv.length}</span>` : ""}${k === "check" && fails.length ? ` <span class="seg-n">${fails.length}</span>` : ""}</button>`).join("");
  const opart = (k: OwnPart, body: string) => `<div class="opart" data-opart="${k}"${k === part ? "" : " hidden"}>${body}</div>`;

  return `<article class="doc own"><header class="paper-head"><div class="paper-title"><p class="paper-co">${m.sample ? "(시안·가짜 숫자) " : ""}${esc(m.company)}</p><h1>자금·손익 계산</h1></div></header>
<dl class="paper-meta"><div><dt>기준일</dt><dd>${m.asOf}</dd></div><div><dt>금액 단위</dt><dd>원</dd></div><div><dt>계산</dt><dd>이 브라우저 안에서만</dd></div></dl>
<div class="seg own-seg no-print" role="group" aria-label="화면 부분">${seg}</div>
${opart("todo", todo || `<p class="meta own-none">지금 확인할 것이 없습니다.</p>`)}

${opart("cash", cash)}

${opart("in", income)}

${opart("client", client)}

${opart("req", req)}

${opart("pl", pl)}

${opart("proj", proj)}

${opart("check", `${check}
<dialog id="fix-dialog" class="fix-dialog"></dialog>`)}
</article>`;
}
