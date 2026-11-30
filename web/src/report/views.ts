// 보고 화면 다섯 개의 HTML. 모두 ReportModel 하나만 받아 그린다(가짜든 실제든).
// 본인 화면 항목에는 id="r-<ref>"가 붙고, 대표·팀장 보고의 숫자·글자는 #own/<ref> 로 이어진다.
import type { ReportModel } from "./model";
import { projectBudget, projectRates, profitOf, rate, sum } from "./derive";
import { day, esc, md, month, pct, ratio, won } from "./format";

import { eventsText, monthCell, payoutsOf, pend, profitTable, projection, requestCell, table, teamName, type ViewState } from "./docs";
export { payoutsOf, projection, renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, type ViewState } from "./docs";

// ───────── 본인 확인표: 모든 숫자 + 근거 전표 + 조언 ─────────

function evBtn(m: ReportModel, r: string) {
  const n = m.evidence[r]?.length ?? 0;
  return n ? `<button type="button" class="ev-btn" data-ev="${esc(r)}" aria-expanded="false">전표 ${n}줄</button>` : "";
}
function evRow(m: ReportModel, r: string, cols: number) {
  const ls = m.evidence[r];
  if (!ls?.length) return "";
  const body = ls.map((l) => `<tr><td>${md(l.date)}</td><td>${esc(l.no)}</td><td>${esc(l.account)}<span class="sub">${esc([l.client, l.memo].filter(Boolean).join(" · "))}</span></td><td class="n">${won(l.amount)}</td></tr>`).join("");
  return `<tr class="ev-row" id="ev-${esc(r)}" hidden><td colspan="${cols}"><table class="ev"><thead><tr><th>날</th><th>전표</th><th>계정 · 내용</th><th class="n">금액</th></tr></thead><tbody>${body}</tbody><tfoot><tr><th colspan="3">합계</th><td class="n">${won(ls.reduce((a, l) => a + l.amount, 0))}</td></tr></tfoot></table></td></tr>`;
}
/** 본인 표의 한 줄: id 를 달고, 근거 전표가 있으면 바로 아래 펼칠 줄을 붙인다. */
const row = (m: ReportModel, r: string, cells: string, cols: number) => `<tr id="r-${esc(r)}">${cells}</tr>${evRow(m, r, cols)}`;
const own = (r: string, html: string) => `<a class="ref" href="#own/${esc(r)}">${html}</a>`;

export function renderOwn(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  const y = m.asOf.slice(0, 4);
  const s = m.monthSales, lm = m.lastMonth, p = m.profit;
  const toc = [["o-advice", "조언"], ["o-cash", "자금"], ["o-sales", "매출·매입"], ["o-profit", "이익"], ["o-team", "팀"], ["o-proj", "프로젝트"], ["o-flow", "달마다 자금"], ["o-check", "점검"]];
  const st3 = { ok: "통과", fail: "어긋남", unknown: "확인 못 함" } as const;
  const allFlows = [...m.yearMonths, ...m.sixMonths, ...m.nextYear].filter((f, i, a) => a.findIndex((g) => g.month === f.month) === i);
  const sortedProjects = [...m.projects].sort((a, b) => a.teamId.localeCompare(b.teamId) || a.id.localeCompare(b.id));

  return `<article class="doc own"><header class="paper-head"><div class="paper-title"><p class="paper-co">${m.sample ? "(시안·가짜 숫자) " : ""}${esc(m.company)}</p><h1>본인 확인표</h1></div></header>
<dl class="paper-meta"><div><dt>기준일</dt><dd>${m.asOf}</dd></div><div><dt>금액 단위</dt><dd>원</dd></div><div><dt>계산</dt><dd>이 브라우저 안에서만</dd></div></dl>
<nav class="toc no-print">${toc.map(([id, l]) => `<a href="#own/${id}">${l}</a>`).join("")}</nav>

<section class="doc-sec" id="r-o-advice"><h2>조언</h2><ol class="advice">${m.advice.map((a) => `<li>${esc(a.text)} <span class="meta">${a.figure === null ? own(a.ref, "근거 보기") : `근거 ${own(a.ref, `${won(a.figure)}원`)}`}</span></li>`).join("")}</ol></section>

<section class="doc-sec" id="r-o-cash"><h2>자금</h2>
<h3>오늘 계좌 잔액</h3>
${table(["계좌", "잔액(원)|n", ""], m.accounts.map((a) => row(m, `acct-${a.id}`, `<td>${esc(a.bank)} ${esc(a.name)}</td><td class="n">${won(a.balance)}</td><td class="n">${evBtn(m, `acct-${a.id}`)}</td>`, 3)),
  `<tr id="r-acct"><th>합계</th><td class="n">${won(m.fourWeeks.opening)}</td><td></td></tr>`)}

<h3 id="r-pay-h">이번 금요일 출금 · ${day(m.fourWeeks.payDate)}</h3>
<p class="meta">체크를 풀면 대표 보고와 4주 잔액에서 빠집니다.</p>
<p class="meta">자금계획의 출금을 인트라넷 지급요청서와 대조했습니다. 요청서 없음 ${m.payouts.filter((x) => !x.request).length}건, 금액 다름 ${m.payouts.filter((x) => x.request && x.request.amount !== x.amount).length}건.</p>
${table(["", "거래처 · 내용", "지급 요청", "금액(원)|n", ""], m.payouts.map((x) => row(m, `pay-${x.id}`,
  `<td class="chk"><input type="checkbox" data-pay="${esc(x.id)}"${x.checked ? " checked" : ""} aria-label="${esc(x.client)} 출금"></td><td>${esc(x.client)}${x.request ? `<span class="sub">${esc(x.request.reason)}</span>` : ""}</td><td>${requestCell(m, x)}</td><td class="n">${won(x.amount)}</td><td class="n">${evBtn(m, `pay-${x.id}`)}</td>`, 5)),
  `<tr id="r-pay"><td></td><th colspan="2">나갈 돈 합계</th><td class="n">${won(pj.payTotal)}</td><td></td></tr>`)}

<h3 id="r-req">자금계획에 없는 지급 요청</h3>
<p class="meta">체크한 것만 이번 금요일 출금에 더합니다.</p>
${m.unplannedRequests.length ? table(["", "요청일", "거래처 · 내용", "금액(원)|n"], m.unplannedRequests.map((q) =>
  `<tr id="r-req-${esc(q.id)}"><td class="chk"><input type="checkbox" data-req="${esc(q.id)}"${st.added.has(q.id) ? " checked" : ""} aria-label="${esc(q.client)} 더하기"></td><td>${md(q.date)}</td><td>${esc(q.client)}<span class="sub">${esc([q.reason, q.requester].filter(Boolean).join(" · "))}</span></td><td class="n">${won(q.amount)}</td></tr>`)) : `<p>없습니다.</p>`}

<h3>앞으로 4주</h3>
${table(["주", "들어올|n", "나갈|n", "주말 잔액|n"], pj.weeks.map((w, i) =>
  `<tr id="r-fw-w${i}"><td>${md(w.from)}~${md(w.to)}</td><td class="n">${won(w.in)}${w.expIn ? `<span class="sub">예상 +${won(w.expIn)}</span>` : ""}</td><td class="n">${won(w.out)}${w.expOut ? `<span class="sub">예상 −${won(w.expOut)}</span>` : ""}</td><td class="n"><b>${won(w.end)}</b>${w.endExp !== w.end ? `<span class="sub">예상 포함 ${won(w.endExp)}</span>` : ""}</td></tr>`))}
<p id="r-fw-low">가장 적은 날 ${day(pj.low.date)} <strong>${won(pj.low.balance)}원</strong>(확정분: 자금계획과 위 금요일 출금). 최소 보유현금 ${won(m.minCash)}원을 빼면 여유 <strong>${won(pj.low.balance - m.minCash)}원</strong>. 예상까지 넣으면 ${day(pj.lowExp.date)} ${won(pj.lowExp.balance)}원.</p>
<h3 id="r-exp">예상 금액(잔액에 안 넣음)</h3>
<p class="meta">자금계획에 아직 없는 프로젝트 지급·입금 예상. 대표 보고에는 "예상까지" 작은 글씨로만 나갑니다.</p>
${m.fourWeeks.expected.length ? table(["날", "내용", "금액(원)|n"], m.fourWeeks.expected.map((e) =>
  `<tr id="r-exp-${esc(e.id)}"><td>${md(e.date)}</td><td>${e.kind} · ${esc(e.label)}</td><td class="n">${e.kind === "나감" ? "−" : "+"}${won(e.amount)}</td></tr>`)) : `<p>없습니다.</p>`}

<h3 id="r-ar">약속일 지난 미수금</h3>
${table(["거래처", "약속일", "금액(원)|n", ""], m.overdue.map((r) => row(m, `ar-${r.id}`,
  `<td>${esc(r.client)}<span class="sub">${r.daysLate}일 지남</span></td><td>${md(r.dueDate)}</td><td class="n">${won(r.amount)}</td><td class="n">${evBtn(m, `ar-${r.id}`)}</td>`, 4)),
  `<tr><th colspan="2">합계</th><td class="n">${won(sum(m.overdue))}</td><td></td></tr>`)}
</section>

<section class="doc-sec" id="r-o-sales"><h2>매출·매입</h2>
<p id="r-sales" class="big">${month(s.month)} 매출 ${won(s.sales)}원 ${s.target ? `<span class="meta">/ 목표 ${won(s.target)}원 · ${ratio(s.sales, s.target)}%</span>` : ""}${pend(s.complete)}</p>
<h3>계산서 낼 것</h3>
${table(["날", "거래처", "금액(원)|n"], s.invoicesDue.map((v) => `<tr id="r-inv-${esc(v.id)}"><td>${md(v.date)}</td><td>${esc(v.client)}</td><td class="n">${v.amount == null ? "견적 없음" : won(v.amount)}</td></tr>`))}
<div class="two">
<div><h3>거래처별 매출</h3>${table(["거래처", `${m.trades.monthLabel}|n`, `${m.trades.ytdLabel}|n`], m.trades.sales.map((t) => `<tr id="r-sale-${esc(t.id)}"><td>${esc(t.client)}</td><td class="n">${won(t.month)}</td><td class="n">${won(t.ytd)}</td></tr>`))}</div>
<div><h3>거래처별 매입</h3>${table(["거래처", `${m.trades.monthLabel}|n`, `${m.trades.ytdLabel}|n`], m.trades.purchases.map((t) => `<tr id="r-buy-${esc(t.id)}"><td>${esc(t.client)}</td><td class="n">${won(t.month)}</td><td class="n">${won(t.ytd)}</td></tr>`))}</div>
</div>
<h3 id="r-inout">${month(lm.month)} 들어오고 나간 돈${pend(lm.complete)}</h3>
${table(["내용", "금액(원)|n", ""], [
  ...lm.inItems.map((x) => row(m, `in-${x.id}`, `<td>들어옴 · ${esc(x.label)}</td><td class="n">${won(x.amount)}</td><td class="n">${evBtn(m, `in-${x.id}`)}</td>`, 3)),
  ...lm.outItems.map((x) => row(m, `out-${x.id}`, `<td>나감 · ${esc(x.label)}</td><td class="n">${won(x.amount)}</td><td class="n">${evBtn(m, `out-${x.id}`)}</td>`, 3)),
], `<tr><th>들어온 합계</th><td class="n">${won(lm.inTotal)}</td><td></td></tr><tr><th>나간 합계</th><td class="n">${won(lm.outTotal)}</td><td></td></tr>`)}
</section>

<section class="doc-sec" id="r-o-profit"><h2>이익</h2>
${profitTable(p, false)}
<p class="meta">감가상각비 한 해 ${won(p.depreciationYear)}원, 달마다 나눠 뺌.</p>
<h3 id="r-cost">비용 계정별</h3>
<p class="meta">계정과목 단위. 세목은 펼쳐 봅니다.</p>
${table(["계정과목", `${p.month.label}|n`, `${p.ytd.label}|n`, ""], m.costAccounts.map((c) => {
  const r = `acc-${c.code}`;
  const btn = c.subs.length ? `<button type="button" class="ev-btn" data-ev="${esc(r)}" aria-expanded="false">세목 ${c.subs.length}</button>` : "";
  const subs = c.subs.length ? `<tr class="ev-row" id="ev-${esc(r)}" hidden><td colspan="4"><table class="ev"><thead><tr><th>세목</th><th class="n">${esc(p.month.label)}</th><th class="n">${esc(p.ytd.label)}</th></tr></thead><tbody>${c.subs.map((x) => `<tr id="r-acc-${esc(x.code)}"><td>${esc(x.code)} ${esc(x.name)}</td><td class="n">${won(x.month)}</td><td class="n">${won(x.ytd)}</td></tr>`).join("")}</tbody></table></td></tr>` : "";
  return `<tr id="r-${esc(r)}"><td>${esc(c.name)}<span class="sub">${esc(c.code)}</span></td><td class="n">${won(c.month)}</td><td class="n">${won(c.ytd)}</td><td class="n">${btn}</td></tr>${subs}`;
}), `<tr><th>비용 합계</th><td class="n">${won(m.costAccounts.reduce((a, c) => a + c.month, 0))}</td><td class="n">${won(m.costAccounts.reduce((a, c) => a + c.ytd, 0))}</td><td></td></tr>`)}
</section>

<section class="doc-sec" id="r-o-team"><h2>팀별 실적</h2>
${table(m.teams.some((t) => t.targetYtd) ? ["팀", "이번 달 / 목표|n", "올해 / 목표|n", "달성|n"] : ["팀", "이번 달|n", "올해|n", "달성|n"], m.teams.map((t) =>
  `<tr id="r-team-${esc(t.id)}"><td>${esc(t.name)}</td><td class="n">${won(t.actualMonth)}${t.targetMonth ? `<span class="sub">${won(t.targetMonth)}</span>` : ""}</td><td class="n">${won(t.actualYtd)}${t.targetYtd ? `<span class="sub">${won(t.targetYtd)}</span>` : ""}</td><td class="n">${t.targetYtd ? `${ratio(t.actualYtd, t.targetYtd)}%` : "–"}</td></tr>`))}
</section>

<section class="doc-sec" id="r-o-proj"><h2>프로젝트별 예산·수익률</h2>
<p class="meta">예산 = 인트라넷 실행가. 남은 예산 = 예산 − 쓴 돈 − 요청(끝난 프로젝트는 0)이고, 부가세를 더해 자금 전망에 '예상' 지출로 따로 들어갑니다. 끝날 때 예상 원가 = (쓴 돈 + 요청)과 예산 중 큰 쪽. 전표는 매출 +, 원가 −로 보여 합계가 지금까지 이익입니다. 금액 단위 원.</p>
${table(["프로젝트", "계약 · 예산|n", "계획|n", "예상|n", ""], sortedProjects.map((x) => {
  const r = projectRates(x), b = projectBudget(x);
  const bad = r.plan != null && r.expected != null && r.expected < r.plan - 5;
  const state = x.done ? "끝남" : b.over ? `<span class="warn">예산 넘음 ${won(b.over)}</span>` : `남은 예산 ${won(b.remain)}`;
  return row(m, `proj-${x.id}`, `<td>${esc(x.name)}<span class="sub">${esc(x.id)} · ${esc(teamName(m, x.teamId))} · ${esc(x.client)}</span><span class="sub">쓴 돈 ${won(x.actualCost)} · 요청 ${won(x.requested)} · ${state}</span>${x.prior ? `<span class="sub">작년 매출 ${won(x.prior.revenue)} · 원가 ${won(x.prior.cost)} (예산·예상에 더함, 작년 포함 수익률 ${pct(rate(x.actualRevenue + x.prior.revenue, x.actualCost + x.prior.cost))})</span>` : ""}</td><td class="n">${won(x.planRevenue)}<span class="sub">${won(x.planCost)}</span></td><td class="n">${pct(r.plan)}</td><td class="n${bad ? " bad" : ""}">${pct(r.expected)}</td><td class="n">${evBtn(m, `proj-${x.id}`)}</td>`, 5);
}))}
</section>

<section class="doc-sec" id="r-o-flow"><h2>달마다 자금</h2>
<p class="meta">${month(m.asOf.slice(0, 7))}까지는 실제, 그 뒤는 자금계획.</p>
${table(["달", "들어온·올|n", "나간·갈|n", "달말 잔액|n"], allFlows.map((f) =>
  `<tr id="r-flow-${f.month}"><td>${monthCell(f, y)}${pend(f.complete)}</td><td class="n">${won(f.in)}</td><td class="n">${won(f.out)}</td><td class="n">${won(f.end)}</td></tr>`))}
</section>

<section class="doc-sec" id="r-o-check"><h2>정합성 점검</h2>
<ul class="check-list">${m.checks.map((c) => `<li class="check is-${c.status}"><span class="check-state">${st3[c.status]}</span><span class="check-title">${esc(c.title)}</span><span class="check-note">${esc(c.detail)}</span></li>`).join("")}</ul>
</section>
</article>`;
}
