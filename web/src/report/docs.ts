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
  approve: string[]; gist: string; body: string; attach: { title: string; body: string }[]; pending: boolean; lead?: string;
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
<section class="gist-sec"><h2>보고 요지</h2>${o.gist}</section>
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

// ───────── 표 도우미: 요지 표·확인 필요 사항 표 ─────────

const diff = (a: number, b: number | null | undefined) => (b == null ? "–" : a === b ? "0" : `${a > b ? "+" : "−"}${won(Math.abs(a - b))}`);
/** 요지 표 한 줄: 항목 | 이번 | 비교 | 증감 | 비고 */
interface KRow { item: string; now: string; nowN: number; prev?: number | null; note?: string; strong?: boolean }
const kTable = (cols: [string, string], rows: KRow[], conclusion: string) =>
  `<p class="gist-line">${conclusion}</p>` +
  grid(["항목", `${cols[0]}|n`, `${cols[1]}|n`, "증감|n", "비고"], rows.map((r) =>
    `<tr${r.strong ? ` class="strong"` : ""}><td>${r.item}</td><td class="n">${r.now}</td><td class="n">${r.prev == null ? "–" : won(r.prev)}</td><td class="n">${diff(r.nowN, r.prev)}</td><td>${r.note ?? ""}</td></tr>`));

interface Issue { kind: string; target: string; what: string; amount: number | null; todo: string }
function issues(m: ReportModel, st: ViewState, kinds: ("pay" | "ar" | "budget" | "team")[]): Issue[] {
  const out: Issue[] = [];
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  if (kinds.includes("pay")) {
    for (const p of pays.filter((x) => !x.request)) out.push({ kind: "지급 요청", target: ref(payRef(m, p.id), esc(p.client)), what: "지급요청서 없음", amount: p.amount, todo: "요청서 받은 뒤 지급" });
    for (const p of pays.filter((x) => x.request && x.request.amount !== x.amount)) out.push({ kind: "지급 요청", target: ref(payRef(m, p.id), esc(p.client)), what: `요청 금액 ${won(p.request!.amount)}원과 다름`, amount: p.amount, todo: "금액 확인" });
  }
  if (kinds.includes("ar")) for (const r of m.overdue.filter((x) => x.daysLate >= 30)) out.push({ kind: "미수금", target: ref(`ar-${r.id}`, esc(r.client)), what: `입금 약속일에서 ${r.daysLate}일 지남`, amount: r.amount, todo: "입금 날짜 확인" });
  if (kinds.includes("budget")) for (const p of m.projects) { const b = projectBudget(p); if (b.over) out.push({ kind: "예산", target: ref(`proj-${p.id}`, esc(p.name)), what: "쓴 돈+요청이 예산(실행가) 넘음", amount: b.over, todo: "남은 외주 계약 확인" }); }
  if (kinds.includes("team")) for (const t of m.teams.filter((x) => x.actualYtd < x.targetYtd * 0.85)) out.push({ kind: "실적", target: ref(`team-${t.id}`, esc(t.name)), what: `올해 실적 목표의 ${ratio(t.actualYtd, t.targetYtd)}%`, amount: t.targetYtd - t.actualYtd, todo: "남은 달 계획 확인" });
  return out;
}
const issueTable = (xs: Issue[], amountLabel = "금액") => grid(["번호", "구분", "대상", "내용", `${amountLabel}|n`, "조치"],
  xs.length ? xs.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${x.kind}</td><td>${x.target}</td><td>${x.what}</td><td class="n">${x.amount == null ? "" : won(x.amount)}</td><td>${x.todo}</td></tr>`)
    : [`<tr><td class="c" colspan="6">없음</td></tr>`]);

const anyPending = (m: ReportModel) => [m.monthSales, m.lastMonth, m.profit.month, m.profit.ytd, ...m.yearMonths].some((x) => !x.complete);
const sub = (no: number, title: string, body: string) => `<div class="sub-item"><p><span class="ko">${KO[no]}.</span>${title}</p>${body}</div>`;

// ───────── 대표 주간 ─────────

export function renderCeoWeek(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const s = m.monthSales, od = m.overdue, lw = m.lastWeek, inv = s.invoicesDue;
  const end4 = lastOf(pj.weeks);
  const lowOk = pj.low.balance >= 0;
  const noReq = pays.filter((p) => !p.request).length, diffReq = pays.filter((p) => p.request && p.request.amount !== p.amount).length;
  return paper({ m, kind: "주간", title: "주간 자금 보고", to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(m.fourWeeks.weeks[0].from)} ~ ${dot(end4.to)} (4주)`,
    gist: kTable(["이번 주", "지난주"], [
      { item: "오늘 계좌 잔액", now: fig("acct", m.fourWeeks.opening), nowN: m.fourWeeks.opening, prev: lw?.opening },
      { item: `이번 주 출금(${md(m.fourWeeks.payDate)})`, now: fig("pay", pj.payTotal), nowN: pj.payTotal, prev: lw?.payTotal, note: `${pays.length}건 (붙임 1)` },
      { item: "4주 중 최저 잔액", now: fig("fw-low", pj.low.balance), nowN: pj.low.balance, prev: lw?.low, note: `${md(pj.low.date)} · ${lowOk ? "모자라지 않음" : "<b>모자람</b>"}`, strong: true },
      { item: "4주 뒤 잔액", now: fig(`fw-w${pj.weeks.length - 1}`, end4.end), nowN: end4.end, prev: lw?.end4w, note: end4.endExp !== end4.end ? `예상 포함 ${won(end4.endExp)}` : "" },
      { item: "입금일 지난 미수금", now: fig("ar", sum(od)), nowN: sum(od), prev: lw?.overdue, note: `${od.length}건` },
      { item: `${month(s.month)} 매출 누계${mark(s.complete)}`, now: fig("sales", s.sales), nowN: s.sales, prev: lw?.sales, note: `목표의 ${ratio(s.sales, s.target)}%` },
    ], `4주 동안 자금은 ${lowOk ? "모자라지 않습니다" : "<b>모자랍니다</b>"}. 확인 필요 사항 ${issues(m, st, ["pay", "ar"]).length}건(3항).`),
    body:
      item(1, "자금 현황", sub(0, "앞으로 4주 잔액", fourWeekTable(m, pj)) + sub(1, "입금일 지난 미수금", overdueTable(m) || `<p class="plain">없음</p>`)) +
      item(2, "매출 현황", grid(["구분", "금액|n", "비고"], [
        `<tr><td>${month(s.month)} 매출${mark(s.complete)}</td><td class="n">${fig("sales", s.sales)}</td><td>목표의 ${ratio(s.sales, s.target)}%</td></tr>`,
        `<tr><td>${month(s.month)} 목표</td><td class="n">${won(s.target)}</td><td>남은 금액 ${won(Math.max(0, s.target - s.sales))}</td></tr>`,
        `<tr><td>세금계산서 발행 예정</td><td class="n">${won(sum(inv))}</td><td>${inv.length}건 (붙임 2)</td></tr>`])) +
      item(3, "확인 필요 사항", issueTable(issues(m, st, ["pay", "ar"])) +
        remark(`이번 주 출금 ${pays.length}건 중 지급요청서 없음 ${noReq}건, 요청 금액 다름 ${diffReq}건`)),
    attach: [
      { title: `${day(m.fourWeeks.payDate)} 출금 목록`, body: payoutAnnex(m, st, pj) },
      { title: "세금계산서 발행 예정 목록", body: grid(["발행 예정일", "거래처", "금액|n"], inv.map((v) => `<tr><td>${dot(v.date)}</td><td>${ref(`inv-${v.id}`, esc(v.client))}</td><td class="n">${fig(`inv-${v.id}`, v.amount)}</td></tr>`),
        `<tr><th colspan="2">합계 ${inv.length}건</th><td class="n">${won(sum(inv))}</td></tr>`) },
    ],
    pending: !s.complete });
}

// ───────── 대표 월간 ─────────

const teamChart = (m: ReportModel) => bulletChart({ label: "팀별 올해 실적 누계와 목표",
  rows: m.teams.map((t) => ({ name: t.name, value: t.actualYtd, target: t.targetYtd, note: `${ratio(t.actualYtd, t.targetYtd)}% · ${short(t.actualYtd)}` })) });
const budgetRows = (ps: Project[]) => ps.filter((p) => !p.done).map((p) => {
  const b = projectBudget(p);
  return { name: p.name, spent: p.actualCost, requested: p.requested, budget: p.planCost,
    note: b.over ? `예산 넘음 ${short(b.over)}` : `남은 예산 ${short(b.remain)}` };
});
function teamTable(m: ReportModel, withMonth: boolean) {
  const s = m.monthSales;
  const tsum = (k: "actualMonth" | "targetMonth" | "actualYtd" | "targetYtd") => m.teams.reduce((a, t) => a + t[k], 0);
  const cols = withMonth ? ["팀", `${month(s.month)} 실적${mark(s.complete)}|n`, `${month(s.month)} 목표|n`, "올해 누계|n", "올해 목표|n", "달성률|n"] : ["팀", "올해 누계|n", "올해 목표|n", "달성률|n"];
  const cells = (am: number, tm: number, ay: number, ty: number) =>
    (withMonth ? `<td class="n">${won(am)}</td><td class="n">${won(tm)}</td>` : "") + `<td class="n">${won(ay)}</td><td class="n">${won(ty)}</td><td class="n">${ratio(ay, ty)}%</td>`;
  return grid(cols, m.teams.map((t) => `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td>${cells(t.actualMonth, t.targetMonth, t.actualYtd, t.targetYtd)}</tr>`),
    `<tr><th>합계</th>${cells(tsum("actualMonth"), tsum("targetMonth"), tsum("actualYtd"), tsum("targetYtd"))}</tr>`) + teamChart(m);
}
const profitGrid = (m: ReportModel) => `<p class="unit">(단위: 원)</p><div class="tw">${profitTable(m.profit, true).replace("<table>", `<table class="grid">`)}</div>` +
  remark(`감가상각비는 한 해 ${won(m.profit.depreciationYear)}원을 달마다 나눠 뺌`);

function inOutAnnex(m: ReportModel) {
  const lm = m.lastMonth;
  const rows = (xs: { id: string; label: string; amount: number }[], pre: string, kind: string) =>
    xs.map((x, i) => `<tr>${i === 0 ? `<td rowspan="${xs.length}">${kind}</td>` : ""}<td>${ref(`${pre}-${x.id}`, esc(x.label))}</td><td class="n">${fig(`${pre}-${x.id}`, x.amount)}</td></tr>`);
  return grid(["구분", "내용", "금액|n"], [...rows(lm.inItems, "in", "들어온 돈"), `<tr class="subtotal"><th colspan="2">들어온 돈 합계</th><td class="n">${won(lm.inTotal)}</td></tr>`,
    ...rows(lm.outItems, "out", "나간 돈"), `<tr class="subtotal"><th colspan="2">나간 돈 합계</th><td class="n">${won(lm.outTotal)}</td></tr>`]);
}
function monthPaper(m: ReportModel, st: ViewState) {
  const lm = m.lastMonth, p = m.profit, six = lastOf(m.sixMonths), y = m.asOf.slice(0, 4), pm = m.prevMonth, s = m.monthSales, od = m.overdue;
  const nowEnd = m.yearMonths.find((f) => f.month === lm.month)?.end ?? m.fourWeeks.opening;
  const c = mark(lm.complete);
  return paper({ m, kind: "월간", title: `${y}년 ${month(lm.month)} 월간 보고`, to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(`${lm.month}-01`)} ~ ${dot(m.asOf)}`,
    gist: kTable([`${month(lm.month)}`, pm ? `${month(pm.month)}` : "지난달"], [
      { item: `들어온 돈${c}`, now: fig("inout", lm.inTotal), nowN: lm.inTotal, prev: pm?.in, note: "상세 붙임 1" },
      { item: `나간 돈${c}`, now: fig("inout", lm.outTotal), nowN: lm.outTotal, prev: pm?.out },
      { item: `달말 잔액${c}`, now: fig(`flow-${lm.month}`, nowEnd), nowN: nowEnd, prev: pm?.end, note: six ? `${month(six.month, y)} 말 계획 ${won(six.end)}` : "", strong: true },
      { item: `매출${mark(s.complete)}`, now: fig("sales", s.sales), nowN: s.sales, prev: pm?.sales, note: `목표의 ${ratio(s.sales, s.target)}%` },
      { item: `이익${mark(p.month.complete)}`, now: fig("profit-month", profitOf(p.month)), nowN: profitOf(p.month), prev: pm?.profit, note: `${p.ytd.label} 누계 ${won(profitOf(p.ytd))}`, strong: true },
      { item: "입금일 지난 미수금", now: fig("ar", sum(od)), nowN: sum(od), prev: pm?.overdue, note: `${od.length}건` },
    ], `${month(lm.month)} 이익은 ${won(profitOf(p.month))}원, 자금계획대로면 6개월 뒤 잔액은 ${six ? won(six.end) : "–"}원입니다.`),
    body:
      item(1, "자금 현황", sub(0, "앞으로 6개월 잔액(자금계획 기준)", monthsTable(m.sixMonths, y)) + sub(1, "입금일 지난 미수금", overdueTable(m) || `<p class="plain">없음</p>`)) +
      item(2, "팀별 실적", teamTable(m, true)) +
      item(3, "손익", profitGrid(m)) +
      item(4, "확인 필요 사항", issueTable(issues(m, st, ["budget", "team", "ar"]))),
    attach: [{ title: `${month(lm.month)} 입출금 내역`, body: inOutAnnex(m) }],
    pending: anyPending(m) });
}
export const renderCeoMonth = (m: ReportModel, st: ViewState) => monthPaper(m, st);

// ───────── 대표 연간: 연간 항목 + 붙임으로 그달 월간 보고 ─────────

function projRow(m: ReportModel, p: Project) {
  const r = projectRates(p), b = projectBudget(p);
  return `<tr><td>${ref(`proj-${p.id}`, esc(p.name))}</td><td>${esc(teamName(m, p.teamId))}</td><td class="n">${fig(`proj-${p.id}`, p.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.expected)}</td><td>${p.done ? "끝남" : b.over ? `예산 넘음 ${short(b.over)}` : "진행"}</td></tr>`;
}
export function renderCeoYear(m: ReportModel, st: ViewState): string {
  const y = m.asOf.slice(0, 4), p = m.profit;
  const dec = m.sixMonths.find((f) => f.month === `${y}-12`) ?? lastOf(m.yearMonths);
  const low = [...m.nextYear].sort((a, b) => a.end - b.end)[0];
  const { top, bottom } = topBottom(m.projects);
  const pcols = ["프로젝트", "팀", "계약 금액|n", "계획 수익률|n", "예상 수익률|n", "상태"];
  const yearRows = [...m.yearMonths, ...m.sixMonths].filter((f, i, a) => f.month.startsWith(y) && a.findIndex((g) => g.month === f.month) === i);
  const tY = m.teams.reduce((a, t) => a + t.targetYtd, 0);
  const first = m.yearMonths[0];
  const start = first ? first.end - first.in + first.out : null;
  const rate = p.ytd.revenue ? (profitOf(p.ytd) / p.ytd.revenue) * 100 : null;
  const row = (item: string, now: string, cmp: string, note = "", strong = false) => `<tr${strong ? ` class="strong"` : ""}><td>${item}</td><td class="n">${now}</td><td class="n">${cmp}</td><td>${note}</td></tr>`;
  return paper({ m, kind: "연간", title: `${y}년 연간 경영 보고`, to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(`${y}-01-01`)} ~ ${dot(m.asOf)}`,
    gist: `<p class="gist-line">${p.ytd.label} 매출은 목표의 ${ratio(p.ytd.revenue, tY)}%, 이익률은 ${pct(rate)}입니다.</p>` +
      grid(["항목", `${p.ytd.label}${mark(p.ytd.complete)}|n`, "목표·비교|n", "비고"], [
        row("매출", won(p.ytd.revenue), won(tY), `목표의 ${ratio(p.ytd.revenue, tY)}%`),
        row("비용(감가상각 포함)", won(p.ytd.cost + p.ytd.depreciation), "–"),
        row("이익", fig("profit-ytd", profitOf(p.ytd)), "–", `이익률 ${pct(rate)}`, true),
        row("연초 잔액 → 올해 말 잔액(계획)", fig(`flow-${dec.month}`, dec.end), start == null ? "–" : won(start), start == null ? "" : `증감 ${diff(dec.end, start)}`, true),
        row("내년 상반기 최저 잔액", low ? fig(`flow-${low.month}`, low.end) : "–", "–", low ? `${month(low.month, y)} 말` : ""),
      ]),
    body:
      item(1, "연간 실적", sub(0, "손익", profitGrid(m) +
          columnsChart({ label: "달마다 매출과 이익", x: m.plMonths.map((x) => `${+x.month.slice(5)}월`), pendingLast: !p.ytd.complete,
            a: { label: "매출", values: m.plMonths.map((x) => x.revenue) },
            b: { label: "이익(감가상각 뺌)", values: m.plMonths.map((x) => x.revenue - x.cost - p.month.depreciation) } })) +
        sub(1, "팀별 실적", teamTable(m, false))) +
      item(2, "자금", sub(0, `${y}년 달마다 자금(12월은 계획)`, monthsTable(yearRows, y, `${y}년 달말 잔액`)) +
        sub(1, "내년 상반기 자금 전망(자금계획 기준)", monthsTable(m.nextYear, y))) +
      item(3, "프로젝트 수익률", sub(0, `수익률 높은 프로젝트 ${top.length}개`, grid(pcols, top.map((x) => projRow(m, x)))) +
        sub(1, `수익률 낮은 프로젝트 ${bottom.length}개`, grid(pcols, bottom.map((x) => projRow(m, x))) +
          budgetChart({ label: "진행 중인 수익률 낮은 프로젝트의 예산 집행", rows: budgetRows(bottom) }) +
          remark("예상 수익률 = 계약 금액 − 끝날 때 예상 원가(쓴 돈+요청과 예산 중 큰 쪽)"))) +
      item(4, "확인 필요 사항", issueTable(issues(m, st, ["budget", "team"]))),
    attach: [{ title: `${y}년 ${month(m.lastMonth.month)} 월간 보고`, body: `<div class="annex-doc">${monthPaper(m, st)}</div>` }],
    pending: anyPending(m) });
}

// ───────── 팀장 월간: 그 팀 숫자만(돈 흐름·다른 팀 없음) ─────────

export function renderTeam(m: ReportModel, teamId: string): string {
  const t = m.teams.find((x) => x.id === teamId) ?? m.teams[0];
  if (!t) return `<article class="doc kdoc"><p>팀 자료가 없습니다.</p></article>`;
  const ps = m.projects.filter((p) => p.teamId === t.id);
  const watch = ps.filter((p) => { const r = projectRates(p); return r.plan != null && r.expected != null && r.expected < r.plan - 5; });
  const over = ps.filter((p) => projectBudget(p).over > 0);
  const picker = `<label class="picker no-print">팀 <select id="team-pick">${m.teams.map((x) => `<option value="${esc(x.id)}"${x.id === t.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`;
  const mo = `${month(m.monthSales.month)}${mark(m.monthSales.complete)}`;
  const rows = ps.map((p) => {
    const r = projectRates(p), b = projectBudget(p);
    const gap = r.plan != null && r.expected != null ? r.expected - r.plan : null;
    return `<tr><td>${ref(`proj-${p.id}`, esc(p.name))}</td><td>${esc(p.client)}</td><td class="n">${fig(`proj-${p.id}`, p.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.expected)}</td><td class="n">${gap == null ? "–" : `${gap > 0 ? "+" : ""}${gap.toFixed(1)}`}</td><td>${p.done ? "끝남" : b.over ? `예산 넘음 ${short(b.over)}` : `남은 예산 ${short(b.remain)}`}</td></tr>`;
  });
  const items: Issue[] = [
    ...watch.map((p) => { const r = projectRates(p); return { kind: "수익률", target: ref(`proj-${p.id}`, esc(p.name)), what: `예상 ${pct(r.expected)} (계획 ${pct(r.plan)})`, amount: null, todo: "남은 비용 확인" }; }),
    ...over.map((p) => ({ kind: "예산", target: ref(`proj-${p.id}`, esc(p.name)), what: "쓴 돈+요청이 예산(실행가) 넘음", amount: projectBudget(p).over, todo: "남은 외주 계약 확인" })),
  ];
  return paper({ m, lead: picker, kind: `팀${m.teams.indexOf(t) + 1}`, title: `${t.name} ${month(m.monthSales.month)} 실적 보고`, to: `${t.name}장`, approve: ["담당", "팀장"],
    period: `${dot(`${m.monthSales.month}-01`)} ~ ${dot(m.asOf)}`,
    gist: `<p class="gist-line">올해 실적은 목표의 ${ratio(t.actualYtd, t.targetYtd)}%이고, 살펴볼 프로젝트는 ${items.length}건(3항)입니다.</p>` +
      grid(["항목", "실적|n", "목표|n", "달성률|n", "비고"], [
        `<tr><td>${mo}</td><td class="n">${fig(`team-${t.id}`, t.actualMonth)}</td><td class="n">${won(t.targetMonth)}</td><td class="n">${ratio(t.actualMonth, t.targetMonth)}%</td><td>모자람 ${won(Math.max(0, t.targetMonth - t.actualMonth))}</td></tr>`,
        `<tr class="strong"><td>올해 누계</td><td class="n">${fig(`team-${t.id}`, t.actualYtd)}</td><td class="n">${won(t.targetYtd)}</td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td><td>모자람 ${won(Math.max(0, t.targetYtd - t.actualYtd))}</td></tr>`]),
    body:
      item(1, "프로젝트 수익률", grid(["프로젝트", "거래처", "계약 금액|n", "계획|n", "예상|n", "차이(%p)|n", "예산"], rows) +
        (budgetRows(ps).length ? budgetChart({ label: `${t.name} 진행 중 프로젝트 예산 집행`, rows: budgetRows(ps) }) : "") +
        remark("예상 = 계약 금액 − 끝날 때 예상 원가(쓴 돈+요청과 예산 중 큰 쪽)")) +
      item(2, "확인 필요 사항", issueTable(items)),
    attach: [], pending: !m.monthSales.complete });
}
