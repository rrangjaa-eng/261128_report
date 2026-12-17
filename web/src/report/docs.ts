// 대표 주간·월간·연간, 팀장 월간 보고서. 한국 회사 결재 보고서 양식:
// 결재란 · 제목 · 문서 정보(문서번호·작성일·수신·작성·보고 기간) · 보고 요약 · 1. 2. 3. 항목(가. 나. 다.) · 괘선 표 · 붙임(끝. 없음, 사용자 2026-12-01)
// 연간 보고는 그달 월간 보고를 붙임으로 단다. 숫자·글자는 화면에서 누르면 #own/<ref>(본인 확인표)로 간다. 인쇄하면 보통 글자.
import { LOANS, inAny } from "../calc/accounts";
import type { DeptPLPeriod, ExpectedItem, Loan, MonthFlow, Payout, Project, ReportModel, Statement, StatementSection } from "./model";
import { teamGross, teamGrossRate } from "./model";
import { addMonthsIso, expectedCarry, hasBudget, planWindow, ledgerProfit, ledgerRevenue, payGroups, projectBudget, projectFourWeeks, projectRates, preTaxOf, profitOf, shownProjects, sum, topBottomProfit, withExpected, type Projection } from "./derive";
import { PENDING, day, eok, esc, fig, figE, md, month, pct, ratio, record, ref, won } from "./format";
import { editId, paygKey, paygName, paygWhat, type EditKind } from "./edits";
import { bulletChart, columnsChart, lineChart, short, stackBar } from "./charts";
import { isoMonthEnd as monthEnd, toIso } from "../calc/util";
import { earlyWord } from "./changes";
import { eokT, wonT } from "../calc/money";

/** 대표 보고의 프로젝트 이름: 앞에 [번호]를 붙인다(2026-12-01 사용자). 번호는 줄이 바뀌어도 쪼개지지 않게. */
/** 긴 이름 줄임표(사용자 2026-12-02 점검: 모든 보고 표에서 프로젝트명·거래처명은 일정 폭에서 …, 전체 이름은 마우스를 올리면). */
export const pjT = (h: string, full: string) => `<span class="pj-t" title="${esc(full)}">${h}</span>`;
export const clT = (h: string, full: string) => `<span class="cl-t" title="${esc(full)}">${h}</span>`;
const projName = (code: string, name: string) => `<span class="pno">[${esc(code)}]</span> ${esc(name)}`;
/** 프로젝트 번호 칸(독립 칸: 본인 확인표와 같게). */
const pnoCell = (code: string | null | undefined) => `<td class="pno-c">${code ? esc(code) : ""}</td>`;

/** projYear: 프로젝트 표에서 고른 해("prev" = 작년). 다시 그려도 그대로 둔다. */
export interface ViewState { added: Set<string>; projYear?: "cur" | "prev" }

export function payoutsOf(m: ReportModel, st: ViewState): Payout[] {
  const extra = m.unplannedRequests.map((q) => ({ id: q.id, client: q.client, amount: q.amount, request: q, checked: st.added.has(q.id) }));
  return [...m.payouts, ...extra];
}
export const projection = (m: ReportModel, st: ViewState): Projection => projectFourWeeks(m.fourWeeks, payoutsOf(m, st));
/** 첫 화면 「이번 주 자금」: 자금 현황과 같은 전망(체크해 넣은 계획 없는 지급 요청까지)의 첫 주, 아직 금요일 출금에 넣지 않은 지급 요청(사용자 카드 2026-12-16). */
export function summaryWeek(m: ReportModel, st: ViewState) {
  const ps = payoutsOf(m, st), w = projectFourWeeks(m.fourWeeks, ps).weeks[0];
  const taken = new Set(ps.filter((p) => p.checked).map((p) => `req_${p.id}`));
  const reqs = (m.fourWeeks.expected ?? []).filter((e) => e.kind !== "들어옴" && e.id.startsWith("req_") && !taken.has(e.id));
  return {
    week: w ? { from: w.from, to: w.to, in: w.in, out: w.out, end: w.end, opening: m.fourWeeks.opening, expIn: w.expIn, expOut: w.expOut } : null,
    req: { n: reqs.length, amount: reqs.reduce((s, e) => s + e.amount, 0) },
  };
}

/** 이번 금요일 예정 이체 중 장부에 아직 안 들어온 것. 금요일 출금 표(대표 주간·자금 현황)에 줄로만, 합계에는 안 넣는다. */
export const fridayTransfers = (m: ReportModel) => m.plannedTransfers.filter((t) => t.state === "todo" && t.date === m.fourWeeks.payDate);
const payRef = (m: ReportModel, id: string) => (m.unplannedRequests.some((q) => q.id === id) ? `req-${id}` : `pay-${id}`);
export const teamName = (m: ReportModel, id: string) => m.teams.find((t) => t.id === id)?.name ?? "";
export const pend = (complete: boolean) => (complete ? "" : ` ${PENDING}`);
const lastOf = <T,>(xs: T[]) => xs[xs.length - 1];
const mark = (complete: boolean) => (complete ? "" : "*");

/** 머리칸 꼴: 「이름|n」(숫자 칸), 「이름|클래스 …」(그 클래스를 머리칸에 — 칸을 자리 번호가 아닌 이름으로 고르게). */
const headCell = (c: string) => {
  const m = /\|([a-z][\w-]*(?: [a-z][\w-]*)*)$/.exec(c);
  return m ? `<th class="${m[1]}">${c.slice(0, m.index)}</th>` : `<th>${c}</th>`;
};
export const table = (cols: string[], rows: string[], foot = "") =>
  `<table><thead><tr>${cols.map(headCell).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table>`;
export const eventsText = (f: MonthFlow) => f.events.map((e) => `${md(e.date)} ${e.kind} ${won(e.amount)}`).join(", ");
export const monthCell = (f: MonthFlow, y: string) =>
  `<span class="nowrap">${month(f.month, y)}${mark(f.complete)}</span>${f.noPlan ? ` <span class="pending">계획 없음</span>` : ""}${f.events.length ? `<span class="sub">${esc(eventsText(f))}</span>` : ""}`;

/** 지급 요청 칸: 인트라넷 지급요청서와 대조한 결과. 요청서 없음·금액 다름은 눈에 띄게. */
export function requestCell(m: ReportModel, p: Payout): string {
  const q = p.request;
  if (!q) return p.manual ? `<span class="sub">직접 입력</span>` : `<span class="warn">요청서 없음</span>`;
  const extra = m.unplannedRequests.some((x) => x.id === p.id) ? `<span class="sub">자금계획에 없던 요청</span>` : "";
  const diff = q.amount !== p.amount ? `<span class="sub warn">금액 다름 · 요청 ${won(q.amount)}</span>` : "";
  return `${esc(q.requester)} <span class="nowrap">${md(q.date)}</span>${diff}${extra}`;
}

// ───────── 손익 표(본인 화면도 씀) ─────────

/** 이익 표의 달 표시: 비용 전표가 아직 들어오는 달은 '잠정'(숫자는 장부 값 그대로). */
const provMark = (x: { complete: boolean; provisional?: boolean }) => mark(x.complete && !x.provisional);
/** 본인 화면 이익 표: 위하고 손익계산서 순서(매출 → 비용 → 영업이익 → 영업외 → 세전 이익). 모두 장부 값 그대로. */
export function profitTable(p: ReportModel["profit"], link: boolean) {
  const cols = [p.month, p.ytd];
  const keys = ["profit-month", "profit-ytd"];
  const line = (label: string, v: (x: typeof p.month) => number) => `<tr><td>${label}</td>${cols.map((x) => `<td class="n">${won(v(x))}</td>`).join("")}</tr>`;
  const op = `<tr class="strong"><th>영업이익</th>${cols.map((x, i) => `<td class="n"${link ? "" : ` id="r-${keys[i]}"`}>${link ? fig(keys[i], profitOf(x)) : `<b>${won(profitOf(x))}</b>`}</td>`).join("")}</tr>`;
  const hasNonOp = cols.some((x) => x.nonOpIncome != null);
  return table(["구분", ...cols.map((x) => `${esc(x.label)}${x.provisional ? " (잠정)" : ""}|n`)],
    [line("매출", (x) => x.revenue), line("비용(원가 + 판관비)", (x) => x.cost), line("감가상각비", (x) => x.depreciation), op,
      ...(hasNonOp ? [line("영업외수익", (x) => x.nonOpIncome ?? 0), line("영업외비용", (x) => x.nonOpExpense ?? 0)] : [])],
    hasNonOp ? `<tr><th>세전 이익</th>${cols.map((x) => `<td class="n">${won(preTaxOf(x))}</td>`).join("")}</tr>` : "");
}

/** 예상(추정) 금액의 구분별 계산 방법(대표 보고 붙임·본인 화면 공통). 항목마다의 식·숫자는 본인 확인표에서 펼쳐 본다. */
export const CAT_HOW: Record<string, string> = {
  "지급 요청(장부에 없음)": "인트라넷 지급요청서 금액 그대로. 대표 승인 전이고 장부·자금계획에 없는 요청만. 날짜는 지급예정일, 없으면 등록일에 그 거래처가 받아 온 날 수를 더함.",
  "프로젝트 남은 예산": "예산(실행가와 사전견적 × 원가율 중 큰 쪽) − 장부 원가 − 장부에 없는 지급 요청. 부가세를 더함. 관리팀 또는 팀장 승인이 끝난 프로젝트는 0.",
  "세금": "부가세: 장부 부가세예수금 − 부가세대급금(분기마다, 다음 달 25일). 원천세 등: 장부 예수금 잔액을 납부처별 납부 주기(매달·반기)대로.",
  "예정일 지난 자금계획": "자금계획 금액 그대로. 예정일이 지났는데 장부에서 확인되지 않은 것을 이번 주 금요일로 옮김.",
  "자금계획에 없는 미수": "장부 외상매출금의 남은 금액. 날짜는 매출일에 그 거래처가 입금해 온 날 수(기록이 적으면 회사 평균)를 더함.",
  "카드 대금": "다음 결제는 위하고 카드 사용 목록의 실제 사용액. 그 뒤는 이번 달 사용을 한 달 치로 환산한 금액과 앞 석 달 평균 중 큰 쪽. 프로젝트 원가 몫은 뺌(남은 예산과 겹침).",
  "고정 지출": "장부에서 매월 되풀이해 나간 금액(급여·임차료 등)의 직전 달 금액. 급여 등 미지급비용은 장부 잔액.",
  "법인세": "결산 칸의 연말 어림 법인세(감면 뒤 + 농어촌특별세 − 선납세금)는 다음 해 3월 31일, 법인지방소득세(산출세액의 10%)는 4월 30일, 중간예납은 8월 31일.",
  "차입금 만기": "차입금현황의 일시상환 잔액을 만기일에. 자금계획에 같은 차입처·금액이 있으면 넣지 않음.",
  "차입금 분할 상환": "장부에서 매달 이어진 원금 상환 전표의 직전 상환액을 같은 날짜로. 이자는 고정 지출에 따로 있음.",
  "직접 넣은 예정 출금": "자금 현황 › 주별 예상 › 자세히에서 직접 넣은 날짜·금액 그대로. 날짜가 지나면 빠짐.",
};
export interface CatSum { cat: string; count: number; in: number; out: number }
export function expectedByCat(xs: ExpectedItem[]): CatSum[] {
  const mp = new Map<string, CatSum>();
  for (const e of xs) { const c = e.cat ?? "그 밖", v = mp.get(c) ?? { cat: c, count: 0, in: 0, out: 0 }; v.count++; if (e.kind === "들어옴") v.in += e.amount; else v.out += e.amount; mp.set(c, v); }
  return [...mp.values()].sort((a, b) => b.in + b.out - a.in - a.out);
}

// ───────── 문서 틀 ─────────
// 대표가 한 장에서 알아보게: 첫 장 "보고 요약" 표가 대표의 질문에 답(금액 + 판단)하고, 아래 항목은 그 근거 표.
// 금액은 "4억 4,770만"처럼 억·만 원으로(정확한 원 단위는 누르면 본인 확인표에서 본다).

/** 2026. 11. 30. */
export const dot = (d: string) => `${d.slice(0, 4)}. ${+d.slice(5, 7)}. ${+d.slice(8, 10)}.`;
/** 주차 이름(월간·연간 제목과 같은 꼴): 그 주 목요일이 든 달의 몇째 주. 예 2026-11-30(월) → 「2026년 12월 1주차」. */
export function weekLabel(from: string): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  return `${d.getUTCFullYear()}년 ${weekName(from)}`;
}
/** 연도 없는 주차 이름: 「12월 1주차」(4주 표의 줄 이름, 제목과 같은 규칙). */
export function weekName(from: string): string {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  return `${d.getUTCMonth() + 1}월 ${Math.ceil(d.getUTCDate() / 7)}주차`;
}
const docNo = (kind: string, d: string) => `재무-${d.replace(/-/g, "").slice(2)}-${kind}`;

/** 괘선 표: 위·아래 굵은 선, 안쪽 가는 선. 금액 단위는 문서 정보에 한 번만 적는다(표마다 안 붙임).
 *  칸마다 칸 이름(data-l)을 붙여 둔다: 휴대폰에서 4칸 이상 표는 줄마다 한 덩이로 쌓고(stack) 「칸 이름 값」으로 보인다.
 *  줄의 마지막 금액 칸(key)은 휴대폰에서 오른쪽 위에 크게. */
export const grid = (cols: string[], rows: string[], foot = "") => {
  const heads = cols.map((c) => c.replace(/\|n$/, ""));
  const stack = cols.length >= 4;
  return `<div class="tw"><table class="grid${stack ? " stack" : ""}"><thead><tr>${cols.map((c, i) => `<th${c.endsWith("|n") ? ` class="n"` : ""}>${heads[i]}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => labelRow(r, heads)).join("")}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table></div>`;
};
/** 줄의 칸마다 칸 이름을 붙인다. 앞 줄의 rowspan 때문에 칸이 모자라면 오른쪽 끝에 맞춘다. 칸 안에 든 표(근거 전표 등)는 건드리지 않는다. */
const TOK = /<(\/?)table\b[^>]*>|<td(?=[\s>])([^>]*)>/g;
function labelRow(row: string, heads: string[]): string {
  const top: string[] = [];   // 바깥 칸의 속성
  let depth = 0;
  for (const t of row.matchAll(TOK)) { if (t[0].startsWith("<td")) { if (!depth) top.push(t[2]); } else depth += t[1] ? -1 : 1; }
  if (!top.length) return row;
  const span = (a: string) => +(a.match(/colspan="(\d+)"/)?.[1] ?? 1);
  const width = top.reduce((a, t) => a + span(t), 0);
  const keyAt = top.length > 1 ? top.map((t, j) => (/class="n"/.test(t) && j > 0 ? j : -1)).filter((j) => j >= 0).pop() ?? -1 : -1;
  let col = Math.max(0, heads.length - width), i = 0;
  depth = 0;
  return row.replace(TOK, (all, close: string | undefined, attrs: string | undefined) => {
    if (!all.startsWith("<td")) { depth += close ? -1 : 1; return all; }
    if (depth) return all;
    const j = i++, c = col;
    col += span(attrs!);
    const a = j === keyAt ? attrs!.replace('class="n"', 'class="n key"') : attrs!;
    const l = (heads[c] ?? "").replace(/<[^>]*>/g, "").replace(/"/g, "");
    return span(attrs!) === 1 && l ? `<td${a} data-l="${l}">` : `<td${a}>`;
  });
}
export interface Paper {
  m: ReportModel; kind: string; title: string; period: string; to: string;
  approve: string[]; gist: string; body: string; attach: { title: string; body: string }[]; pending: boolean; lead?: string;
  /** 문서 정보에 한 번 적는 금액 단위. 기본 「억·만 원」 */
  unit?: string;
  /** article 에 더 붙일 클래스(예: 경영관리 보고 mgdoc). */
  cls?: string;
}

export function paper(o: Paper): string {
  const { m } = o;
  const approve = `<table class="approve" aria-label="결재"><tr><th rowspan="2" class="approve-side">결<br>재</th>${o.approve.map((a) => `<th>${a}</th>`).join("")}</tr><tr>${o.approve.map(() => `<td></td>`).join("")}</tr></table>`;
  const att = o.attach.length
    ? `<div class="attach"><span class="attach-h">붙임</span><ol>${o.attach.map((a, i) => `<li>${i + 1}. ${a.title} 1부.</li>`).join("")}</ol></div>`
    : "";
  const annex = o.attach.map((a, i) => `<section class="annex"><p class="annex-h">붙임 ${i + 1}</p><h2 class="annex-title">${a.title}</h2>${a.body}</section>`).join("");
  return `<article class="doc kdoc${String(o.kind ?? "").startsWith("팀") ? " kdoc-team" : ""}${o.kind === "주간" ? " kdoc-week" : ""}${o.cls ? ` ${o.cls}` : ""}">
${o.lead ?? ""}<header class="kdoc-head"><h1 class="kdoc-title">${esc(o.title)}</h1><div class="kdoc-top">${approve}</div></header>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${docNo(o.kind, m.asOf)}${m.sample ? " (시안·가짜 숫자)" : ""}</td><th>작성일</th><td>${dot(m.asOf)}</td></tr>
<tr><th>수신</th><td>${o.to}</td><th>작성</th><td>재무 담당</td></tr>
<tr><th>보고 기간</th><td>${o.period}</td><th>금액 단위</th><td>${o.unit ?? "억·만 원"}</td></tr>
</table>
<section class="gist-sec gist-box"><h2>보고 요약</h2>${o.gist}</section>
${o.body}
${o.pending ? `<p class="note">* 잠정 숫자(바뀔 수 있음).</p>` : ""}
${att}
${annex}
</article>`;
}
export const item = (no: number, title: string, body: string) => `<section class="item"><h2>${no}. ${title}</h2>${body}</section>`;
const KO = ["가", "나", "다", "라", "마", "바", "사"];
export const sub = (no: number, title: string, body: string) => `<div class="sub-item"><p><span class="ko">${KO[no]}.</span>${title}</p>${body}</div>`;
export const remark = (s: string) => `<p class="remark">※ ${s}</p>`;
export const n = (s: string) => `<td class="n">${s}</td>`;
/** 대표 보고에서 고칠 수 있는 줄: [고치기] 때 이 줄을 누르면 입력 창이 열린다(edits.ts). 열쇠가 없으면 고칠 수 없음. */
const edRow = (kind: EditKind, key: string | null | undefined) => (key ? ` data-edit="${esc(kind)}|${esc(key)}"` : "");
/** 고친 칸 표시(화면에만). */
const edTag = (m: ReportModel, kind: EditKind, key: string | null | undefined, ...fields: string[]) =>
  key && fields.some((f) => m.edited?.has(editId(kind, key, f))) ? `<sup class="ed no-print">고침</sup>` : "";

/** 보고 요약 표: 확인할 것(대표가 궁금한 것) | 판단(굵게) + 까닭(작게) | 금액. 질문 순서 = 본문 항목 순서. */
interface QRow { q: string; a: string; amt: string; strong?: boolean; /** 가장 중요한 금액(주간 출금 예정): 금액 칸을 크게·바탕 음영. */ key?: boolean }
/** 답을 판단 한 마디와 까닭으로 나눈다: 맨 앞 <b>…</b> 또는 14자 이하 첫 문장이 판단. 그보다 길면 답 전체가 판단. */
export function verdictSplit(a: string): string {
  let verdict = "", rest = a.trim();
  const b = rest.match(/^<b>(.*?)<\/b>\s*(.*)$/s);
  if (b) { verdict = b[1].replace(/\.$/, ""); rest = b[2].replace(/^\.\s*/, ""); }
  else { const m = rest.match(/^([^.<]{1,14})\.\s*(.*)$/s); if (m) { verdict = m[1]; rest = m[2]; } else { verdict = rest.replace(/\.$/, ""); rest = ""; } }
  return `${verdict ? `<span class="verdict">${verdict}</span>` : ""}${rest ? `<span class="why">${rest}</span>` : ""}`;
}
const qTable = (rows: QRow[]) =>
  grid(["확인할 것", "판단", "금액|n"], rows.map((r) =>
    `<tr${r.strong || r.key ? ` class="${[r.strong ? "strong" : "", r.key ? "key-amt" : ""].filter(Boolean).join(" ")}"` : ""}><td class="q">${r.q}</td><td class="a">${verdictSplit(r.a)}</td>${n(r.amt)}</tr>`));
const pe = (v: number | null | undefined) => (v == null ? "–" : eok(v));
/** 지난번과 비교한 말: "지난주보다 870만 늘어남" */
const vs = (label: string, now: number, prev: number | null | undefined) =>
  prev == null ? "" : now === prev ? ` ${label}와 같음.` : ` ${label}보다 ${eok(Math.abs(now - prev))} ${now > prev ? "많음" : "적음"}.`;

/** 최소 보유현금 기준으로 돈이 모자라는지 */
const spare = (m: ReportModel, low: number) => low - m.minCash;
const keepText = (m: ReportModel) => `최소 보유현금 ${eokT(m.minCash)}`;
/** "(최소 보유현금 N원 포함)" — 정하지 않았으면(0) 빈 글자 */
/** 판단은 확정분(그래프·표와 같은 값)으로 한다. 어림 예상(남은 예산·미수)은 표 아래 한 줄에만(사용자 2026-12-04 「전부 고쳐」: 요약·그래프·표 숫자를 하나로). */
interface Low { when: string; bal: number }
const lowAnswer = (m: ReportModel, w: Low) => {
  const ok = spare(m, w.bal) >= 0;
  const head = ok ? `<b>부족하지 않음.</b>` : `<b>부족.</b>`;
  // 상세 안내(예상 넣으면·최소 보유현금 포함)는 지움(사용자 2026-12-02).
  const base = `가장 적은 ${w.when}에 ${eokT(w.bal)} 남음.`;
  const keep = ok ? "" : m.minCash ? ` 최소 보유현금보다 ${eokT(-spare(m, w.bal))} 적음.` : ` ${eokT(-w.bal)} 부족.`;
  return `${head} ${base}${keep}`;
};

// ───────── 확인 필요 사항 ─────────

interface Issue { kind: string; target: string; what: string; amount: number | null; todo: string }
function issues(m: ReportModel, st: ViewState, kinds: ("pay" | "ar" | "team" | "cash")[], low?: { label: string; balance: number }): Issue[] {
  const out: Issue[] = [];
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  if (kinds.includes("cash") && low && spare(m, low.balance) < 0) out.push({ kind: "자금", target: low.label, what: "최소 보유현금보다 적어짐", amount: -spare(m, low.balance), todo: "지급 미루기·입금 당기기 검토" });
  if (kinds.includes("pay")) {
    for (const p of pays.filter((x) => !x.request)) out.push({ kind: "지급", target: ref(payRef(m, p.id), esc(p.client)), what: "지급요청서 없음", amount: p.amount, todo: "요청서 받은 뒤 지급" });
    for (const p of pays.filter((x) => x.request && x.request.amount !== x.amount)) out.push({ kind: "지급", target: ref(payRef(m, p.id), esc(p.client)), what: `요청서 금액(${eok(p.request!.amount)})과 다름`, amount: p.amount, todo: "금액 확인" });
  }
  if (kinds.includes("ar")) for (const r of m.overdue.filter((x) => x.daysLate >= 30)) out.push({ kind: "매출채권", target: ref(`ar-${r.id}`, esc(r.client)), what: `입금 예정일에서 ${r.daysLate}일 지남`, amount: r.amount, todo: "입금 날짜 확인" });
  return out;
}
const issueTable = (xs: Issue[]) => grid(["번호", "구분", "대상", "내용", "금액|n", "조치"],
  xs.length ? xs.map((x, i) => `<tr><td class="c">${i + 1}</td><td>${x.kind}</td><td>${x.target}</td><td>${x.what}</td>${n(x.amount == null ? "" : eok(x.amount))}<td>${x.todo}</td></tr>`)
    : [`<tr><td class="c" colspan="6">없음</td></tr>`]);

const anyPending = (m: ReportModel) => [m.monthSales, m.lastMonth, m.profit.month, m.profit.ytd, ...m.yearMonths].some((x) => !x.complete) || !!m.profit.month.provisional;

// ───────── 자금 표 ─────────

function payTable(m: ReportModel, st: ViewState, pj: Projection) {
  // 금액 큰 순(대표가 큰 출금부터 보게, 사용자 2026-12-04). 합계 줄은 맨 위 그대로.
  const pays = payoutsOf(m, st).filter((p) => p.checked).sort((a, b) => b.amount - a.amount);
  // 지급요청서가 없고 같은 자금항목(위하고 자금항목 코드)인 줄이 3건 이상이면 한 줄로 묶는다(예: 직원별 10만 원 8줄). 내역은 본인 확인표.
  // 고치기 때는 묶음 줄 대신 건별 줄을 펼쳐 한 건씩 고친다(사용자 2026-12-03 「복리후생비 8건은 왜 수정이 안 되는데」). 인쇄·보기는 묶음 줄.
  const groups = payGroups(pays);
  const grouped = (p: Payout) => !p.request && !!p.item && groups.has(p.item);
  const done = new Set<string>();
  const rows: string[] = [];
  /** 건별 한 줄. inGroup: 묶음 안 줄(고치기 때만 보임, 숫자는 묶음 줄이 이미 셈). */
  const one = (p: Payout, inGroup = false) => {
    const q = p.request, pr = p.project !== undefined ? p.project : q?.project ?? null;
    const known = pr && shownProjects(m.projects).some((x) => x.id === pr.code);   // 프로젝트 코드로만 잇는다
    // 내용은 요청 항목 한 줄만(요청 상세의 일정 협의 경위·「- 세금계산서」 같은 메모는 대표 보고에 넣지 않음, 사용자 2026-12-04). 항목이 비면 상세.
    const what = p.what !== undefined ? p.what : q ? q.item || q.detail || "" : inGroup ? p.itemName ?? "" : "";
    // 자금계획에 없던 요청은 요청 번호(=id), 자금계획 출금은 원 전표 열쇠로 고친다.
    const isReq = m.unplannedRequests.some((x) => x.id === p.id);
    const [kind, key]: [EditKind, string | null | undefined] = isReq ? ["req", p.id] : ["pay", p.key];
    const proj = m.projects.find((x) => x.id === pr?.code)?.name ?? pr?.name ?? "";
    const amt = inGroup ? ref(payRef(m, p.id), eok(p.amount)) : figE(payRef(m, p.id), p.amount);
    return `<tr${inGroup ? ` class="payg-item"` : ""}${edRow(kind, key)}><td class="cl" title="${esc(p.client)}"><span class="cl-t">${ref(payRef(m, p.id), esc(p.client))}</span></td>${pnoCell(pr?.code)}<td class="pj"${proj ? ` title="${esc(proj)}"` : ""}>${pr && proj ? `<span class="pj-t">${known ? ref(`proj-${pr.code}`, esc(proj)) : esc(proj)}</span>` : !q && !what && !inGroup ? `<span class="pj-t">자금계획(요청서 없음)</span>` : ""}${edTag(m, kind, key, "project")}</td><td class="wt"${what ? ` title="${esc(what)}"` : ""}><span class="wt-t">${esc(what)}</span>${edTag(m, kind, key, "what")}</td>${n(amt + edTag(m, kind, key, "amount"))}</tr>`;
  };
  for (const p of pays) {
    if (grouped(p)) {
      if (done.has(p.item!)) continue;
      done.add(p.item!);
      const g = groups.get(p.item!)!;
      const gk = paygKey(m, p.item!);
      const lab = m.groupLabels?.[gk] ?? {};
      const nm = lab.name ?? paygName(p.itemName || "같은 자금항목", g.length), wt = lab.what ?? paygWhat(g.length);
      const tag = g.some((x) => edTag(m, "pay", x.key, "project", "what", "amount")) ? `<sup class="ed no-print">고침</sup>` : "";
      rows.push(`<tr class="payg-sum"${edRow("payg", gk)}><td class="cl" title="${esc(nm)}"><span class="cl-t">${ref("pay-h", esc(nm))}</span>${edTag(m, "payg", gk, "name")}</td><td class="pno-c"></td><td class="pj"></td><td>${esc(wt)}${edTag(m, "payg", gk, "what")}${tag}</td>${n((record(`payg-${p.item}`, sum(g)), ref("pay-h", eok(sum(g)))))}</tr>`);
      for (const x of g) rows.push(one(x, true));
      continue;
    }
    rows.push(one(p));
  }
  // 합계를 표 맨 위(머리 바로 아래)에: 총 출금액이 먼저 보이고, 인쇄로 여러 쪽에 걸쳐도 첫 쪽 위에 있다(사용자 2026-12-02).
  const total = `<tr class="key-amt pay-total"><th colspan="4">출금 예정 합계 ${pays.length}건</th>${n(figE("pay", pj.payTotal))}</tr>`;
  // 그 금요일 예정 이체(장부에 아직 안 들어온 것): 표 맨 아래 줄로만, 합계·건수·잔액에는 넣지 않는다(사용자 카드 2026-12-17).
  const tr = fridayTransfers(m).map((t) =>
    `<tr class="pay-transfer"><td class="cl"><span class="cl-t">통장 간 이체</span></td><td class="pno-c"></td><td class="pj"></td><td class="wt" title="${esc(`${t.from} → ${t.to}`)}"><span class="wt-t">${esc(t.from)} → ${esc(t.to)}</span></td>${n(eok(t.amount))}</tr>`);
  return grid(["거래처", "번호", "프로젝트", "내용", "금액|n"], [total, ...rows, ...tr]);
}

/** "2026-11" → "2026-11-30" */
/** 보고 기간 끝: 그 달 말일, 기준일이 그보다 앞이면 기준일. */
const periodEnd = (mo: string, asOf: string) => (monthEnd(mo) < asOf ? monthEnd(mo) : asOf);
/** 지난 예상과 실제 한 줄(사용자 2026-12-02 승인, 제안 18): 지난 예상이 얼마나 맞았는지 대표가 함께 본다. 기록이 없으면 내지 않는다. */
export function fcLine(m: ReportModel): string {
  const f = m.fcCheck;
  if (!f) return "";
  const d = f.actual - f.predicted;
  const r = f.predicted ? `, 오차 ${((Math.abs(d) / Math.abs(f.predicted)) * 100).toFixed(1)}%` : "";
  return `지난 예상과 실제: ${md(f.made)}에 예상한 ${md(f.on)} 잔액 ${eokT(f.predicted)}, 실제 ${eokT(f.actual)}${d === 0 ? "(예상과 같음)" : `(예상보다 ${eokT(Math.abs(d))} ${d > 0 ? "많음" : "적음"}${r})`}.`;
}
function fourWeeks(m: ReportModel, pj: Projection) {
  const hasExp = m.fourWeeks.expected.length > 0;
  const lowI = pj.days.findIndex((d) => d.date === pj.low.date);
  const end = lastOf(pj.weeks);
  const chart = lineChart({ label: "앞으로 4주 날마다 잔액", x: pj.days.map((d) => md(d.date)), xEvery: 7, height: 150,
    series: [{ label: "확정 잔액", values: pj.days.map((d) => d.bal) }, ...(hasExp ? [{ label: "예상까지 넣으면", values: pj.days.map((d) => d.balExp) }] : [])],
    floor: m.minCash ? { value: m.minCash, label: `최소 보유현금 ${short(m.minCash)}` } : undefined,
    low: lowI >= 0 ? { i: lowI, text: `가장 적음 ${md(pj.low.date)} ${short(pj.low.balance)}` } : undefined });
  const wk = (w: { from: string; to: string }) => `<td>${weekName(w.from)} <span class="nowrap">(${md(w.from)}~${md(w.to)})</span></td>`;
  // 확정 = 자금계획 + 확실한 예상(지급 요청·고정 지출·세금 등), 「예상까지」 = 어림 예상(프로젝트 남은 예산·미수 입금)까지(사용자 2026-12-04).
  // 「예상까지」는 표 칸이 아니라 표 아래 한 줄(마지막 주)로(사용자 2026-12-04).
  const lw = lastOf(pj.weeks);
  return chart + grid(["기간", "입금 예정|n", "출금 예정|n", "주말 잔액|n"],
    pj.weeks.map((w, i) => `<tr>${wk(w)}${n(eok(w.in))}${n(eok(w.out))}${n(figE(`fw-w${i}`, w.end))}</tr>`)) +
    (lw && lw.endExp !== lw.end ? remark(`예상까지 계산한 ${weekName(lw.from)} 주말 잔액 ${eokT(lw.endExp)}.`) : "") +
    (fcLine(m) ? remark(fcLine(m)) : "");
}

/** 입금 예정일이 지난 것: 거래처명은 줄임표 없이 전체(사용자 2026-12-02). 다른 표의 거래처 칸은 그대로 줄임표. */
function overdueTable(m: ReportModel) {
  const od = m.overdue;
  return od.length ? grid(["거래처", "입금 예정일", "지난 날|n", "금액|n"], od.map((r) =>
    `<tr${edRow("ar", r.key)}><td class="cl full">${clT(ref(`ar-${r.id}`, esc(r.client)), r.client)}</td><td>${dot(r.dueDate)}</td>${n(`${r.daysLate}일`)}${n(figE(`ar-${r.id}`, r.amount) + edTag(m, "ar", r.key, "amount"))}</tr>`),
    `<tr><th colspan="3">합계 ${od.length}건</th>${n(figE("ar", sum(od)))}</tr>`) : `<p class="plain">없음</p>`;
}
/** 계산서 미발행: 합계만(사용자 요청 2026-11-30). 건별 내역은 본인 확인표·경영관리 보고. */
function invoiceTable(m: ReportModel) {
  const inv = m.monthSales.invoicesDue;
  if (!inv.length) return `<p class="plain">없음</p>`;
  const noQuote = inv.filter((v) => v.amount == null).length;
  return grid(["구분", "건수|n", "금액|n"], [`<tr><td>계산서 미발행</td>${n(`${inv.length}건`)}${n(figE("inv", inv.reduce((a, v) => a + (v.amount ?? 0), 0)))}</tr>`]);
}

/** 큰 지출 주석에 적는 금액 기준(1,000만 원). 그보다 작은 세금·상환은 표의 출금 예정에만 들어 있다. */
const BIG_EVENT = 10_000_000;
/** 자금계획이 없는 달이 섞여 있으면 판단 뒤에 붙이는 말(계획 없는 달은 잔액이 앞 달 그대로라 "부족하지 않음"이 그 달까지의 말이 아니다). */
const planNote = (ms: MonthFlow[], y: string) => {
  const no = ms.filter((f) => f.noPlan), has = ms.filter((f) => !f.noPlan);
  return !no.length ? "" : has.length ? ` 자금계획은 ${month(lastOf(has).month, y)}까지만 있어 그 뒤는 알 수 없음.` : " 자금계획이 없는 달이라 알 수 없음.";
};
interface MonthsOpt { /** 이 목록보다 앞 달에 쌓인 예상 순액(derive.expectedCarry) */ carry?: number; /** 지난 달(장부)과 앞 달(계획)이 섞인 표 */ mixed?: boolean }
/** 달마다 자금: 그림(월말 잔액·예상·최소 보유현금) + 표(들어올·나갈·월말 잔액·여유) */
function monthsTable(m: ReportModel, ms: MonthFlow[], y: string, chartLabel = "월말 잔액") {
  const { chart, table } = monthsParts(m, ms, y, chartLabel);
  return chart + table;
}
/** 달마다 자금의 그림과 표(+설명). 연간 보고는 표를 붙임으로 보낸다. */
function monthsParts(m: ReportModel, ms: MonthFlow[], y: string, chartLabel = "월말 잔액", o: MonthsOpt = {}) {
  const rows = withExpected(ms, o.carry ?? 0);
  const hasExp = rows.some((f) => f.endExp !== f.end);
  const ev = ms.flatMap((f) => f.events).filter((e) => e.amount >= BIG_EVENT);
  const lowI = rows.reduce((b, f, i) => (f.end < rows[b].end ? i : b), 0);
  const chart = rows.length > 1 ? lineChart({ label: chartLabel, x: rows.map((f) => `${+f.month.slice(5)}월`)   /* 「27.1월」 대신 「1월」(사용자 2026-12-04), 해는 아래 표에 */, height: 190,
    series: [{ label: "월말 잔액", values: rows.map((f) => f.end) }, ...(hasExp ? [{ label: "예상까지 넣으면", values: rows.map((f) => f.endExp) }] : []),
      // 정기예금 포함: 표의 정기예금 잔액 칸이 있는 달만(장부 달). 넣은 달에 자금이 준 것처럼 보이지 않게(사용자 2026-12-01).
      ...(rows.some((f) => f.depositEnd) ? [{ label: "정기예금 포함", values: rows.map((f) => (f.depositEnd ? f.end + f.depositEnd : null)), dotted: true }] : [])],
    floor: m.minCash ? { value: m.minCash, label: `최소 보유현금 ${short(m.minCash)}` } : undefined,
    low: { i: lowI, text: `가장 적음 ${short(rows[lowI].end)}` } }) : "";
  const mc = (f: MonthFlow) => `<td>${month(f.month, y)}${mark(f.complete)}${f.noPlan ? `<span class="sub">계획 없음</span>` : ""}</td>`;
  // 정기예금·적금 잔액 칸: 월말 잔액에는 정기예금이 없어 넣은 달에 돈이 준 것처럼 보인다 → 그 달 말 정기예금 잔액을 옆에 보인다(장부가 있는 지난 달만).
  const hasDep = ms.some((f) => f.depositEnd);
  const [inL, outL] = o.mixed ? ["입금(예정 포함)", "출금(예정 포함)"] : ["입금 예정", "출금 예정"];
  return { chart, table: grid(["달", `${inL}|n`, `${outL}|n`, ...(hasDep ? ["정기예금 잔액|n"] : []), "월말 잔액|n"], rows.map((f) => `<tr>${mc(f)}${n(eok(f.in))}${n(eok(f.out))}${hasDep ? n(f.depositEnd == null ? "" : eok(f.depositEnd)) : ""}${n(figE(`flow-${f.month}`, f.end))}</tr>`)) +
    // 「예상까지」는 표 칸이 아니라 한 줄: 3개월 뒤 달(자금계획을 받는 마지막 달) 말 잔액(사용자 2026-12-04). 지난 달 섞인 표(연간)는 넣지 않는다.
    (() => { if (o.mixed || !hasExp) return ""; const t = addMonthsIso(m.asOf.slice(0, 7), 3), f = rows.find((x) => x.month === t) ?? lastOf(rows); return f.endExp !== f.end ? remark(`예상까지 계산한 ${month(f.month, y)} 말 잔액 ${eokT(f.endExp)}.`) : ""; })() +
    // 상세 안내(월말 잔액 정의·정기예금·예상 넣으면)는 지우고 큰 지출 한 줄만(사용자 2026-12-02)
    (ev.length ? remark(`큰 지출(${eokT(BIG_EVENT)} 이상): ${ev.map((e) => `${md(e.date)} ${e.kind}(${esc(e.label)}) ${eok(e.amount)}`).join(", ")}.`) : "") };
}

// ───────── 대표 주간 ─────────
// 대표의 질문: ①금요일에 얼마 나가나(결재) ②4주 동안 돈이 모자라지 않나 ③못 받은 돈은 ④이번 달 매출은(달 목표는 대표 보고에 넣지 않음, 사용자 2026-12-01)

export function renderCeoWeek(m: ReportModel, st: ViewState): string {
  const pj = projection(m, st);
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const s = m.monthSales, od = m.overdue, lw = m.lastWeek;
  const end4 = lastOf(pj.weeks);
  const sp = spare(m, pj.low.balance);
  const late30 = od.filter((r) => r.daysLate >= 30).length;
  return paper({ m, kind: "주간", title: `${weekLabel(m.fourWeeks.weeks[0].from)} 주간 자금 보고`, to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(m.fourWeeks.weeks[0].from)} ~ ${dot(end4.to)} (4주)`,
    gist: qTable([
      { q: `이번 금요일(${md(m.fourWeeks.payDate)}) 출금 예정`, a: `<b>결재해 주십시오.</b> ${pays.length}건.`, amt: figE("pay", pj.payTotal), strong: true, key: true },
      { q: `현재 잔액(${md(m.asOf)} 장부)`, a: "", amt: eok(m.fourWeeks.opening) },
      { q: "4주 안에 자금이 부족한가?", a: lowAnswer(m, { when: `날(${md(pj.low.date)})`, bal: pj.low.balance }), amt: figE("fw-low", pj.low.balance) },
      { q: "연체 매출채권", a: od.length ? `${od.length}건.${late30 ? ` ${late30}건은 30일 넘게 연체.` : ""}${vs("지난주", sum(od), lw?.overdue)}` : "없음.", amt: figE("ar", sum(od)) },
      { q: `${month(s.month)} 매출${mark(s.complete)}`, a: "", amt: figE("sales", s.sales) },
    ]),
    body:
      item(1, `${day(m.fourWeeks.payDate)} 출금 (결재 요청)`, payTable(m, st, pj)) +
      item(2, "향후 4주 자금", m.planChanges?.length ? sub(0, "4주 잔액", fourWeeks(m, pj)) + sub(1, "지난주 보고보다 바뀐 일정", changesTable(m)) : fourWeeks(m, pj)) +
      item(3, "매출채권", sub(0, "입금 예정일이 지난 것", overdueTable(m)) + sub(1, "계산서 미발행", invoiceTable(m))),
    attach: [], pending: !s.complete });
}

// ───────── 대표 월간 ─────────
// 대표의 질문: ①지난달 돈은 늘었나 ②앞으로 6개월 모자라지 않나 ③이익은 ④팀은 목표대로인가

const teamChart = (m: ReportModel) => !hasTargets(m) ? "" : bulletChart({ label: "팀별 올해 실적 누계와 연 목표",
  rows: m.teams.map((t) => ({ name: t.name, value: t.actualYtd, target: t.targetYear, note: `${ratio(t.actualYtd, t.targetYear)}% · ${short(t.actualYtd)}` })) });
/** 달성률 = 올해 실적 누계 ÷ 연 목표(1/12 로 나눈 달·누계 목표는 쓰지 않음, 사용자 2026-12-02). 목표가 없으면 "–" */
const rate100 = (a: number, t: number) => (t ? `${ratio(a, t)}%` : "–");
/** "연 목표(…)의 n%." — 목표가 없으면 빈 글자(목표 이야기를 아예 안 함). */
const vsTarget = (a: number, t: number) => (t ? `연 목표(${eok(t)})의 ${ratio(a, t)}%.` : "");
const hasTargets = (m: ReportModel) => m.teams.some((t) => t.targetYear);
/** 팀 매출만(부서 손익 자료가 없을 때 쓰는 표). */
function teamTable(m: ReportModel, withMonth: boolean) {
  const s = m.monthSales;
  const tsum = (k: "actualMonth" | "actualYtd" | "targetYear") => m.teams.reduce((a, t) => a + t[k], 0);
  const cols = ["팀", ...(withMonth ? [`${month(s.month)}${mark(s.complete)}|n`] : []), `${esc(m.profit.ytd.label)}|n`, ...(hasTargets(m) ? ["연 목표|n", "달성률|n"] : [])];
  const cells = (am: number, ay: number, ty: number) => (withMonth ? n(eok(am)) : "") + n(eok(ay)) + (hasTargets(m) ? n(ty ? eok(ty) : "–") + n(rate100(ay, ty)) : "");
  return grid(cols, m.teams.map((t) => `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td>${cells(t.actualMonth, t.actualYtd, t.targetYear)}</tr>`),
    `<tr><th>합계</th>${cells(tsum("actualMonth"), tsum("actualYtd"), tsum("targetYear"))}</tr>`) + teamChart(m);
}
const hasTeamGp = (m: ReportModel) => m.teams.some((t) => t.profitYtd != null && m.deptPL?.some((x) => x.id === t.id));
/** 팀 총이익: 분개장 부서 코드로 매출 − 팀 비용. 팀 비용 = 원가 + 판관비 중 프로젝트 코드가 붙은 줄(사용자 2026-12-01).
 *  급여 등 프로젝트 코드 없는 판관비는 팀에 넣지 않는다(회사 이익 표에만). 팀 모름 줄은 뺀다.
 *  월간은 「그 달 | 누계」 두 칸(사용자 2026-12-01: 그 달 중심, 누계는 옆 칸 하나), 연간은 누계 한 칸. 목표(연 목표)와 견주는 것은 누계 칸에만.
 *  매출·총이익·목표를 한 표에 둔다(예전엔 「팀별(올해)」와 「팀별 실적」 두 표에 같은 매출이 따로 있었음). */
function teamGpTable(m: ReportModel, withMonth: boolean) {
  const ts = m.teams.flatMap((t) => { const d = t.profitYtd != null ? m.deptPL?.find((x) => x.id === t.id) : undefined; return d ? [{ t, d }] : []; });
  if (!ts.length) return "";
  const p = m.profit;
  // 목표 수익률·매출 목표를 넣은 팀이 있을 때만 그 줄을 보인다(없으면 빈 줄을 늘리지 않음).
  const hasRate = ts.some(({ t }) => t.targetRate != null), hasGoal = ts.some(({ t }) => t.targetYear);
  const per = (x: DeptPLPeriod) => ({ rev: x.revenue, cost: x.cost + (x.sgaProject ?? 0), gp: teamGross(x) });
  const rateOf = (x: { rev: number; gp: number }) => (x.rev ? (x.gp / x.rev) * 100 : null);
  type Per = ReturnType<typeof per>;
  const add = (a: Per, b: Per): Per => ({ rev: a.rev + b.rev, cost: a.cost + b.cost, gp: a.gp + b.gp });
  const line = (label: string, mo: string, yt: string, strong = false) => `<tr${strong ? ` class="strong"` : ""}><td>${label}</td>${withMonth ? n(mo) : ""}${n(yt)}</tr>`;
  const head = (name: string) => `<tr class="subtotal"><th colspan="${withMonth ? 3 : 2}">${name}</th></tr>`;
  const blockOf = (name: string, mo: Per, yt: Per, gpCell: string, extra: string[]) => [head(name),
    line("매출", eok(mo.rev), eok(yt.rev)), line("팀 비용", eok(mo.cost), eok(yt.cost)),
    line("팀 총이익", eok(mo.gp), gpCell, true), line("팀 총이익률", pct(rateOf(mo)), pct(rateOf(yt))), ...extra];
  const rows = ts.flatMap(({ t, d }) => {
    const mo = per(d.month), yt = per(d.ytd), r = rateOf(yt);
    const extra = [
      ...(hasRate ? [line("목표 수익률", "–", t.targetRate == null ? "–" : `${t.targetRate}% · ${r == null ? "–" : r >= t.targetRate ? "달성" : `<b>미달</b>(${(r - t.targetRate).toFixed(1)}%)`}`)] : []),
      ...(hasGoal ? [line("매출 연 목표", "–", t.targetYear ? `${eok(t.targetYear)} · 올해 누계 ${ratio(t.actualYtd, t.targetYear)}%` : "–")] : []),
    ];
    return blockOf(ref(`team-${t.id}`, esc(t.name)), mo, yt, (record("o-dept-gp", yt.gp), ref("o-dept", eok(yt.gp))), extra);
  });
  const zero: Per = { rev: 0, cost: 0, gp: 0 };
  const tm = ts.reduce((a, { d }) => add(a, per(d.month)), zero), ty = ts.reduce((a, { d }) => add(a, per(d.ytd)), zero);
  if (ts.length > 1) rows.push(...blockOf("합계", tm, ty, eok(ty.gp), []));
  const unk = m.teams.find((t) => t.id === "unknown");
  return grid(["구분", ...(withMonth ? [`${esc(p.month.label)}${provMark(p.month)}|n`] : []), `${esc(p.ytd.label)}${withMonth ? "" : provMark(p.ytd)}|n`], rows) + teamChart(m);
}
/** 팀별 영업이익 표(예전 프로그램 월간 팀 표, 사용자 2026-11-03·12-02 「인당 영업이익」): 팀마다 매출 · 팀 총이익 · 이익률 · 급여 · 판관비 · 영업이익 · 평균 인원 · 1인당 영업이익 · 급여 대비.
 *  팀 총이익 = 매출 − 원가 − 프로젝트 코드가 붙은 판관비(규칙 7). 급여 = 직원급여(802). 판관비 = 그 밖 판관비. 영업이익 = 팀 총이익 − 급여 − 판관비 = 매출 − 원가 − 판관비.
 *  본부: 이름이 「XX본부」이고 「XX…팀」인 팀이 있는 부서(예전 프로그램과 같은 규칙). 본부 자체 비용은 팀에 나누지 않고 본부 합계에서 뺀다.
 *  회사 전체 = 모든 부서 합(경영관리·플랜트8 등 매출 없는 부서 비용 포함). 회사 인원은 팀과 그 본부만 센다(예전, 사용자 2026-11-03).
 *  표 아래: + 영업외 수익(부서별) − 영업외 비용(부서별) = 세전 이익. 수익과 비용을 따로 적어 경영관리 수익이 비용과 섞여 작아 보이지 않게(사용자 2026-12-02).
 *  감가상각비·법인세 예상은 넣지 않는다(사용자 2026-12-02 결정: 세전 이익까지만, 장부 값). k: 그 달 또는 누계. */
function teamOpTable(m: ReportModel, k: "month" | "ytd"): string {
  const ds = m.deptPL ?? [];
  const teams = m.teams.flatMap((t) => { const d = t.id !== "unknown" ? ds.find((x) => x.id === t.id) : undefined; return d ? [{ name: t.name, id: t.id, d }] : []; });
  if (!teams.length) return "";
  type V = { rev: number; gp: number; salary: number; sga: number; op: number; heads: number | null };
  const v = (x: DeptPLPeriod): V => { const sp = x.sgaProject ?? 0, sal = x.salary ?? 0;
    return { rev: x.revenue, gp: teamGross(x), salary: sal, sga: x.sga - sal - sp, op: x.revenue - x.cost - x.sga, heads: x.heads === undefined ? null : x.heads }; };
  const add = (xs: V[]): V => ({ rev: xs.reduce((a, x) => a + x.rev, 0), gp: xs.reduce((a, x) => a + x.gp, 0), salary: xs.reduce((a, x) => a + x.salary, 0),
    sga: xs.reduce((a, x) => a + x.sga, 0), op: xs.reduce((a, x) => a + x.op, 0), heads: xs.some((x) => x.heads == null) ? null : xs.reduce((a, x) => a + x.heads!, 0) });
  const hd = (h: number | null) => (h == null ? "모름" : k === "month" && Number.isInteger(h) ? `${h}명` : `${h.toFixed(1)}명`);
  const per = (x: V) => (x.heads ? eok(Math.round(x.op / x.heads)) : "–");
  const times = (x: V) => (x.salary ? `${(x.op / x.salary).toFixed(1).replace("-", "−")}배` : "–");
  const row = (label: string, x: V, cls = "", full = true) => `<tr${cls ? ` class="${cls}"` : ""}><td>${label}</td>` +
    (full ? n(eok(x.rev)) + n(eok(x.gp)) + n(pct(x.rev ? (x.gp / x.rev) * 100 : null)) : n("") + n("") + n("")) +
    n(eok(x.salary)) + n(eok(x.sga)) + n(`<b>${eok(x.op)}</b>`) + n(hd(x.heads)) + (full ? n(x.heads ? `<b>${per(x)}</b>` : per(x)) + n(times(x)) : n("") + n("")) + "</tr>";
  // 본부와 그 팀(이름 규칙, 장부에 부서의 윗부서 코드가 없음). 팀이 없는 본부는 본부로 보지 않는다.
  // 본부 이름이 겹치면(A본부·AB본부) 팀은 가장 길게 맞는 본부 하나에만 넣는다(인원·이익이 두 번 세지지 않게, 코덱스 검토 보고 M08).
  const hqCands = ds.filter((d) => !d.team && /본부$/.test(d.name)).map((h) => ({ h, pre: h.name.replace(/본부$/, "") })).filter((x) => x.pre);
  const hqOf = (t: { name: string }) => (/팀$/.test(t.name) ? hqCands.filter((x) => t.name.startsWith(x.pre)).sort((a, b) => b.pre.length - a.pre.length)[0]?.h ?? null : null);
  const hqs = hqCands.flatMap(({ h }) => {
    const kids = teams.filter((t) => hqOf(t) === h);
    return kids.length ? [{ h, kids }] : [];
  });
  const inHq = new Set(hqs.flatMap((x) => x.kids.map((t) => t.id)));
  const rows: string[] = teams.filter((t) => !inHq.has(t.id)).map((t) => row(ref(`team-${t.id}`, esc(t.name)), v(t.d[k])));
  const earners: V[] = teams.filter((t) => !inHq.has(t.id)).map((t) => v(t.d[k]));
  for (const { h, kids } of hqs) {
    const kv = kids.map((t) => v(t.d[k])), own = v(h[k]);
    rows.push(...kids.map((t, i) => row(ref(`team-${t.id}`, esc(t.name)), kv[i]!)), row(`${esc(h.name)} 자체 비용`, own, "mut", false), row(`${esc(h.name)} 합계`, add([...kv, own]), "sum"));
    earners.push(...kv, own);
  }
  const all = add(ds.map((d) => v(d[k])));
  const company: V = { ...all, heads: add(earners).heads };
  const who = hqs.length ? hqs.map((x) => esc(x.h.name)).join("·") : "팀";
  rows.push(row(`회사 전체<span class="sub">인원 = ${who}만</span>`, company, "sum"));
  // 영업외: 수익·비용을 따로, 부서별로. 1만 원 미만 부서는 괄호에서 뺀다(합계에는 들어감, 사용자 2026-12-04 「그 밖 1곳 91원」 지움).
  const SMALL = 10_000;
  const list = (f: (x: DeptPLPeriod) => number) => {
    const xs = ds.map((d) => ({ name: d.name, a: f(d[k]) })).filter((x) => Math.abs(x.a) >= 0.5).sort((a, b) => b.a - a.a);
    const big = xs.filter((x) => Math.abs(x.a) >= SMALL);
    const parts = big.map((x) => `${esc(x.name)} ${eok(x.a)}`);
    return { total: xs.reduce((a, x) => a + x.a, 0), text: parts.length ? ` (${parts.join(" · ")})` : "" };
  };
  const ni = list((x) => x.nonOpIn ?? 0), no = list((x) => x.nonOpOut ?? 0);
  const wide = (label: string, val: string, cls = "") => `<tr class="nonop${cls ? ` ${cls}` : ""}"><td colspan="6">${label}</td>${n(val)}<td colspan="3"></td></tr>`;
  rows.push(wide(`+ 영업외 수익${ni.text}`, eok(ni.total)), wide(`− 영업외 비용${no.text}`, eok(no.total)), wide("<b>세전 이익</b>", `<b>${eok(company.op + ni.total - no.total)}</b>`, "sum"));
  // 숫자가 많아 굵게는 영업이익·1인당 영업이익·세전 이익만(사용자 2026-12-02). 합계 줄은 굵게 대신 위 선으로 나눈다.
  return grid(["구분", "매출|n", "매출 <br>총이익|n", "이익률|n", "급여|n", "판관비|n", "<b>영업이익</b>|n", k === "month" ? "인원|n" : "평균 <br>인원|n", "<b>1인당 <br>영업이익</b>|n", "급여 <br>대비|n"], rows).replace('<table class="grid', '<table class="grid teamop');
}
/** 팀 목표(연 매출 목표·목표 수익률)를 넣은 팀이 있을 때만: 누계와 견주는 작은 표. */
function teamGoalTable(m: ReportModel): string {
  const ts = m.teams.flatMap((t) => { const d = m.deptPL?.find((x) => x.id === t.id); return d && (t.targetYear || t.targetRate != null) ? [{ t, d }] : []; });
  if (!ts.length) return "";
  // 목표와 실제를 칸마다 하나씩(한 칸에 「실제 · 미달(차이)」를 섞으면 칸 제목과 어긋나 보임, 사용자 2026-12-02). 숫자는 모두 같은 꼴(소수 한 자리 %).
  // 연말 예상 수익률(보통): 올해 전망이 있고 목표 수익률을 넣은 팀이 있을 때(사용자 2026-12-11 「수익률 달성 표시가 없어」).
  const ahead = !!m.outlook && ts.some(({ t }) => t.targetRate != null && teamOutlook(m, t));
  return grid(["팀", "매출 연 목표|n", "매출 누계|n", "달성률|n", "목표 수익률|n", "실제 수익률|n", "차이|n", ...(ahead ? ["연말 예상 <br>수익률(보통)|n", "연말 차이|n"] : [])], ts.map(({ t, d }) => {
    const r = teamGrossRate(d.ytd);
    const gap = r == null || t.targetRate == null ? "–" : rateGap(r - t.targetRate);
    const yo = ahead ? teamOutlook(m, t) : null;
    return `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td>${n(t.targetYear ? eok(t.targetYear) : "–")}${n(eok(t.actualYtd))}${n(rate100(t.actualYtd, t.targetYear))}` +
      `${n(t.targetRate == null ? "–" : pct(t.targetRate))}${n(pct(r))}${n(gap)}${ahead ? `${n(pct(yo?.rate ?? null))}${n(rateGap(yo?.gap ?? null))}` : ""}</tr>`;
  }));
}
const hasTeamOp = (m: ReportModel) => hasTeamGp(m) && (m.deptPL ?? []).some((d) => d.ytd.salary !== undefined);
/** 부서별 영업외 손익(수익 − 비용): 분개장 부서 코드로. 예전 프로그램처럼 경영관리 등 매출 없는 부서의 영업외 수익(정부지원금·이자 등)을 그 부서 성과로 보인다(사용자 2026-11-03·12-01).
 *  합계 = 회사 영업외수익 − 영업외비용(회사 이익 표). 누계 수익·비용이 모두 1만 원 미만인 부서는 「그 밖」 한 줄로(1원·91원 줄이 따로 나오던 것). 영업외가 없으면 빈 글자. */
function deptNonOpTable(m: ReportModel, withMonth: boolean) {
  const SMALL = 10_000;
  const all = (m.deptPL ?? []).filter((d) => [d.ytd, d.month].some((x) => Math.abs(x.nonOpIn ?? 0) >= 0.5 || Math.abs(x.nonOpOut ?? 0) >= 0.5));
  if (!all.length) return "";
  const big = all.filter((d) => Math.abs(d.ytd.nonOpIn ?? 0) >= SMALL || Math.abs(d.ytd.nonOpOut ?? 0) >= SMALL)
    .sort((a, b) => (b.ytd.nonOpIn ?? 0) - (b.ytd.nonOpOut ?? 0) - (a.ytd.nonOpIn ?? 0) + (a.ytd.nonOpOut ?? 0));
  const small = all.filter((d) => !big.includes(d));
  const net = (x: DeptPLPeriod) => (x.nonOpIn ?? 0) - (x.nonOpOut ?? 0);
  const tot = (ds: typeof all, k: "month" | "ytd") => ({ nonOpIn: ds.reduce((a, d) => a + (d[k].nonOpIn ?? 0), 0), nonOpOut: ds.reduce((a, d) => a + (d[k].nonOpOut ?? 0), 0) });
  const row = (name: string, mo: { nonOpIn?: number; nonOpOut?: number }, yt: { nonOpIn?: number; nonOpOut?: number }, tag = "td") =>
    `<tr><${tag}>${name}<span class="sub">누계 수익 ${eok(yt.nonOpIn ?? 0)} · 비용 ${eok(yt.nonOpOut ?? 0)}</span></${tag}>${withMonth ? n(eok(net(mo as DeptPLPeriod))) : ""}${n(eok(net(yt as DeptPLPeriod)))}</tr>`;
  return grid(["부서", ...(withMonth ? [`${esc(m.profit.month.label)}|n`] : []), `${esc(m.profit.ytd.label)}|n`], [
    ...big.map((d) => row(esc(d.name) + (d.team ? "" : " (매출 없는 부서)"), d.month, d.ytd)),
    ...(small.length ? [row(`그 밖 ${small.length}곳`, tot(small, "month"), tot(small, "ytd"))] : [])],
    row("합계", tot(all, "month"), tot(all, "ytd"), "th"));
}
/** 지난주 보고보다 바뀐 4주 일정(큰 것 5건). 기록이 없으면 빈 글자. */
function changesTable(m: ReportModel) {
  const xs = m.planChanges;
  if (!xs?.length) return "";
  const top = xs.slice(0, 5);
  const what = (x: (typeof xs)[number]) => (earlyWord(x) || (x.before === 0 ? "새로 생김" : x.after === 0 ? "빠짐" : x.after > x.before ? "늘어남" : "줄어듦"));
  return grid(["구분", "내용", "지난주|n", "지금|n", "잔액에|n"], top.map((x) =>
    `<tr><td>${x.kind === "들어옴" ? "입금 예정" : "출금 예정"}</td><td>${esc(x.label)} ${what(x)}</td>${n(eok(x.before))}${n(eok(x.after))}${n(`${x.diff >= 0 ? "+" : "−"}${eok(Math.abs(x.diff))}`)}</tr>`),
    `<tr><th colspan="4">바뀐 것 ${xs.length}건 합</th>${n(`${sum2(xs) >= 0 ? "+" : "−"}${eok(Math.abs(sum2(xs)))}`)}</tr>`);
}
const sum2 = (xs: { diff: number }[]) => xs.reduce((a, x) => a + x.diff, 0);
/** 회사 손익 표 아래 설명(월간·연간 공통): 장부 값 그대로·시산표 대조·잠정·장부에 없는 요청·감가상각. */
function profitRemark(m: ReportModel) {
  // 상세 설명(장부 값 그대로·장부에 없는 지급 요청·감가상각·지난달 이익 등)은 지움(사용자 2026-12-02). 시산표와 다를 때 경고 한 줄만.
  const r = m.profit.recon;
  return r && !r.rows.every((x) => Math.abs(x.trial - x.report) < 1) ? remark("<b>위하고 시산표와 다름, 자료 수집 › 점검 참조.</b>") : "";
}
/** 회사 손익 표(월간): 그 달 | 누계. */
function profitGrid(m: ReportModel, prev?: number | null) {
  const p = m.profit, cols = [p.month, p.ytd], keys = ["profit-month", "profit-ytd"];
  const line = (label: string, v: (x: typeof p.month) => string) => `<tr><td>${label}</td>${cols.map((x) => n(v(x))).join("")}</tr>`;
  const hasNonOp = cols.some((x) => x.nonOpIncome != null);
  return grid(["구분", ...cols.map((x) => `${esc(x.label)}${provMark(x)}|n`)], [
    line("매출", (x) => eok(x.revenue)),
    line("비용(원가 + 판관비)", (x) => eok(x.cost + x.depreciation)),
    `<tr class="strong"><td>영업이익</td>${cols.map((x, i) => n(figE(keys[i], profitOf(x)))).join("")}</tr>`,
    line("영업이익률", (x) => pct(x.revenue ? (profitOf(x) / x.revenue) * 100 : null)),
    ...(hasNonOp ? [line("영업외수익", (x) => eok(x.nonOpIncome ?? 0)), line("영업외비용", (x) => eok(x.nonOpExpense ?? 0)), line("세전 이익", (x) => eok(preTaxOf(x)))] : []),
  ]) + profitRemark(m);
}

// ───────── 결산 요약·결산표(연간) ─────────

const secSum = (st: Statement, ss: StatementSection[]) => st.rows.filter((r) => ss.includes(r.section)).reduce((a, r) => a + r.amount, 0);
const ASSETS: StatementSection[] = ["유동자산", "비유동자산"], LIABS: StatementSection[] = ["유동부채", "비유동부채"];
/** 증감: +1,200만 / −300만 */
const diffText = (now: number, was: number) => `${now >= was ? "+" : "−"}${eok(Math.abs(now - was))}`;
/** 작년과 견준 말: "작년 같은 기간(10억)보다 50.0% 많음." */
const vsLast = (now: number, was: number, label = "작년 같은 기간") =>
  `${label}(${eok(was)})보다 ${was > 0 ? `${Math.abs(((now - was) / was) * 100).toFixed(1)}% ` : `${eok(Math.abs(now - was))} `}${now >= was ? "많음" : "적음"}.`;
/** 결산 요약 한 표(연간 본문): 손익(매출~세전 이익) + 재무 상태(자산·부채·자본). 작년 칸은 손익 = 작년 같은 기간, 재무 상태 = 작년 말.
 *  계정별 금액은 붙임 재무상태표·손익계산서(사용자 2026-12-01: 요약 한 표 + 붙임에 결산표). */
function closingSummary(m: ReportModel) {
  const p = m.profit.ytd, py = m.prevYear ?? null, st = m.statement ?? null, y = m.asOf.slice(0, 4);
  const hasNonOp = p.nonOpIncome != null;
  const cols = ["구분", ...(py ? [`${py.year}년 같은 기간|n`] : []), `${y}년${provMark(p)}|n`, ...(py ? ["증감|n"] : [])];
  const row = (label: string, now: string, was: string | null, diff: string | null, strong = false) =>
    `<tr${strong ? ` class="strong"` : ""}><td>${label}</td>${py ? n(was ?? "–") : ""}${n(now)}${py ? n(diff ?? "–") : ""}</tr>`;
  const money = (label: string, now: number, was: number | null | undefined, cell = eok(now), strong = false) => row(label, cell, was == null ? null : eok(was), was == null ? null : diffText(now, was), strong);
  const s = py?.same, opNow = profitOf(p), opWas = s ? s.revenue - s.cost : null;
  const rate = (rev: number, op: number) => (rev ? (op / rev) * 100 : null);
  const rNow = rate(p.revenue, opNow), rWas = s && opWas != null ? rate(s.revenue, opWas) : null;
  const rows = [
    money("매출", p.revenue, s?.revenue),
    money("비용(원가 + 판관비)", p.cost + p.depreciation, s?.cost),
    money("영업이익", opNow, opWas, figE("profit-ytd", opNow), true),
    row("영업이익률", pct(rNow), s ? pct(rWas) : null, rNow != null && rWas != null ? `${rNow >= rWas ? "+" : "−"}${Math.abs(rNow - rWas).toFixed(1)}%` : null),
    ...(hasNonOp ? [money("영업외수익", p.nonOpIncome ?? 0, s?.nonOpIncome), money("영업외비용", p.nonOpExpense ?? 0, s?.nonOpExpense),
      money("세전 이익", preTaxOf(p), s && opWas != null ? opWas + s.nonOpIncome - s.nonOpExpense : null)] : []),
  ];
  if (st) {
    const a = secSum(st, ASSETS), l = secSum(st, LIABS), pe = st.prevEnd ?? null;
    // 손익 줄의 작년 칸은 작년 같은 기간, 재무 줄은 작년 말이라 줄 앞에 칸 이름을 다시 적는다(2026-12-07 제안서 24번).
    if (py && pe) rows.push(`<tr class="subtotal"><td>재무 상태</td>${n(`${py.year}년 말`)}${n(`${y}년`)}${n("증감")}</tr>`);
    rows.push(money("자산 총계", a, pe?.assets), money("부채 총계", l, pe?.liabilities), money("자본 총계(자산 − 부채)", a - l, pe ? pe.assets - pe.liabilities : null, undefined, true));
  }
  return grid(cols, rows) + profitRemark(m);
}
/** 붙임: 재무상태표(계정별, 원 단위). 올해 이익(결산 전) = 자산 − 부채 − 자본 계정. */
function balanceSheetAnnex(st: Statement): { title: string; body: string } {
  const acc = (sec: StatementSection) => st.rows.filter((r) => r.section === sec).map((r) => `<tr><td>${esc(r.name)}</td>${n(won(r.amount))}</tr>`);
  const subt = (label: string, v: number, strong = false) => `<tr class="${strong ? "strong" : "subtotal"}"><th>${label}</th>${n(won(v))}</tr>`;
  const a = secSum(st, ASSETS), l = secSum(st, LIABS), cap = secSum(st, ["자본"]), earn = a - l - cap;
  const plNet = secSum(st, ["매출", "영업외수익"]) - secSum(st, ["원가", "판관비", "영업외비용", "법인세"]);
  return { title: "재무상태표(결산 전)", body: grid(["계정과목", "금액(원)|n"], [
    ...acc("유동자산"), subt("유동자산 계", secSum(st, ["유동자산"])), ...acc("비유동자산"), subt("비유동자산 계", secSum(st, ["비유동자산"])), subt("자산 총계", a, true),
    ...acc("유동부채"), subt("유동부채 계", secSum(st, ["유동부채"])), ...acc("비유동부채"), subt("비유동부채 계", secSum(st, ["비유동부채"])), subt("부채 총계", l, true),
    ...acc("자본"), `<tr><td>올해 이익(결산 전)</td>${n(won(earn))}</tr>`, subt("자본 총계", a - l, true), subt("부채와 자본 총계", a, true),
  ]) + (Math.abs(earn - plNet) < 1 ? "" : remark(`<b>올해 이익이 붙임 손익계산서와 ${wonT(earn - plNet)} 다름(자료 수집 › 점검 참조)</b>`)) };
}
/** 붙임: 손익계산서(계정별, 원 단위). 위하고 손익계산서 순서. */
function incomeAnnex(st: Statement, y: string): { title: string; body: string } {
  const acc = (sec: StatementSection) => st.rows.filter((r) => r.section === sec).map((r) => `<tr><td>${esc(r.name)}</td>${n(won(r.amount))}</tr>`);
  const subt = (label: string, v: number, strong = false) => `<tr class="${strong ? "strong" : "subtotal"}"><th>${label}</th>${n(won(v))}</tr>`;
  const rev = secSum(st, ["매출"]), cogs = secSum(st, ["원가"]), sga = secSum(st, ["판관비"]), ni = secSum(st, ["영업외수익"]), ne = secSum(st, ["영업외비용"]), tax = secSum(st, ["법인세"]);
  const op = rev - cogs - sga;
  return { title: "손익계산서(결산 전)", body: grid(["계정과목", "금액(원)|n"], [
    ...acc("매출"), subt("매출 계", rev), ...acc("원가"), subt("원가 계", cogs), subt("매출 총이익(매출 − 원가)", rev - cogs),
    ...acc("판관비"), subt("판관비 계", sga), subt("영업이익", op, true),
    ...acc("영업외수익"), subt("영업외수익 계", ni), ...acc("영업외비용"), subt("영업외비용 계", ne), subt("세전 이익", op + ni - ne, true),
    ...(tax ? [...acc("법인세"), subt("법인세를 뺀 이익", op + ni - ne - tax, true)] : []),
  ]) };
}
/** 매출채권 한 줄 표: 장부 외상매출금 전체와 입금 예정일이 지난 것. 건별은 주간 보고·본인 확인표. */
function arSummary(m: ReportModel) {
  const od = m.overdue, late = od.filter((r) => r.daysLate >= 30);
  return grid(["구분", "건수|n", "금액|n"], [
    `<tr><td>매출채권 전체(장부 외상매출금)</td>${n("")}${n(m.arTotal == null ? "–" : eok(m.arTotal))}</tr>`,
    `<tr class="strong"><td>입금 예정일이 지난 것</td>${n(`${od.length}건`)}${n(figE("ar", sum(od)))}</tr>`,
    ...(late.length ? [`<tr><td>30일 넘게 연체된 것</td>${n(`${late.length}건`)}${n(eok(sum(late)))}</tr>`] : []),
  ]);
}
/** 차입금 표(위하고 차입금현황). 만기가 지났는데 잔액이 남은 것은 눈에 띄게. */
/** 장부(시산표)의 차입금 잔액: 단기차입금 260·유동성장기부채 264·사채 291·장기차입금 293. 결산표가 없으면 null. */
function ledgerLoans(m: ReportModel): number | null {
  return m.statement ? m.statement.rows.filter((r) => inAny(r.code.slice(0, 3), LOANS)).reduce((a, r) => a + r.amount, 0) : null;
}
/** 차입금 한 건의 잔액: 장부(그 거래처코드의 차입금 계정) 잔액. */
const loanBal = (x: Loan) => x.ledger ?? x.balance;
/** 만기가 지났는데 잔액이 남은 차입금: 새 만기일을 넣기 전에는 「이자 납부 중, 만기 확인 필요」(이자 전표가 장부 근거). */
const loanExpNote = (x: Loan) => (x.interestAfterDue ? "이자 납부 중, 만기 확인 필요" : "만기 확인 필요");
const loanExpText = (x: Loan) => `${esc(x.name)} ${eok(loanBal(x))}(만기 ${x.due ? dot(x.due) : "모름"})${x.interestAfterDue ? `은 만기 뒤에도 ${dot(x.interestAfterDue)}까지 이자를 내고 있음(이자 납부 중, 만기 확인 필요)` : "은 만기 뒤 이자 전표가 없어 상환·연장 여부를 알 수 없음(만기 확인 필요)"}`;
function loanTable(m: ReportModel) {
  const ls = m.loans ?? [];
  if (!ls.length) return `<p class="plain">없음</p>`;
  const exp = ls.filter((x) => x.expired), sum = ls.reduce((a, x) => a + loanBal(x), 0), led = ledgerLoans(m);
  const diff = ls.filter((x) => x.listed != null && Math.abs(x.listed - loanBal(x)) >= 0.5), dsum = diff.reduce((a, x) => a + x.listed! - loanBal(x), 0);
  const rest = led === null ? 0 : led - sum;
  const pays = ls.filter((x) => x.pay), typed = ls.filter((x) => x.dueFrom === "입력");
  return grid(["차입처", "만기", "잔액(장부)|n"], ls.map((x) =>
    `<tr><td>${esc(x.name)}<span class="sub">${x.kind ? `${esc(x.kind)} 상환` : x.pay ? "분할 상환(장부 상환 기록)" : "상환 방식 모름"}</span></td><td>${x.due ? dot(x.due) : "모름"}${x.expired ? ` <b>지남</b><span class="sub">${loanExpNote(x)}</span>` : x.dueFrom === "입력" ? `<span class="sub">${x.dueState === "예정" ? "연장 예정(미확정)" : x.dueState === "상환" ? "상환 예정" : "연장 만기(직접 입력)"}</span>` : ""}</td>${n(eok(loanBal(x)))}</tr>`),
    `<tr><th colspan="2">합계 ${ls.length}건</th>${n(eok(sum))}</tr>` +
    (led !== null && Math.abs(rest) >= 0.5 ? `<tr><th colspan="2">장부(시산표) 차입금 계정 잔액</th>${n(eok(led))}</tr>` : "")) +
    // 상세 안내는 지우고(사용자 2026-12-02) 장부끼리 안 맞을 때 경고 한 줄만
    (led !== null && Math.abs(rest) >= 0.5 ? remark(`<b>시산표 차입금 잔액이 차입처별 합계와 ${wonT(Math.abs(rest))} 다름</b>`) : "");
}
/** 카드사 거래처 이름(「카드사_끝번호」, calc/recurring 과 같은 규칙)을 대표가 읽는 말로: 「카드 대금(카드사 끝번호)」(사용자 2026-12-04). */
const cardLabel = (s: string) => { const c = /^([^_\s]+)_(\d{3,4})$/.exec(s.trim()); return c ? `카드 대금(${c[1]} ${c[2]})` : s; };
function inOutAnnex(m: ReportModel) {
  const lm = m.lastMonth;
  const rows = (xs: { id: string; label: string; amount: number }[], pre: string, kind: string) =>
    xs.map((x, i) => `<tr>${i === 0 ? `<td rowspan="${xs.length}">${kind}</td>` : ""}<td>${ref(`${pre}-${x.id}`, esc(cardLabel(x.label)))}</td>${n(figE(`${pre}-${x.id}`, x.amount))}</tr>`);
  return grid(["구분", "내용", "금액|n"], [...rows(lm.inItems, "in", "입금"), `<tr class="subtotal"><th colspan="2">입금 합계</th>${n(eok(lm.inTotal))}</tr>`,
    ...rows(lm.outItems, "out", "출금"), `<tr class="subtotal"><th colspan="2">출금 합계</th>${n(eok(lm.outTotal))}</tr>`,
    ...(lm.deposit ? [`<tr><th colspan="2">정기예금 ${lm.deposit > 0 ? "예치" : "해지"}(위 합계에 없음)</th>${n(eok(Math.abs(lm.deposit)))}</tr>`] : [])]);
}

/** 월간 보고(그달 모델)의 숫자 링크 중, 본인 확인표(이번 달 모델)와 달이 달라 다른 숫자로 가는 것은 링크를 뗀다.
 *  예: 11/30 기준 월간은 11월 들고 남, 본인 확인표는 10월 들고 남 → in0 이 다른 거래처를 가리킴. */
export function unlinkOtherMonth(html: string, mm: ReportModel, own: ReportModel): string {
  const salesOff = mm.monthSales.month !== own.monthSales.month || mm.profit.month.label !== own.profit.month.label;
  const flowOff = mm.lastMonth.month !== own.lastMonth.month;
  const off = (r: string) => (salesOff && /^(sales|profit-|o-dept|team-)/.test(r)) || (flowOff && /^(inout$|in-|out-)/.test(r));
  if (!salesOff && !flowOff) return html;
  return html.replace(/<a class="ref" href="#own\/([^"]*)">([\s\S]*?)<\/a>/g, (a, r: string, inner: string) => (off(r) ? inner : a));
}

// ───────── 올해 전망(제안서 2차 3장, 사용자 카드 2026-12-11 「B 맨 앞 그림」): 월간·연간 본문 1번 ─────────
type Outlook = NonNullable<ReportModel["outlook"]>;
const ym = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}`;
const signed = (v: number) => `${v >= 0 ? "+" : "−"}${eok(Math.abs(v))}`;
const opRate = (c: { revenue: number; operating: number }) => pct(c.revenue ? (c.operating / c.revenue) * 100 : null);
/** 요약 첫 줄. */
function outlookGist(o: Outlook): QRow {
  const goal = o.target ? (o.toTarget ? ` 목표까지 ${eok(o.toTarget)}.` : " 목표 넘음.") : "";
  return { q: "올해 연말 전망", a: `매출 ${eok(o.mid.revenue)}, 영업이익 ${eok(o.mid.operating)}(보통).${goal}`, amt: eok(o.mid.operating), strong: true };
}
/** 본문: 쌓은 막대 → 세 안 → 목표·손익분기·지난달. withMonth: 월간(손익분기를 그 달 매출과 견줌). */
function outlookBody(m: ReportModel, o: Outlook, withMonth: boolean): string {
  const secured = Math.max(0, o.low.revenue - o.ytd.revenue);
  const rest = o.target ? Math.max(0, o.target - o.mid.revenue) : 0;
  const bar = stackBar({ label: "연말 매출: 확정 · 확보 · 새 일감 · 목표까지",
    parts: [{ label: "확정", value: o.ytd.revenue }, { label: "확보", value: secured }, { label: "새 일감(보통)", value: o.newMid }, ...(o.target ? [{ label: "목표까지 나머지", value: rest }] : [])],
    target: o.target ? { label: "목표", value: o.target } : null });
  const row = (label: string, f: (c: Outlook["low"]) => string, strongMid = false) =>
    `<tr><td>${label}</td>${n(f(o.low))}${n(strongMid ? `<b>${f(o.mid)}</b>` : f(o.mid))}${n(f(o.high))}</tr>`;
  const cases = grid(["구분", "낮게|n", "보통|n", "높게|n"], [row("연말 매출", (c) => eok(c.revenue)), row("연말 영업이익", (c) => eok(c.operating), true), row("영업이익률", opRate)]);
  const be = m.breakeven;
  const extras = [
    ...(o.target && o.toTarget ? [`<tr><td>목표까지 더 따야 할 매출</td>${n(`<b>${eok(o.toTarget)}</b>`)}<td>목표 ${eok(o.target)} − (확정 + 확보) ${eok(o.low.revenue)}</td></tr>`] : []),
    ...(o.target && o.toTarget === 0 ? [`<tr><td>목표 넘음</td>${n(signed(o.low.revenue - o.target))}<td>(확정 + 확보) ${eok(o.low.revenue)} − 목표 ${eok(o.target)}</td></tr>`] : []),
    ...(withMonth && be?.amount != null && be.sgaAvg != null ? [`<tr><td>한 달 고정비 · 손익분기 매출</td>${n(`${eok(be.sgaAvg)} · ${eok(be.amount)}`)}<td>${month(m.monthSales.month)} 매출 ${eok(m.monthSales.sales)}, 손익분기 ${m.monthSales.sales >= be.amount ? "위" : "<b>아래</b>"}</td></tr>`] : []),
    ...(o.prev ? [`<tr><td>지난달 전망과 견줌</td>${n(signed(o.low.revenue - o.prev.revenue))}<td>${month(ym(o.prev.month))} 연말 매출(확정 + 확보) ${eok(o.prev.revenue)} → ${eok(o.low.revenue)}</td></tr>`] : []),
  ];
  return sub(0, "연말 매출: 확정 · 확보 · 새 일감 · 목표까지", bar) + sub(1, "낮게 · 보통 · 높게", cases) +
    (extras.length ? sub(2, withMonth ? "목표 · 손익분기 · 지난달 대비" : "목표 · 지난달 대비", grid(["항목", "금액|n", "판단"], extras)
      // 손익분기 줄이 있으면 그 뜻과 계산 한 줄(사용자 2026-12-17 요청, 보고서 설명 금지의 예외). 글은 calc/breakeven.ts brief 한 곳.
      + (withMonth && be?.amount != null && be.sgaAvg != null && be.brief ? remark(esc(be.brief)) : "")) : "");
}
/** 붙임 「올해 전망 읽는 법」(사용자 카드 2026-12-11: 보고서 설명 금지의 예외로 붙임에만). */
function outlookAnnex(o: Outlook) {
  const p = (b: string, t: string) => `<p class="plain"><b>${b}</b>: ${t}</p>`;
  const share = o.pattern.share == null ? "작년 장부가 없어 0" : `작년 매출의 ${pct(o.pattern.share * 100)}`;
  return { title: "올해 전망 읽는 법", body:
    p("확정", `${dot(toIso(o.basis))}까지 장부에 든 매출·영업이익.`) +
    p("확보", o.method === "늘림" ? "남은 달 예상 자료가 없어 지금까지 장부를 12달로 늘린 값." : "견적이 있는 프로젝트의 남은 매출(견적 − 장부 매출)과 남은 원가, 남은 달 판관비. 결산·세금 화면의 연말 어림과 같은 값.") +
    p("새 일감", `보통 = 작년 같은 날 뒤에 새로 장부에 생긴 프로젝트의 매출 비율(${share})만큼. 높게 = 팀 목표 매출까지(보통이 이미 목표를 넘으면 보통과 같음). 새 일감 이익은 올해 매출총이익률(${pct(o.grossMargin == null ? null : o.grossMargin * 100)})로 셈.`) +
    p("낮게 · 보통 · 높게", "낮게 = 확정 + 확보, 보통 = 낮게 + 새 일감, 높게 = 목표 매출까지 따는 경우.") };
}
/** 팀 연말 예상 수익률(보통)과 목표 대비. 없으면 null. */
function teamOutlook(m: ReportModel, t: ReportModel["teams"][number]) {
  const x = m.outlook?.teams.find((y) => y.id === t.id);
  if (!x || x.rate == null) return null;
  return { rate: x.rate, gap: t.targetRate == null ? null : x.rate - t.targetRate };
}
const rateGap = (gap: number | null) => (gap == null ? "–" : gap >= 0 ? `+${gap.toFixed(1)}% 달성` : `<b>${gap.toFixed(1).replace("-", "−")}% 미달</b>`);

/** 지난 달 보고(그 달 말일까지 다시 센 것)에서 앞날 숫자 자리에 쓰는 말. */
export const PAST_NOTE = "지난 보고라 다시 낼 수 없음(그때 자금계획을 남겨 두지 않음). 그 뒤 실제 잔액은 이번 달 보고에.";
export function renderCeoMonth(m: ReportModel, st: ViewState): string {
  const lm = m.lastMonth, p = m.profit, y = m.asOf.slice(0, 4), pm = m.prevMonth, od = m.overdue;
  const nowEnd = m.yearMonths.find((f) => f.month === lm.month)?.end ?? m.fourWeeks.opening;
  const dep = lm.deposit ?? 0;   // 정기예금에 넣은 돈(뺀 돈 −): 입금·출금에 없음
  const start = nowEnd - lm.inTotal + lm.outTotal + dep;
  const c = mark(lm.complete);
  // 앞으로 자금은 자금계획을 받는 3개월 뒤 달까지만(사용자 2026-12-04).
  const ms3 = planWindow(m);
  const low6 = ms3.length ? ms3.reduce((a, f) => (f.end < a.end ? f : a)) : null;
  const net = lm.inTotal - lm.outTotal - dep;   // 월말 잔액 − 월초 잔액(정기예금 예치는 입금·출금에 없어 따로 뺌)
  const depName = `예금 ${dep > 0 ? "예치" : "해지"}`;
  const ML = month(lm.month), CUM = esc(p.ytd.label);
  const ub = m.unbooked ?? [];
  const depEnd = m.yearMonths.find((f) => f.month === lm.month)?.depositEnd;
  const rateY = p.ytd.revenue ? (profitOf(p.ytd) / p.ytd.revenue) * 100 : null;
  // 팀 요지: 매출 목표가 있으면 목표 대비, 없으면 목표 수익률, 그것도 없으면 팀 총이익률(목표 자료가 없어도 볼 것이 있게).
  const gps = m.teams.flatMap((t) => { const d = t.profitYtd != null ? m.deptPL?.find((x) => x.id === t.id) : undefined; if (!d) return []; const gp = teamGross(d.ytd); return [{ t, gp, rate: d.ytd.revenue ? (gp / d.ytd.revenue) * 100 : null }]; });
  const withGoal = m.teams.filter((t) => t.targetYear);
  const under = gps.filter((x) => x.t.targetRate != null && x.rate != null && x.rate < x.t.targetRate);
  const teamA = hasTargets(m) ? `${withGoal.map((t) => `${esc(t.name)} ${ratio(t.actualYtd, t.targetYear)}%`).join(", ")}.`
    : gps.some((x) => x.t.targetRate != null) ? (under.length ? `<b>${under.length}팀 목표 수익률 미달.</b> ${under.map((x) => `${esc(x.t.name)} ${pct(x.rate)}(목표 ${x.t.targetRate}%)`).join(", ")}.` : "모든 팀 목표 수익률 달성.")
    : gps.length ? `팀 총이익률 ${gps.map((x) => `${esc(x.t.name)} ${pct(x.rate)}`).join(", ")}.` : "팀 손익 자료가 없음.";
  const ol = m.outlook ?? null, k = ol ? 1 : 0;   // 올해 전망이 있으면 본문 1번, 나머지는 한 칸씩 뒤로
  return paper({ m, kind: "월간", title: `${lm.month.slice(0, 4)}년 ${ML} 월간 보고`, to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(`${lm.month}-01`)} ~ ${dot(periodEnd(lm.month, m.asOf))}`,
    gist: qTable([
      ...(ol ? [outlookGist(ol)] : []),
      // 금액 칸이 월말 잔액이므로 줄 이름도 월말 잔액, 증감은 판단 칸에(사용자 2026-12-04).
      { q: `${ML} 말 잔액${c}`, a: `<b>${net >= 0 ? "늘었음" : "줄었음"}.</b> 월초보다 ${eok(Math.abs(net))} ${net >= 0 ? "많음" : "적음"}. 입금 ${eok(lm.inTotal)}, 출금 ${eok(lm.outTotal)}${dep ? `, ${depName} ${eok(Math.abs(dep))}` : ""}.`, amt: figE(`flow-${lm.month}`, nowEnd) },
      { q: "3개월 안에 자금이 부족한가?", a: m.past ? PAST_NOTE : low6 ? lowAnswer(m, { when: `달(${month(low6.month, y)} 말)`, bal: low6.end }) : "자금계획이 없어 알 수 없음.", amt: low6 ? figE(`flow-${low6.month}`, low6.end) : "–" },
      { q: `${ML} 영업이익${provMark(p.month)}`, a: `${profitOf(p.month) >= 0 ? "이익" : "<b>손해</b>"}.${pm ? vs(month(pm.month), profitOf(p.month), pm.profit) : ""}`, amt: figE("profit-month", profitOf(p.month)) },
      { q: `${CUM} 이익${provMark(p.ytd)}`, a: `${profitOf(p.ytd) >= 0 ? "이익" : "<b>손해</b>"}. 매출 ${eok(p.ytd.revenue)} − 비용 ${eok(p.ytd.cost + p.ytd.depreciation)}. 매출의 ${pct(rateY)}.`, amt: figE("profit-ytd", profitOf(p.ytd)), strong: true },
      { q: `${ML} 매출${mark(m.monthSales.complete)}`, a: pm ? vs(month(pm.month), m.monthSales.sales, pm.sales).trim() : "장부 매출.", amt: figE("sales", m.monthSales.sales) },
      // 매출 목표가 있으면 줄 이름·금액도 목표와 같은 기준(매출 누계)으로(사용자 2026-12-04: 이름은 총이익인데 판단은 달성률이던 것).
      hasTargets(m) ? { q: `팀별 매출 목표 달성률(${CUM})`, a: teamA, amt: eok(withGoal.reduce((a, t) => a + t.actualYtd, 0)) }
        : { q: `${gps.length ? "팀 총이익" : "팀별 매출"}(${CUM})`, a: teamA, amt: gps.length ? eok(gps.reduce((a, x) => a + x.gp, 0)) : eok(m.teams.reduce((a, t) => a + t.actualYtd, 0)) },
      { q: "입금 예정일이 지난 매출채권", a: `${od.length ? `${od.length}건.${pm ? vs(month(pm.month), sum(od), pm.overdue) : ""}` : "없음."}`, amt: figE("ar", sum(od)) },
    ]),
    body:
      (ol ? item(1, "올해 전망", outlookBody(m, ol, true)) : "") +
      item(k + 1, "자금", sub(0, `${ML} 자금 수지${c}`, grid(["월초 잔액|n", "입금|n", "출금|n", ...(dep ? [`${depName}|n`] : []), "월말 잔액|n"],
          [`<tr>${n(eok(start))}${n(figE("inout", lm.inTotal))}${n(figE("inout", lm.outTotal))}${dep ? n(eok(Math.abs(dep))) : ""}${n(figE(`flow-${lm.month}`, nowEnd))}</tr>`])) +
        sub(1, "앞으로 3개월(자금계획 기준)", m.past ? `<p class="plain">${PAST_NOTE}</p>` : monthsTable(m, ms3, y))) +
      item(k + 2, "이익", sub(0, "회사", profitGrid(m, pm?.profit)) + (hasTeamOp(m) ? /* 월간은 누계만(사용자 2026-12-02) */ sub(1, `팀별 영업이익(${esc(m.profit.ytd.label)}${provMark(m.profit.ytd)})`, teamOpTable(m, "ytd") + teamGoalTable(m) + teamChart(m))
        : (hasTeamGp(m) ? sub(1, "팀 총이익", teamGpTable(m, true)) : sub(1, "팀별 매출", teamTable(m, true))) + (deptNonOpTable(m, true) ? sub(2, "부서별 영업외 손익", deptNonOpTable(m, true)) : ""))) +
      item(k + 3, "매출채권", arSummary(m)),
    // 붙임의 예상(추정) 금액은 지움(사용자 2026-12-02)
    attach: [{ title: `${ML} 주요 입출금 내역`, body: inOutAnnex(m) }, ...(ol ? [outlookAnnex(ol)] : [])],
    pending: anyPending(m) });
}

// ───────── 대표 연간 ─────────
// 대표의 질문: ①올해 목표 이뤘나 ②얼마 남았나(이익) ③돈은 연초보다 늘었나, 내년 상반기는 괜찮나 ④어떤 프로젝트가 돈을 벌고 잃었나

function projRow(m: ReportModel, p: Project) {
  const r = projectRates(p), b = projectBudget(p);
  return `<tr${edRow("proj", p.id)}>${pnoCell(p.id)}<td class="pj">${pjT(ref(`proj-${p.id}`, esc(p.name)), p.name)}${edTag(m, "proj", p.id, "name")}</td><td>${esc(teamName(m, p.teamId))}${edTag(m, "proj", p.id, "teamId")}</td>${n(figE(`proj-${p.id}`, p.planRevenue) + edTag(m, "proj", p.id, "planRevenue"))}${n(eok(ledgerRevenue(p)))}${n(eok(b.spent))}${n(eok(ledgerProfit(p)))}${n(pct(r.ledger))}<td>${edTag(m, "proj", p.id, "done")}${p.done ? "끝남" : "진행"}${edTag(m, "proj", p.id, "planCost")}</td></tr>`;
}
export function renderCeoYear(m: ReportModel, st: ViewState): string {
  const y = m.asOf.slice(0, 4), p = m.profit, py = m.prevYear ?? null;
  const dec = m.sixMonths.find((f) => f.month === `${y}-12`) ?? lastOf(m.yearMonths);
  const low = m.nextYear.length ? m.nextYear.reduce((a, f) => (f.end < a.end ? f : a)) : null;
  // 내년 달의 예상은 올해 남은 달(12월)의 예상에 이어 쌓는다(월간 보고의 6개월 표와 같은 값이 되게).
  const carry = expectedCarry(m.sixMonths, m.nextYear[0]?.month);
  // 「내년 상반기」는 6월까지 다 있을 때만. 전망이 5월까지면 「내년 1~5월」(실제 2026-12-01: 6개월 전망이 5월에서 끝남).
  const nyLast = m.nextYear.length ? +lastOf(m.nextYear).month.slice(5) : 0;
  const nyLabel = nyLast === 6 || !nyLast ? "내년 상반기" : `내년 1~${nyLast}월`;
  const { top, bottom, noCost } = topBottomProfit(shownProjects(m.projects));
  const pcols = ["번호", "프로젝트", "팀", "계약 금액|n", "매출(장부)|n", "원가(장부)|n", "이익(장부)|n", "수익률|n", "상태"];
  // 올해 달마다: 지난 달은 장부, 이번 달부터는 계획(sixMonths). 같은 달이 둘 다 있으면 계획(표 제목 「12월은 계획」·요지 「올해 말(계획)」과 같은 값).
  const planned = new Set(m.sixMonths.map((f) => f.month));
  const yearRows = [...m.yearMonths.filter((f) => !planned.has(f.month)), ...m.sixMonths].filter((f) => f.month.startsWith(y)).sort((a, b) => a.month.localeCompare(b.month));
  const tY = m.teams.reduce((a, t) => a + t.targetYear, 0);
  const first = m.yearMonths[0];
  const start = first ? first.end - first.in + first.out + (first.deposit ?? 0) : null;
  const rate = p.ytd.revenue ? (profitOf(p.ytd) / p.ytd.revenue) * 100 : null;
  // 장부 원가가 장부 매출보다 많은 프로젝트: 끝난 것(손해 확정)과 진행 중(매출이 아직 덜 잡힌 것)을 가른다.
  const weak = shownProjects(m.projects).filter((x) => { const r = projectRates(x); return r.ledger != null && r.ledger < 0; });
  const lossDone = weak.filter((x) => x.done), lossOpen = weak.filter((x) => !x.done);
  const depNow = [...m.yearMonths].reverse().find((f) => f.depositEnd != null)?.depositEnd;
  const loans = m.loans ?? [], loanExp = loans.filter((x) => x.expired);
  const opWas = py ? py.same.revenue - py.same.cost : null;
  // 달마다 숫자 표(12줄·6줄)는 붙임 1·2로. 본문은 그림만.
  const yr = monthsParts(m, yearRows, y, `${y}년 월말 잔액`, { mixed: true }), nx = monthsParts(m, m.nextYear, y, "월말 잔액", { carry });
  const stm = m.statement ?? null;
  const ol = m.outlook ?? null, k = ol ? 1 : 0;
  return paper({ m, kind: "연간", title: `${y}년 연간 경영 보고`, to: "대표이사", approve: ["담당", "대표이사"],
    period: `${dot(`${y}-01-01`)} ~ ${dot(m.asOf)}`,
    gist: qTable([
      ...(ol ? [outlookGist(ol)] : []),
      { q: "올해 매출", a: `${py ? `${vsLast(p.ytd.revenue, py.same.revenue)} ` : ""}${tY ? `${vsTarget(p.ytd.revenue, tY)}` : ""}`.trim(), amt: eok(p.ytd.revenue) },
      { q: "올해 영업이익", a: `${profitOf(p.ytd) >= 0 ? "이익" : "<b>손해</b>"}. 매출 ${eok(p.ytd.revenue)} − 비용 ${eok(p.ytd.cost + p.ytd.depreciation)}. 매출의 ${pct(rate)}.${opWas != null ? ` ${vsLast(profitOf(p.ytd), opWas)}` : ""}`, amt: figE("profit-ytd", profitOf(p.ytd)), strong: true },
      { q: "연말 자금은 연초보다 늘었나?", a: start == null ? "연초 잔액을 알 수 없음." : `<b>${dec.end >= start ? "늘었음" : "줄었음"}.</b> 연초 ${eok(start)} → 올해 말(계획) ${eok(dec.end)}.`, amt: figE(`flow-${dec.month}`, dec.end) },
      { q: `${nyLabel}에 자금이 부족한가?`, a: low ? lowAnswer(m, { when: `달(${month(low.month, y)} 말)`, bal: low.end }) : "자금계획이 없어 알 수 없음.", amt: low ? figE(`flow-${low.month}`, low.end) : "–" },
      ...(loans.length ? [{ q: "차입금", a: `${loanExp.length ? `<b>만기 지난 ${loanExp.length}건.</b> ${loanExp.map(loanExpText).join(", ")}. ` : `${loans.length}건. `}${loans.some((x) => x.dueState === "예정") ? `연장 예정(미확정) ${loans.filter((x) => x.dueState === "예정").length}건. ` : ""}${loans.some((x) => x.dueState === "상환") ? `상환 예정 ${loans.filter((x) => x.dueState === "상환").map((x) => `${esc(x.name)} ${x.due ? dot(x.due) : ""} ${eok(loanBal(x))}`).join(", ")}. ` : ""}`.trim(), amt: eok(ledgerLoans(m) ?? loans.reduce((a, x) => a + loanBal(x), 0)) }] : []),
      { q: "살펴볼 프로젝트", a: weak.length ? `${lossDone.length ? `<b>끝났는데 손해 ${lossDone.length}개.</b> ` : "끝난 프로젝트 중 손해는 없음. "}${lossOpen.length ? `진행 중 ${lossOpen.length}개는 장부 원가가 장부 매출보다 많음.` : ""}`.trim() : "없음.", amt: lossDone.length ? eok(lossDone.reduce((a, x) => a + ledgerProfit(x), 0)) : "" },
    ]),
    body:
      (ol ? item(1, "올해 전망", outlookBody(m, ol, false)) : "") +
      item(k + 1, "실적", sub(0, "결산 요약(결산 전 장부)", closingSummary(m) +
          columnsChart({ label: "월별 매출과 이익", x: m.plMonths.map((x) => `${+x.month.slice(5)}월`), pendingLast: !p.ytd.complete || !!p.month.provisional,
            a: { label: "매출", values: m.plMonths.map((x) => x.revenue) },
            b: { label: "영업이익", values: m.plMonths.map((x) => x.revenue - x.cost) } })) +
        (hasTeamOp(m) ? sub(1, `팀별 영업이익(${esc(m.profit.ytd.label)}${provMark(m.profit.ytd)})`, teamOpTable(m, "ytd") + teamGoalTable(m) + teamChart(m))
          : (hasTeamGp(m) ? sub(1, "팀 총이익", teamGpTable(m, false)) : sub(1, "팀별 매출", teamTable(m, false))) +
            (deptNonOpTable(m, false) ? sub(2, "부서별 영업외 손익", deptNonOpTable(m, false)) : ""))) +
      item(k + 2, "자금", sub(0, `${y}년 월별(12월은 계획)`, yr.chart) +
        sub(1, `${nyLabel}(자금계획 기준)`, nx.chart) +
        sub(2, "매출채권", arSummary(m)) + sub(3, "차입금", loanTable(m))) +
      item(k + 3, "프로젝트 이익", sub(0, `이익이 큰 프로젝트 ${top.length}개`, grid(pcols, top.map((x) => projRow(m, x)))) +
        sub(1, `이익이 적은(손해) 프로젝트 ${bottom.length}개`, grid(pcols, bottom.map((x) => projRow(m, x))))),
    attach: [{ title: `${y}년 월별 자금 수지`, body: yr.table }, { title: `${nyLabel} 월별 자금 수지`, body: nx.table }, ...(stm ? [balanceSheetAnnex(stm), incomeAnnex(stm, y)] : []), ...(ol ? [outlookAnnex(ol)] : [])], pending: anyPending(m) });
}

/** 팀 손익: 이번 달·올해 누계 매출 − 비용(원가 + 판관비) = 이익. 같은 부서 손익(deptPL)에서. 없으면 "자료 없음". */
function teamPL(m: ReportModel, t: ReportModel["teams"][number], mo: string) {
  const d = m.deptPL?.find((x) => x.id === t.id);
  if (!d) return `<p class="plain">부서 손익 자료 없음</p>`;
  const cols = [d.month, d.ytd];
  const line = (label: string, v: (x: (typeof cols)[number]) => number, strong = false) => `<tr${strong ? ` class="strong"` : ""}><td>${label}</td>${cols.map((x) => n(strong ? figE("o-dept", v(x)) : eok(v(x)))).join("")}</tr>`;
  return grid(["구분", `${mo}|n`, `올해 누계${provMark(m.profit.ytd)}|n`], [
    line("매출", (x) => x.revenue), line("비용(원가 + 판관비)", (x) => x.cost + x.sga), line("이익", (x) => x.revenue - x.cost - x.sga, true),
    // 비용이 아직 0원(전표가 안 들어온 달)이면 100%로 잘 된 것처럼 읽히므로 「–」(2026-12-04 제안서 16번)
    `<tr><td>영업이익률</td>${cols.map((x) => n(pct(x.revenue && x.cost + x.sga ? ((x.revenue - x.cost - x.sga) / x.revenue) * 100 : null))).join("")}</tr>`,
  ]);
}

/** 팀장 보고 수익률 달성(사용자 2026-12-11): 목표 수익률을 넣은 팀만. 지금 = 팀 누계(매출 − 원가 − 프로젝트 판관비) ÷ 매출, 연말 예상 = 올해 전망 보통. */
function teamRateLine(m: ReportModel, t: ReportModel["teams"][number]) {
  const d = m.deptPL?.find((x) => x.id === t.id);
  if (t.targetRate == null || !d) return "";
  const r = teamGrossRate(d.ytd);
  const yo = teamOutlook(m, t);
  return grid(["수익률", "목표 수익률|n", "지금 수익률|n", "차이|n", ...(yo ? ["연말 예상 수익률(보통)|n", "연말 차이|n"] : [])],
    [`<tr><td>올해 누계</td>${n(pct(t.targetRate))}${n(pct(r))}${n(r == null ? "–" : rateGap(r - t.targetRate))}${yo ? `${n(pct(yo.rate))}${n(rateGap(yo.gap))}` : ""}</tr>`]);
}

// ───────── 팀장 월간: 그 팀 숫자만(자금 수지·다른 팀 없음) ─────────

/** 팀장 보고의 팀 고르기(한 곳): 팀을 고르지 않았으면 첫 팀, 고른 팀이 없으면 null — 다른 팀 보고로 바꿔 보이지 않는다(땜빵 조사 묶음 5). */
export function teamOf(m: ReportModel, teamId: string): ReportModel["teams"][number] | null {
  return teamId ? m.teams.find((x) => x.id === teamId) ?? null : m.teams[0] ?? null;
}
/** 팀 고르기 칸: 고른 팀이 없으면 「팀 고르기」 빈 줄이 선택돼 있다(첫 팀이 골라진 것처럼 보이지 않게). */
/** print: 인쇄에도 보일지(경영관리 보고는 고른 팀 이름이 인쇄 머리에 필요). 기본은 화면에만. */
export const teamPicker = (m: ReportModel, id: string, sel: string, cls = "picker", print = false) => {
  const none = !m.teams.some((x) => x.id === id);
  return `<label class="${cls}${print ? "" : " no-print"}">팀 <select id="${sel}">${none ? `<option value="" selected disabled>팀 고르기</option>` : ""}${m.teams.map((x) => `<option value="${esc(x.id)}"${x.id === id ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`;
};
/** picker: 팀 고르기 칸을 함께 보일 select id(경영관리 보고는 위에 따로 있어 빈 값). */
export const teamMissing = (m: ReportModel, teamId: string, picker = "") => !m.teams.length ? `<article class="doc kdoc"><p>팀 자료가 없습니다.</p></article>`
  : `<article class="doc kdoc">${picker ? teamPicker(m, teamId, picker) : ""}<p>고른 팀(${esc(teamId)})이 이번 자료에 없습니다. 팀을 다시 골라 주세요.</p></article>`;

export function renderTeam(m: ReportModel, teamId: string): string {
  const t = teamOf(m, teamId);
  if (!t) return teamMissing(m, teamId, "team-pick");
  const ps = shownProjects(m.projects).filter((p) => p.teamId === t.id);
  const watch = ps.filter((p) => { const r = projectRates(p); return r.ledger != null && r.ledger < 0; });
  const picker = teamPicker(m, t.id, "team-pick");
  const mo = `${month(m.monthSales.month)}${mark(m.monthSales.complete)}`;
  const rows = ps.map((p) => {
    const r = projectRates(p), b = projectBudget(p);
    return `<tr${edRow("proj", p.id)}>${pnoCell(p.id)}<td class="pj">${pjT(ref(`proj-${p.id}`, esc(p.name)), p.name)}${edTag(m, "proj", p.id, "name", "teamId")}</td><td class="cl">${clT(esc(p.client), p.client)}</td>${n(figE(`proj-${p.id}`, p.planRevenue) + edTag(m, "proj", p.id, "planRevenue"))}${n(eok(ledgerRevenue(p)))}${n(eok(b.spent))}${n(pct(r.ledger))}<td>${edTag(m, "proj", p.id, "planCost")}${p.done ? "끝남" : hasBudget(p) ? `남은 예산 ${short(b.remain)}` : "–"}</td></tr>`;
  });
  const items: Issue[] = [
    ...watch.map((p) => { const r = projectRates(p); return { kind: "수익률", target: ref(`proj-${p.id}`, projName(p.id, p.name)), what: `장부 원가가 장부 매출보다 많음(수익률 ${pct(r.ledger)})`, amount: null, todo: "남은 매출·비용 확인" }; }),
  ];
  return paper({ m, lead: picker, kind: `팀${m.teams.indexOf(t) + 1}`, title: `${t.name} ${month(m.monthSales.month)} 실적 보고`, to: `${t.name}장`, approve: ["담당", "팀장"],
    period: `${dot(`${m.monthSales.month}-01`)} ~ ${dot(periodEnd(m.monthSales.month, m.asOf))}`,
    gist: `<p class="gist-line">${t.targetYear ? `올해 실적은 연 목표의 ${ratio(t.actualYtd, t.targetYear)}%이고, ` : ""}살펴볼 프로젝트는 ${items.length}건입니다.</p>` +
      grid(["확인할 것", "실적|n", ...(t.targetYear ? ["연 목표|n", "달성률|n"] : [])], [
        `<tr><td>${mo}</td>${n(figE(`team-${t.id}`, t.actualMonth))}${t.targetYear ? `${n("–")}${n("–")}` : ""}</tr>`,
        `<tr class="strong"><td>올해 누계</td>${n(figE(`team-${t.id}`, t.actualYtd))}${t.targetYear ? `${n(eok(t.targetYear))}${n(rate100(t.actualYtd, t.targetYear))}` : ""}</tr>`]) + teamRateLine(m, t),
    body:
      // 팀장이 할 일(확인 필요 사항)을 맨 앞에(2026-12-04 제안서 16번: 인쇄 3쪽 맨 뒤에 있었음)
      item(1, "확인 필요 사항", issueTable(items)) +
      item(2, "팀 손익", teamPL(m, t, `${month(m.monthSales.month)}${mark(m.monthSales.complete && !m.profit.month.provisional)}`)) +
      item(3, "프로젝트 수익률", grid(["번호", "프로젝트", "거래처", "계약 금액|n", "매출(장부)|n", "원가(장부)|n", "수익률|n", "예산"], rows)),
    attach: [], pending: !m.monthSales.complete || !!m.profit.month.provisional || !!provMark(m.profit.ytd) });
}
