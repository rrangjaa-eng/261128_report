// 보고 화면 다섯 개의 HTML. 모두 ReportModel 하나만 받아 그린다(가짜든 실제든).
// 본인 화면 항목에는 id="r-<ref>"가 붙고, 대표·팀장 보고의 숫자·글자는 #own/<ref> 로 이어진다.
import { AR_DAYS } from "../calc/inflow";
import { termShow } from "../termShow";
import type { ClientRow, InvoiceRow, PrevYearProject, ProfitGapRow, ReportModel } from "./model";
import { teamGrossRate } from "./model";
import { teamGp } from "../calc/teamprofit";
import { budgetOf, hasBudget, isLongLate, isRough, projectBudget, projectRates, shownProjects, sum, LATE_DAYS } from "./derive";
import { marginRatio, profitRatio, projectMargin, projectMarginPct } from "../calc/profit";
import { chkRef, day, esc, isCashRef, md, month, rateGap } from "./format";

import { ftAttrs, ftSort, ftWrap } from "./filterTable";
import { bigMoves, cashLine, ownFigures, weekItems, spareText } from "./proofs";
import { CAT_HOW, expectedByCat, fridayTransfers, monthCell, pend, profitTable, projection, requestCell, table, teamName, unreadNote, type ViewState } from "./docs";
import { AUTO_DONE, TODO_LABEL } from "./checkActs";
import { CLUE_RULES } from "../calc/gapclues";
import { INVOICE_DAYS, NOT_DUE_LABEL } from "../calc/unbilled";
import { payLabel } from "../calc/payreq";
import { FIX_NAMES, isFixKind } from "../calc/fixes";
import { pct, amt, cnt, pctPt, signedAmt, signedWonT, unknownNote, wonT } from "../calc/money";
import { opProfit } from "../calc/profit";
import { gapTotals, REOPENED } from "../calc/profitgap";
export { payoutsOf, projection, renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, type ViewState } from "./docs";

/** 올해 프로젝트 표의 계산 방법: 화면엔 그리지 않고(표가 위에서 바로 시작, 시안) 줄을 누르면 서랍에 보인다. */
const PROJ_HOW = "예산 = 인트라넷 실행가와 사전견적 × 원가율 중 큰 쪽(실행가는 쓸 때마다 늘어 미리 보는 예산으로 모자라서). 팀장 승인(정산 끝)이 난 프로젝트는 남은 예산을 예상 출금에 반영하지 않습니다. 원가율 = 1 − 팀 목표 수익률, 없으면 그 팀 완료된 프로젝트의 장부 원가 ÷ 장부 매출(3개 이상), 없으면 회사 전체 같은 비율, 없으면 70%. 남은 예산 = 예산 − 사용액 − 요청(완료된 프로젝트는 0)이고, 부가세를 더해 자금 전망에 '예상' 지출로 따로 들어갑니다. 수익률 = (장부 매출 − 장부 원가) ÷ 장부 매출(위하고 장부의 프로젝트 행, 해를 넘긴 프로젝트는 작년분 포함). 장부 매출이나 장부 원가가 아직 없으면 —. 전표는 매출 +, 원가 −로 보여 합계가 지금까지 이익입니다. 인트라넷 목록의 프로젝트는 팀장 승인까지 완료된 것만 반영합니다.";

// ───────── 본인 확인표: 모든 숫자 + 근거 전표 + 조언 ─────────

function evBtn(m: ReportModel, r: string) {
  const n = m.evidence[r]?.length ?? 0;
  return n ? `<button type="button" class="ev-btn" data-ev="${esc(r)}" aria-expanded="false">전표 ${cnt(n)}행</button>` : "";
}
function evRow(m: ReportModel, r: string, cols: number) {
  const ls = m.evidence[r];
  if (!ls?.length) return "";
  const body = ls.map((l) => `<tr><td>${md(l.date)}</td><td>${esc(l.no)}</td><td>${esc(l.account)}<span class="sub">${esc([l.client, l.memo].filter(Boolean).join(" · "))}</span></td><td class="n">${amt(l.amount)}</td></tr>`).join("");
  return `<tr class="ev-row" id="ev-${esc(r)}" hidden><td colspan="${cols}"><table class="ev"><thead><tr><th>일자</th><th>전표</th><th>계정 · 내용</th><th class="n">금액</th></tr></thead><tbody>${body}</tbody><tfoot><tr><th colspan="3">합계</th><td class="n">${amt(ls.reduce((a, l) => a + l.amount, 0))}</td></tr></tfoot></table></td></tr>`;
}
/** 본인 표의 한 줄: id 를 달고, 근거 전표가 있으면 바로 아래 펼칠 줄을 붙인다. */
const row = (m: ReportModel, r: string, cells: string, cols: number) => `<tr id="r-${esc(r)}">${cells}</tr>${evRow(m, r, cols)}`;
const own = (r: string, html: string) => `<a class="ref" href="#own/${esc(r)}">${html}</a>`;

/** 본인 확인표의 네 부분. 한 번에 하나만 보이고(버튼), #own/<항목> 으로 오면 그 항목이 든 부분으로 바뀐다. */
export const OWN_PARTS = [["todo", "할 일"], ["cash", "자금"], ["in", "입금 예정"], ["pl", "매출·이익"], ["proj", "프로젝트"], ["client", "거래처"], ["req", "지급 요청"], ["check", "점검"]] as const;
export type OwnPart = (typeof OWN_PARTS)[number][0];
const LEVEL_ORDER = { 주의: 0, 확인: 1, 참고: 2 } as const;

/** 팀별 실적: 매출·목표·이익(부서 코드). 목표는 여기서 넣는다(한 해 매출 목표, 이 브라우저 저장). 부서별 손익은 접어 둔다. */
function teamSection(m: ReportModel): string {
  const hasT = m.teams.some((t) => t.targetYear);
  // 수익률 달성(사용자 2026-12-11): 목표 수익률을 넣은 팀이 있으면 목표·지금(팀 총이익률)·연말 예상(보통, 올해 전망)·달성.
  const hasR = m.teams.some((t) => t.targetRate != null);
  const yo = (t: ReportModel["teams"][number]) => m.outlook?.teams.find((x) => x.id === t.id)?.rate ?? null;
  const hasY = hasR && m.teams.some((t) => yo(t) != null);
  const nowRate = (t: ReportModel["teams"][number]) => { const d = m.deptPL?.find((x) => x.id === t.id)?.ytd; return d ? teamGrossRate(d) : null; };
  const gapOf = (r: number | null, g: number | null | undefined) => (r == null || g == null ? null : r - g);
  const rateCells = (t: ReportModel["teams"][number]) => !hasR ? "" : `<td class="n">${pctPt(t.targetRate ?? null)}</td><td class="n">${pctPt(nowRate(t))}<span class="sub">${rateGap(gapOf(nowRate(t), t.targetRate))}</span></td>${hasY ? `<td class="n">${pctPt(yo(t))}</td><td class="n">${rateGap(gapOf(yo(t), t.targetRate))}</td>` : ""}`;
  const head = ["팀", "당월 매출|n", hasT ? "올해 매출 / 목표|n" : "올해 매출|n", ...(hasT ? ["달성|n"] : []), "올해 비용|n", "올해 이익|n", ...(hasR ? ["목표 수익률|n", "지금 수익률|n", ...(hasY ? ["연말 예상 수익률|n", "연말 달성|n"] : [])] : [])];
  // 올해 비용 = 같은 부서 손익(deptPL)의 원가 + 판관비 → 매출 − 비용 = 이익.
  const costYtd = (t: ReportModel["teams"][number]) => { const d = m.deptPL?.find((x) => x.id === t.id); return d ? d.ytd.cost + d.ytd.sga : null; };
  const body = m.teams.map((t) =>
    `<tr id="r-team-${esc(t.id)}"><td>${esc(t.name)}</td><td class="n">${amt(t.actualMonth)}</td><td class="n">${amt(t.actualYtd)}${t.targetYear ? `<span class="sub">목표 ${amt(t.targetYear)}</span>` : ""}</td>${hasT ? `<td class="n">${t.targetYear ? `${pct(t.actualYtd / t.targetYear, 0)}` : "—"}</td>` : ""}<td class="n">${costYtd(t) == null ? "—" : amt(costYtd(t)!)}</td><td class="n">${t.profitYtd == null ? "—" : amt(t.profitYtd)}</td>${rateCells(t)}</tr>`);
  const d = m.deptPL ?? [];
  const gp = teamGp;
  const depts = d.length ? `<details class="more" id="r-o-dept"><summary>부서별 손익 ${cnt(d.length)}곳 (올해)</summary>
<p class="meta">분개장 부서 코드로 나눈 매출 − 원가 − 판관비(급여 포함), 모두 장부 값 그대로. 부서 합계는 회사 이익 표와 같습니다. 매출이 없는 부서 비용은 팀에 나누지 않았습니다. 팀 총이익 = 매출 − 원가 − 판관비 중 프로젝트 코드가 붙은 것(월간 대표 보고 팀 표).</p>
${table(["부서", "매출|n", "원가 + 판관비|n", "팀 총이익|n", "이익|n"], d.map((x) =>
  `<tr id="r-dept-${esc(x.id)}"><td>${esc(x.name)}${x.team ? "" : `<span class="sub">매출 없는 부서</span>`}</td><td class="n">${amt(x.ytd.revenue)}</td><td class="n">${amt(x.ytd.cost + x.ytd.sga)}<span class="sub">판관비 ${amt(x.ytd.sga)}</span></td><td class="n">${amt(gp(x.ytd))}<span class="sub">프로젝트 판관비 ${amt(x.ytd.sgaProject ?? 0)}</span></td><td class="n"><b>${amt(opProfit(x.ytd))}</b></td></tr>`),
  `<tr><th>합계</th><td class="n">${amt(d.reduce((a, x) => a + x.ytd.revenue, 0))}</td><td class="n">${amt(d.reduce((a, x) => a + x.ytd.cost + x.ytd.sga, 0))}</td><td class="n">${amt(d.reduce((a, x) => a + gp(x.ytd), 0))}</td><td class="n">${amt(d.reduce((a, x) => a + opProfit(x.ytd), 0))}</td></tr>`)}
</details>` : "";
  return table(head, body) + `<p class="meta no-print">팀 목표(매출·수익률)는 <a href="#own/team-goal">프로젝트 탭</a>에서 반영합니다.</p>` + depts;
}

/** 팀 목표(매출·수익률) 넣는 칸. 수익률은 프로젝트 예산의 원가율에도 쓰여 프로젝트 탭 위에 둔다(사용자 2026-12-04 「찾기 편한 곳으로」). */
function teamGoalForm(m: ReportModel): string {
  const hasT = m.teams.some((t) => t.targetYear || t.targetRate != null);
  const goalOf = (t: ReportModel["teams"][number]) => t.targetYear;
  const real = m.teams.filter((t) => t.id !== "unknown");
  const form = real.length ? `<details class="more no-print" id="r-team-goal"><summary>팀 목표 ${hasT ? "수정" : "입력"} (${m.asOf.slice(0, 4)}년 매출·수익률)</summary>
<form class="own-goals" id="own-targets" data-year="${m.asOf.slice(0, 4)}">${real.map((t) => `<label><span>${esc(t.name)} 매출</span><input name="${esc(t.id)}" inputmode="numeric" autocomplete="off" value="${goalOf(t) ? amt(goalOf(t)) : ""}" placeholder="없음"><span>원</span></label><label><span>${esc(t.name)} 수익률</span><input name="${esc(t.id)}:rate" inputmode="decimal" autocomplete="off" value="${t.targetRate != null ? t.targetRate : ""}" placeholder="없음"><span>%</span></label>`).join("")}<button type="submit" class="tool-btn">저장</button><span class="meta own-targets-msg" role="status"></span></form>
<p class="meta">수익률 목표는 프로젝트 예산(사전견적 × (1 − 목표 수익률))에도 사용합니다. 매출: 한 해 매출 목표(대표 보고는 연 목표 대비 올해 누계 실적만 보입니다). 수익률: 팀 총이익률 목표(%). 팀 총이익 = 매출 − 원가 − 판관비 중 프로젝트 코드가 붙은 것. 월간 대표 보고 팀 표에서 실제와 비교합니다.</p></details>` : "";
  return form;
}

/** 예상(추정) 금액: 잔액에 안 넣는다. 구분별 합계와 방법, 항목마다 계산식·쓴 자료·숫자를 펼쳐 본다. */
function expectedBlock(m: ReportModel): string {
  const four = m.fourWeeks.expected, all = m.expectedAll ?? four;
  const ids = new Set(four.map((e) => e.id));
  const cats = expectedByCat(all);
  const item = (e: (typeof all)[number], withId: boolean) =>
    `<tr${withId ? ` id="r-exp-${esc(e.id)}"` : ""}><td>${md(e.date)}</td><td>${e.kind} · ${esc(e.label)}${e.how ? `<details class="how"><summary>계산 방법</summary><p class="meta">${esc(e.how)}</p></details>` : ""}</td><td class="n">${signedAmt(e.kind === "나감" ? -e.amount : e.amount)}</td></tr>`;
  const later = all.filter((e) => !ids.has(e.id));
  const nRough = four.filter(isRough).length;
  return `<details class="more" id="r-exp"><summary>예상(추정) 금액 ${cnt(four.length)}건 (4주 안, 그중 추정 ${cnt(nRough)}건은 잔액 미반영)</summary>
<p class="meta">자금계획에 아직 없는 입출금을 장부·인트라넷 자료로 추정한 것입니다. 지급 요청·고정 지출·카드 대금·세금·차입금 상환·직접 입력한 예정 출금은 확실한 것이라 확정 잔액에 넣고, 프로젝트 남은 예산·미수 입금은 추정이라 대표 보고에 "예상까지 반영하면"으로만 나갑니다. 행마다 「계산 방법」을 누르면 식과 사용한 숫자가 보입니다.</p>
${four.length ? table(["일자", "내용", "금액(원)|n"], four.map((e) => item(e, true))) : `<p>없습니다.</p>`}
</details>
${all.length ? `<details class="more" id="r-exp-how"><summary>예상(추정) 계산 방법 · 6개월 ${cnt(all.length)}건</summary>
${table(["구분", "건수|n", "입금 예정|n", "출금 예정|n"], cats.map((c) => `<tr><td>${esc(c.cat)}<span class="sub">${esc(CAT_HOW[c.cat] ?? "")}</span></td><td class="n">${cnt(c.count)}</td><td class="n">${c.in ? amt(c.in) : ""}</td><td class="n">${c.out ? amt(c.out) : ""}</td></tr>`),
  `<tr><th>합계</th><td class="n">${cnt(all.length)}</td><td class="n">${amt(cats.reduce((a, c) => a + c.in, 0))}</td><td class="n">${amt(cats.reduce((a, c) => a + c.out, 0))}</td></tr>`)}
${later.length ? `<details class="more"><summary>4주 뒤 예상 ${cnt(later.length)}건 보기</summary>${table(["일자", "내용", "금액(원)|n"], later.map((e) => item(e, false)))}</details>` : ""}
</details>` : ""}`;
}
/** 위하고 시산표 대조표(올해 누계, 원 단위). */
function reconBlock(m: ReportModel): string {
  const rc = m.profit.recon;
  if (!rc) return `<p class="meta" id="r-recon">위하고 시산표와 대조: 시산표 기준일이 달라(또는 자료가 없어) 맞춰 보지 못했습니다.</p>`;
  const bad = rc.rows.filter((r) => Math.abs(r.trial - r.report) >= 1).length;
  const un = m.profit.unassigned;
  return `<details class="more" id="r-recon"${bad ? " open" : ""}><summary>위하고 시산표와 대조 (${rc.asOf}) · ${bad ? `<span class="warn">${cnt(bad)}행 불일치</span>` : "7행 모두 일치"}</summary>
${table(["구분(올해 누계)", "위하고 시산표|n", "이 보고서|n", "차이|n"], rc.rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="n">${amt(r.trial)}</td><td class="n">${amt(r.report)}</td><td class="n">${Math.abs(r.report - r.trial) < 1 ? "0" : `<b class="bad">${amt(r.report - r.trial)}</b>`}</td></tr>`))}
<p class="meta">시산표 계정을 손익 구분(계정코드)으로 더한 값과 맞춥니다. 월별 합·부서별 합·거래처별 합·계정과목별 합도 이 누계와 같은지 「점검」에서 늘 확인합니다.${un ? ` 프로젝트에 붙지 않은 매출 ${wonT(un.revenue)}·원가 ${wonT(un.cost)}은 프로젝트 표에 없고 회사 합계에만 있습니다.` : ""}</p>
</details>`;
}
/** 장부에 아직 없는 지급 요청(이익에 넣지 않는 참고 목록). */
function unbookedBlock(m: ReportModel): string {
  const ub = m.unbooked ?? [];
  if (!ub.length) return "";
  const s = (xs: typeof ub) => xs.reduce((a, x) => a + x.amount, 0);
  const pend = ub.filter((x) => !x.approved), done = ub.filter((x) => x.approved);
  return `<details class="more" id="r-unbooked"><summary>장부에 아직 없는 지급 요청 ${cnt(ub.length)}건 · ${wonT(s(ub))} (이익 미반영)</summary>
<p class="meta">인트라넷 지급요청서 중 그 프로젝트의 장부 원가에서 같은 금액을 찾지 못한 것입니다(프로젝트 코드 + 금액). 금액은 요청서 그대로(부가세 포함)이고, 이익과 비용에는 반영하지 않았습니다. 매입 계산서가 장부에 들어오면 이 목록에서 빠지고 비용이 그만큼 늘어납니다. 대표 승인 전 ${cnt(pend.length)}건 ${wonT(s(pend))}, 대표 승인 완료 ${cnt(done.length)}건 ${wonT(s(done))}.</p>
${table(["등록일", "거래처 · 프로젝트", "승인", "금액(원)|n"], ub.map((x) => `<tr id="r-unb-${esc(x.id)}"><td>${md(x.date)}</td><td>${esc(x.client)}<span class="sub">${esc(x.project)}</span></td><td>${x.approved ? "완료" : "전"}</td><td class="n">${amt(x.amount)}</td></tr>`),
  `<tr><th colspan="3">합계</th><td class="n">${amt(s(ub))}</td></tr>`)}
</details>`;
}

const CLUE = new Map(CLUE_RULES.map((c) => [c.key, c]));
/** 계산서 낼 것 한 줄. why = 미발행으로 세지 않은 까닭. */
const invoiceTr = (v: InvoiceRow, why = "") =>
  `<tr id="r-inv-${esc(v.id)}"><td>${md(v.date)}</td><td>${esc(v.client)}${why ? `<br><small class="meta">${esc(why)}</small>` : ""}${v.billed ? `<br><small class="meta">${esc(v.billed.text)}</small>` : ""}</td><td class="n">${v.amount == null ? "견적 없음" : amt(v.amount)}</td></tr>`;
/** 건별 추정 원인(calc/gapclues.ts, 사용자 2026-12-08): 앞 3개는 늘 보이고 나머지는 「다른 추정」으로 접는다. 원인마다 근거(장부 줄·요청)를 펼쳐 본다. */
export function clueList(cs: ProfitGapRow["clues"], show = 3): string {
  if (!cs.length) return "";
  const one = (c: (typeof cs)[number]) => {
    const r = CLUE.get(c.rule);
    const ev = [...c.lines.map((l) => `<tr><td>${md(l.date)}</td><td>${esc(l.project)}</td><td class="c-name">${esc(l.account)}<span class="sub">${esc(l.trade)}</span></td><td class="n">${amt(l.amount)}</td></tr>`),
      ...c.reqs.map((q) => `<tr><td>요청 ${esc(payLabel(q.no, q.id))}</td><td></td><td class="c-name">${esc(q.partner)}</td><td class="n">${amt(q.amount)}</td></tr>`)];
    const head = `<b>${esc(r?.name ?? c.rule)}</b> <span class="clue-amt">${amt(c.amount)}</span> <span class="clue-side">${esc(r?.side ?? "")}</span><span class="clue-text">${esc(c.text)}</span>`;
    return `<li class="clue">${ev.length ? `<details><summary>${head} <span class="clue-ev">근거 ${ev.length}</span></summary><table class="ev clue-tb"><thead><tr><th>일자·번호</th><th>프로젝트</th><th>계정 · 거래처</th><th class="n">금액(원)</th></tr></thead><tbody>${ev.join("")}</tbody></table></details>` : `<div class="clue-plain">${head}</div>`}</li>`;
  };
  const a = cs.slice(0, show), b = cs.slice(show);
  return `<ol class="gap-clues">${a.map(one).join("")}</ol>${b.length ? `<details class="clue-more"><summary>다른 추정 ${cnt(b.length)}개</summary><ol class="gap-clues">${b.map(one).join("")}</ol></details>` : ""}`;
}

/** 프로젝트 이익 차이(인트라넷 ↔ 장부) 원인별(예전 CEO_REPORT 경영관리 칸을 따름). 장부가 기준, 인트라넷 이익은 대어 보는 값만.
 *  수익 금액 차이 = 장부 이익 − 인트라넷 이익. 원인별 금액을 더하면 그 차이와 같고, 펼치면 인트라넷 이익 ± 원인 = 장부 이익으로 보인다. */
function gapOwn(m: ReportModel): string {
  const g = m.profitGap;
  if (!g) return "";
  const diffRows = g.rows.filter((r) => r.diff);
  const { iProfit: sI, bProfit: sB } = gapTotals(g.rows);
  const ex = g.excluded;
  const fixKeys = new Set(g.summary.filter((c) => c.stays === "수정하면 없어짐").map((c) => c.key));
  const fixN = diffRows.filter((r) => r.parts.some((p) => fixKeys.has(p.key))).length;
  const clueN = CLUE_RULES.map((c) => { const hit = diffRows.filter((r) => r.clues.some((x) => x.rule === c.key)); return { key: c.key, name: c.name, n: hit.length, amount: hit.reduce((a, r) => a + r.clues.filter((x) => x.rule === c.key).reduce((b, x) => b + x.amount, 0), 0) }; }).filter((c) => c.n).sort((a, b) => b.n - a.n);
  const bridge = (r: (typeof g.rows)[number]) => `<table class="ev gap-bridge"><tbody>
<tr><td>인트라넷 이익 <span class="sub">견적 ${amt(r.quote)} − 실행가 ${amt(r.budget)}</span></td><td class="n">${amt(r.iProfit)}</td></tr>
${[...r.parts].sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).map((p) => `<tr><td>${p.amount > 0 ? "더함" : "제외"} · ${esc(p.name)}</td><td class="n">${signedAmt(p.amount)}</td></tr>`).join("")}
<tr><th>= 장부 이익 <span class="sub">장부 매출 ${amt(r.revenue)} − 장부 원가 ${amt(r.cost)}</span></th><td class="n"><b>${amt(r.bProfit)}</b></td></tr>
<tr><td>수익 금액 차이(장부 − 인트라넷) = 위 더함·제외의 합</td><td class="n">${signedAmt(r.diff)}</td></tr>
</tbody></table>${r.note ? `<p class="meta">${esc(r.note)}</p>` : ""}`;
  const un = g.unassigned;
  return `<h3 id="r-gap">인트라넷 이익과 장부 이익의 수익 금액 차이</h3>
<p class="meta">인트라넷 이익(견적 − 실행가)과 장부 이익(장부 매출 − 장부 원가)을 프로젝트마다 비교합니다. 비교한 ${cnt(g.rows.length)}개: 인트라넷 이익 ${wonT(sI)}, 장부 이익 ${wonT(sB)}, 수익 금액 차이 <b>${signedWonT(sB - sI)}</b>. 그중 ${cnt(diffRows.length)}개가 다릅니다.${ex.n ? ` 관리팀 승인까지 완료된 ${cnt(ex.n)}개는 정산이 끝나 제외했습니다.` : ""}${fixN ? ` <span class="warn">장부를 수정하면 없어지는 차이가 ${cnt(fixN)}개 프로젝트에 있습니다.</span>` : ""}${g.balanced ? "" : ` <span class="bad">원인별 합이 차이와 어긋난 행이 있습니다.</span>`}</p>
<details class="how"><summary>계산 방법</summary><p class="meta">기준은 장부입니다. 인트라넷 이익(견적금액, 없으면 사전견적 − 실행가)은 대어 보는 값으로만 쓰고 보고 숫자에는 반영하지 않습니다. 장부 이익 = 프로젝트 코드가 붙은 장부 매출 − 장부 원가(해를 넘긴 것은 작년분 포함). 장부 원가가 0원 이하면 장부 수익률은 —. 수익 금액 차이 = 장부 이익 − 인트라넷 이익(+면 장부 이익이 더 큼). 이 차이를 원인별로 나누며 더하면 원 단위로 같습니다. 지급요청은 같은 프로젝트 코드·금액의 원가 전표가 없는 것만, 부가세를 뺀(÷1.1) 금액으로 원가 차이가 남는 만큼만 반영합니다. 한 프로젝트에 원인이 여럿이면 금액을 나눠 반영해 프로젝트 수는 겹칩니다. 수익률 = 이익 ÷ 견적(인트라넷) 또는 장부 매출(장부).</p></details>
${table(["원인", "프로젝트|n", "수익 금액 차이|n"], g.summary.map((c) => `<tr><td>${c.stays === "수정하면 없어짐" ? `<span class="warn">${esc(c.name)}</span>` : esc(c.name)}<span class="sub">${esc(c.stays)} · ${esc(c.todo)}</span></td><td class="n">${cnt(c.n)}</td><td class="n">${signedAmt(c.amount)}</td></tr>`),
  `<tr><th>합계 = 장부 이익 ${amt(sB)} − 인트라넷 이익 ${amt(sI)}</th><td class="n">${cnt(diffRows.length)}</td><td class="n">${signedAmt(sB - sI)}</td></tr>`)}
${clueN.length ? `<h3 id="r-gap-clues">건별로 짚은 원인 종류</h3>
<div id="r-gap-kinds">${table(["구분", "원인", "무엇을 보고 짚나", "프로젝트|n", "영향 금액|n"], CLUE_RULES.map((c) => { const x = clueN.find((y) => y.key === c.key); return `<tr${x ? "" : ` class="clue-zero"`}><td>${esc(c.side)}</td><td>${esc(c.name)}</td><td class="c-name">${esc(c.how)}</td><td class="n">${x ? cnt(x.n) : "—"}</td><td class="n">${x ? amt(x.amount) : "—"}</td></tr>`; }))}</div>` : ""}
${diffRows.length ? `<h3 id="r-gap-rows">프로젝트별 수익 금액 차이와 사유</h3>
${ftWrap("gap", { chips: [{ k: "all", label: "전체", n: diffRows.length }, { k: "fix", label: "수정하면 없어짐", n: fixN }, ...clueN.map((c) => ({ k: `c-${c.key}`, label: c.name, n: c.n })), ...g.summary.map((c) => ({ k: c.key, label: c.name, n: diffRows.filter((r) => r.parts.some((p) => p.key === c.key)).length })).sort((a, b) => b.n - a.n)].filter((c) => c.k === "all" || c.n), chipMax: 4, moreLabel: "다른 원인", find: "이름·코드·원인", limit: 15, stack: true },
  table([ftSort("번호", "code", 1), ftSort("프로젝트", "name", 1), `${ftSort("인트라넷 이익", "ip")}|n`, `${ftSort("장부 이익", "bp")}|n`, `${ftSort("수익 금액 차이(장부−인트라넷)", "diff")}|n`, ""], diffRows.map((r) => {
  const why = r.parts.map((p) => `${p.name} ${signedAmt(p.amount)}`).join(" · ");
  const k = [...r.parts.map((p) => p.key), ...r.clues.map((c) => `c-${c.rule}`), ...(r.parts.some((p) => fixKeys.has(p.key)) ? ["fix"] : [])];
  return `<tr id="r-gap-${esc(r.id)}"${ftAttrs({ k, q: `${r.name} ${r.code} ${r.approval} ${why} ${r.clues.map((c) => `${CLUE.get(c.rule)?.name ?? ""} ${c.text}`).join(" ")}`, s: { code: r.code, name: r.name, ip: r.iProfit, bp: r.bProfit, diff: Math.abs(r.diff) } })}><td class="c-code">${esc(r.code)}</td><td class="c-name">${esc(r.name)}<span class="sub">${esc(r.approval)}${r.closed ? " · 완료" : ""}${r.v?.state === "끝남" ? (r.v.rule === "settled" ? " · 시스템이 끝냄" : " · 확인함") : ""}</span></td><td class="n" data-l="인트라넷 이익">${amt(r.iProfit)}<span class="sub">수익률 ${pct(profitRatio(r.quote, r.iProfit))}</span></td><td class="n" data-l="장부 이익">${amt(r.bProfit)}<span class="sub">수익률 ${pct(projectMargin(r.revenue, r.cost))}</span></td><td class="n" data-l="수익 금액 차이"><b>${signedAmt(r.diff)}</b></td><td class="n c-ev"><a class="ev-btn" href="#own/proj-${encodeURIComponent(r.id)}">전표</a></td></tr>
<tr class="ft-sub gap-sub"><td colspan="6">${r.clues.length ? clueList(r.clues) : ""}<details class="gap-calc"><summary>${r.clues.length ? "계산" : "사유"}: ${esc(why)}</summary>${bridge(r)}</details></td></tr>`;
})))}` : ""}
<details class="more"><summary>장부를 다 정리해도 인트라넷 이익과 회사 영업이익이 기타 사유</summary>
${table(["무엇", "차이 사유"], [
  `<tr><td>판관비(급여·사무실·공통 경비)</td><td>인트라넷 이익에는 없음. 회사 영업이익은 프로젝트 이익에서 이것을 더 제외한 금액이라, 장부가 다 맞아도 인트라넷 이익이 늘 더 큼. 금액은 「매출·이익」의 판매비와관리비</td></tr>`,
  `<tr><td>프로젝트 코드가 없는 원가·매출</td><td>회사 전체에는 있지만 프로젝트별 이익에서는 빠짐: 원가 ${wonT(un.cost)} · 매출 ${wonT(un.revenue)}(${cnt(un.lines)}행). 어느 프로젝트분인지 알 수 없어 위에 나누지 않음. 위하고에서 프로젝트를 반영하면 다음 수집부터 자동으로 이어짐</td></tr>`,
  `<tr><td>기간</td><td>인트라넷은 프로젝트 전체를 한 번에, 장부는 전표 날짜의 해에 반영. 해를 넘긴 프로젝트는 작년 분개장분을 더해 비교</td></tr>`,
  `<tr><td>장부에만 있는 손익</td><td>프로젝트가 아닌 매출·원가, 감가상각, 이자 같은 것은 인트라넷에 없음</td></tr>`,
])}
</details>
${g.uncompared.length ? `<details class="more"><summary>비교하지 않은 프로젝트 ${cnt(g.uncompared.length)}개</summary><ul class="check-list">${g.uncompared.map((u) => `<li>${esc(u.name)} · ${esc(u.reason)}</li>`).join("")}</ul></details>` : ""}`;
}

/** 주별 예상 표 옆 「이번 주 건별」: 그 주 입출금 전부(날짜 순). 화면에 안 들어가는 줄은 쪽으로 넘긴다(ownPage 의 pageTable). */
function weekSide(m: ReportModel, st: ViewState, w: { from: string; to: string } | undefined): string {
  if (!w) return "";
  const all = [...weekItems(m, st, w)].sort((a, b) => a.date.localeCompare(b.date));
  const n = (k: string) => all.filter((x) => x.kind === k).length;
  const rows = all.map((x) => `<tr><td class="d">${md(x.date)}</td><td>${x.kind}</td><td class="c-name">${x.ref ? `<a href="#own/${esc(x.ref)}">${esc(x.label)}</a>` : esc(x.label)}</td><td class="n">${signedAmt(x.kind.endsWith("입금") ? x.amount : -x.amount)}</td></tr>`);
  return `<div class="cash-side" id="r-o-week0"><h3>이번 주 건별 <span class="meta">${md(w.from)} ~ ${md(w.to)} · 확정 입금 ${cnt(n("입금"))}건 · 확정 출금 ${cnt(n("출금"))}건${n("예상 입금") ? ` · 예상 입금 ${cnt(n("예상 입금"))}건` : ""}${n("예상 출금") ? ` · 예상 출금 ${cnt(n("예상 출금"))}건` : ""}</span></h3>
${table(["일자", "구분", "내용", "금액(원)|n"], rows.length ? rows : [`<tr><td colspan="4" class="meta">이번 주에 잡힌 입출금이 없습니다.</td></tr>`])}</div>`;
}

/** 거래처 한눈에(사용자 선택 2026-12-02 「거래처 탭」). */
function clientPart(m: ReportModel): string {
  const cs: ClientRow[] = m.clients ?? [];
  const body = ftWrap("client", { ph: "거래처", def: cs.some((c) => c.ar > 0) ? "ar" : "all", sort: ["ar", -1], find: "거래처", limit: 30, stack: true,
    chips: [{ k: "all", label: "전부", n: cs.length }, { k: "ar", label: "미수 있음", n: cs.filter((c) => c.ar > 0).length }, { k: "late", label: "약속일 지남", n: cs.filter((c) => c.arLate > 0).length }, { k: "ap", label: "미지급 있음", n: cs.filter((c) => c.ap > 0).length }] },
    table([ftSort("거래처", "name", 1), `${ftSort("올해 매출", "sales")}|n`, `${ftSort("올해 매입", "buy")}|n`, `${ftSort("미수", "ar")}|n`, `${ftSort("약속일 지남", "late")}|n`, `${ftSort("미지급", "ap")}|n`, ftSort("다음 입금 예정", "next", 1), `${ftSort("평균 회수일", "days")}|n`],
      cs.map((c) => `<tr id="r-cl-${esc(c.id)}"${ftAttrs({ k: [...(c.ar > 0 ? ["ar"] : []), ...(c.arLate > 0 ? ["late"] : []), ...(c.ap > 0 ? ["ap"] : [])], q: c.client, s: { name: c.client, sales: c.sales, buy: c.purchases, ar: c.ar, late: c.arLate, ap: c.ap, next: c.nextIn?.date ?? null, days: c.avgDays } })}><td class="c-name">${esc(c.client)}</td><td class="n" data-l="올해 매출">${c.sales ? amt(c.sales) : "—"}</td><td class="n" data-l="올해 매입">${c.purchases ? amt(c.purchases) : "—"}</td><td class="n" data-l="미수">${c.ar ? amt(c.ar) : "—"}</td><td class="n${c.arLate ? " bad" : ""}" data-l="약속일 지남">${c.arLate ? amt(c.arLate) : "—"}</td><td class="n" data-l="미지급">${c.ap ? amt(c.ap) : "—"}</td><td data-l="다음 입금 예정">${c.nextIn ? `${md(c.nextIn.date)} · ${amt(c.nextIn.amount)}` : "—"}</td><td class="n" data-l="평균 회수일">${c.avgDays == null ? "—" : `${cnt(c.avgDays)}일`}</td></tr>`),
      `<tr class="ft-total"><th>합계 <span data-ft-n></span>곳</th><td class="n" data-ft-sum="sales"></td><td class="n" data-ft-sum="buy"></td><td class="n" data-ft-sum="ar"></td><td class="n" data-ft-sum="late"></td><td class="n" data-ft-sum="ap"></td><td colspan="2"></td></tr>`));
  return `<section class="doc-sec" id="r-o-client"><h2 class="vh">거래처</h2>
${cs.length ? body : `<p class="meta">거래처 자료가 없습니다.</p>`}
<p class="meta">단위 원. 올해 매출·매입은 부가세를 제외한 장부 금액, 미수·미지급은 부가세를 더한 장부 잔액입니다. 거래처코드로 연결된 것만 반영했습니다.</p>
</section>`;
}

/** 지급 요청 한눈에(사용자 선택 2026-12-02 「지급 요청 탭」). 승인 전 요청만 앞으로 나갈 출금이다. */
function requestPart(m: ReportModel): string {
  const rs = m.requests ?? [], of = (s: string) => rs.filter((r) => r.state === s), open = of("승인 전");
  const key = { "승인 전": "open", "승인 끝남": "done" } as const;
  const body = ftWrap("rq", { ph: "거래처·프로젝트", sort: ["date", -1], def: open.length ? "open" : "all", find: "거래처·프로젝트 번호·이름", limit: 30, stack: true,
    chips: [{ k: "open", label: "승인 전", n: open.length }, { k: "done", label: "승인 완료 (최근 90일)", n: of("승인 끝남").length }, { k: "all", label: "전부", n: rs.length }] },
    table([ftSort("등록일", "date"), ftSort("거래처", "name", 1), ftSort("프로젝트", "proj", 1), `${ftSort("금액", "amt")}|n`, ftSort("상태", "st", 1), ftSort("지급 예정일", "due", 1), "자금계획"],
      rs.map((r) => `<tr id="r-rq-${esc(r.id)}"${ftAttrs({ k: [key[r.state]], q: `${r.client} ${r.project?.code ?? ""} ${r.project?.name ?? ""}`, s: { date: r.date, name: r.client, proj: r.project?.code ?? null, amt: r.amount, st: r.state, due: r.due } })}><td class="d">${md(r.date)}</td><td class="c-name">${esc(r.client)}</td><td data-l="프로젝트">${r.project ? `<a href="#own/proj-${esc(r.project.code)}">${esc(r.project.code)}</a> ${esc(r.project.name)}` : "—"}</td><td class="n" data-l="금액">${amt(r.amount, "모름")}</td><td data-l="상태">${termShow(r.state)}${r.approval ? `<span class="sub">${esc(r.approval)}</span>` : ""}</td><td class="d" data-l="지급 예정일">${r.due ? md(r.due) : "—"}</td><td data-l="자금계획">${r.state === "승인 끝남" ? "—" : r.inPlan ? "있음" : "없음"}</td></tr>`),
      `<tr class="ft-total"><th colspan="3">합계 <span data-ft-n></span>건</th><td class="n" data-ft-sum="amt"></td><td colspan="3"></td></tr>`));
  return `<section class="doc-sec" id="r-o-req"><h2 class="vh">지급 요청</h2>
${rs.length ? body : `<p class="meta">지급 요청 자료가 없습니다.</p>`}
<p class="meta">단위 원. 인트라넷 지급요청서 그대로입니다. 대표 승인이 완료된 요청은 이미 출금된 것으로 봅니다.</p>
</section>`;
}

/** 장부에 아직 없는 카드 사용(확정 대기) 건별 목록(RULES 2절 「안 들어온 비용」). 자금 › 자세히의 한 묶음, 긴 표는 쪽으로(ownPage). */
function cardWaitBlock(m: ReportModel): string {
  const xs = m.cardWait;
  if (xs === undefined) return "";
  if (xs === null) return `<p class="meta" id="r-cardwait">위하고 신용카드 자료가 없어 장부에 아직 없는 카드 사용을 알 수 없습니다. 자료 수집에서 신용카드를 받으세요.</p>`;
  if (!xs.length) return `<p class="meta" id="r-cardwait">장부에 아직 없는 카드 사용은 없습니다(위하고 신용카드 확정 대기 0건).</p>`;
  return `<h3 id="r-cardwait">장부에 아직 없는 카드 사용 <span class="meta">위하고 신용카드에서 전표 확정 전 · 최근 사용 순</span></h3>
${table(["사용일", "카드", "가맹점", "계정", "상태", "금액(원)|n"], xs.map((x) =>
  `<tr><td class="d">${md(x.date)}</td><td>${esc(x.card) || `<span class="meta">카드사 모름</span>`}</td><td>${esc(x.shop)}</td><td>${x.account && x.account !== x.state ? esc(x.account) : `<span class="meta">미정</span>`}${x.cost ? `<span class="sub">원가</span>` : ""}</td><td>${esc(x.state)}</td><td class="n">${amt(x.amount)}</td></tr>`),
  `<tr><th colspan="5">합계 ${cnt(xs.length)}건</th><td class="n">${amt(sum(xs))}</td></tr>`)}`;
}

/** 약속일이 지난 미수를 경과 구간으로 나눈 합계 한 줄(입금 예정 표 아래). LATE_DAYS 넘은 구간 합계는 굵게(줄의 굵게와 같은 기준). 지난 미수가 없으면 빈 글. */
function ageRow(overdue: ReportModel["overdue"]): string {
  if (!overdue.length) return "";
  const cut = [{ name: `${LATE_DAYS}일 이하`, to: LATE_DAYS }, { name: `${LATE_DAYS + 1}~${LATE_DAYS * 2}일`, to: LATE_DAYS * 2 }, { name: `${LATE_DAYS * 2 + 1}일 넘음`, to: Infinity }];
  const part = cut.map((c, i) => { const xs = overdue.filter((r) => r.daysLate <= c.to && r.daysLate > (i ? cut[i - 1].to : -Infinity));
    return `${c.name} ${cnt(xs.length)}건 ${i >= 1 && xs.length ? `<b>${amt(sum(xs))}</b>` : amt(sum(xs))}`; });
  return `<tr id="r-ar-age"><td colspan="5" class="meta">지난 것 경과일별 · ${part.join(" · ")}</td></tr>`;
}

export function renderOwn(m: ReportModel, st: ViewState, part: OwnPart = "todo"): string {
  const pj = projection(m, st);
  const lowSpare = m.fourWeeks.noBalance ? "" : spareText(pj.low.balance, m.minCash);
  const y = m.asOf.slice(0, 4);
  const s = m.monthSales, lm = m.lastMonth, p = m.profit;
  const st3 = { ok: "통과", fail: "불일치", unknown: "미확인" } as const;
  const allFlows = [...m.yearMonths, ...m.sixMonths, ...m.nextYear].filter((f, i, a) => a.findIndex((g) => g.month === f.month) === i);
  const fails = m.checks.filter((c) => c.status === "fail"), unknowns = m.checks.filter((c) => c.status === "unknown"), mineChecks = m.checks.filter((c) => c.title === "직접 정한 것"), oks = m.checks.filter((c) => c.status === "ok" && c.title !== "직접 정한 것");

  // ── 맨 위 숫자 줄: 누르면 오른쪽 서랍에 근거(proofs.ts) ──
  const figs = ownFigures(m, st, pj);

  // ── 확인할 것: 표(구분·분야·내용·금액). 주의 → 확인 → 참고 순, 앞 5건만 보이고 「더 보기」, 구분 버튼·분야·찾기로 거른다 ──
  const adv = [...m.advice].sort((a, b) => LEVEL_ORDER[a.level ?? "확인"] - LEVEL_ORDER[b.level ?? "확인"]);
  const areaOf = (r: string) => (isCashRef(r) || /^ar/.test(r) ? ["cash", "자금"] : r.startsWith("proj-") ? ["proj", "프로젝트"] : r === "o-check" || r.startsWith("chk-") || r.startsWith("hold-") ? ["check", "점검"] : r === "o-advice" ? ["etc", "기타"] : ["pl", "매출·이익"]) as [string, string];
  const lvCls = (l?: string) => (l === "주의" ? "bad" : l === "참고" ? "info" : "warn");
  const advTr = (a: (typeof adv)[number]) => { const [ak, al] = areaOf(a.ref), lv = a.level ?? "확인";
    return `<tr${ftAttrs({ k: [lv], g: ak, q: `${lv} ${al} ${a.text}`, s: { lv: LEVEL_ORDER[lv], area: al, txt: a.text, amt: a.figure } })} class="todo-row is-${lvCls(lv)}"><td class="c-tag"><span class="todo-tag">${esc(lv)}</span></td><td class="c-area">${esc(al)}</td><td class="todo-text">${esc(a.text)}</td><td class="n c-go">${a.ref.startsWith("hold-") ? `<a class="ref" href="#data/sources">수집 자료</a>` : own(a.ref, a.figure === null ? "보기" : `${wonT(a.figure)}`)}</td></tr>`; };
  const lvN = (l: string) => adv.filter((a) => (a.level ?? "확인") === l).length;
  const areas = [...new Map(adv.map((a) => areaOf(a.ref))).entries()];
  const todo = adv.length ? `<section class="own-todo" id="r-o-advice"><h2>확인할 것</h2>${ftWrap("advice", { chips: [{ k: "all", label: "전체", n: adv.length }, ...(["주의", "확인", "참고"] as const).filter(lvN).map((l) => ({ k: l, label: l, n: lvN(l) }))], group: areas.length > 1 ? { label: "분야", options: areas } : undefined, find: "내용·거래처·코드", limit: 5, stack: true },
    table([ftSort("구분", "lv", 1), ftSort("분야", "area", 1), ftSort("내용", "txt", 1), `${ftSort("금액", "amt")}|n`], adv.map(advTr)))}</section>` : "";

  const seg = OWN_PARTS.map(([k, t]) => `<button type="button" class="seg-btn" data-opart="${k}" aria-pressed="${k === part}">${t}${k === "todo" && adv.length ? ` <span class="seg-n">${adv.length}</span>` : ""}${k === "check" && fails.length ? ` <span class="seg-n">${fails.length}</span>` : ""}</button>`).join("");
  const opart = (k: OwnPart, body: string) => `<div class="opart" data-opart="${k}"${k === part ? "" : " hidden"}>${body}</div>`;
  const how = (t: string) => `<details class="how"><summary>계산 방법</summary><p class="meta">${t}</p></details>`;

  // 프로젝트: 손볼 것(장부 손해) 먼저. 예산은 앞으로 출금될 금액 어림일 뿐이라 넘어도 문제로 보지 않는다(2026-12-01 사용자).
  // 인트라넷 팀장 승인 전 프로젝트는 뺀다(사용자 2026-12-02).
  const projRows = shownProjects(m.projects).map((x) => {
    const r = projectRates(x), b = projectBudget(x);
    const bad = r.ledger != null && r.ledger < 0;
    return { x, r, b, bad, score: (bad ? 1 : 0) + (x.done ? -1 : 0) };
  }).sort((a, b) => b.score - a.score || a.x.teamId.localeCompare(b.x.teamId) || a.x.id.localeCompare(b.x.id));
  // 작년 프로젝트(사용자 2026-12-02 결정: 연도 고르기). 작년 분개장 줄로만 센 그해 매출·원가. 작년 분개장이 없으면 고르는 칸을 두지 않는다.
  const pv = m.projectsPrev?.rows.length ? m.projectsPrev : null;
  const py = pv && st.projYear === "prev" ? "prev" : "cur";
  const yearSeg = pv ? `<div class="seg pyear-seg no-print" role="group" aria-label="프로젝트 연도"><button type="button" class="seg-btn" data-pyear="cur" aria-pressed="${py === "cur"}">${esc(m.asOf.slice(0, 4))}년</button><button type="button" class="seg-btn" data-pyear="prev" aria-pressed="${py === "prev"}">${esc(pv.year)}년</button></div>` : "";
  const prevPane = pv ? (() => {
    const rows = pv.rows.map((x) => {
      const rate = projectMarginPct(x.revenue, x.cost);   // % (올해 표 projectRates 와 같은 단위)
      return { x, rate, bad: rate != null && rate < 0 };
    }).sort((a, b) => Number(b.bad) - Number(a.bad) || a.x.code.localeCompare(b.x.code));
    const sum = (f: (x: PrevYearProject) => number) => rows.reduce((a, q) => a + f(q.x), 0);
    const rev = sum((x) => x.revenue), cost = sum((x) => x.cost);
    // 계산 방법: 화면에 보이고, 줄 서랍도 이 표의 것(data-how)을 읽는다.
    const prevHow = `${pv.year}년 분개장 행의 프로젝트 항목 두 번째 [코드]로 연결합니다(올해 표와 같은 키). 수익률 = (장부 매출 − 장부 원가) ÷ 장부 매출(장부 원가가 0원 이하면 —). 견적·예산은 지금 인트라넷에 같은 코드가 있으면 그것, 없으면 올려 둔 예전 인트라넷 목록(코드가 글자 그대로 같을 때만)이고 참고만 합니다. 프로젝트 항목이 빈 행과 연말 결산 대체 전표는 어느 프로젝트에도 반영하지 않습니다.`;
    const n = (k: string) => rows.filter((q) => (k === "loss" ? q.bad : k === "low" ? q.rate != null && q.rate < 10 : q.x.carried)).length;
    return `<div class="pyear-pane" data-pyear-pane="prev" data-how="${esc(prevHow)}"${py === "prev" ? "" : " hidden"}>
<p class="meta">${esc(pv.year)}년 장부(1/1~12/31)의 프로젝트 ${cnt(rows.length)}개 · 매출 ${wonT(rev)} · 장부 원가 ${wonT(cost)} · 수익률 ${pct(marginRatio(rev, cost))}. 해를 넘긴 프로젝트는 ${esc(pv.year)}년 몫만 보입니다.</p>
${how(esc(prevHow))}
${ftWrap("projp", { hint: "행을 누르면 근거가 옆에 열립니다", ph: "번호·이름·거래처", sort: ["rate", 1], chips: [{ k: "all", label: "전부", n: rows.length }, { k: "loss", label: "손실", n: n("loss") }, { k: "low", label: "수익률 10% 아래", n: n("low") }, { k: "carried", label: `${esc(m.asOf.slice(0, 4))}년에도 이어짐`, n: n("carried") }], find: "번호·이름·거래처·팀", limit: 30, stack: true },
  table([ftSort("번호", "code", 1), ftSort("프로젝트", "name", 1), ftSort("팀", "team", 1), `${ftSort("매출", "rev")}|n`, `${ftSort("장부 원가", "cost")}|n`, `${ftSort("수익률", "rate")}|n`, `${ftSort("견적", "quote")}|n`, `${ftSort("예산", "bud")}|n`, ""], rows.map(({ x, rate, bad }) => {
  const k = [...(bad ? ["loss"] : []), ...(rate != null && rate < 10 ? ["low"] : []), ...(x.carried ? ["carried"] : [])];
  const ref = `projp-${x.id}`;
  return `<tr id="r-${esc(ref)}" class="row-click"${ftAttrs({ k, q: `${x.name} ${x.code} ${x.client} ${x.team}`, s: { code: x.code, name: x.name, team: x.team, rev: x.revenue, cost: x.cost, rate, quote: x.quote, bud: x.budget } })}><td class="c-code">${esc(x.code)}</td><td class="c-name">${esc(x.name)}${x.client ? `<span class="sub">${esc(x.client)}</span>` : ""}${x.carried ? `<span class="sub">${esc(m.asOf.slice(0, 4))}년에도 장부 행 있음(올해 표에 작년분까지 더해 나옴)</span>` : ""}</td><td class="c-team" data-l="팀">${esc(x.team || "—")}</td><td class="n" data-l="매출">${amt(x.revenue)}</td><td class="n" data-l="장부 원가">${amt(x.cost)}</td><td class="n" data-l="수익률"><span class="${bad ? "bad" : ""}">${pctPt(rate)}</span></td><td class="n" data-l="견적">${x.quote == null ? "—" : amt(x.quote)}</td><td class="n" data-l="예산">${x.budget == null ? "—" : amt(x.budget)}</td><td class="n c-ev">${evBtn(m, ref)}</td></tr>${evRow(m, ref, 9)}`;
})))}
</div>`;
  })() : "";

  // 점검에 걸린 건 전체: 항목 아래에서 펼쳐 본다(요청 번호·전표·금액). 숫자 칸은 오른쪽 맞춤.
  // _fix = "종류|열쇠": 그 줄을 본인이 직접 고칠 수 있음(ownPage 가 버튼을 받아 고르기 창을 연다). _undo = 직접 정한 것 되돌리기. 밑줄로 시작하는 칸은 표에 안 보인다.
  const rowActs = (r: Record<string, unknown>) => !!(r._fix || r._undo || r._seen || r._collect || r._upload || r._look || r._todo || r._reopen);
  const checkRows = (c: (typeof m.checks)[number]) => {
    const rs = c.rows ?? [];
    if (!rs.length) return "";
    const heads = Object.keys(rs[0]).filter((h) => !h.startsWith("_"));
    const numCol = (h: string) => rs.every((r) => typeof r[h] === "number");
    // 긴 글 칸(거래처·행사명·적요 등, 7자 넘는 글이 있는 칸. 날짜·번호 칸은 빼고): PC 오른쪽 칸에서는 말줄임표로 줄이고 전체 글은 마우스를 올리면 보인다(사용자 2026-12-04 「가로 스크롤 없이」).
    const longCol = (h: string) => !numCol(h) && rs.some((r) => String(r[h] ?? "").length > 6) && !rs.every((r) => /^([\d\s\-.:/~]*|없음(\(등록 [\d-]+\))?)$/.test(String(r[h] ?? "")));   // 「없음(등록 11-26)」도 날짜 칸(2026-12-08)
    // 긴 글 칸 중 가장 긴 글이 12자까지인 칸(구분·짧은 상태 등)은 제 너비만큼(c-mid), 더 긴 칸만 남는 너비를 나눈다(c-long).
    // 예전에는 모두 똑같이 나눠 짧은 「구분」이 넓고 「행사명」은 잘렸다(사용자 2026-12-08 사진).
    const midCol = (h: string) => rs.every((r) => String(r[h] ?? "").length <= 12);
    // 처리 단추(사용자 2026-12-02 「점검을 했으면 처리를 바로」): 고치기·보기·확인함·할 일로·지금 모으기·파일 올리기. 줄마다 그 자리에서.
    const act = rs.some(rowActs);
    const many = rs.filter((r) => r._seen).length >= 2;
    // 사용자 2026-12-07 시안: 고르기 칸은 맨 앞(좁게), 「보기」는 첫 칸 글(날짜·전표 등)을 누르는 링크, 처리 단추는 오른쪽 끝 글 단추.
    const pick = (r: (typeof rs)[number]) => `<td class="c-pick">${r._seen ? `<input type="checkbox" class="seen-pick" aria-label="선택" data-seen="${esc(String(r._seen))}" data-sig="${esc(String(r._sig ?? ""))}">` : ""}</td>`;
    const btn = (r: (typeof rs)[number]) => {
      const out: string[] = [];
      const [kind, ...k] = String(r._fix ?? r._undo ?? "").split("|");
      if (kind) out.push(r._undo ? `<button type="button" class="link-btn" data-undo="${esc(kind)}" data-key="${esc(k.join("|"))}">되돌리기</button>`
        : `<button type="button" class="link-btn pri" data-fix="${esc(kind)}" data-key="${esc(k.join("|"))}">${isFixKind(kind) ? FIX_NAMES[kind].act : "수정"}</button>`);
      if (r._upload) out.push(`<label class="link-btn pri">파일 업로드<input type="file" hidden multiple accept=".xlsx,.xls,.csv" data-upload="${esc(String(r._upload))}"></label>`);
      if (r._collect) out.push(`<button type="button" class="link-btn pri" data-collect="1">지금 모으기</button>`);
      if (r._seen) out.push(`<button type="button" class="link-btn" data-seen="${esc(String(r._seen))}" data-sig="${esc(String(r._sig ?? ""))}">확인함</button>`);
      if (r._reopen) out.push(`<button type="button" class="link-btn" data-seen="${esc(String(r._reopen))}" data-sig="${REOPENED}">다시 열기</button>`);
      if (r._todo) out.push(`<button type="button" class="link-btn" data-todo="${esc(String(r._todo))}" data-todo-key="${esc(String(r._seen ?? r._fix ?? ""))}">${TODO_LABEL}</button>`);
      return `<td class="c-act"><div class="acts">${out.join("")}</div></td>`;
    };
    const look = (r: (typeof rs)[number], text: string) => `<button type="button" class="link-btn" data-look="${esc(String(r._look))}" data-sig="${esc(String(r._sig ?? ""))}"${r._todo ? ` data-todo="${esc(String(r._todo))}"` : ""} title="누르면 원자료 보기">${esc(text)}</button>`;
    const cell = (r: (typeof rs)[number], h: string, i: number) => {
      if (numCol(h)) return `<td class="n">${amt(r[h] as number)}</td>`;
      const t = String(r[h] ?? "");
      if (i === 0 && r._look) return `<td class="c-look">${look(r, t || "보기")}</td>`;
      return longCol(h) ? `<td class="${midCol(h) ? "c-mid" : "c-long"}" title="${esc(t)}">${esc(t)}</td>` : `<td>${esc(t)}</td>`;
    };
    const acts = rs.some((r) => r._fix || r._undo || r._seen || r._collect || r._upload || r._todo || r._reopen);
    const fixable = c.title === AUTO_DONE ? 0 : rs.filter(rowActs).length;
    const bar = many ? `<div class="seen-bar"><label><input type="checkbox" class="seen-pick-all"> 모두 선택</label><button type="button" class="fix-btn" data-seen-many disabled>선택한 것 확인함</button></div>` : "";
    return `<details class="check-more"${c.title === "직접 정한 것" ? " open" : ""}><summary>건별로 보기 (${cnt(rs.length)}건${fixable ? ` · 바로 처리 ${cnt(fixable)}건` : ""})</summary>${bar}<div class="check-rows">${table([...(many ? [""] : []), ...heads.map((h) => (numCol(h) ? `${h}|n` : h)), ...(act && acts ? ["처리"] : [])], rs.map((r) => `<tr>${many ? pick(r) : ""}${heads.map((h, i) => cell(r, h, i)).join("")}${act && acts ? btn(r) : ""}</tr>`))}</div></details>`;
  };
  // 내용 칸: 짧은 설명(brief)이 있으면 두 줄(첫 줄 = 몇 개가 이어졌나 · 처리할 것, 둘째 줄 = 까닭), 없으면 원래 내용(사용자 2026-12-07 「긴 설명」).
  const noteHtml = (c: (typeof m.checks)[number], fixable: number) => {
    if (!c.brief) return esc(c.detail);
    const [h, ...rest] = c.brief.split("\n");
    const head = `${h}${c.status !== "ok" && fixable ? ` · 처리할 것 ${cnt(fixable)}건` : ""}`;
    return `<span class="cn-head">${esc(head)}</span>${rest.length ? `<br>${esc(rest.join(" "))}` : ""}`;
  };
  // 점검 한 줄: 상태·항목·내용·걸린 건. 「건별로 보기」는 바로 아래 줄(.ft-sub)에 그대로 둔다.
  const checkTr = (c: (typeof m.checks)[number]) => {
    const mine = c.title === "직접 정한 것", n = c.rows?.length ?? 0, fixable = mine || c.title === AUTO_DONE ? 0 : (c.rows ?? []).filter(rowActs).length;
    const k = [c.status, ...(c.status === "ok" ? [] : ["issue"]), ...(mine ? ["mine"] : []), ...(fixable ? ["fix"] : [])];
    const more = checkRows(c);
    return `<tr${ftAttrs({ k, q: `${st3[c.status]} ${c.label ?? ""} ${c.title} ${c.brief ?? ""} ${c.detail}`, s: { n, title: c.label ?? c.title, st: c.status === "fail" ? 0 : c.status === "unknown" ? 1 : mine ? 2 : 3 } })} class="check is-${c.status}" id="r-${esc(chkRef(c.title))}" data-check="${esc(c.title)}"><td class="check-state">${mine ? "직접 정함" : st3[c.status]}</td><td class="check-title">${esc(c.label ?? c.title)}</td><td class="check-note">${noteHtml(c, fixable)}</td><td class="n c-cnt">${n ? `${cnt(n)}건${fixable ? `<span class="sub">바로 처리 ${cnt(fixable)}</span>` : ""}` : "—"}<button type="button" class="link-btn chk-ev-btn no-print" data-chk-ev="${esc(c.title)}">근거</button></td></tr>${more ? `<tr class="ft-sub check-sub-row"><td colspan="4">${more}</td></tr>` : ""}`;
  };

  return `<article class="doc own"><header class="paper-head"><div class="paper-title"><p class="paper-co">${m.sample ? "(시안·가짜 숫자) " : ""}${esc(m.company)}</p><h1>자금·손익 계산</h1></div></header>
<dl class="paper-meta"><div><dt>기준일</dt><dd>${m.asOf}</dd></div><div><dt>금액 단위</dt><dd>원</dd></div><div><dt>계산</dt><dd>이 브라우저 안에서만</dd></div></dl>
${figs}
<div class="seg own-seg no-print" role="group" aria-label="화면 부분">${seg}</div>
${opart("todo", todo || `<p class="meta own-none">지금 확인할 것이 없습니다.</p>`)}

${opart("cash", `<section class="doc-sec" id="r-o-cash"><h2 class="vh">자금</h2>
<div class="cash-grid"><div class="cash-weeks"><h3>주별 예상 <span class="meta">${pj.weeks.length ? `${md(pj.weeks[0]!.from)} ~ ${md(pj.weeks[pj.weeks.length - 1]!.to)} · ${pj.weeks.length}주` : ""}</span></h3>${table(["주", "입금(확정)|n", "출금(확정)|n", "주말 잔액(확정)|n", "크게 움직이는 것"], pj.weeks.map((w, i) =>
  `<tr id="r-fw-w${i}" class="row-click" data-proof="week-${i}"><td>${md(w.from)} ~ ${md(w.to)}</td><td class="n">${amt(w.in)}${w.expIn ? `<span class="sub">예상 ${signedAmt(w.expIn)}</span>` : ""}</td><td class="n">${amt(w.out)}${w.expOut ? `<span class="sub">예상 ${signedAmt(-w.expOut)}</span>` : ""}</td><td class="n${i === pj.weeks.reduce((k, v, j, a) => (v.end < a[k]!.end ? j : k), 0) && pj.weeks.some((v) => v.end !== w.end) ? " is-low" : ""}"${w.endExp !== w.end ? ` title="예상 포함 ${wonT(w.endExp)} · 누르면 근거"` : ""}>${amt(w.end)}</td>${((t) => `<td class="c-big" title="${t}">${t}</td>`)(bigMoves(m, st, w.from, w.to))}</tr>`))}
</div>${weekSide(m, st, pj.weeks[0])}</div>
${cashLine(pj.low, m.minCash, pj.payTotal, m.fourWeeks.payDate, unreadNote(m), !m.fourWeeks.noBalance)}
<details class="more cash-more" id="r-o-cash-more"><summary>자세히 · 가장 적은 날·최소 보유현금, 이번 금요일 출금, 계좌 잔액, 미지급금, 카드 확정 대기, 매월 자금</summary><div class="cash-more-b">
<p id="r-fw-low">가장 적은 날 ${day(pj.low.date)} <strong>${wonT(pj.low.balance)}</strong>(확정분).${lowSpare ? ` ${lowSpare}.` : ""}${m.fourWeeks.expected.length ? ` 예상까지 반영하면 ${day(pj.lowExp.date)} ${wonT(pj.lowExp.balance)}.` : ""}</p>
${expectedBlock(m)}

<h3 id="r-pay-h">이번 금요일 출금 · ${day(m.fourWeeks.payDate)}</h3>
<p class="meta">체크를 풀면 대표 보고와 4주 잔액에서 빠집니다. 인트라넷 지급요청서와 대조: 요청서 없음 ${cnt(m.payouts.filter((x) => !x.request && !x.manual).length)}건, 금액 불일치 ${cnt(m.payouts.filter((x) => x.request && x.request.amount !== x.amount).length)}건.</p>
${table(["", "거래처 · 내용", "지급 요청", "금액(원)|n", ""], m.payouts.map((x) => row(m, `pay-${x.id}`,
  `<td class="chk"><input type="checkbox" data-pay="${esc(x.id)}"${x.checked ? " checked" : ""} aria-label="${esc(x.client)} 출금"></td><td>${esc(x.client)}${x.request ? `<span class="sub">${esc(x.request.reason)}</span>` : ""}</td><td>${requestCell(m, x)}</td><td class="n">${amt(x.amount)}</td><td class="n">${evBtn(m, `pay-${x.id}`)}</td>`, 5)).concat(fridayTransfers(m).map((t) =>
  `<tr class="pay-transfer"><td></td><td>${esc(t.from)} → ${esc(t.to)}<span class="sub">통장 간 이체 · 합계에 안 넣음</span></td><td></td><td class="n">${amt(t.amount)}</td><td></td></tr>`)),
  `<tr id="r-pay"><td></td><th colspan="2">출금 예정 합계${unreadNote(m)}</th><td class="n">${amt(pj.payTotal)}</td><td></td></tr>`)}${m.unreadRequests.length ? `
<h3 id="r-unread">금액을 읽지 못한 지급 요청 <span class="meta">합계·잔액에 안 넣음 · 인트라넷에서 금액 확인</span></h3>
${table(["요청일", "거래처 · 내용", "금액(원)|n"], m.unreadRequests.map((q) =>
  `<tr id="r-unread-${esc(q.id)}"><td>${md(q.date)}</td><td>${esc(q.client)}<span class="sub">${esc([q.reason, q.requester].filter(Boolean).join(" · "))}</span></td><td class="n">모름<span class="sub">${esc(q.raw) || "빈 칸"}</span></td></tr>`))}` : ""}
${m.unplannedRequests.length ? `<h3 id="r-req">자금계획에 없는 지급 요청 <span class="meta">체크한 것만 금요일 출금에 더함</span></h3>
${table(["", "요청일", "거래처 · 내용", "금액(원)|n"], m.unplannedRequests.map((q) =>
  `<tr id="r-req-${esc(q.id)}"><td class="chk"><input type="checkbox" data-req="${esc(q.id)}"${st.added.has(q.id) ? " checked" : ""} aria-label="${esc(q.client)} 더하기"></td><td>${md(q.date)}</td><td>${esc(q.client)}<span class="sub">${esc([q.reason, q.requester].filter(Boolean).join(" · "))}</span></td><td class="n">${amt(q.amount)}</td></tr>`))}` : `<p class="meta" id="r-req">자금계획에 없는 지급 요청은 없습니다.</p>`}

<h3 id="r-acct-h">오늘 계좌 잔액</h3>
${table(["계좌", "잔액(원)|n", ""], m.accounts.map((a) => row(m, `acct-${a.id}`, `<td>${esc(a.bank)} ${esc(a.name)}</td><td class="n">${amt(a.balance)}</td><td class="n">${evBtn(m, `acct-${a.id}`)}</td>`, 3)),
  `<tr id="r-acct"><th>합계</th><td class="n">${amt(m.fourWeeks.opening)}</td><td></td></tr>`)}

${m.unplannedPayables?.length ? `<h3 id="r-ap">자금계획에 없는 미지급금 <span class="meta">4주 전망에 안 들어 있음</span></h3>
<p class="meta">거래처 장부 채무(외상매입금·미지급금) 중 자금계획에 지급이 잡히지 않은 금액만 보입니다(거래처코드 기준, 장부 잔액 − 자금계획 지급)${m.planUntil ? `. 자금계획은 ${+m.planUntil.slice(0, 4)}년 ${+m.planUntil.slice(5, 7)}월까지 받은 것으로 계산` : ""}. 지급할 금액이면 위하고 자금계획에 넣으세요.</p>
${table(["거래처", "자금계획에 없는 금액|n"], m.unplannedPayables.map((x) =>
  `<tr id="r-ap-${esc(x.id)}"><td>${esc(x.client)}<span class="sub">장부 잔액 ${amt(x.balance)} − 자금계획 ${amt(x.planned)}</span></td><td class="n"><b>${amt(x.gap)}</b></td></tr>`),
  `<tr><th>합계 ${cnt(m.unplannedPayables.length)}곳</th><td class="n">${amt(m.unplannedPayables.reduce((a, x) => a + x.gap, 0))}</td></tr>`)}` : `<p class="meta" id="r-ap">장부의 미지급금은 모두 자금계획에 지급이 잡혀 있습니다.</p>`}

${cardWaitBlock(m)}

<details class="more" id="r-o-flow"><summary>매월 자금 (${month(m.asOf.slice(0, 7))}까지 실제, 그 뒤 자금계획)</summary>
${table(["달", "입금|n", "출금|n", "월말 잔액|n"], allFlows.map((f) =>
  `<tr id="r-flow-${f.month}"><td>${monthCell(f, y)}${pend(f.complete)}${f.deposit ? ` <span class="meta">정기예금 ${f.deposit > 0 ? "예치" : "해지"} ${amt(Math.abs(f.deposit))}</span>` : ""}</td><td class="n">${amt(f.in)}</td><td class="n">${amt(f.out)}</td><td class="n">${amt(f.end)}</td></tr>`))}
<p class="meta">보통예금과 정기예금 사이에 옮긴 금액(예치·해지)은 입금·출금에 반영하지 않고 달 옆에 따로 적었습니다.</p>
</details>
</div></details>
</section>`)}

${opart("in", `<section class="doc-sec" id="r-o-in"><h2 class="vh">입금 예정</h2>
<h3 class="vh">입금 예정</h3>
${(() => { const up = (m.fourWeeks.plan ?? []).filter((p) => p.kind === "들어옴").sort((a, b) => a.date.localeCompare(b.date));
  const rows = [...[...m.overdue].sort((a, b) => b.daysLate - a.daysLate).map((r) => `<tr id="r-ar-${esc(r.id)}" class="row-click"><td>${esc(r.client)}</td><td class="d" data-l="약속일">${md(r.dueDate)}</td><td class="n" data-l="금액">${amt(r.amount)}</td><td class="n${isLongLate(r) ? " bad" : ""}" data-l="경과일">${cnt(r.daysLate)}일</td><td class="n">${evBtn(m, `ar-${r.id}`)}</td></tr>${evRow(m, `ar-${r.id}`, 5)}`),
    ...up.map((p, i) => `<tr id="r-in-up${i}"><td>${esc(p.label)}<span class="sub">자금계획</span></td><td class="d" data-l="약속일">${md(p.date)}</td><td class="n" data-l="금액">${amt(p.amount)}</td><td class="n" data-l="경과일">아직</td><td></td></tr>`)];
  return table(["거래처", "약정일", "금액(원)|n", "경과일|n", ""], rows.length ? rows : [`<tr><td colspan="5" class="meta">입금 예정이 없습니다.</td></tr>`], `<tr id="r-ar"><th colspan="2">지난 것 ${cnt(m.overdue.length)}건 · 4주 안 ${cnt(up.length)}건</th><td class="n">${amt(sum(m.overdue) + up.reduce((a, p) => a + p.amount, 0))}</td><td colspan="2"></td></tr>${ageRow(m.overdue)}`); })()}
<p class="meta">약속일이 지난 외상매출금(분개장 · 자금계획 날짜)을 먼저, 그다음 4주 안 자금계획 입금을 적었습니다. 약속일이 ${LATE_DAYS}일 넘게 지난 것은 굵게(대표 보고 「${LATE_DAYS}일 넘게 연체」와 같은 기준).</p>
${m.collection?.length ? `<details class="more" id="r-o-coll"><summary>거래처별 입금까지 걸린 날 (올해 다 받은 매출 ${cnt(m.collection.reduce((a, c) => a + c.count, 0))}건)</summary>
<p class="meta">매출일부터 그 매출을 다 받은 날까지(금액으로 가중한 평균). 자금계획에 없는 미수는 이 거래처 평균(받은 기록 2건 이상)으로, 기록이 입력하면 회사 평균으로 예상 입금일을 잡습니다. ${AR_DAYS}일보다 늦는 곳은 굵게.</p>
${table(["거래처", "건수|n", "입금액|n", "평균|n", "가장 늦음|n"], m.collection.map((c) =>
  `<tr id="r-coll-${esc(c.id)}"><td>${esc(c.client)}</td><td class="n">${cnt(c.count)}</td><td class="n">${amt(c.amount)}</td><td class="n">${c.avgDays > AR_DAYS ? `<b>${cnt(c.avgDays)}일</b>` : `${cnt(c.avgDays)}일`}</td><td class="n">${cnt(c.maxDays)}일</td></tr>`))}
</details>` : ""}

${m.extra?.scorecard ? `<details class="more" id="r-o-score"><summary>거래처별 회수 성적표 (올해 매출·회수일·남은 외상매출금)</summary><p class="meta">올해 매출은 부가세를 제외한 장부 매출이고, 다 받은 금액과 남은 외상매출금은 부가세를 더한 청구 금액입니다(작년에 발행해 올해 받은 것 포함).</p>${m.extra.scorecard}</details>` : ""}

</section>`)}

${opart("client", clientPart(m))}

${opart("req", requestPart(m))}

${opart("pl", `<section class="doc-sec" id="r-o-sales"><h2 class="vh">매출·이익</h2>
<p id="r-sales" class="big">${month(s.month)} 매출 ${wonT(s.sales)}${pend(s.complete)}</p>
<div id="r-o-profit">
<h3>이익</h3>
${profitTable(p, false)}
<p class="meta">모든 숫자는 위하고 장부(원장) 값 그대로이고 추정·보정하지 않습니다. 비용은 매입 계산서가 장부에 반영된 만큼이라, 당월과 전월은 '잠정'(비용 입력 진행 중)입니다${m.prevMonth?.provisional ? `(${month(m.prevMonth.month)} 이익 ${wonT(m.prevMonth.profit)}도 잠정)` : ""}. ${p.depreciationYear > 0 ? `감가상각비는 장부에 반영된 ${wonT(p.depreciationYear)}.` : "감가상각비는 올해 장부에 아직 없습니다(결산 때 반영)."}</p>
${reconBlock(m)}
${unbookedBlock(m)}
</div>
<h3 id="r-inv">계산서 낼 것</h3>
<p class="meta">행사일이 지났는데 장부 매출이 견적보다 적은 진행 중 프로젝트(장부 기준). 금액 = 인트라넷 견적 − 장부 매출. 행사 뒤 ${INVOICE_DAYS}일 안이거나 계산서가 다른 곳에 들어간 것은 아래에 따로 둡니다.</p>
${s.invoicesDue.length ? table(["일자", "거래처", "금액(원)|n"], s.invoicesDue.map((v) => invoiceTr(v))) : `<p>없습니다.</p>`}
${s.invoicesOther?.length ? `<h4>미발행으로 세지 않은 것 ${cnt(s.invoicesOther.length)}건</h4>${table(["일자", "거래처", "금액(원)|n"], s.invoicesOther.map((v) => invoiceTr(v, NOT_DUE_LABEL[v.why])))}` : ""}
<h3 id="r-o-team">팀별 실적</h3>
${teamSection(m)}
<h3 id="r-inout">${month(lm.month)} 입금·출금${pend(lm.complete)}</h3>
${table(["내용", "금액(원)|n", ""], [
  ...lm.inItems.map((x) => row(m, `in-${x.id}`, `<td>입금 · ${esc(x.label)}</td><td class="n">${amt(x.amount)}</td><td class="n">${evBtn(m, `in-${x.id}`)}</td>`, 3)),
  ...lm.outItems.map((x) => row(m, `out-${x.id}`, `<td>나감 · ${esc(x.label)}</td><td class="n">${amt(x.amount)}</td><td class="n">${evBtn(m, `out-${x.id}`)}</td>`, 3)),
], `<tr><th>입금 합계</th><td class="n">${amt(lm.inTotal)}</td><td></td></tr><tr><th>출금 합계</th><td class="n">${amt(lm.outTotal)}</td><td></td></tr>${lm.deposit ? `<tr><th>정기예금 ${lm.deposit > 0 ? "예치" : "해지"}(위 합계에 없음)</th><td class="n">${amt(Math.abs(lm.deposit))}</td><td></td></tr>` : ""}`)}
<details class="more" id="r-cost"><summary>비용 계정별 ${cnt(m.costAccounts.length)}개 (세목은 펼쳐 봄)</summary>
${table(["계정과목", `${p.month.label}|n`, `${p.ytd.label}|n`, ""], m.costAccounts.map((c) => {
  const r = `acc-${c.code}`;
  const btn = c.subs.length ? `<button type="button" class="ev-btn" data-ev="${esc(r)}" aria-expanded="false">세목 ${c.subs.length}</button>` : "";
  const subs = c.subs.length ? `<tr class="ev-row" id="ev-${esc(r)}" hidden><td colspan="4"><table class="ev"><thead><tr><th>세목</th><th class="n">${esc(p.month.label)}</th><th class="n">${esc(p.ytd.label)}</th></tr></thead><tbody>${c.subs.map((x) => `<tr id="r-acc-${esc(x.code)}${x.code === c.code ? "-self" : ""}"><td>${esc(x.code)} ${esc(x.name)}</td><td class="n">${amt(x.month)}</td><td class="n">${amt(x.ytd)}</td></tr>`).join("")}</tbody></table></td></tr>` : "";
  return `<tr id="r-${esc(r)}"><td>${esc(c.name)}<span class="sub">${esc(c.code)}</span></td><td class="n">${amt(c.month)}</td><td class="n">${amt(c.ytd)}</td><td class="n">${btn}</td></tr>${subs}`;
}), `<tr><th>비용 합계</th><td class="n">${amt(m.costAccounts.reduce((a, c) => a + c.month, 0))}</td><td class="n">${amt(m.costAccounts.reduce((a, c) => a + c.ytd, 0))}</td><td></td></tr>`)}
</details>
<details class="more"><summary>거래처별 매출·매입</summary>
<div class="two">
<div><h3>거래처별 매출</h3>${table(["거래처", `${m.trades.monthLabel}|n`, `${m.trades.ytdLabel}|n`], m.trades.sales.map((t) => `<tr id="r-sale-${esc(t.id)}"><td>${esc(t.client)}</td><td class="n">${amt(t.month)}</td><td class="n">${amt(t.ytd)}</td></tr>`))}</div>
<div><h3>거래처별 매입</h3>${table(["거래처", `${m.trades.monthLabel}|n`, `${m.trades.ytdLabel}|n`], m.trades.purchases.map((t) => `<tr id="r-buy-${esc(t.id)}"><td>${esc(t.client)}</td><td class="n">${amt(t.month)}</td><td class="n">${amt(t.ytd)}</td></tr>`))}</div>
</div>
</details>
${m.extra?.entryLag ? `<details class="more" id="r-o-lag"><summary>장부 입력 지연 안내 (당월·전월 숫자가 왜 잠정인가, 언제쯤 다 들어오나)</summary>${m.extra.entryLag}</details>` : ""}
${m.extra?.breakeven ? `<details class="more" id="r-o-bep"><summary>손익분기 매출 (한 달에 얼마를 팔아야 판관비를 내고 남는가)</summary>${m.extra.breakeven}</details>` : ""}
</section>`)}

${opart("proj", `<section class="doc-sec" id="r-o-proj"><h2 class="vh">프로젝트</h2>
${yearSeg}<div class="pyear-pane" data-pyear-pane="cur" data-how="${esc(PROJ_HOW)}"${py === "prev" ? " hidden" : ""}>
${teamGoalForm(m)}
${ftWrap("proj", { hint: "행을 누르면 근거가 옆에 열립니다", ph: "번호·이름·거래처", sort: ["rate", 1], chips: [{ k: "all", label: "전부", n: projRows.length }, { k: "run", label: "진행 중", n: projRows.filter((q) => !q.x.done).length }, { k: "done", label: "완료", n: projRows.filter((q) => q.x.done).length }, { k: "low", label: "수익률 10% 아래", n: projRows.filter((q) => q.r.ledger != null && q.r.ledger < 10).length }], group: { label: "팀", options: m.teams.filter((t) => projRows.some((q) => q.x.teamId === t.id)).map((t) => [t.id, t.name] as [string, string]) }, find: "번호·이름·거래처·팀", limit: 30, stack: true },
  table([ftSort("번호", "code", 1), ftSort("프로젝트", "name", 1), ftSort("팀", "team", 1), ftSort("상태", "st", 1), `${ftSort("매출", "rev")}|n`, `${ftSort("장부 원가", "cost")}|n`, `${ftSort("수익률", "rate")}|n`, `${ftSort("예산", "bud")}|n`, `${ftSort("남은 예산", "left")}|n`, ""], projRows.map(({ x, r, b, bad, score }) => {
  const st = x.done ? "완료" : "진행 중";
  const flag = bad ? `<span class="bad">손실</span>` : "";
  const left = !hasBudget(x) || x.done ? "—" : x.leadDone ? `—<span class="sub">팀장 승인</span>` : amt(b.remain, "모름");
  const k = [x.done ? "done" : "run", ...(score > 0 ? ["watch"] : []), ...(bad ? ["loss"] : []), ...(r.ledger != null && r.ledger < 10 ? ["low"] : [])];
  return `<tr id="r-proj-${esc(x.id)}" class="row-click"${ftAttrs({ k, g: x.teamId, q: `${x.name} ${x.id} ${x.client} ${teamName(m, x.teamId)}`, s: { code: x.id, name: x.name, team: teamName(m, x.teamId), st: (x.done ? 10 : 0) + (bad ? 0 : 1), rev: x.actualRevenue, cost: x.actualCost, rate: r.ledger, bud: hasBudget(x) ? budgetOf(x) : null, left: hasBudget(x) && !x.done && !x.leadDone ? b.remain : null } })}><td class="c-code">${esc(x.id)}</td><td class="c-name">${esc(x.name)}<span class="sub">${esc(x.client)}</span>${x.prior ? `<span class="sub">작년 매출 ${amt(x.prior.revenue)} · 원가 ${amt(x.prior.cost)} (예산·수익률에 더함)</span>` : ""}</td><td class="c-team" data-l="팀">${esc(teamName(m, x.teamId) || "—")}</td><td class="c-st" data-l="상태">${st}${flag ? `<span class="sub">${flag}</span>` : ""}</td><td class="n" data-l="매출">${amt(x.actualRevenue)}</td><td class="n" data-l="장부 원가">${amt(x.actualCost)}</td><td class="n" data-l="수익률"><span class="${bad ? "bad" : ""}">${pctPt(r.ledger)}</span></td><td class="n" data-l="예산" title="${esc(x.estBudget != null && x.estBudget > x.planCost ? `${x.estHow ?? "사전견적 × 원가율"}, 실행가 ${wonT(x.planCost)}` : `실행가 ${wonT(x.planCost)}${x.estBudget != null ? ` (사전견적 × 원가율 ${wonT(x.estBudget)}보다 큼)` : ""}`)}">${hasBudget(x) ? amt(budgetOf(x)) : "—"}<span class="sub">${x.estBudget != null && x.estBudget > x.planCost ? "사전견적 × 원가율" : "실행가"}</span></td><td class="n" data-l="남은 예산"${x.requested ? ` title="요청 ${wonT(x.requested)}"` : ""}>${left}${x.requested || x.requestUnknown ? `<span class="sub">요청 ${amt(x.requested)}${unknownNote(x.requestUnknown ?? 0)}</span>` : ""}</td><td class="n c-ev">${evBtn(m, `proj-${x.id}`)}</td></tr>${evRow(m, `proj-${x.id}`, 10)}`;
}), `<tr class="ft-total"><th colspan="4">합계 <span data-ft-n></span>건</th><td class="n"><span data-ft-sum="rev"></span>원</td><td class="n"><span data-ft-sum="cost"></span>원</td><td colspan="4"></td></tr>`))}
${gapOwn(m)}
${m.extra?.stages ? `<details class="more" id="r-o-stage"><summary>프로젝트 진행 단계 · 멈춘 곳</summary>${m.extra.stages}</details>` : ""}
${m.extra?.backlog ? `<details class="more" id="r-o-backlog"><summary>수주 잔고 (견적 중 아직 매출로 잡히지 않은 금액 · 참고)</summary>${m.extra.backlog}</details>` : ""}
</div>${prevPane}
</section>`)}

${opart("check", `<section class="doc-sec" id="r-o-check"><h2 class="vh">정합성 점검</h2>
<p class="meta no-print">점검 줄을 고르면 오른쪽에서 바로 처리합니다. 장부는 바뀌지 않고, 「직접 정한 것」에서 되돌립니다.</p>
<div class="chk-md md-cols">${ftWrap("check", { chips: [{ k: "issue", label: "검토할 것", n: fails.length + unknowns.length }, { k: "fail", label: "불일치", n: fails.length }, { k: "unknown", label: "미확인", n: unknowns.length }, ...(mineChecks.length ? [{ k: "mine", label: "직접 정한 것", n: mineChecks.length }] : []), { k: "ok", label: "통과", n: oks.length }, { k: "all", label: "전체", n: m.checks.length }], def: fails.length + unknowns.length ? "issue" : "all", find: "점검 이름·내용", limit: 200, stack: true },
  table([ftSort("상태", "st", 1), ftSort("점검 항목", "title", 1), "내용|c-note", `${ftSort("걸린 건", "n")}|n`], [...fails, ...unknowns, ...mineChecks, ...oks].map(checkTr)))}<aside class="chk-detail no-print" aria-live="polite"></aside></div>
<dialog id="fix-dialog" class="fix-dialog"></dialog>
</section>`)}
</article>`;
}
