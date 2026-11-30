// 대표 주간·월간·연간, 팀장 월간 보고서. 종이 보고서 양식(결재란·기준일·핵심 숫자·번호 절·"끝.")으로 그린다.
// 월간은 주간에, 연간은 월간에 절을 더한다. 숫자·글자는 #own/<ref> 로 본인 확인표와 이어진다.
import type { MonthFlow, Payout, Project, ReportModel } from "./model";
import { projectFourWeeks, projectRates, profitOf, sum, topBottom, withExpected, type Projection } from "./derive";
import { PENDING, day, esc, fig, md, month, pct, ratio, ref, won } from "./format";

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
/** 표 안 작은 글씨: "예상 +44,000,000 별도" */
const expLine = (n: number, sign: string) => (n ? `<span class="sub">예상 ${sign}${won(n)}</span>` : "");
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

// ───────── 문서 틀 ─────────

interface Key { label: string; value: string; note?: string }

function paper(o: { m: ReportModel; title: string; period: string; approve: string[] | null; keys: Key[]; body: string; pending: boolean; lead?: string }) {
  const { m } = o;
  const approve = o.approve
    ? `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th>${o.approve.map((a) => `<th>${a}</th>`).join("")}</tr><tr>${o.approve.map(() => `<td></td>`).join("")}</tr></table>`
    : "";
  return `<article class="doc paper">
${o.lead ?? ""}<header class="paper-head">
  <div class="paper-title">
    <p class="paper-co">${m.sample ? "(시안·가짜 숫자) " : ""}${esc(m.company)}</p>
    <h1>${esc(o.title)}</h1>
  </div>
  ${approve}
</header>
<dl class="paper-meta"><div><dt>보고 기준일</dt><dd>${m.asOf}</dd></div><div><dt>대상 기간</dt><dd>${o.period}</dd></div><div><dt>금액 단위</dt><dd>원</dd></div></dl>
<div class="keys">${o.keys.map((k) => `<div class="key"><p class="key-label">${k.label}</p><p class="key-value">${k.value}</p>${k.note ? `<p class="key-note">${k.note}</p>` : ""}</div>`).join("")}</div>
${o.body}
${o.pending ? `<p class="foot-note">* 표시: ${PENDING} — 마감 전이라 숫자가 바뀔 수 있습니다.</p>` : ""}
<p class="end">끝.</p>
</article>`;
}
const part = (no: number, title: string, body: string) => `<section class="doc-sec"><h2>${no}. ${title}</h2>${body}</section>`;
const sub = (title: string, body: string, note = "") => `<h3>${title}</h3>${note ? `<p class="meta">${note}</p>` : ""}${body}`;

// ───────── 1. 자금 흐름 ─────────

function cashWeek(m: ReportModel, st: ViewState, pj: Projection): string {
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const od = m.overdue;
  return [
    sub(`${day(m.fourWeeks.payDate)} 출금 목록`,
      table(["거래처 · 내용", "지급 요청", "금액|n"], pays.map((p) => `<tr><td>${ref(payRef(m, p.id), esc(p.client))}${p.request ? `<span class="sub">${esc(p.request.reason)}</span>` : ""}</td><td>${requestCell(m, p)}</td><td class="n">${fig(payRef(m, p.id), p.amount)}</td></tr>`),
        `<tr><th>합계</th><th>${pays.length}건</th><td class="n">${fig("pay", pj.payTotal)}</td></tr>`),
      `${pays.length}건 · 합계 ${won(pj.payTotal)}원 · 지급 요청은 인트라넷 지급요청서와 대조한 결과`),
    sub("앞으로 4주 잔액",
      table(["기간", "들어올 돈|n", "나갈 돈|n", "주말 잔액|n"], pj.weeks.map((w, i) =>
        `<tr><td><b>${["이번 주", "다음 주", "3주째", "4주째"][i] ?? `${i + 1}주째`}</b><span class="sub">${md(w.from)}~${md(w.to)}</span></td><td class="n">${won(w.in)}${expLine(w.expIn, "+")}</td><td class="n">${won(w.out)}${expLine(w.expOut, "−")}</td><td class="n"><b>${fig(`fw-w${i}`, w.end)}</b>${w.endExp !== w.end ? `<span class="sub">예상 포함 ${fig("exp", w.endExp)}</span>` : ""}</td></tr>`)),
      `시작: 오늘 계좌 잔액 ${fig("acct", m.fourWeeks.opening)}원 · 가장 적은 날 ${day(pj.low.date)} ${fig("fw-low", pj.low.balance)}원` +
      (m.fourWeeks.expected.length ? `<br>잔액은 확정분(자금계획·금요일 출금)만 셈. 작은 글씨 「예상」·「예상 포함」은 프로젝트 지급·입금 예상 ${m.fourWeeks.expected.length}건으로, 잔액에 넣지 않고 따로 적음.` : "")),
    sub("입금일 지난 미수금",
      od.length ? table(["거래처", "입금 약속일", "지난 날|n", "금액|n"], od.map((r) =>
        `<tr><td>${ref(`ar-${r.id}`, esc(r.client))}</td><td>${md(r.dueDate)}</td><td class="n">${r.daysLate}일</td><td class="n">${fig(`ar-${r.id}`, r.amount)}</td></tr>`),
        `<tr><th>합계</th><th>${od.length}건</th><td></td><td class="n">${fig("ar", sum(od))}</td></tr>`) : `<p>없습니다.</p>`),
  ].join("");
}

function cashMonth(m: ReportModel): string {
  const lm = m.lastMonth, y = m.asOf.slice(0, 4);
  const items = (xs: { id: string; label: string; amount: number }[], pre: string, total: number) =>
    table(["내용", "금액|n"], xs.map((x) => `<tr><td>${ref(`${pre}-${x.id}`, esc(x.label))}</td><td class="n">${fig(`${pre}-${x.id}`, x.amount)}</td></tr>`),
      `<tr><th>합계</th><td class="n">${fig("inout", total)}</td></tr>`);
  return [
    sub(`${month(lm.month)}${mark(lm.complete)} 들어온 돈`, items(lm.inItems, "in", lm.inTotal)),
    sub(`${month(lm.month)}${mark(lm.complete)} 나간 돈`, items(lm.outItems, "out", lm.outTotal)),
    sub("앞으로 6개월 잔액",
      flowTable(m.sixMonths, y), "잔액은 자금계획(확정) 기준 · 작은 글씨 「예상 포함」은 예상까지 넣었을 때 · 대출 상환과 세금은 달 아래"),
  ].join("");
}

/** 앞으로 달마다 잔액: 확정 잔액(굵게) + 예상 들고 남·예상까지 넣은 잔액(작은 글씨). 예상은 첫 달부터 쌓는다. */
function flowTable(ms: MonthFlow[], y: string) {
  return table(["달", "들어올 돈|n", "나갈 돈|n", "달말 잔액|n"], withExpected(ms).map((f) =>
    `<tr><td>${monthCell(f, y)}</td><td class="n">${won(f.in)}${expLine(f.expIn, "+")}</td><td class="n">${won(f.out)}${expLine(f.expOut, "−")}</td><td class="n"><b>${fig(`flow-${f.month}`, f.end)}</b>${f.endExp !== f.end ? `<span class="sub">예상 포함 ${won(f.endExp)}</span>` : ""}</td></tr>`));
}

// ───────── 2. 매출·실적 ─────────

function salesWeek(m: ReportModel): string {
  const s = m.monthSales;
  return sub(`${month(s.month)}${mark(s.complete)} 매출`,
    table(["구분", "금액|n"], [
      `<tr><td>매출</td><td class="n"><b>${fig("sales", s.sales)}</b></td></tr>`,
      `<tr><td>목표</td><td class="n">${won(s.target)}</td></tr>`,
      `<tr><td>달성률</td><td class="n">${ratio(s.sales, s.target)}%</td></tr>`])) +
    (s.invoicesDue.length ? sub("세금계산서 낼 것",
      table(["날", "거래처", "금액|n"], s.invoicesDue.map((v) => `<tr><td>${md(v.date)}</td><td>${ref(`inv-${v.id}`, esc(v.client))}</td><td class="n">${fig(`inv-${v.id}`, v.amount)}</td></tr>`),
        `<tr><th>합계</th><th>${s.invoicesDue.length}건</th><td class="n">${won(sum(s.invoicesDue))}</td></tr>`)) : "");
}

function salesMonth(m: ReportModel): string {
  return sub("팀별 실적",
    table(["팀", `${month(m.monthSales.month)}${mark(m.monthSales.complete)}|n`, "올해 누계|n", "목표 대비|n"], m.teams.map((t) =>
      `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td><td class="n">${fig(`team-${t.id}`, t.actualMonth)}</td><td class="n">${fig(`team-${t.id}`, t.actualYtd)}</td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td></tr>`),
      `<tr><th>합계</th><td class="n">${won(m.teams.reduce((a, t) => a + t.actualMonth, 0))}</td><td class="n">${won(m.teams.reduce((a, t) => a + t.actualYtd, 0))}</td><td class="n">${ratio(m.teams.reduce((a, t) => a + t.actualYtd, 0), m.teams.reduce((a, t) => a + t.targetYtd, 0))}%</td></tr>`),
    "목표 대비는 올해 누계 기준");
}

// ───────── 3. 이익 ─────────

export function profitTable(p: ReportModel["profit"], link: boolean) {
  const cols = [p.month, p.ytd];
  const keys = ["profit-month", "profit-ytd"];
  const line = (label: string, v: (x: typeof p.month) => number) => `<tr><td>${label}</td>${cols.map((x) => `<td class="n">${won(v(x))}</td>`).join("")}</tr>`;
  const last = cols.map((x, i) => `<td class="n"${link ? "" : ` id="r-${keys[i]}"`}>${link ? fig(keys[i], profitOf(x)) : won(profitOf(x))}</td>`).join("");
  return table(["구분", ...cols.map((x) => `${esc(x.label)}${mark(x.complete)}|n`)],
    [line("매출", (x) => x.revenue), line("비용", (x) => x.cost), line("감가상각비", (x) => x.depreciation)],
    `<tr><th>이익</th>${last}</tr>`);
}

// ───────── 4. 올해 정리(연간) ─────────

function projRow(m: ReportModel, p: Project) {
  const r = projectRates(p);
  return `<tr><td>${ref(`proj-${p.id}`, esc(p.name))}<span class="sub">${esc(teamName(m, p.teamId))} · ${esc(p.client)}</span></td><td class="n">${fig(`proj-${p.id}`, p.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.expected)}</td></tr>`;
}
function yearPart(m: ReportModel): string {
  const y = m.asOf.slice(0, 4);
  const { top, bottom } = topBottom(m.projects);
  const pcols = ["프로젝트", "계약 금액|n", "계획 수익률|n", "예상 수익률|n"];
  return [
    sub(`${y}년 달마다 자금`,
      table(["달", "들어온 돈|n", "나간 돈|n", "달말 잔액|n"], m.yearMonths.map((f) =>
        `<tr><td>${monthCell(f, y)}</td><td class="n">${won(f.in)}</td><td class="n">${won(f.out)}</td><td class="n">${fig(`flow-${f.month}`, f.end)}</td></tr>`),
        `<tr><th>합계</th><td class="n">${won(m.yearMonths.reduce((a, f) => a + f.in, 0))}</td><td class="n">${won(m.yearMonths.reduce((a, f) => a + f.out, 0))}</td><td></td></tr>`)),
    sub(`수익률 높은 프로젝트 ${top.length}개`, table(pcols, top.map((p) => projRow(m, p))), "예상 수익률 = 지금까지 쓴 비용 + 앞으로 들 비용 기준"),
    sub(`수익률 낮은 프로젝트 ${bottom.length}개`, table(pcols, bottom.map((p) => projRow(m, p)))),
    sub("내년 상반기 잔액",
      flowTable(m.nextYear, y), "잔액은 자금계획(확정) 기준 · 작은 글씨 「예상 포함」은 예상까지 넣었을 때"),
  ].join("");
}

// ───────── 핵심 숫자 ─────────

function weekKeys(m: ReportModel, st: ViewState, pj: Projection): Key[] {
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const od = m.overdue, s = m.monthSales;
  return [
    { label: `${md(m.fourWeeks.payDate)}(금) 출금`, value: fig("pay", pj.payTotal), note: `${pays.length}건` },
    { label: "4주 중 최저 잔액", value: fig("fw-low", pj.low.balance), note: (pj.low.balance >= 0 ? `${day(pj.low.date)}` : `<b class="bad">${day(pj.low.date)} 모자람</b>`) +
      (m.fourWeeks.expected.length ? `<br>예상 포함 ${pj.lowExp.balance < 0 ? `<b class="bad">${won(pj.lowExp.balance)}</b>` : won(pj.lowExp.balance)}` : "") },
    { label: "입금일 지난 미수금", value: od.length ? fig("ar", sum(od)) : "없음", note: od.length ? `${od.length}건 · 가장 오래된 것 ${Math.max(...od.map((r) => r.daysLate))}일` : "" },
    { label: `${month(s.month)}${mark(s.complete)} 매출`, value: fig("sales", s.sales), note: `목표의 ${ratio(s.sales, s.target)}%` },
  ];
}
function monthKeys(m: ReportModel): Key[] {
  const lm = m.lastMonth, six = lastOf(m.sixMonths), p = m.profit, y = m.asOf.slice(0, 4);
  return [
    { label: `${month(lm.month)}${mark(lm.complete)} 들어온 돈`, value: fig("inout", lm.inTotal), note: `나간 돈 ${won(lm.outTotal)}` },
    { label: `${p.month.label}${mark(p.month.complete)} 이익`, value: fig("profit-month", profitOf(p.month)), note: `${p.ytd.label} 누계 ${won(profitOf(p.ytd))}` },
    { label: "올해 매출 목표 대비", value: `${ratio(m.teams.reduce((a, t) => a + t.actualYtd, 0), m.teams.reduce((a, t) => a + t.targetYtd, 0))}%`, note: `목표 넘은 팀 ${m.teams.filter((t) => t.actualYtd >= t.targetYtd).length}/${m.teams.length}` },
    six ? { label: `${month(six.month, y)} 말 잔액(계획)`, value: fig(`flow-${six.month}`, six.end), note: "6개월 뒤" } : { label: "", value: "" },
  ];
}
function yearKeys(m: ReportModel): Key[] {
  const y = m.asOf.slice(0, 4), p = m.profit;
  const dec = m.sixMonths.find((f) => f.month === `${y}-12`) ?? lastOf(m.yearMonths);
  const low = [...m.nextYear].sort((a, b) => a.end - b.end)[0];
  return [
    { label: `${p.ytd.label}${mark(p.ytd.complete)} 매출`, value: won(p.ytd.revenue), note: `이익 ${won(profitOf(p.ytd))}` },
    { label: `${p.ytd.label}${mark(p.ytd.complete)} 이익`, value: fig("profit-ytd", profitOf(p.ytd)), note: `이익률 ${pct(p.ytd.revenue ? (profitOf(p.ytd) / p.ytd.revenue) * 100 : null)}` },
    { label: "올해 말 잔액(계획)", value: fig(`flow-${dec.month}`, dec.end), note: "" },
    low ? { label: "내년 상반기 가장 적은 잔액", value: fig(`flow-${low.month}`, low.end), note: `${month(low.month, y)} 말` } : { label: "", value: "" },
  ];
}

const anyPending = (m: ReportModel) => [m.monthSales, m.lastMonth, m.profit.month, m.profit.ytd, ...m.yearMonths].some((x) => !x.complete);
const weekPeriod = (m: ReportModel) => `${m.fourWeeks.weeks[0].from} ~ ${lastOf(m.fourWeeks.weeks).to}`;

export function renderCeoWeek(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  return paper({ m, title: "주간 보고", period: weekPeriod(m), approve: ["담당", "대표이사"], keys: weekKeys(m, st, pj), pending: !m.monthSales.complete,
    body: part(1, "자금 흐름", cashWeek(m, st, pj)) + part(2, `${month(m.monthSales.month)} 매출`, salesWeek(m)) });
}
export function renderCeoMonth(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  return paper({ m, title: `${month(m.lastMonth.month)} 월간 보고`, period: `${m.lastMonth.month}-01 ~ ${m.asOf}`, approve: ["담당", "대표이사"], keys: monthKeys(m), pending: anyPending(m),
    body: part(1, "자금 흐름", cashWeek(m, st, pj) + cashMonth(m)) + part(2, "매출·실적", salesWeek(m) + salesMonth(m)) +
      part(3, "이익", profitTable(m.profit, true) + `<p class="meta">감가상각비는 한 해 ${won(m.profit.depreciationYear)}원을 달마다 나눠 뺐습니다.</p>`) });
}
export function renderCeoYear(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  const y = m.asOf.slice(0, 4);
  return paper({ m, title: `${y}년 연간 보고`, period: `${y}-01-01 ~ ${m.asOf}`, approve: ["담당", "대표이사"], keys: yearKeys(m), pending: anyPending(m),
    body: part(1, "올해 정리", yearPart(m)) + part(2, "자금 흐름", cashWeek(m, st, pj) + cashMonth(m)) + part(3, "매출·실적", salesWeek(m) + salesMonth(m)) +
      part(4, "이익", profitTable(m.profit, true)) });
}

// ───────── 팀장 월간: 그 팀 숫자만(자금·다른 팀 없음) ─────────

export function renderTeam(m: ReportModel, teamId: string): string {
  const t = m.teams.find((x) => x.id === teamId) ?? m.teams[0];
  if (!t) return `<article class="doc paper"><p>팀 자료가 없습니다.</p></article>`;
  const ps = m.projects.filter((p) => p.teamId === t.id);
  const watch = ps.filter((p) => { const r = projectRates(p); return r.plan != null && r.expected != null && r.expected < r.plan - 5; });
  const picker = `<label class="picker no-print">팀 <select id="team-pick">${m.teams.map((x) => `<option value="${esc(x.id)}"${x.id === t.id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`;
  const mo = `${month(m.monthSales.month)}${mark(m.monthSales.complete)}`;
  const rows = ps.map((p) => {
    const r = projectRates(p);
    const gap = r.plan != null && r.expected != null ? r.expected - r.plan : null;
    return `<tr><td>${ref(`proj-${p.id}`, esc(p.name))}<span class="sub">${esc(p.client)}</span></td><td class="n">${fig(`proj-${p.id}`, p.planRevenue)}</td><td class="n">${pct(r.plan)}</td><td class="n">${pct(r.expected)}</td><td class="n${gap != null && gap < -5 ? " bad" : ""}">${gap == null ? "–" : `${gap > 0 ? "+" : ""}${gap.toFixed(1)}`}</td></tr>`;
  });
  return paper({ m, lead: picker, title: `${t.name} ${month(m.monthSales.month)} 실적`, period: `${m.monthSales.month}-01 ~ ${m.asOf}`, approve: null, pending: !m.monthSales.complete,
    keys: [
      { label: `${mo} 실적`, value: fig(`team-${t.id}`, t.actualMonth), note: `목표의 ${ratio(t.actualMonth, t.targetMonth)}%` },
      { label: "올해 누계", value: fig(`team-${t.id}`, t.actualYtd), note: `목표의 ${ratio(t.actualYtd, t.targetYtd)}%` },
      { label: "진행 프로젝트", value: `${ps.length}개`, note: watch.length ? `<b class="bad">수익률 떨어짐 ${watch.length}개</b>` : "크게 나빠진 것 없음" },
    ],
    body: part(1, "실적 대 목표", table(["기간", "실적|n", "목표|n", "달성률|n"], [
      `<tr><td>${mo}</td><td class="n">${fig(`team-${t.id}`, t.actualMonth)}</td><td class="n">${won(t.targetMonth)}</td><td class="n">${ratio(t.actualMonth, t.targetMonth)}%</td></tr>`,
      `<tr><td>올해 누계</td><td class="n">${fig(`team-${t.id}`, t.actualYtd)}</td><td class="n">${won(t.targetYtd)}</td><td class="n">${ratio(t.actualYtd, t.targetYtd)}%</td></tr>`])) +
      part(2, "프로젝트 수익률", table(["프로젝트", "계약 금액|n", "계획|n", "예상|n", "차이(%p)|n"], rows) +
        `<p class="meta">예상 = 지금까지 쓴 비용 + 앞으로 들 비용 기준 · 차이가 −5%p 넘게 나쁘면 빨간 글씨</p>`) });
}
