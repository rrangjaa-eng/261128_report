// 대표 주간·월간·연간, 팀장 월간 보고서. 한국 회사 결재 보고서 양식:
// 결재란 · 제목 · 문서 정보(문서번호·작성일·수신·작성·보고 기간) · 보고 요지 · 1. 2. 3. 항목(가. 나. 다.) · 괘선 표 · 붙임 · 끝.
// 연간 보고는 그달 월간 보고를 붙임으로 단다. 숫자·글자는 화면에서 누르면 #own/<ref>(본인 확인표)로 간다. 인쇄하면 보통 글자.
import type { MonthFlow, Payout, Project, ReportModel } from "./model";
import { projectBudget, projectFourWeeks, projectRates, profitOf, sum, topBottom, withExpected, type Projection } from "./derive";
import { PENDING, day, esc, fig, md, month, pct, ratio, ref, won } from "./format";
import { budgetChart, bulletChart, columnsChart, lineChart, short } from "./charts";

export interface ViewState { added: Set<string> }

export function payoutsOf(m: ReportModel, st: ViewState): Payout[] {
  const extra = m.unplannedRequests.map((q) => ({ id: q.id, client: q.client, amount: q.amount, request: q, checked: st.added.has(q.id) }));
  return [...m.payouts, ...extra];
}
export const projection = (m: ReportModel, st: ViewState): Projection => projectFourWeeks(m.fourWeeks, payoutsOf(m, st));

const payRef = (m: ReportModel, id: string) => (m.unplannedRequests.some((q) => q.id === id) ? `req-${id}` : `pay-${id}`);
export const teamName = (m: ReportModel, id: string) => m.teams.find((t) => t.id === id)?.name ?? "";
export const pend = (complete: boolean) => (complete ? "" : ` ${PENDING}`);
const lastOf = <T,>(xs: T[]) => xs[xs.length - 1];
const mark = (complete: boolean) => (complete ? "" : "*");

export const table = (cols: string[], rows: string[], foot = "") =>
  `<table><thead><tr>${cols.map((c) => `<th${c.endsWith("|n") ? ` class="n"` : ""}>${c.replace(/\|n$/, "")}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table>`;
export const eventsText = (f: MonthFlow) => f.events.map((e) => `${md(e.date)} ${e.kind} ${won(e.amount)}`).join(", ");
export const monthCell = (f: MonthFlow, y: string) =>
  `<span class="nowrap">${month(f.month, y)}${mark(f.complete)}</span>${f.events.length ? `<span class="sub">${esc(eventsText(f))}</span>` : ""}`;

/** 지급 요청 칸: 인트라넷 지급요청서와 대조한 결과. 요청서 없음·금액 다름은 눈에 띄게. */
export function requestCell(m: ReportModel, p: Payout): string {
  const q = p.request;
  if (!q) return `<span class="warn">요청서 없음</span>`;
  const extra = m.unplannedRequests.some((x) => x.id === p.id) ? `<span class="sub">자금계획에 없던 요청</span>` : "";
  const diff = q.amount !== p.amount ? `<span class="sub warn">요청 금액 ${won(q.amount)}</span>` : "";
  return `${esc(q.requester)} <span class="nowrap">${md(q.date)}</span>${diff}${extra}`;
}

// ───────── 손익 표(본인 화면도 씀) ─────────

export function profitTable(p: ReportModel["profit"], link: boolean) {
  const cols = [p.month, p.ytd];
  const keys = ["profit-month", "profit-ytd"];
  const line = (label: string, v: (x: typeof p.month) => number) => `<tr><td>${label}</td>${cols.map((x) => `<td class="n">${won(v(x))}</td>`).join("")}</tr>`;
  const last = cols.map((x, i) => `<td class="n"${link ? "" : ` id="r-${keys[i]}"`}>${link ? fig(keys[i], profitOf(x)) : won(profitOf(x))}</td>`).join("");
  return table(["구분", ...cols.map((x) => `${esc(x.label)}${mark(x.complete)}|n`)],
    [line("매출", (x) => x.revenue), line("비용", (x) => x.cost), line("감가상각비", (x) => x.depreciation)],
    `<tr><th>이익</th>${last}</tr>`);
}


// ───────── 문서 틀 ─────────

/** 2026. 11. 30. */
const dot = (d: string) => `${d.slice(0, 4)}. ${+d.slice(5, 7)}. ${+d.slice(8, 10)}.`;
const docNo = (kind: string, d: string) => `재무-${d.replace(/-/g, "").slice(2)}-${kind}`;

/** 괘선 표: 위에 (단위: 원), 칸마다 선. 폭이 좁으면 표 안에서만 옆으로 민다. */
const grid = (cols: string[], rows: string[], foot = "", unit = true) =>
  `${unit ? `<p class="unit">(단위: 원)</p>` : ""}<div class="tw"><table class="grid"><thead><tr>${cols.map((c) => `<th${c.endsWith("|n") ? ` class="n"` : ""}>${c.replace(/\|n$/, "")}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table></div>`;

interface Paper {
  m: ReportModel; kind: string; title: string; period: string; to: string;
  approve: string[]; gist: string[]; body: string; attach: { title: string; body: string }[]; pending: boolean; lead?: string;
}

function paper(o: Paper): string {
  const { m } = o;
  const approve = `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th>${o.approve.map((a) => `<th>${a}</th>`).join("")}</tr><tr>${o.approve.map(() => `<td></td>`).join("")}</tr></table>`;
  const att = o.attach.length
    ? `<div class="attach"><span class="attach-h">붙임</span><ol>${o.attach.map((a, i) => `<li>${i + 1}. ${a.title} 1부.${i === o.attach.length - 1 ? `<span class="end">끝.</span>` : ""}</li>`).join("")}</ol></div>`
    : `<p class="end-only">끝.</p>`;
  const annex = o.attach.map((a, i) => `<section class="annex"><p class="annex-h">붙임 ${i + 1}</p><h2 class="annex-title">${a.title}</h2>${a.body}</section>`).join("");
  return `<article class="doc kdoc">
${o.lead ?? ""}<div class="kdoc-top">${approve}</div>
<h1 class="kdoc-title">${esc(o.title)}</h1>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${docNo(o.kind, m.asOf)}${m.sample ? " (시안·가짜 숫자)" : ""}</td><th>작성일</th><td>${dot(m.asOf)}</td></tr>
<tr><th>수신</th><td>${o.to}</td><th>작성</th><td>재무 담당</td></tr>
<tr><th>보고 기간</th><td colspan="3">${o.period}</td></tr>
</table>
<div class="gist"><p class="gist-h">보고 요지</p>${o.gist.map((g) => `<p>${g}</p>`).join("")}</div>
${o.body}
${o.pending ? `<p class="note">* 표시는 마감 전 숫자로, 자료가 더 들어오면 바뀔 수 있음.</p>` : ""}
${att}
${annex}
</article>`;
}
const item = (no: number, title: string, body: string) => `<section class="item"><h2>${no}. ${title}</h2>${body}</section>`;
const KO = ["가", "나", "다", "라", "마", "바", "사"];
/** 가. 나. 다. — 제목 한 줄(문장)과 그 아래 표·설명 */
const subs = (xs: (string | [string, string])[]) => xs.map((x, i) => {
  const [line, more] = Array.isArray(x) ? x : [x, ""];
  return `<div class="sub-item"><p><span class="ko">${KO[i]}.</span>${line}</p>${more}</div>`;
}).join("");
const remark = (s: string) => `<p class="remark">※ ${s}</p>`;

// ───────── 자금 ─────────

function payoutAnnex(m: ReportModel, st: ViewState, pj: Projection) {
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  return grid(["거래처", "내용", "지급 요청", "금액|n"], pays.map((p) =>
    `<tr><td>${ref(payRef(m, p.id), esc(p.client))}</td><td>${p.request ? esc(p.request.reason) : ""}</td><td>${requestCell(m, p)}</td><td class="n">${fig(payRef(m, p.id), p.amount)}</td></tr>`),
    `<tr><th colspan="3">합계 ${pays.length}건</th><td class="n">${fig("pay", pj.payTotal)}</td></tr>`) +
    remark("지급 요청은 자금계획의 출금을 인트라넷 지급요청서와 대조한 결과");
}

function fourWeekTable(m: ReportModel, pj: Projection) {
  const hasExp = m.fourWeeks.expected.length > 0;
  const lowI = pj.days.findIndex((d) => d.date === pj.low.date);
  const chart = lineChart({ label: "앞으로 4주 날마다 잔액", x: pj.days.map((d) => md(d.date)), xEvery: 7,
    series: [{ label: "확정 잔액", values: pj.days.map((d) => d.bal) }, ...(hasExp ? [{ label: "예상 포함", values: pj.days.map((d) => d.balExp) }] : [])],
    low: lowI >= 0 ? { i: lowI, text: `가장 적음 ${md(pj.low.date)} ${short(pj.low.balance)}` } : undefined });
  return chart + grid(["기간", "들어올 돈|n", "나갈 돈|n", "주말 잔액|n", ...(hasExp ? ["예상 포함 잔액|n"] : [])], pj.weeks.map((w, i) =>
    `<tr><td>${["이번 주", "다음 주", "3주째", "4주째"][i] ?? `${i + 1}주째`} <span class="nowrap">(${md(w.from)}~${md(w.to)})</span></td><td class="n">${won(w.in)}</td><td class="n">${won(w.out)}</td><td class="n">${fig(`fw-w${i}`, w.end)}</td>${hasExp ? `<td class="n">${fig("exp", w.endExp)}</td>` : ""}</tr>`)) +
    (hasExp ? remark(`잔액은 확정분(자금계획·이번 주 출금)만 셈. 예상 포함 잔액은 프로젝트 남은 예산 지급 예정과 예상 입금 ${m.fourWeeks.expected.length}건을 더한 것`) : "");
}

function overdueTable(m: ReportModel) {
  const od = m.overdue;
  return od.length ? grid(["거래처", "입금 약속일", "지난 날|n", "금액|n"], od.map((r) =>
    `<tr><td>${ref(`ar-${r.id}`, esc(r.client))}</td><td>${dot(r.dueDate)}</td><td class="n">${r.daysLate}일</td><td class="n">${fig(`ar-${r.id}`, r.amount)}</td></tr>`),
    `<tr><th colspan="3">합계 ${od.length}건</th><td class="n">${fig("ar", sum(od))}</td></tr>`) : "";
}

function monthsTable(ms: MonthFlow[], y: string, chartLabel = "달말 잔액") {
  const rows = withExpected(ms);
  const hasExp = rows.some((f) => f.endExp !== f.end);
  const ev = ms.flatMap((f) => f.events);
  const lowI = rows.reduce((b, f, i) => (f.end < rows[b].end ? i : b), 0);
  const chart = rows.length > 1 ? lineChart({ label: chartLabel, x: rows.map((f) => `${f.month.slice(0, 4) !== y ? `${f.month.slice(2, 4)}.` : ""}${+f.month.slice(5)}월`), height: 190,
    series: [{ label: "달말 잔액", values: rows.map((f) => f.end) }, ...(hasExp ? [{ label: "예상 포함", values: rows.map((f) => f.endExp) }] : [])],
    low: { i: lowI, text: `가장 적음 ${short(rows[lowI].end)}` } }) : "";
  return chart + grid(["달", "들어올 돈|n", "나갈 돈|n", "달말 잔액|n", ...(hasExp ? ["예상 포함 잔액|n"] : [])], rows.map((f) =>
    `<tr><td>${month(f.month, y)}${mark(f.complete)}</td><td class="n">${won(f.in)}</td><td class="n">${won(f.out)}</td><td class="n">${fig(`flow-${f.month}`, f.end)}</td>${hasExp ? `<td class="n">${won(f.endExp)}</td>` : ""}</tr>`)) +
    (ev.length ? remark(`큰 지출: ${ev.map((e) => `${dot(e.date)} ${e.kind}(${esc(e.label)}) ${won(e.amount)}원`).join(", ")}`) : "");
}

// ───────── 확인 필요 사항 ─────────

function issues(m: ReportModel, st: ViewState, kinds: ("pay" | "ar" | "budget" | "team")[]): string[] {
  const out: string[] = [];
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  if (kinds.includes("pay")) {
    for (const p of pays.filter((x) => !x.request)) out.push(`${ref(payRef(m, p.id), esc(p.client))} 출금 ${won(p.amount)}원은 지급요청서가 없음`);
    for (const p of pays.filter((x) => x.request && x.request.amount !== x.amount)) out.push(`${ref(payRef(m, p.id), esc(p.client))} 출금 ${won(p.amount)}원은 요청 금액 ${won(p.request!.amount)}원과 다름`);
  }
  if (kinds.includes("ar")) for (const r of m.overdue.filter((x) => x.daysLate >= 30)) out.push(`${ref(`ar-${r.id}`, esc(r.client))} 미수금 ${won(r.amount)}원이 입금 약속일에서 ${r.daysLate}일 지남`);
  if (kinds.includes("budget")) for (const p of m.projects) { const b = projectBudget(p); if (b.over) out.push(`${ref(`proj-${p.id}`, esc(p.name))}은 쓴 돈과 요청이 예산(실행가)을 ${won(b.over)}원 넘음`); }
  if (kinds.includes("team")) for (const t of m.teams.filter((x) => x.actualYtd < x.targetYtd * 0.85)) out.push(`${ref(`team-${t.id}`, esc(t.name))} 올해 실적이 목표의 ${ratio(t.actualYtd, t.targetYtd)}%`);
  return out;
}
const issueList = (xs: string[]) => (xs.length ? subs(xs) : `<p class="plain">없음.</p>`);

const anyPending = (m: ReportModel) => [m.monthSales, m.lastMonth, m.profit.month, m.profit.ytd, ...m.yearMonths].some((x) => !x.complete);

// ───────── 대표 주간 ─────────

export function renderCeoWeek(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const s = m.monthSales, od = m.overdue, pd = day(m.fourWeeks.payDate);
  const lowOk = pj.low.balance >= 0;
  const inv = s.invoicesDue;
  return paper({ m, kind: "주간", title: "주간 자금 보고", to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(m.fourWeeks.weeks[0].from)} ~ ${dot(lastOf(m.fourWeeks.weeks).to)} (4주)`,
    gist: [
      `이번 주 ${pd} 출금은 ${pays.length}건 ${fig("pay", pj.payTotal)}원이며, 앞으로 4주 동안 잔액이 가장 적은 날은 ${day(pj.low.date)} ${fig("fw-low", pj.low.balance)}원으로 ${lowOk ? "자금이 모자라지 않습니다" : "<b>자금이 모자랍니다</b>"}.`,
      od.length ? `입금일이 지난 미수금 ${od.length}건 ${fig("ar", sum(od))}원의 회수가 필요합니다.` : "입금일이 지난 미수금은 없습니다.",
    ],
    body:
      item(1, "자금 현황", subs([
        `오늘 계좌 잔액: ${fig("acct", m.fourWeeks.opening)}원`,
        `이번 주 출금: ${pd} ${pays.length}건 ${fig("pay", pj.payTotal)}원 (붙임 1)`,
        ["앞으로 4주 잔액", fourWeekTable(m, pj)],
        [`입금일 지난 미수금: ${od.length}건 ${fig("ar", sum(od))}원`, overdueTable(m)],
      ])) +
      item(2, "매출 현황", subs([
        `${month(s.month)} 매출${mark(s.complete)}: ${fig("sales", s.sales)}원 (목표 ${won(s.target)}원의 ${ratio(s.sales, s.target)}%)`,
        `세금계산서 발행 예정: ${inv.length}건 ${won(sum(inv))}원 (붙임 2)`,
      ])) +
      item(3, "확인 필요 사항", issueList(issues(m, st, ["pay", "ar"]))),
    attach: [
      { title: `${pd} 출금 목록`, body: payoutAnnex(m, st, pj) },
      { title: "세금계산서 발행 예정 목록", body: grid(["발행 예정일", "거래처", "금액|n"], inv.map((v) => `<tr><td>${dot(v.date)}</td><td>${ref(`inv-${v.id}`, esc(v.client))}</td><td class="n">${fig(`inv-${v.id}`, v.amount)}</td></tr>`),
        `<tr><th colspan="2">합계 ${inv.length}건</th><td class="n">${won(sum(inv))}</td></tr>`) },
    ],
    pending: !s.complete });
}

// ───────── 대표 월간 ─────────

function monthBody(m: ReportModel, st: ViewState) {
  const lm = m.lastMonth, s = m.monthSales, y = m.asOf.slice(0, 4), od = m.overdue;
  const tsum = (k: "actualMonth" | "actualYtd" | "targetYtd" | "targetMonth") => m.teams.reduce((a, t) => a + t[k], 0);
  return item(1, "자금 현황", subs([
      [`${month(lm.month)} 입출금${mark(lm.complete)} (상세 붙임 1)`, grid(["구분", "금액|n"], [
        `<tr><td>들어온 돈</td><td class="n">${fig("inout", lm.inTotal)}</td></tr>`,
        `<tr><td>나간 돈</td><td class="n">${fig("inout", lm.outTotal)}</td></tr>`],
        `<tr><th>차액</th><td class="n">${won(lm.inTotal - lm.outTotal)}</td></tr>`)],
      ["앞으로 6개월 잔액(자금계획 기준)", monthsTable(m.sixMonths, y)],
      `입금일 지난 미수금: ${od.length}건 ${fig("ar", sum(od))}원`,
    ])) +
    item(2, "매출·실적", subs([
      `${month(s.month)} 매출${mark(s.complete)}: ${fig("sales", s.sales)}원 (목표 ${won(s.target)}원의 ${ratio(s.sales, s.target)}%)`,
      ["팀별 실적", grid(["팀", `${month(s.month)}${mark(s.complete)}|n`, "올해 누계|n", "올해 목표|n", "달성률|n"], m.teams.map((t) =>
        `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td><td class="n">${fig(`team-${t.id}`, t.actualMonth)}</td><td class="n">${fig(`team-${t.id}`, t.actualYtd)}</td><td class="n">${won(t.targetYtd)}</td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td></tr>`),
        `<tr><th>합계</th><td class="n">${won(tsum("actualMonth"))}</td><td class="n">${won(tsum("actualYtd"))}</td><td class="n">${won(tsum("targetYtd"))}</td><td class="n">${ratio(tsum("actualYtd"), tsum("targetYtd"))}%</td></tr>`) +
        teamChart(m)],
    ])) +
    item(3, "손익", `<p class="unit">(단위: 원)</p><div class="tw">${profitTable(m.profit, true).replace("<table>", `<table class="grid">`)}</div>` +
      remark(`감가상각비는 한 해 ${won(m.profit.depreciationYear)}원을 달마다 나눠 뺌`)) +
    item(4, "확인 필요 사항", issueList(issues(m, st, ["budget", "team", "ar"])));
}
const teamChart = (m: ReportModel) => bulletChart({ label: "팀별 올해 실적 누계와 목표",
  rows: m.teams.map((t) => ({ name: t.name, value: t.actualYtd, target: t.targetYtd, note: `${ratio(t.actualYtd, t.targetYtd)}% · ${short(t.actualYtd)}` })) });
const budgetRows = (ps: Project[]) => ps.filter((p) => !p.done).map((p) => {
  const b = projectBudget(p);
  return { name: p.name, spent: p.actualCost, requested: p.requested, budget: p.planCost,
    note: b.over ? `예산 넘음 ${short(b.over)}` : `남은 예산 ${short(b.remain)}` };
});

function inOutAnnex(m: ReportModel) {
  const lm = m.lastMonth;
  const rows = (xs: { id: string; label: string; amount: number }[], pre: string, kind: string) =>
    xs.map((x, i) => `<tr>${i === 0 ? `<td rowspan="${xs.length}">${kind}</td>` : ""}<td>${ref(`${pre}-${x.id}`, esc(x.label))}</td><td class="n">${fig(`${pre}-${x.id}`, x.amount)}</td></tr>`);
  return grid(["구분", "내용", "금액|n"], [...rows(lm.inItems, "in", "들어온 돈"), `<tr class="subtotal"><th colspan="2">들어온 돈 합계</th><td class="n">${won(lm.inTotal)}</td></tr>`,
    ...rows(lm.outItems, "out", "나간 돈"), `<tr class="subtotal"><th colspan="2">나간 돈 합계</th><td class="n">${won(lm.outTotal)}</td></tr>`]);
}
function monthPaper(m: ReportModel, st: ViewState) {
  const lm = m.lastMonth, p = m.profit, six = lastOf(m.sixMonths), y = m.asOf.slice(0, 4);
  return paper({ m, kind: "월간", title: `${y}년 ${month(lm.month)} 월간 보고`, to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(`${lm.month}-01`)} ~ ${dot(m.asOf)}`,
    gist: [
      `${month(lm.month)}에 ${fig("inout", lm.inTotal)}원이 들어오고 ${fig("inout", lm.outTotal)}원이 나갔으며, 이익은 ${fig("profit-month", profitOf(p.month))}원(${p.ytd.label} 누계 ${fig("profit-ytd", profitOf(p.ytd))}원)입니다.`,
      six ? `자금계획대로면 ${month(six.month, y)} 말 잔액은 ${fig(`flow-${six.month}`, six.end)}원입니다.` : "",
    ].filter(Boolean),
    body: monthBody(m, st),
    attach: [{ title: `${month(lm.month)} 입출금 내역`, body: inOutAnnex(m) }],
    pending: anyPending(m) });
}
export const renderCeoMonth = (m: ReportModel, st: ViewState) => monthPaper(m, st);

// ───────── 대표 연간: 연간 항목 + 붙임으로 그달 월간 보고 ─────────

function projRow(m: ReportModel, p: Project) {
  const r = projectRates(p);
  return `<tr><td>${ref(`proj-${p.id}`, esc(p.name))}</td><td>${esc(teamName(m, p.teamId))}</td><td class="n">${fig(`proj-${p.id}`, p.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.expected)}</td></tr>`;
}
export function renderCeoYear(m: ReportModel, st: ViewState): string {
  const y = m.asOf.slice(0, 4), p = m.profit;
  const dec = m.sixMonths.find((f) => f.month === `${y}-12`) ?? lastOf(m.yearMonths);
  const low = [...m.nextYear].sort((a, b) => a.end - b.end)[0];
  const { top, bottom } = topBottom(m.projects);
  const pcols = ["프로젝트", "팀", "계약 금액|n", "계획 수익률|n", "예상 수익률|n"];
  const yearRows = [...m.yearMonths, ...m.sixMonths].filter((f, i, a) => f.month.startsWith(y) && a.findIndex((g) => g.month === f.month) === i);
  const tsum = (k: "actualYtd" | "targetYtd") => m.teams.reduce((a, t) => a + t[k], 0);
  const year = paper({ m, kind: "연간", title: `${y}년 연간 경영 보고`, to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(`${y}-01-01`)} ~ ${dot(m.asOf)}`,
    gist: [
      `${p.ytd.label} 매출은 ${won(p.ytd.revenue)}원, 이익은 ${fig("profit-ytd", profitOf(p.ytd))}원(이익률 ${pct(p.ytd.revenue ? (profitOf(p.ytd) / p.ytd.revenue) * 100 : null)})입니다.`,
      `올해 말 잔액은 계획대로면 ${fig(`flow-${dec.month}`, dec.end)}원이고, 내년 상반기 중 가장 적은 달은 ${low ? `${month(low.month, y)} 말 ${fig(`flow-${low.month}`, low.end)}원` : "없음"}입니다.`,
    ],
    body:
      item(1, "연간 실적", subs([
        ["손익", `<p class="unit">(단위: 원)</p><div class="tw">${profitTable(p, true).replace("<table>", `<table class="grid">`)}</div>` +
          columnsChart({ label: "달마다 매출과 이익", x: m.plMonths.map((x) => `${+x.month.slice(5)}월`), pendingLast: !p.ytd.complete,
            a: { label: "매출", values: m.plMonths.map((x) => x.revenue) },
            b: { label: "이익(감가상각 뺌)", values: m.plMonths.map((x) => x.revenue - x.cost - p.month.depreciation) } })],
        ["팀별 실적", grid(["팀", "올해 누계|n", "올해 목표|n", "달성률|n"], m.teams.map((t) =>
          `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td><td class="n">${fig(`team-${t.id}`, t.actualYtd)}</td><td class="n">${won(t.targetYtd)}</td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td></tr>`),
          `<tr><th>합계</th><td class="n">${won(tsum("actualYtd"))}</td><td class="n">${won(tsum("targetYtd"))}</td><td class="n">${ratio(tsum("actualYtd"), tsum("targetYtd"))}%</td></tr>`) + teamChart(m)],
      ])) +
      item(2, "자금", subs([
        [`${y}년 달마다 자금(12월은 계획)`, monthsTable(yearRows, y, `${y}년 달말 잔액`)],
        ["내년 상반기 자금 전망(자금계획 기준)", monthsTable(m.nextYear, y)],
      ])) +
      item(3, "프로젝트 수익률", subs([
        [`수익률 높은 프로젝트 ${top.length}개`, grid(pcols, top.map((x) => projRow(m, x)))],
        [`수익률 낮은 프로젝트 ${bottom.length}개`, grid(pcols, bottom.map((x) => projRow(m, x))) +
          budgetChart({ label: "진행 중인 수익률 낮은 프로젝트의 예산 집행", rows: budgetRows(bottom) }) +
          remark("예상 수익률 = 계약 금액 − 끝날 때 예상 원가(쓴 돈+요청과 예산 중 큰 쪽)")],
      ])) +
      item(4, "확인 필요 사항", issueList(issues(m, st, ["budget", "team"]))),
    attach: [{ title: `${y}년 ${month(m.lastMonth.month)} 월간 보고`, body: `<div class="annex-doc">${monthPaper(m, st)}</div>` }],
    pending: anyPending(m) });
  return year;
}

// ───────── 팀장 월간: 그 팀 숫자만(돈 흐름·다른 팀 없음) ─────────

export function renderTeam(m: ReportModel, teamId: string): string {
  const t = m.teams.find((x) => x.id === teamId) ?? m.teams[0];
  if (!t) return `<article class="doc kdoc"><p>팀 자료가 없습니다.</p></article>`;
  const ps = m.projects.filter((p) => p.teamId === t.id);
  const watch = ps.filter((p) => { const r = projectRates(p); return r.plan != null && r.expected != null && r.expected < r.plan - 5; });
  const picker = `<label class="picker no-print">팀 <select id="team-pick">${m.teams.map((x) => `<option value="${esc(x.id)}"${x.id === t.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`;
  const mo = `${month(m.monthSales.month)}${mark(m.monthSales.complete)}`;
  const rows = ps.map((p) => {
    const r = projectRates(p);
    const gap = r.plan != null && r.expected != null ? r.expected - r.plan : null;
    return `<tr><td>${ref(`proj-${p.id}`, esc(p.name))}</td><td>${esc(p.client)}</td><td class="n">${fig(`proj-${p.id}`, p.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.expected)}</td><td class="n">${gap == null ? "–" : `${gap > 0 ? "+" : ""}${gap.toFixed(1)}`}</td></tr>`;
  });
  return paper({ m, lead: picker, kind: `팀${m.teams.indexOf(t) + 1}`, title: `${t.name} ${month(m.monthSales.month)} 실적 보고`, to: `${t.name}장`, approve: ["담당", "팀장"],
    period: `${dot(`${m.monthSales.month}-01`)} ~ ${dot(m.asOf)}`,
    gist: [`${mo} 실적은 ${fig(`team-${t.id}`, t.actualMonth)}원으로 목표의 ${ratio(t.actualMonth, t.targetMonth)}%이며, 올해 누계는 ${fig(`team-${t.id}`, t.actualYtd)}원으로 목표의 ${ratio(t.actualYtd, t.targetYtd)}%입니다.`,
      watch.length ? `계획보다 수익률이 5%p 넘게 낮아질 프로젝트가 ${watch.length}개 있습니다.` : "계획보다 수익률이 크게 낮아질 프로젝트는 없습니다."],
    body:
      item(1, "실적 대 목표", grid(["기간", "실적|n", "목표|n", "달성률|n"], [
        `<tr><td>${mo}</td><td class="n">${fig(`team-${t.id}`, t.actualMonth)}</td><td class="n">${won(t.targetMonth)}</td><td class="n">${ratio(t.actualMonth, t.targetMonth)}%</td></tr>`,
        `<tr><td>올해 누계</td><td class="n">${fig(`team-${t.id}`, t.actualYtd)}</td><td class="n">${won(t.targetYtd)}</td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td></tr>`])) +
      item(2, "프로젝트 수익률", grid(["프로젝트", "거래처", "계약 금액|n", "계획|n", "예상|n", "차이(%p)|n"], rows) +
        (budgetRows(ps).length ? budgetChart({ label: `${t.name} 진행 중 프로젝트 예산 집행`, rows: budgetRows(ps) }) : "") +
        remark("예상 = 계약 금액 − 끝날 때 예상 원가(쓴 돈+요청과 예산 중 큰 쪽)")) +
      item(3, "확인 필요 사항", issueList(watch.map((p) => { const r = projectRates(p); return `${ref(`proj-${p.id}`, esc(p.name))} 예상 수익률 ${pct(r.expected)}(계획 ${pct(r.plan)})`; }))),
    attach: [], pending: !m.monthSales.complete });
}
