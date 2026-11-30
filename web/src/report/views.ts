// 보고 화면 다섯 개의 HTML. 모두 ReportModel 하나만 받아 그린다(가짜든 실제든).
// 본인 화면 항목에는 id="r-<ref>"가 붙고, 대표·팀장 보고의 숫자·글자는 #own/<ref> 로 이어진다.
import type { MonthFlow, Payout, Project, ReportModel, Team } from "./model";
import { projectFourWeeks, projectRates, profitOf, sum, topBottom, type Projection } from "./derive";
import { PENDING, day, esc, fig, md, month, pct, ratio, ref, won } from "./format";

/** 화면 상태: 본인이 체크로 더한 「자금계획에 없는 지급 요청」. */
export interface ViewState { added: Set<string> }

/** 금요일 출금 = 체크된 출금 + 본인이 더한 지급 요청. */
export function payoutsOf(m: ReportModel, st: ViewState): Payout[] {
  const extra = m.unplannedRequests.map((q) => ({ id: q.id, client: q.client, amount: q.amount, requester: q.requester, checked: st.added.has(q.id) }));
  return [...m.payouts, ...extra];
}
const payRef = (m: ReportModel, id: string) => (m.unplannedRequests.some((q) => q.id === id) ? `req-${id}` : `pay-${id}`);

export const projection = (m: ReportModel, st: ViewState): Projection => projectFourWeeks(m.fourWeeks, payoutsOf(m, st));

const teamName = (m: ReportModel, id: string) => m.teams.find((t) => t.id === id)?.name ?? "";
const pend = (complete: boolean) => (complete ? "" : ` ${PENDING}`);
const lastOf = <T,>(xs: T[]) => xs[xs.length - 1];

function head(kind: string, title: string, m: ReportModel, sub = "") {
  return `<header class="doc-head">
  <p class="doc-kind">${esc(kind)}${m.sample ? ` <span class="sample">시안 · 가짜 숫자</span>` : ""}</p>
  <h1>${esc(title)}</h1>
  <p class="meta">${esc(m.company)} · ${day(m.asOf)} 기준${sub ? ` · ${sub}` : ""}</p>
</header>`;
}
const summary = (items: string[]) => `<section class="glance"><h2>한눈에</h2><ul>${items.map((s) => `<li>${s}</li>`).join("")}</ul></section>`;
const sec = (n: string, title: string, body: string, note = "") =>
  `<section class="doc-sec"><h2><span class="no">${n}</span>${title}</h2>${note ? `<p class="meta">${note}</p>` : ""}${body}</section>`;
const table = (cols: string[], rows: string[], foot = "") =>
  `<table><thead><tr>${cols.map((c) => `<th${c.endsWith("|n") ? ` class="n"` : ""}>${c.replace(/\|n$/, "")}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table>`;

// ───────── 대표 보고: 주간 4가지 ─────────

function weekGlance(m: ReportModel, st: ViewState, pj: Projection): string[] {
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const lastWeek = lastOf(pj.weeks);
  const od = m.overdue, odTotal = sum(od), oldest = [...od].sort((a, b) => b.daysLate - a.daysLate)[0];
  const s = m.monthSales;
  return [
    `이번 금요일 ${day(m.fourWeeks.payDate)}에 ${pays.length}건, ${fig("pay", pj.payTotal)}원이 나갑니다.`,
    pj.low.balance >= 0
      ? `4주 동안 돈이 모자라지 않습니다. 가장 적은 날은 ${day(pj.low.date)} ${fig("fw-low", pj.low.balance)}원, 4주 뒤 ${fig("fw-w3", lastWeek.end)}원입니다.`
      : `<strong>${day(pj.low.date)}에 ${fig("fw-low", -pj.low.balance)}원이 모자랍니다.</strong>`,
    od.length ? `약속일이 지난 미수금이 ${od.length}건 ${fig("ar", odTotal)}원입니다. 가장 오래된 것은 ${ref(`ar-${oldest.id}`, esc(oldest.client))} ${oldest.daysLate}일입니다.` : "약속일이 지난 미수금은 없습니다.",
    `이번 달 매출은 ${fig("sales", s.sales)}원으로 목표의 ${ratio(s.sales, s.target)}%입니다.${pend(s.complete)}`,
  ];
}

function weekSections(m: ReportModel, st: ViewState, pj: Projection): string {
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const s = m.monthSales;
  return [
    sec("1", `이번 금요일 나갈 돈 · ${day(m.fourWeeks.payDate)}`,
      table(["거래처", "금액(원)|n"], pays.map((p) => `<tr><td>${ref(payRef(m, p.id), esc(p.client))}</td><td class="n">${fig(payRef(m, p.id), p.amount)}</td></tr>`),
        `<tr><th>합계 ${pays.length}건</th><td class="n">${fig("pay", pj.payTotal)}</td></tr>`)),
    sec("2", "앞으로 4주 잔액",
      table(["주", "들어올 돈|n", "나갈 돈|n", "주말 잔액|n"], pj.weeks.map((w, i) =>
        `<tr><td>${md(w.from)}~${md(w.to)}</td><td class="n">${won(w.in)}</td><td class="n">${won(w.out)}</td><td class="n">${fig(`fw-w${i}`, w.end)}</td></tr>`)),
      `오늘 잔액 ${fig("acct", m.fourWeeks.opening)}원에서 시작. 가장 적은 날 ${day(pj.low.date)} ${fig("fw-low", pj.low.balance)}원.`),
    sec("3", "약속일 지난 미수금",
      m.overdue.length ? table(["거래처", "금액(원)|n", "지난 날|n"], m.overdue.map((r) =>
        `<tr><td>${ref(`ar-${r.id}`, esc(r.client))}</td><td class="n">${fig(`ar-${r.id}`, r.amount)}</td><td class="n">${r.daysLate}일</td></tr>`),
        `<tr><th>합계</th><td class="n">${fig("ar", sum(m.overdue))}</td><td></td></tr>`) : `<p>없습니다.</p>`),
    sec("4", `이번 달 매출 · ${month(s.month)}`,
      `<p class="big">${fig("sales", s.sales)}원 <span class="meta">/ 목표 ${won(s.target)}원 · ${ratio(s.sales, s.target)}%</span>${pend(s.complete)}</p>` +
      (s.invoicesDue.length ? `<h3>계산서 낼 것</h3>` + table(["날", "거래처", "금액(원)|n"], s.invoicesDue.map((v) =>
        `<tr><td>${md(v.date)}</td><td>${ref(`inv-${v.id}`, esc(v.client))}</td><td class="n">${fig(`inv-${v.id}`, v.amount)}</td></tr>`)) : "")),
  ].join("");
}

// ───────── 대표 보고: 월간에 더하는 4가지 ─────────

const eventsText = (f: MonthFlow) => f.events.map((e) => `${md(e.date)} ${e.kind} ${won(e.amount)}`).join(", ");
/** 표의 달 칸: 다른 해면 "2027년 1월", 대출 상환·세금은 아래 작은 글씨. */
const monthCell = (f: MonthFlow, y: string) => `<span class="nowrap">${month(f.month, y)}</span>${f.events.length ? `<span class="sub">${esc(eventsText(f))}</span>` : ""}`;

function monthGlance(m: ReportModel): string[] {
  const lm = m.lastMonth, six = lastOf(m.sixMonths), p = m.profit;
  const ahead = m.teams.filter((t) => t.actualYtd >= t.targetYtd).map((t) => ref(`team-${t.id}`, esc(t.name)));
  const behind = [...m.teams].filter((t) => t.actualYtd < t.targetYtd).sort((a, b) => a.actualYtd / a.targetYtd - b.actualYtd / b.targetYtd)[0];
  return [
    `${month(lm.month)}에 ${fig("inout", lm.inTotal)}원이 들어오고 ${fig("inout", lm.outTotal)}원이 나갔습니다.${pend(lm.complete)}`,
    six ? `계획대로면 ${month(six.month, m.asOf.slice(0, 4))} 말 잔액은 ${fig(`flow-${six.month}`, six.end)}원입니다.` : "",
    `올해 목표를 넘은 팀: ${ahead.length ? ahead.join(", ") : "없음"}.${behind ? ` 가장 뒤처진 팀은 ${ref(`team-${behind.id}`, esc(behind.name))}(${ratio(behind.actualYtd, behind.targetYtd)}%)입니다.` : ""}`,
    `${p.month.label} 이익 ${fig("profit-month", profitOf(p.month))}원, ${p.ytd.label} 누계 ${fig("profit-ytd", profitOf(p.ytd))}원입니다.${pend(p.ytd.complete)}`,
  ].filter(Boolean);
}

function monthSections(m: ReportModel): string {
  const lm = m.lastMonth, p = m.profit;
  const y = m.asOf.slice(0, 4);
  const items = (xs: { id: string; label: string; amount: number }[], pre: string) =>
    xs.map((x) => `<tr><td>${ref(`${pre}-${x.id}`, esc(x.label))}</td><td class="n">${fig(`${pre}-${x.id}`, x.amount)}</td></tr>`);
  return [
    sec("5", `${month(lm.month)} 들어오고 나간 돈${pend(lm.complete)}`,
      `<div class="two"><div><h3>들어온 돈</h3>${table(["내용", "금액(원)|n"], items(lm.inItems, "in"), `<tr><th>합계</th><td class="n">${fig("inout", lm.inTotal)}</td></tr>`)}</div>` +
      `<div><h3>나간 돈</h3>${table(["내용", "금액(원)|n"], items(lm.outItems, "out"), `<tr><th>합계</th><td class="n">${fig("inout", lm.outTotal)}</td></tr>`)}</div></div>`),
    sec("6", "앞으로 6개월 자금",
      table(["달", "들어올 돈|n", "나갈 돈|n", "달말 잔액|n"], m.sixMonths.map((f) =>
        `<tr><td>${monthCell(f, y)}</td><td class="n">${won(f.in)}</td><td class="n">${won(f.out)}</td><td class="n">${fig(`flow-${f.month}`, f.end)}</td></tr>`)),
      "자금계획 기준. 대출 상환·세금은 달 아래에 적었습니다."),
    sec("7", "팀별 실적",
      table(["팀", "이번 달|n", "올해 누계|n", "목표 대비|n"], m.teams.map((t) =>
        `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td><td class="n">${fig(`team-${t.id}`, t.actualMonth)}</td><td class="n">${fig(`team-${t.id}`, t.actualYtd)}</td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td></tr>`)),
      "금액 단위 원. 목표 대비는 올해 누계 기준."),
    sec("8", "이익",
      profitTable(p, true),
      `감가상각비는 한 해 ${won(p.depreciationYear)}원을 달마다 나눠 뺐습니다.`),
  ].join("");
}

/** 이익 표: 위에서 아래로 읽는 손익 모양(매출 − 비용 − 감가상각 = 이익). 링크면 대표용, 아니면 본인 표(id 붙음). */
function profitTable(p: ReportModel["profit"], link: boolean) {
  const cols = [p.month, p.ytd];
  const keys = ["profit-month", "profit-ytd"];
  const line = (label: string, v: (x: typeof p.month) => number) => `<tr><td>${label}</td>${cols.map((x) => `<td class="n">${won(v(x))}</td>`).join("")}</tr>`;
  const last = cols.map((x, i) => `<td class="n"${link ? "" : ` id="r-${keys[i]}"`}>${link ? fig(keys[i], profitOf(x)) : won(profitOf(x))}</td>`).join("");
  return table(["(원)", ...cols.map((x) => `${esc(x.label)}${x.complete ? "" : "*"}|n`)],
    [line("매출", (x) => x.revenue), line("비용", (x) => x.cost), line("감가상각", (x) => x.depreciation)],
    `<tr><th>이익</th>${last}</tr>`) + (cols.some((x) => !x.complete) ? `<p class="meta">* ${PENDING}</p>` : "");
}

// ───────── 대표 보고: 연간에 더하는 3가지 ─────────

function projRow(m: ReportModel, p: Project) {
  const r = projectRates(p);
  return `<tr><td>${ref(`proj-${p.id}`, esc(p.name))}<span class="sub">${esc(teamName(m, p.teamId))} · ${esc(p.client)}</span></td><td class="n">${fig(`proj-${p.id}`, p.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.expected)}</td></tr>`;
}

function yearGlance(m: ReportModel): string[] {
  const y = m.asOf.slice(0, 4);
  const dec = m.sixMonths.find((f) => f.month === `${y}-12`) ?? lastOf(m.yearMonths);
  const low = [...m.nextYear].sort((a, b) => a.end - b.end)[0];
  const { top, bottom } = topBottom(m.projects, 1);
  return [
    `올해 말 잔액은 계획대로면 ${fig(`flow-${dec.month}`, dec.end)}원입니다.`,
    low ? `내년 상반기 중 잔액이 가장 적은 달은 ${month(low.month, y)}(${fig(`flow-${low.month}`, low.end)}원)입니다.` : "",
    top[0] && bottom[0] ? `가장 잘된 프로젝트는 ${ref(`proj-${top[0].id}`, esc(top[0].name))}(${pct(projectRates(top[0]).expected)}), 가장 안된 것은 ${ref(`proj-${bottom[0].id}`, esc(bottom[0].name))}(${pct(projectRates(bottom[0]).expected)})입니다.` : "",
  ].filter(Boolean);
}

function yearSections(m: ReportModel): string {
  const y = m.asOf.slice(0, 4);
  const { top, bottom } = topBottom(m.projects);
  const pcols = ["프로젝트", "계약(원)|n", "계획|n", "예상|n"];
  return [
    sec("9", `${y}년 달마다 자금`,
      table(["달", "들어온 돈|n", "나간 돈|n", "달말 잔액|n"], m.yearMonths.map((f) =>
        `<tr><td>${month(f.month)}${pend(f.complete)}</td><td class="n">${won(f.in)}</td><td class="n">${won(f.out)}</td><td class="n">${fig(`flow-${f.month}`, f.end)}</td></tr>`),
        `<tr><th>합계</th><td class="n">${won(m.yearMonths.reduce((a, f) => a + f.in, 0))}</td><td class="n">${won(m.yearMonths.reduce((a, f) => a + f.out, 0))}</td><td></td></tr>`)),
    sec("10", "잘된 프로젝트, 안된 프로젝트",
      `<h3>잘된 ${top.length}개</h3>${table(pcols, top.map((p) => projRow(m, p)))}<h3>안된 ${bottom.length}개</h3>${table(pcols, bottom.map((p) => projRow(m, p)))}`,
      "수익률. 예상은 지금까지 쓴 비용에 앞으로 들 비용을 더해 계산했습니다."),
    sec("11", "내년 상반기 자금",
      table(["달", "들어올 돈|n", "나갈 돈|n", "달말 잔액|n"], m.nextYear.map((f) =>
        `<tr><td>${monthCell(f, y)}</td><td class="n">${won(f.in)}</td><td class="n">${won(f.out)}</td><td class="n">${fig(`flow-${f.month}`, f.end)}</td></tr>`)),
      "자금계획 기준."),
  ].join("");
}

export function renderCeoWeek(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  return `<article class="doc">${head("대표 보고 · 주간", "이번 주 돈과 매출", m)}${summary(weekGlance(m, st, pj))}${weekSections(m, st, pj)}</article>`;
}
export function renderCeoMonth(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  return `<article class="doc">${head("대표 보고 · 월간", `${month(m.lastMonth.month)} 보고`, m)}${summary(monthGlance(m))}${weekSections(m, st, pj)}${monthSections(m)}</article>`;
}
export function renderCeoYear(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  return `<article class="doc">${head("대표 보고 · 연간", `${m.asOf.slice(0, 4)}년 보고`, m)}${summary([...yearGlance(m), ...monthGlance(m)])}${weekSections(m, st, pj)}${monthSections(m)}${yearSections(m)}</article>`;
}

// ───────── 팀장 월간: 그 팀 숫자만(자금·다른 팀 없음) ─────────

export function renderTeam(m: ReportModel, teamId: string): string {
  const t: Team | undefined = m.teams.find((x) => x.id === teamId) ?? m.teams[0];
  if (!t) return `<article class="doc"><p>팀 자료가 없습니다.</p></article>`;
  const ps = m.projects.filter((p) => p.teamId === t.id);
  const watch = ps.filter((p) => { const r = projectRates(p); return r.plan != null && r.expected != null && r.expected < r.plan - 5; });
  const picker = `<label class="picker no-print">팀 <select id="team-pick">${m.teams.map((x) => `<option value="${esc(x.id)}"${x.id === t.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`;
  const rows = ps.map((p) => {
    const r = projectRates(p);
    const gap = r.plan != null && r.expected != null ? r.expected - r.plan : null;
    return `<tr><td>${ref(`proj-${p.id}`, esc(p.name))}<span class="sub">${esc(p.client)}</span></td><td class="n">${fig(`proj-${p.id}`, p.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.expected)}</td><td class="n${gap != null && gap < -5 ? " bad" : ""}">${gap == null ? "–" : `${gap > 0 ? "+" : ""}${gap.toFixed(1)}`}</td></tr>`;
  });
  return `<article class="doc">${picker}${head("팀장 보고 · 월간", `${t.name} ${month(m.monthSales.month)} 실적`, m)}
${summary([
  `이번 달 ${fig(`team-${t.id}`, t.actualMonth)}원, 목표의 ${ratio(t.actualMonth, t.targetMonth)}%입니다.${pend(m.monthSales.complete)}`,
  `올해 누계 ${fig(`team-${t.id}`, t.actualYtd)}원, 목표의 ${ratio(t.actualYtd, t.targetYtd)}%입니다.`,
  watch.length ? `계획보다 수익률이 5%p 넘게 낮아질 프로젝트: ${watch.map((p) => ref(`proj-${p.id}`, esc(p.name))).join(", ")}.` : "계획보다 크게 나빠질 프로젝트는 없습니다.",
])}
${sec("1", "실적 대 목표", table(["기간", "실적(원)|n", "목표(원)|n", "달성|n"], [
  `<tr><td>${month(m.monthSales.month)}${pend(m.monthSales.complete)}</td><td class="n">${fig(`team-${t.id}`, t.actualMonth)}</td><td class="n">${won(t.targetMonth)}</td><td class="n">${ratio(t.actualMonth, t.targetMonth)}%</td></tr>`,
  `<tr><td>올해 누계</td><td class="n">${fig(`team-${t.id}`, t.actualYtd)}</td><td class="n">${won(t.targetYtd)}</td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td></tr>`]))}
${sec("2", "팀 프로젝트 수익률", table(["프로젝트", "계약(원)|n", "계획|n", "예상|n", "차이(%p)|n"], rows),
  "예상은 지금까지 쓴 비용에 앞으로 들 비용을 더해 계산했습니다.")}
</article>`;
}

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

  return `<article class="doc own">${head("본인 확인표", "자금·매출·프로젝트 확인", m, "계산은 이 브라우저 안에서만")}
<nav class="toc no-print">${toc.map(([id, l]) => `<a href="#own/${id}">${l}</a>`).join("")}</nav>

<section class="doc-sec" id="r-o-advice"><h2>조언</h2><ol class="advice">${m.advice.map((a) => `<li>${esc(a.text)} <span class="meta">근거 ${own(a.ref, `${won(a.figure)}원`)}</span></li>`).join("")}</ol></section>

<section class="doc-sec" id="r-o-cash"><h2>자금</h2>
<h3>오늘 계좌 잔액</h3>
${table(["계좌", "잔액(원)|n", ""], m.accounts.map((a) => row(m, `acct-${a.id}`, `<td>${esc(a.bank)} ${esc(a.name)}</td><td class="n">${won(a.balance)}</td><td class="n">${evBtn(m, `acct-${a.id}`)}</td>`, 3)),
  `<tr id="r-acct"><th>합계</th><td class="n">${won(m.fourWeeks.opening)}</td><td></td></tr>`)}

<h3 id="r-pay-h">이번 금요일 출금 · ${day(m.fourWeeks.payDate)}</h3>
<p class="meta">체크를 풀면 대표 보고와 4주 잔액에서 빠집니다.</p>
${table(["", "거래처", "요청", "금액(원)|n", ""], m.payouts.map((x) => row(m, `pay-${x.id}`,
  `<td class="chk"><input type="checkbox" data-pay="${esc(x.id)}"${x.checked ? " checked" : ""} aria-label="${esc(x.client)} 출금"></td><td>${esc(x.client)}</td><td>${esc(x.requester)}</td><td class="n">${won(x.amount)}</td><td class="n">${evBtn(m, `pay-${x.id}`)}</td>`, 5)),
  `<tr id="r-pay"><td></td><th colspan="2">나갈 돈 합계</th><td class="n">${won(pj.payTotal)}</td><td></td></tr>`)}

<h3 id="r-req">자금계획에 없는 지급 요청</h3>
<p class="meta">체크한 것만 이번 금요일 출금에 더합니다.</p>
${m.unplannedRequests.length ? table(["", "요청일", "거래처 · 내용", "금액(원)|n"], m.unplannedRequests.map((q) =>
  `<tr id="r-req-${esc(q.id)}"><td class="chk"><input type="checkbox" data-req="${esc(q.id)}"${st.added.has(q.id) ? " checked" : ""} aria-label="${esc(q.client)} 더하기"></td><td>${md(q.date)}</td><td>${esc(q.client)}<span class="sub">${esc(q.reason)} · ${esc(q.requester)}</span></td><td class="n">${won(q.amount)}</td></tr>`)) : `<p>없습니다.</p>`}

<h3>앞으로 4주</h3>
${table(["주", "들어올|n", "나갈|n", "주말 잔액|n"], pj.weeks.map((w, i) =>
  `<tr id="r-fw-w${i}"><td>${md(w.from)}~${md(w.to)}</td><td class="n">${won(w.in)}</td><td class="n">${won(w.out)}</td><td class="n">${won(w.end)}</td></tr>`))}
<p id="r-fw-low">가장 적은 날 ${day(pj.low.date)} <strong>${won(pj.low.balance)}원</strong>. 나갈 돈은 자금계획과 위 금요일 출금만 셉니다.</p>

<h3 id="r-ar">약속일 지난 미수금</h3>
${table(["거래처", "약속일", "금액(원)|n", ""], m.overdue.map((r) => row(m, `ar-${r.id}`,
  `<td>${esc(r.client)}<span class="sub">${r.daysLate}일 지남</span></td><td>${md(r.dueDate)}</td><td class="n">${won(r.amount)}</td><td class="n">${evBtn(m, `ar-${r.id}`)}</td>`, 4)),
  `<tr><th colspan="2">합계</th><td class="n">${won(sum(m.overdue))}</td><td></td></tr>`)}
</section>

<section class="doc-sec" id="r-o-sales"><h2>매출·매입</h2>
<p id="r-sales" class="big">${month(s.month)} 매출 ${won(s.sales)}원 <span class="meta">/ 목표 ${won(s.target)}원 · ${ratio(s.sales, s.target)}%</span>${pend(s.complete)}</p>
<h3>계산서 낼 것</h3>
${table(["날", "거래처", "금액(원)|n"], s.invoicesDue.map((v) => `<tr id="r-inv-${esc(v.id)}"><td>${md(v.date)}</td><td>${esc(v.client)}</td><td class="n">${won(v.amount)}</td></tr>`))}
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
${table(["팀", "이번 달 / 목표|n", "올해 / 목표|n", "달성|n"], m.teams.map((t) =>
  `<tr id="r-team-${esc(t.id)}"><td>${esc(t.name)}</td><td class="n">${won(t.actualMonth)}<span class="sub">${won(t.targetMonth)}</span></td><td class="n">${won(t.actualYtd)}<span class="sub">${won(t.targetYtd)}</span></td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td></tr>`))}
</section>

<section class="doc-sec" id="r-o-proj"><h2>프로젝트별 수익률</h2>
<p class="meta">계획 · 지금까지 실제 · 끝날 때 예상(실제 비용 + 앞으로 들 비용). 금액 단위 원.</p>
${table(["프로젝트", "계약|n", "계획|n", "실제|n", "예상|n", ""], sortedProjects.map((x) => {
  const r = projectRates(x);
  const bad = r.plan != null && r.expected != null && r.expected < r.plan - 5;
  return row(m, `proj-${x.id}`, `<td>${esc(x.name)}<span class="sub">${esc(x.id)} · ${esc(teamName(m, x.teamId))} · ${esc(x.client)}</span><span class="sub">쓴 비용 ${won(x.actualCost)} · 남은 예정 ${won(x.scheduledCost)}</span></td><td class="n">${won(x.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.actual)}</td><td class="n${bad ? " bad" : ""}">${pct(r.expected)}</td><td class="n">${evBtn(m, `proj-${x.id}`)}</td>`, 6);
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
