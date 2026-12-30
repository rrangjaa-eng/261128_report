// 대표 주간·월간·연간, 팀장 월간 보고서. 한국 회사 결재 보고서 양식:
// 결재란 · 제목 · 문서 정보(문서번호·작성일·수신·작성·보고 기간) · 보고 요약(대표 보고는 「1. 총괄 현황」) · 1. 2. 3. 항목(가. 나. 다.) · 괘선 표 · 붙임(끝. 없음, 사용자 2026-12-01)
// 연간 보고는 그달 월간 보고를 붙임으로 단다. 숫자·글자는 화면에서 누르면 #own/<ref>(본인 확인표)로 간다. 인쇄하면 보통 글자.
import { lowestMonth } from "../calc/lowestMonth";
import { LOANS, inAny, rowNames } from "../calc/accounts";
import type { DeptPLPeriod, ExpectedItem, Loan, MonthFlow, Payout, Project, ReportModel, Statement, StatementSection } from "./model";
import { teamGrossRate } from "./model";
import { teamGp, teamSplit } from "../calc/teamprofit";
import { cardTradeOf } from "../calc/keys";
import { addMonthsIso, expectedCarry, invoiceHeld, lowestDay, payDayIn, hasBudget, planWindow, ledgerProfit, ledgerRevenue, payGroups, projectBudget, projectFourWeeks, projectRates, preTaxOf, profitOf, shownProjects, sum, isLongLate, topBottomProfit, withBooked, withExpected, type Projection, spareCash } from "./derive";
import { marginPct, marginRatio, profitPct, profitRatio } from "../calc/profit";
import { day, docNo, esc, figB, figE, md, month, PENDING, rateGap, record, ref } from "./format";
import { unescapeHtml } from "../escape";
import { editId, paygKey, paygName, paygWhat, type EditKind } from "./edits";
import { bulletChart, columnsChart, lineChart } from "./charts";
import { cashDayBars, cashMonthBars, goalBar } from "./tableBars";
import { isoAddDays, dottedDate as dot, isoMonthEnd as monthEnd, toIso, mdKo } from "../calc/util";
import { BUDGET_CAT, BUDGET_LEFT_HOW, SPENT_HOW } from "../calc/budget";
import { UNEVEN_CAT } from "../calc/recurring";
import { earlyWord, inThenOut } from "./changes";
import { pct, amt, cnt, eok, eokAxis, eokT, pctPt, pctPtT, signedEok, signedPct, signedPctPt, wonT } from "../calc/money";
import { opProfit } from "../calc/profit";
import type { How } from "../calc/how";
import { signBox, whoLine, whoText } from "./who";

/** 대표 보고의 프로젝트 이름: 앞에 [번호]를 붙인다(2026-12-01 사용자). 번호는 줄이 바뀌어도 쪼개지지 않게. */
/** 긴 이름 줄임표(사용자 2026-12-02 점검: 모든 보고 표에서 프로젝트명·거래처명은 일정 폭에서 …, 전체 이름은 마우스를 올리면). */
export const pjT = (h: string, full: string) => `<span class="pj-t" title="${esc(full)}">${h}</span>`;
export const clT = (h: string, full: string) => `<span class="cl-t" title="${esc(full)}">${h}</span>`;
export const projName = (code: string, name: string) => `<span class="pno">[${esc(code)}]</span> ${esc(name)}`;
/** 프로젝트 번호 칸(독립 칸: 본인 확인표와 같게). */
const pnoCell = (code: string | null | undefined) => `<td class="pno-c">${code ? esc(code) : ""}</td>`;

export interface ViewState { added: Set<string> }

export function payoutsOf(m: ReportModel, st: ViewState): Payout[] {
  const extra = m.unplannedRequests.map((q) => ({ id: q.id, client: q.client, amount: q.amount, request: q, checked: st.added.has(q.id) }));
  return [...m.payouts, ...extra];
}
export const projection = (m: ReportModel, st: ViewState): Projection => projectFourWeeks(m.fourWeeks, payoutsOf(m, st));
/** 금액을 못 읽은 지급 요청은 출금 합계에 넣지 않고 합계 옆에 건수만(사용자 카드 Q3 2026-12-23). 자금 현황·대표 주간 보고가 함께 씀. */
export const unreadNote = (m: ReportModel): string => (m.unreadRequests.length ? ` · 금액 모름 ${cnt(m.unreadRequests.length)}건` : "");
/** 이번 금요일 예정 이체 중 장부에 아직 안 들어온 것. 금요일 출금 표(대표 주간·자금 현황)에 줄로만, 합계에는 안 넣는다. */
export const fridayTransfers = (m: ReportModel) => m.plannedTransfers.filter((t) => t.state === "todo" && t.date === m.fourWeeks.payDate);
const payRef = (m: ReportModel, id: string) => (m.unplannedRequests.some((q) => q.id === id) ? `req-${id}` : `pay-${id}`);
export const teamName = (m: ReportModel, id: string) => m.teams.find((t) => t.id === id)?.name ?? "";
export const pend = (complete: boolean) => (complete ? "" : ` ${PENDING}`);
const lastOf = <T,>(xs: T[]) => xs[xs.length - 1];
const mark = (complete: boolean) => (complete ? "" : "*");

/** 머리칸 꼴: 「이름|n」(숫자 칸), 「이름|클래스 …」(그 클래스를 머리칸에 — 칸을 자리 번호가 아닌 이름으로 고르게). */
const headSplit = (c: string): [string, string] => {
  const m = /\|([a-z][\w-]*(?: [a-z][\w-]*)*)$/.exec(c);
  return m ? [c.slice(0, m.index), m[1]!] : [c, ""];
};
const headCell = (c: string) => { const [label, cls] = headSplit(c); return cls ? `<th class="${cls}">${label}</th>` : `<th>${label}</th>`; };
export const table = (cols: string[], rows: string[], foot = "") =>
  `<table><thead><tr>${cols.map(headCell).join("")}</tr></thead><tbody>${rows.join("")}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table>`;
export const eventsText = (f: MonthFlow) => f.events.map((e) => `${md(e.date)} ${e.kind} ${amt(e.amount)}`).join(", ");
/** 그 달 입금 칸: 지급 계획만 있고 입금 계획이 없으면 0이 아니라 「계획 없음」(2026-12-29 문제 분석 5-11). */
export const inCell = (f: MonthFlow, won: (v: number) => string) => (f.noIn ? "계획 없음" : won(f.in));
export const monthCell = (f: MonthFlow, y: string) =>
  `<span class="nowrap">${month(f.month, y)}${mark(f.complete)}</span>${f.noPlan ? ` <span class="pending">계획 없음</span>` : ""}${f.events.length ? `<span class="sub">${esc(eventsText(f))}</span>` : ""}`;

/** 지급 요청 칸: 인트라넷 지급요청서와 대조한 결과. 요청서 없음·금액 다름은 눈에 띄게. */
export function requestCell(m: ReportModel, p: Payout): string {
  const q = p.request;
  if (!q) return p.manual ? `<span class="sub">직접 입력</span>` : `<span class="warn">요청서 없음</span>`;
  const extra = m.unplannedRequests.some((x) => x.id === p.id) ? `<span class="sub">자금계획에 없던 요청</span>` : "";
  const diff = q.amount !== p.amount ? `<span class="sub warn">금액 다름 · 요청 ${amt(q.amount)}</span>` : "";
  return `${esc(q.requester)} <span class="nowrap">${md(q.date)}</span>${diff}${extra}`;
}

/** 이익 표의 달 표시: 비용 전표가 아직 들어오는 달은 '잠정'(숫자는 장부 값 그대로). */
const provMark = (x: { complete: boolean; provisional?: boolean }) => mark(x.complete && !x.provisional);
/** 예상(추정) 금액의 구분별 계산 방법(대표 보고 붙임·본인 화면 공통). 항목마다의 식·숫자는 본인 확인표에서 펼쳐 본다. */
export const CAT_HOW: Record<string, How> = {
  "지급 요청(장부에 없음)": [["금액", "인트라넷 지급요청서 그대로"], ["넣는 요청", "대표 승인 전이고 장부·자금계획에 없는 것"], ["날짜", "지급예정일. 없으면 등록일 + 그 거래처가 받아 온 날 수"]],
  [BUDGET_CAT]: [["금액", BUDGET_LEFT_HOW, "부가세를 더함"], ["쓴 금액", SPENT_HOW], ["예산", "실행가와 사전견적 × 원가율 중 큰 쪽"], ["0으로 보는 것", "관리팀 또는 팀장 승인이 끝난 프로젝트"]],
  "세금": [["부가세", "장부 부가세예수금 − 부가세대급금. 분기마다 다음 달 25일"], ["원천세 등", "장부 예수금 잔액을 납부처별 주기(매달·반기)대로"]],
  "예정일 지난 자금계획": [["금액", "자금계획 그대로"], ["넣는 계획", "예정일이 지났는데 장부에서 확인되지 않은 것"], ["날짜", "이번 주 금요일로 옮김"]],
  "자금계획에 없는 미수": [["금액", "장부 외상매출금의 남은 금액"], ["날짜", "매출일 + 그 거래처가 입금해 온 날 수(기록이 적으면 회사 평균)"]],
  "카드 대금": [["다음 결제", "위하고 카드 사용 목록의 실제 사용액"], ["그 뒤", "이번 달 사용을 한 달 치로 환산한 금액과 앞 석 달 평균 중 큰 쪽 + 이미 장부에 든 프로젝트 원가"], ["제외", "장부에 아직 없는 프로젝트 원가(남은 예산과 겹침)"]],
  "고정 지출": [["급여·임차료 등", "장부에서 매월 되풀이해 나간 직전 달 금액"], ["미지급비용", "급여 등은 장부 잔액"]],
  [UNEVEN_CAT]: [["금액", "앞 석 달 평균(미지급비용은 직전 달)"], ["넣는 것", "석 달 모두 나갔지만 가장 큰 달이 가운데 달의 두 배를 넘거나 가장 작은 달이 절반이 안 되는 지출"], ["잔액", "넣지 않음"]],
  "법인세": [["법인세", "다음 해 3월 31일. 연말 어림(감면 뒤 + 농어촌특별세 − 선납세금)"], ["법인지방소득세", "4월 30일. 산출세액 × 결산 기준표의 비율"], ["중간예납", "8월 31일"]],
  "차입금 만기": [["금액", "자금 화면에서 「만기 상환 예정」으로 정한 차입금의 잔액"], ["날짜", "상환일"], ["넣지 않는 것", "연장된다고 보는 나머지, 자금계획에 같은 차입처·금액이 있는 것"]],
  "차입금 분할 상환": [["금액·날짜", "장부에서 매달 이어진 원금 상환의 직전 금액을 같은 날짜로"], ["이자", "고정 지출에 따로 있음"]],
  "직접 넣은 예정 출금": [["금액·날짜", "「예정 출금 직접 입력」에서 넣은 그대로"], ["빠지는 때", "날짜가 지나면"]],
};
export interface CatSum { cat: string; count: number; in: number; out: number }
export function expectedByCat(xs: ExpectedItem[]): CatSum[] {
  const mp = new Map<string, CatSum>();
  for (const e of xs) { const c = e.cat ?? "그 밖", v = mp.get(c) ?? { cat: c, count: 0, in: 0, out: 0 }; v.count++; if (e.kind === "들어옴") v.in += e.amount; else v.out += e.amount; mp.set(c, v); }
  return [...mp.values()].sort((a, b) => b.in + b.out - a.in - a.out);
}

// ───────── 문서 틀 ─────────
// 대표가 한 장에서 알아보게: 첫 장 "총괄 현황"(대표)·"보고 요약"(팀장·경영관리) 표가 대표의 질문에 답(금액 + 판단)하고, 아래 항목은 그 근거 표.
// 금액은 "4억 4,770만"처럼 억·만 원으로(정확한 원 단위는 누르면 본인 확인표에서 본다).

/** 2026. 11. 30. */
export { dot };
/** 주차 이름(월간·연간 제목과 같은 꼴): 그 주 목요일이 든 달의 몇째 주. 예 2026-11-30(월) → 「2026년 12월 1주차」. */
export function weekLabel(from: string): string {
  return `${weekThu(from).getUTCFullYear()}년 ${weekName(from)}`;
}
/** 연도 없는 주차 이름: 「12월 1주차」(4주 표의 줄 이름, 제목과 같은 규칙). */
export function weekName(from: string): string {
  const d = weekThu(from);
  return `${d.getUTCMonth() + 1}월 ${Math.ceil(d.getUTCDate() / 7)}주차`;
}
/** 그 주(월~일)의 목요일: 주차 이름의 달·해를 정하는 날(한 곳). */
function weekThu(from: string): Date {
  const d = new Date(`${from}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3);
  return d;
}

/** 괘선 표: 위·아래 굵은 선, 안쪽 가는 선. 금액 단위는 문서 정보에 한 번만 적는다(표마다 안 붙임).
 *  칸마다 칸 이름(data-l)을 붙여 둔다: 휴대폰에서 4칸 이상이거나 계산 방법(mg-how)이 딸린 표는 줄마다 한 덩이로 쌓고(stack) 「칸 이름 값」으로 보인다.
 *  줄의 마지막 금액 칸(key)은 휴대폰에서 오른쪽 위에 크게(다른 칸을 크게 하려면 그 칸에 「n key」를 미리 적는다). cls: 표에 더 붙일 클래스. */
export const grid = (cols: string[], rows: string[], foot = "", cls = "") => {
  const heads = cols.map((c) => headSplit(c)[0]);
  const stack = cols.length >= 4 || rows.some((r) => r.includes('class="mg-how"'));
  return `<div class="tw"><table class="grid${stack ? " stack" : ""}${cls ? ` ${cls}` : ""}"><thead><tr>${cols.map(headCell).join("")}</tr></thead><tbody>${rows.map((r) => labelRow(r, heads)).join("")}</tbody>${foot ? `<tfoot>${foot}</tfoot>` : ""}</table></div>`;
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
  const keyAt = top.some((t) => /class="n key"/.test(t)) ? -1 : top.length > 1 ? top.map((t, j) => (/class="n"/.test(t) && j > 0 ? j : -1)).filter((j) => j >= 0).pop() ?? -1 : -1;
  let col = Math.max(0, heads.length - width), i = 0;
  depth = 0;
  return row.replace(TOK, (all, close: string | undefined, attrs: string | undefined) => {
    if (!all.startsWith("<td")) { depth += close ? -1 : 1; return all; }
    if (depth) return all;
    const j = i++, c = col;
    col += span(attrs!);
    const a = j === keyAt ? attrs!.replace('class="n"', 'class="n key"') : attrs!;
    const l = (heads[c] ?? "").replace(/\s*<br>/g, " ").replace(/<[^>]*>/g, "").replace(/"/g, "");
    return span(attrs!) === 1 && l ? `<td${a} data-l="${l}">` : `<td${a}>`;
  });
}
export interface Paper {
  m: ReportModel; kind: string; title: string; period: string;
  /** 받는 사람이 문서마다 정해진 것(팀장 보고 「○○팀장」)만. 비우면 적어 둔 수신 이름(who.ts). */
  to?: string;
  /** 결재란의 받는 칸이 정해진 것(팀장 보고 「팀장」)만. */
  signTo?: string;
  gist: string; body: string; attach: { title: string; body: string }[]; pending: boolean; lead?: string;
  /** 문서 정보에 한 번 적는 금액 단위. 기본 「억·만 원」 */
  unit?: string;
  /** 대표 결재 문서(주간·월간·연간, 사용자 카드 2026-12-25): gist 를 「1. 총괄 현황」 항목으로, 인쇄 쪽 아래에 문서번호·쪽수. */
  ceo?: boolean;
  /** article 에 더 붙일 클래스(예: 경영관리 보고 mgdoc). */
  cls?: string;
}

export function paper(o: Paper): string {
  const { m } = o;
  const no = docNo("재무", m.asOf, o.kind), noCell = `${no}${m.sample ? " (시안·가짜 숫자)" : ""}`, unit = o.unit ?? "억·만 원";
  const att = o.attach.length
    ? `<div class="attach"><span class="attach-h">붙임</span><ol>${o.attach.map((a, i) => `<li>${i + 1}. ${a.title} 1부.</li>`).join("")}</ol></div>`
    : "";
  const annex = o.attach.map((a, i) => `<section class="annex"><p class="annex-h">붙임 ${i + 1}</p><h2 class="annex-title">${a.title}</h2>${a.body}</section>`).join("");
  return `<article class="doc kdoc${String(o.kind ?? "").startsWith("팀") ? " kdoc-team" : ""}${o.ceo ? " kdoc-ceo" : ""}${o.cls ? ` ${o.cls}` : ""}"${o.ceo ? ` data-no="${no}"` : ""}>
${o.lead ?? ""}<header class="kdoc-head"><h1 class="kdoc-title">${esc(o.title)}</h1><div class="kdoc-top">${signBox(m.who, o.signTo)}</div></header>
<table class="kdoc-info">
<tr><th>문서번호</th><td>${noCell}</td><th>작성일</th><td>${dot(m.asOf)}</td></tr>
${o.ceo ? `<tr><th>보고 기간</th><td>${o.period}</td><th>작성 / 수신</th><td>${esc(whoLine(m.who))}</td></tr>
</table>
${item(1, `총괄 현황<span class="unit">금액 단위: ${unit}</span>`, o.gist)}` : `<tr><th>수신</th><td>${esc(o.to ?? whoText(m.who?.to, "to"))}</td><th>작성</th><td>${esc(whoText(m.who?.from, "from"))}</td></tr>
<tr><th>보고 기간</th><td>${o.period}</td><th>금액 단위</th><td>${unit}</td></tr>
</table>
<section class="gist-sec gist-box"><h2>보고 요약</h2>${o.gist}</section>`}
${o.body}
${o.pending ? `<p class="note">${o.ceo ? "* 결산 전 잠정치." : "* 잠정 숫자(바뀔 수 있음)."}</p>` : ""}
${att}
${annex}
</article>`;
}
export const item = (no: number, title: string, body: string) => `<section class="item"><h2>${no}. ${title}</h2>${body}</section>`;
/** 대표 결재 문서의 본문 항목: 1번은 「총괄 현황」이라 2번부터. 빈 항목은 건너뛰고 차례로 번호를 매긴다. */
const items = (xs: ([title: string, body: string] | null | false)[]) => xs.filter((x): x is [string, string] => !!x && !!x[1]).map(([t, b], i) => item(i + 2, t, b)).join("");
/** 가. 나. 다. 묶음: 빈 것은 건너뛰고 차례로. */
const subs = (xs: ([title: string, body: string] | null | false)[]) => xs.filter((x): x is [string, string] => !!x && !!x[1]).map(([t, b], i) => sub(i, t, b)).join("");
export const KO = ["가", "나", "다", "라", "마", "바", "사"];
export const sub = (no: number, title: string, body: string) => `<div class="sub-item"><p><span class="ko">${KO[no]}.</span>${title}</p>${body}</div>`;
export const remark = (s: string) => `<p class="remark">※ ${s}</p>`;
export const n = (s: string) => `<td class="n">${s}</td>`;
/** 대표 보고에서 고칠 수 있는 줄: [고치기] 때 이 줄을 누르면 입력 창이 열린다(edits.ts). 열쇠가 없으면 고칠 수 없음. */
const edRow = (kind: EditKind, key: string | null | undefined) => (key ? ` data-edit="${esc(kind)}|${esc(key)}"` : "");
/** 고친 칸 표시(화면에만). */
const edTag = (m: ReportModel, kind: EditKind, key: string | null | undefined, ...fields: string[]) =>
  key && fields.some((f) => m.edited?.has(editId(kind, key, f))) ? `<sup class="ed no-print">고침</sup>` : "";

// ── 대표 결재 문서의 표(사용자 카드 2026-12-25) ──
type Falsy = null | false | undefined | 0 | "";
/** 구분을 합친 표의 줄. key: 휴대폰에서 크게 보일 칸(cells 의 자리). tot: 계·결재 줄(음영·굵게). */
interface GroupRow { g: string; cells: string[]; tot?: boolean; key?: number }
/** 첫 칸 = 구분(같은 구분이 이어지면 합침). 「|n」 칸은 금액 칸. foot: 끝에 붙일 그림 줄. */
const groupTable = (cols: string[], rows: (GroupRow | Falsy)[], cls: string, tail = "") => {
  const xs = rows.filter((x): x is GroupRow => !!x);
  return grid(cols, [...xs.map((x, i) => {
    const first = xs[i - 1]?.g !== x.g;
    let k = 1; while (xs[i + k]?.g === x.g) k++;
    const cells = x.cells.map((v, j) => (/\|n$/.test(cols[j + 1]!) ? (x.key === j ? `<td class="n key">${v}</td>` : n(v)) : `<td>${v}</td>`)).join("");
    return `<tr class="${[first ? "g1" : "", x.tot ? "tot" : ""].filter(Boolean).join(" ")}">${first ? `<th class="g"${k > 1 ? ` rowspan="${k}"` : ""}>${x.g}</th>` : ""}${cells}</tr>`; }), tail], "", cls);
};
/** 총괄 현황: 구분 | 항목 | 금액 | 증감 | 내용. */
interface Gist { g: string; name: string; amt: string; diff: string; note: string; ask?: boolean }
const gistTable = (diffLabel: string, rows: (Gist | Falsy)[]) =>
  groupTable(["구분", "항목", "금액|n", `${diffLabel}|n`, "내용"], rows.map((r) => r && { g: r.g, cells: [r.name, r.amt, r.diff, r.note], tot: r.ask, key: 1 }), "gt");
/** 이월·입금·출금처럼 줄이 더하고 빼는 차례인 표. kind: tot = 계(음영·굵게), in = 들여쓴 내역. key: 휴대폰에서 크게 보일 칸(없으면 마지막 칸). */
interface FlowRow { name: string; cells: string[]; kind?: "tot" | "in" }
export const flowTable = (cols: string[], rows: (FlowRow | Falsy)[], cls: string, tail = "", key = -1) =>
  grid(cols, [...rows.filter((x): x is FlowRow => !!x).map((x) => `<tr${x.kind ? ` class="${x.kind}"` : ""}><th class="g">${x.name}</th>${x.cells.map((v, j) => (j === key ? `<td class="n key">${v}</td>` : n(v))).join("")}</tr>`), tail], "", `sj ${cls}`);
/** 증감 칸: 지난 값이 없으면 「—」 */
const dif = (now: number, prev: number | null | undefined) => signedEok(prev == null ? null : now - prev);
/** 최저 잔액 판정: 최소 보유현금과 견준다(정하지 않았으면 0원). */
const lowNote = (m: ReportModel, bal: number) => (spareCash(bal, m.minCash) >= 0 ? (m.minCash ? `최소 보유현금(${eok(m.minCash)}) 충족` : "부족 없음") : `${m.minCash ? "최소 보유현금 대비 " : ""}<b>${eok(-spareCash(bal, m.minCash))} 부족</b>`);
const NO_BAL = "통장 잔액 미확인";

// ───────── 확인 필요 사항 ─────────

interface Issue { kind: string; target: string; what: string; amount: number | null; todo: string }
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
  const grouped = (p: Payout) => !!p.item && !!groups.get(p.item)?.includes(p);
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
  const total = `<tr class="pay-total"><th colspan="4">출금 예정 계 (${cnt(pays.length)}건)${unreadNote(m)}</th>${n(figE("pay", pj.payTotal))}</tr>`;
  // 그 금요일 예정 이체(장부에 아직 안 들어온 것): 표 맨 아래 줄로만, 합계·건수·잔액에는 넣지 않는다(사용자 카드 2026-12-17).
  const tr = fridayTransfers(m).map((t) =>
    `<tr class="pay-transfer"><td class="cl"><span class="cl-t">통장 간 이체</span></td><td class="pno-c"></td><td class="pj"></td><td class="wt" title="${esc(`${t.from} → ${t.to}`)}"><span class="wt-t">${esc(t.from)} → ${esc(t.to)}</span></td>${n(eok(t.amount))}</tr>`);
  return grid(["거래처", "번호", "프로젝트", "적요", "금액|n"], [total, ...rows, ...tr], "", "pt");
}

/** "2026-11" → "2026-11-30" */
/** 보고 기간 끝: 그 달 말일, 기준일이 그보다 앞이면 기준일. */
export const periodEnd = (mo: string, asOf: string) => (monthEnd(mo) < asOf ? monthEnd(mo) : asOf);
/** 앞으로 4주 날마다 잔액 그림: 대표 주간 보고와 자금 화면이 함께 쓴다. */
export function fourWeekChart(m: ReportModel, pj: Projection): string {
  const lowI = pj.days.findIndex((d) => d.date === pj.low.date);
  return lineChart({ label: "앞으로 4주 날마다 잔액", x: pj.days.map((d) => md(d.date)), xEvery: 7, height: 150,
    series: [{ label: "확정 잔액", values: pj.days.map((d) => d.bal) }, ...(m.fourWeeks.expected.length ? [{ label: "예상까지 넣으면", values: pj.days.map((d) => d.balExp) }] : [])],
    floor: m.minCash ? { value: m.minCash, label: `최소 보유현금 ${eokAxis(m.minCash)}` } : undefined,
    low: lowI >= 0 ? { i: lowI, text: `가장 적음 ${md(pj.low.date)} ${eokAxis(pj.low.balance)}` } : undefined });
}
/** 4주 표가 끝난 뒤 7일 안에 낼 큰 세금(BIG_EVENT 이상) 한 줄(사용자 카드 2026-12-29 「한 줄 적기」). 표의 금액·잔액은 그대로. 금액은 6개월 전망의 것을 읽기만 한다. */
function taxAfterWeeks(m: ReportModel, end: string): string {
  const to = isoAddDays(end, 7), name = (s: string) => esc(s.replace(/\s*\(.*\)$/, "").replace(/ \d{4}(Q\d|\d\d)$/, ""));
  const xs = [...m.sixMonths.flatMap((f) => f.events).filter((e) => e.kind === "세금").map((e) => ({ ...e, basis: undefined })),
    ...(m.expectedAll ?? []).filter((e) => e.kind === "나감" && (e.cat === "세금" || e.cat === "법인세"))]
    .filter((e) => e.date > end && e.date <= to && e.amount >= BIG_EVENT).sort((a, b) => a.date.localeCompare(b.date));
  return xs.length ? remark(`4주 이후 ${xs.map((e) => `${md(e.date)} ${name(e.label)} ${eokT(e.amount)} 납부 예정${e.basis === "soFar" ? "(지금까지 장부 기준)" : e.basis === "rough" ? "(추정)" : ""}`).join(", ")}.`) : "";
}

/** 주간 자금수지: 전주 이월 + 입금 − 출금 = 차주 이월, 아래에 날짜별 잔액 막대(사용자 카드 2026-12-25). 숫자는 4주 잔액(Projection) 그대로. */
function weekFlow(m: ReportModel, pj: Projection): string {
  // 확정 = 자금계획 + 확실한 예상(지급 요청·고정 지출·세금 등), 추정 = 어림 예상(프로젝트 남은 예산·미수 입금)까지(사용자 2026-12-04).
  // 추정은 표 칸이 아니라 막대와 표 아래 한 줄(마지막 주)로.
  const ws = pj.weeks, end = lastOf(ws), none = m.fourWeeks.noBalance, open = m.fourWeeks.opening;
  const bal = (v: string) => (none ? "—" : v), tot = (f: (w: (typeof ws)[number]) => number) => ws.reduce((a, w) => a + f(w), 0);
  const payIn = payDayIn(m.fourWeeks);
  return flowTable(["구분", ...ws.map((w) => `${weekName(w.from)}<br>${md(w.from)} ~ ${md(w.to)}|n`), "4주 계|n"], [
    { name: "전주 이월", cells: [...ws.map((_w, i) => bal(eok(i ? ws[i - 1]!.end : open))), bal(eok(open))] },
    { name: "입금 예정", cells: [...ws.map((w) => eok(w.in)), eok(tot((w) => w.in))] },
    { name: "출금 예정", cells: [...ws.map((w) => eok(w.out)), eok(tot((w) => w.out))] },
    { name: "금번 결재분", kind: "in", cells: [...ws.map((w) => (payIn >= w.from && payIn <= w.to ? eok(pj.payTotal) : "—")), eok(pj.payTotal)] },
    { name: "입출금 차액", cells: [...ws.map((w) => signedEok(w.in - w.out)), signedEok(tot((w) => w.in - w.out))] },
    { name: "차주 이월", kind: "tot", cells: [...ws.map((w, i) => bal(figE(`fw-w${i}`, w.end))), bal(eok(end.end))] },
  ], "s5") + (none ? "" : cashDayBars({ days: pj.days, low: pj.low, minCash: m.minCash })) +
    (!none && end.endExp !== end.end ? remark(`추정 입출금 포함 시 ${weekName(end.from)} 주말 잔액 ${eokT(end.endExp)}.`) : "") +
    taxAfterWeeks(m, end.to);
}

/** 주간 외상매출금: 연체 건별(거래처명은 줄임표 없이 전체, 사용자 2026-12-02) + 계산서 미발행 합계(건별은 본인 확인표·경영관리 보고, 사용자 2026-11-30). */
function weekReceivables(m: ReportModel): string {
  const od = m.overdue, inv = m.monthSales.invoicesDue, held = invoiceHeld(m);
  const late = od.length ? [...od.map((r, i) =>
    `<tr${i ? "" : ` class="g1"`}${edRow("ar", r.key)}>${i ? "" : `<th class="g" rowspan="${od.length + 1}">연체<br>(입금 예정일 경과)</th>`}<td class="cl full">${clT(ref(`ar-${r.id}`, esc(r.client)), r.client)}</td><td>${dot(r.dueDate)}</td>${n(`${cnt(r.daysLate)}일`)}${n(figE(`ar-${r.id}`, r.amount) + edTag(m, "ar", r.key, "amount"))}</tr>`),
    `<tr class="tot"><td colspan="3">연체 계 (${cnt(od.length)}건)</td>${n(figE("ar", sum(od)))}</tr>`]
    : [`<tr class="g1"><th class="g">연체<br>(입금 예정일 경과)</th><td colspan="3">없음</td>${n("—")}</tr>`];
  const due = held ? `<td colspan="3">판단 보류(${esc(held)})</td>${n("—")}` : inv.length ? `<td colspan="3">${cnt(inv.length)}건</td>${n(figE("inv", inv.reduce((a, v) => a + (v.amount ?? 0), 0)))}` : `<td colspan="3">없음</td>${n("—")}`;
  return grid(["구분", "거래처", "입금 예정일", "경과일|n", "금액|n"], [...late, `<tr class="g1"><th class="g">계산서 미발행</th>${due}</tr>`], "", "wr");
}

/** 큰 지출 주석에 적는 금액 기준(1,000만 원). 그보다 작은 세금·상환은 표의 출금 예정에만 들어 있다. */
const BIG_EVENT = 10_000_000;
interface MonthsOpt { /** 이 목록보다 앞 달에 쌓인 예상 순액(derive.expectedCarry) */ carry?: number; /** 지난 달(장부)과 앞 달(계획)이 섞인 표 */ mixed?: boolean }
/** 연간 보고의 달마다 자금: 표(본문)와 그림(붙임 추이). */
function monthsParts(m: ReportModel, ms: MonthFlow[], y: string, chartLabel = "월말 잔액", o: MonthsOpt = {}) {
  const rows = withExpected(ms, o.carry ?? 0);
  const hasExp = rows.some((f) => f.endExp !== f.end);
  const ev = ms.flatMap((f) => f.events).filter((e) => e.amount >= BIG_EVENT);
  const low = lowestMonth(rows, "end");
  const none = m.fourWeeks.noBalance, chart = !none && low && rows.length > 1 ? lineChart({ label: chartLabel, x: rows.map((f) => `${+f.month.slice(5)}월`)   /* 「27.1월」 대신 「1월」(사용자 2026-12-04), 해는 아래 표에 */, height: 190,
    series: [{ label: "월말 잔액", values: rows.map((f) => f.end) }, ...(hasExp ? [{ label: "추정 포함", values: rows.map((f) => f.endExp) }] : []),
      // 정기예금 포함: 표의 정기예금 잔액 칸이 있는 달만(장부 달). 넣은 달에 자금이 준 것처럼 보이지 않게(사용자 2026-12-01).
      ...(rows.some((f) => f.depositEnd) ? [{ label: "정기예금 포함", values: rows.map((f) => (f.depositEnd ? f.end + f.depositEnd : null)), dotted: true }] : [])],
    floor: m.minCash ? { value: m.minCash, label: `최소 보유현금 ${eokAxis(m.minCash)}` } : undefined,
    low: { i: rows.indexOf(low), text: `최저 ${eokAxis(low.end)}` } }) : "";
  const mc = (f: MonthFlow) => `<td>${month(f.month, y)}${mark(f.complete)}${f.noPlan ? `<span class="sub">계획 없음</span>` : ""}</td>`;
  // 정기예금·적금 잔액 칸: 월말 잔액에는 정기예금이 없어 넣은 달에 돈이 준 것처럼 보인다 → 그 달 말 정기예금 잔액을 옆에 보인다(장부가 있는 지난 달만).
  const hasDep = ms.some((f) => f.depositEnd);
  const [inL, outL] = o.mixed ? ["입금(예정 포함)", "출금(예정 포함)"] : ["입금 예정", "출금 예정"];
  return { chart, table: grid(["월", `${inL}|n`, `${outL}|n`, ...(hasDep ? ["정기예금 잔액|n"] : []), "월말 잔액|n"], rows.map((f) => `<tr>${mc(f)}${n(inCell(f, eok))}${n(eok(f.out))}${hasDep ? n(f.depositEnd == null ? "" : eok(f.depositEnd)) : ""}${n(none ? "—" : figE(`flow-${f.month}`, f.end))}</tr>`)) +
    // 「예상까지」는 표 칸이 아니라 한 줄: 3개월 뒤 달(자금계획을 받는 마지막 달) 말 잔액(사용자 2026-12-04). 지난 달 섞인 표(연간)는 넣지 않는다.
    (() => { if (o.mixed || !hasExp || none) return ""; const t = addMonthsIso(m.asOf.slice(0, 7), 3), f = rows.find((x) => x.month === t) ?? lastOf(rows); return f.endExp !== f.end ? remark(`추정 입출금 포함 시 ${month(f.month, y)} 말 잔액 ${eokT(f.endExp)}.`) : ""; })() +
    // 상세 안내(월말 잔액 정의·정기예금·예상 넣으면)는 지우고 큰 지출 한 줄만(사용자 2026-12-02)
    (ev.length ? remark(`주요 지출(${eokT(BIG_EVENT)} 이상): ${ev.map((e) => `${md(e.date)} ${e.kind}(${esc(e.label)}) ${eok(e.amount)}`).join(", ")}.`) : "") };
}

// ───────── 대표 주간 ─────────
// 대표의 질문: ①금요일에 얼마 나가나(결재) ②4주 동안 돈이 모자라지 않나 ③못 받은 돈은 ④이번 달 매출은(달 목표는 대표 보고에 넣지 않음, 사용자 2026-12-01)

/** 본인이 넣기로 고른 항목(extras.ts chosenExtras): 정해진 항목 뒤에 이어지는 번호로. */
type Added = [title: string, body: string][];
export function renderCeoWeek(m: ReportModel, st: ViewState, added: Added = []): string {
  const pj = projection(m, st), none = m.fourWeeks.noBalance;
  const pays = payoutsOf(m, st).filter((p) => p.checked);
  const s = m.monthSales, od = m.overdue, lw = m.lastWeek, late = od.filter(isLongLate).length;
  const payDay = day(m.fourWeeks.payDate), ahead = m.fourWeeks.ahead;   // ahead: 아직 오지 않은 다음 지급 주(예상)
  return paper({ m, kind: ahead ? "주간예상" : "주간", ceo: true, title: `${weekLabel(m.fourWeeks.weeks[0].from)} 주간 자금 보고${ahead ? "(예상)" : ""}`,
    period: `${dot(m.fourWeeks.weeks[0].from)} ~ ${dot(lastOf(pj.weeks).to)} (4주)`,
    gist: gistTable("전주 대비", [
      { g: "결재 요청", name: "금요일 출금", amt: figE("pay", pj.payTotal), diff: dif(pj.payTotal, lw?.payTotal), note: pays.length ? `${payDay} 지급분 ${cnt(pays.length)}건${unreadNote(m)} 승인 요청` : `${payDay} 지급 예정 없음${unreadNote(m)}`, ask: true },
      { g: "자금", name: ahead ? "예상 이월 잔액" : "현재 잔액", amt: none ? "—" : ahead ? figE("fw-open", m.fourWeeks.opening) : eok(m.fourWeeks.opening), diff: none ? "—" : dif(m.fourWeeks.opening, lw?.opening), note: none ? NO_BAL : ahead ? `${md(ahead.until)} 예상(${md(m.asOf)} 장부 기준)` : `${md(m.asOf)} 장부 기준` },
      { g: "자금", name: "4주 최저 잔액", amt: none ? "—" : figE("fw-low", pj.low.balance), diff: none ? "—" : dif(pj.low.balance, lw?.low), note: none ? NO_BAL : `${md(pj.low.date)}, ${lowNote(m, pj.low.balance)}` },
      { g: "채권", name: "연체 외상매출금", amt: figE("ar", sum(od)), diff: dif(sum(od), lw?.overdue), note: od.length ? `${cnt(od.length)}건${late ? `, 30일 초과 ${cnt(late)}건` : ""}` : "없음" },
      { g: "매출", name: `${month(s.month)} 매출${mark(s.complete)}`, amt: figE("sales", s.sales), diff: "—", note: "장부 기준" },
    ]),
    body: items([
      [`${payDay} 출금 결재 내역`, payTable(m, st, pj)],
      ["향후 4주 자금수지 계획", weekFlow(m, pj)],
      ["전주 보고 대비 변동 내역", changesTable(m)],
      ["외상매출금 현황", weekReceivables(m)],
      ...added,
    ]),
    attach: [], pending: !s.complete });
}

// ───────── 대표 월간 ─────────
// 대표의 질문: ①지난달 돈은 늘었나 ②앞으로 6개월 모자라지 않나 ③이익은 ④팀은 목표대로인가

const teamChart = (m: ReportModel) => !hasTargets(m) ? "" : bulletChart({ label: "팀별 올해 실적 누계와 연 목표",
  rows: m.teams.map((t) => ({ name: t.name, value: t.actualYtd, target: t.targetYear, note: `${pct(t.actualYtd / t.targetYear, 0)} · ${eokAxis(t.actualYtd)}` })) });
/** 달성률 = 올해 실적 누계 ÷ 연 목표(1/12 로 나눈 달·누계 목표는 쓰지 않음, 사용자 2026-12-02). 목표가 없으면 "—" */
const hasTargets = (m: ReportModel) => m.teams.some((t) => t.targetYear);
/** 팀 매출만(부서 손익 자료가 없을 때 쓰는 표). */
function teamTable(m: ReportModel, withMonth: boolean) {
  const s = m.monthSales;
  const tsum = (k: "actualMonth" | "actualYtd" | "targetYear") => m.teams.reduce((a, t) => a + t[k], 0);
  const cols = ["팀", ...(withMonth ? [`${month(s.month)}${mark(s.complete)}|n`] : []), `${esc(m.profit.ytd.label)}|n`, ...(hasTargets(m) ? ["연 목표|n", "달성률|n"] : [])];
  const cells = (am: number, ay: number, ty: number) => (withMonth ? n(eok(am)) : "") + n(eok(ay)) + (hasTargets(m) ? n(ty ? eok(ty) : "—") + n(pct(ty ? ay / ty : null, 0)) : "");
  return grid(cols, m.teams.map((t) => `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td>${cells(t.actualMonth, t.actualYtd, t.targetYear)}</tr>`),
    `<tr><th>합계</th>${cells(tsum("actualMonth"), tsum("actualYtd"), tsum("targetYear"))}</tr>`);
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
  const per = (x: DeptPLPeriod) => ({ rev: x.revenue, cost: x.cost + (x.sgaProject ?? 0), gp: teamGp(x) });
  const rateOf = (x: { rev: number; cost: number }) => marginPct(x.rev, x.cost);
  type Per = ReturnType<typeof per>;
  const add = (a: Per, b: Per): Per => ({ rev: a.rev + b.rev, cost: a.cost + b.cost, gp: a.gp + b.gp });
  const line = (label: string, mo: string, yt: string, strong = false) => `<tr${strong ? ` class="strong"` : ""}><td>${label}</td>${withMonth ? n(mo) : ""}${n(yt)}</tr>`;
  const head = (name: string) => `<tr class="subtotal"><th colspan="${withMonth ? 3 : 2}">${name}</th></tr>`;
  const blockOf = (name: string, mo: Per, yt: Per, gpCell: string, extra: string[]) => [head(name),
    line("매출", eok(mo.rev), eok(yt.rev)), line("팀 비용", eok(mo.cost), eok(yt.cost)),
    line("팀 총이익", eok(mo.gp), gpCell, true), line("팀 총이익률", pctPt(rateOf(mo)), pctPt(rateOf(yt))), ...extra];
  const rows = ts.flatMap(({ t, d }) => {
    const mo = per(d.month), yt = per(d.ytd), r = rateOf(yt);
    const extra = [
      ...(hasRate ? [line("목표 수익률", "—", t.targetRate == null ? "—" : `${pctPtT(t.targetRate, 4)} · ${r == null ? "—" : r >= t.targetRate ? "달성" : `<b>미달</b>(${signedPctPt(r - t.targetRate)})`}`)] : []),
      ...(hasGoal ? [line("매출 연 목표", "—", t.targetYear ? `${eok(t.targetYear)} · 올해 누계 ${pct(t.actualYtd / t.targetYear, 0)}` : "—")] : []),
    ];
    return blockOf(ref(`team-${t.id}`, esc(t.name)), mo, yt, (record("o-dept-gp", yt.gp), ref("o-dept", eok(yt.gp))), extra);
  });
  const zero: Per = { rev: 0, cost: 0, gp: 0 };
  const tm = ts.reduce((a, { d }) => add(a, per(d.month)), zero), ty = ts.reduce((a, { d }) => add(a, per(d.ytd)), zero);
  if (ts.length > 1) rows.push(...blockOf("합계", tm, ty, eok(ty.gp), []));
  return grid(["구분", ...(withMonth ? [`${esc(p.month.label)}${provMark(p.month)}|n`] : []), `${esc(p.ytd.label)}${withMonth ? "" : provMark(p.ytd)}|n`], rows);
}
/** 팀별 영업이익 표(예전 프로그램 월간 팀 표, 사용자 2026-11-03·12-02 「인당 영업이익」): 팀마다 매출 · 팀 총이익 · 이익률 · 급여 · 판관비 · 영업이익 · 평균 인원 · 1인당 영업이익 · 급여 대비.
 *  팀 총이익 = 매출 − 원가 − 프로젝트 코드가 붙은 판관비(docs/rules/reports.md). 급여 = 직원급여(802). 판관비 = 그 밖 판관비. 영업이익 = 팀 총이익 − 급여 − 판관비 = 매출 − 원가 − 판관비.
 *  본부: 이름이 「XX본부」이고 「XX…팀」인 팀이 있는 부서(예전 프로그램과 같은 규칙). 본부 자체 비용은 팀에 나누지 않고 본부 합계에서 뺀다.
 *  회사 전체 = 모든 부서 합(경영관리·플랜트8 등 매출 없는 부서 비용 포함). 회사 인원은 팀과 그 본부만 센다(예전, 사용자 2026-11-03).
 *  표 아래: + 영업외 수익(부서별) − 영업외 비용(부서별) = 세전 이익. 수익과 비용을 따로 적어 경영관리 수익이 비용과 섞여 작아 보이지 않게(사용자 2026-12-02).
 *  감가상각비·법인세 예상은 넣지 않는다(사용자 2026-12-02 결정: 세전 이익까지만, 장부 값). k: 그 달 또는 누계. */
function teamOpTable(m: ReportModel, k: "month" | "ytd"): string {
  const ds = m.deptPL ?? [];
  const teams = m.teams.flatMap((t) => { const d = t.id !== "unknown" ? ds.find((x) => x.id === t.id) : undefined; return d ? [{ name: t.name, id: t.id, d }] : []; });
  if (!teams.length) return "";
  type V = { rev: number; gp: number; salary: number; sga: number; op: number; heads: number | null };
  // 총이익·급여·그 밖 판관비는 calc/teamprofit teamSplit 한 규칙(팀이 아닌 부서의 프로젝트 코드 붙은 판관비는 급여·그 밖에 남음).
  const v = (x: DeptPLPeriod, team: boolean): V => { const s = teamSplit(x, team);
    return { rev: x.revenue, gp: s.gp, salary: s.salary, sga: s.other, op: opProfit(x), heads: x.heads === undefined ? null : x.heads }; };
  const add = (xs: V[]): V => ({ rev: xs.reduce((a, x) => a + x.rev, 0), gp: xs.reduce((a, x) => a + x.gp, 0), salary: xs.reduce((a, x) => a + x.salary, 0),
    sga: xs.reduce((a, x) => a + x.sga, 0), op: xs.reduce((a, x) => a + x.op, 0), heads: xs.some((x) => x.heads == null) ? null : xs.reduce((a, x) => a + x.heads!, 0) });
  const hd = (h: number | null) => (h == null ? "모름" : k === "month" && Number.isInteger(h) ? `${cnt(h)}명` : `${cnt(h, 1)}명`);
  const per = (x: V) => (x.heads ? eok(Math.round(x.op / x.heads)) : "—");
  const times = (x: V) => (x.salary ? `${cnt(x.op / x.salary, 1)}배` : "—");
  const row = (label: string, x: V, cls = "", full = true, heads = true) => `<tr${cls ? ` class="${cls}"` : ""}><td>${label}</td>` +
    (full ? n(eok(x.rev)) + n(eok(x.gp)) + n(pct(profitRatio(x.rev, x.gp))) : n("") + n("") + n("")) +
    n(eok(x.salary)) + n(eok(x.sga)) + n(`<b>${eok(x.op)}</b>`) + n(heads ? hd(x.heads) : "—") + (full && heads ? n(x.heads ? `<b>${per(x)}</b>` : per(x)) + n(times(x)) : n("") + n("")) + "</tr>";
  // 본부와 그 팀(이름 규칙, 장부에 부서의 윗부서 코드가 없음). 팀이 없는 본부는 본부로 보지 않는다.
  // 본부 이름이 겹치면(A본부·AB본부) 팀은 가장 길게 맞는 본부 하나에만 넣는다(인원·이익이 두 번 세지지 않게, 코덱스 검토 보고 M08).
  const hqCands = ds.filter((d) => !d.team && /본부$/.test(d.name)).map((h) => ({ h, pre: h.name.replace(/본부$/, "") })).filter((x) => x.pre);
  const hqOf = (t: { name: string }) => (/팀$/.test(t.name) ? hqCands.filter((x) => t.name.startsWith(x.pre)).sort((a, b) => b.pre.length - a.pre.length)[0]?.h ?? null : null);
  const hqs = hqCands.flatMap(({ h }) => {
    const kids = teams.filter((t) => hqOf(t) === h);
    return kids.length ? [{ h, kids }] : [];
  });
  const inHq = new Set(hqs.flatMap((x) => x.kids.map((t) => t.id)));
  const rows: string[] = teams.filter((t) => !inHq.has(t.id)).map((t) => row(ref(`team-${t.id}`, esc(t.name)), v(t.d[k], t.d.team)));
  const earners: V[] = teams.filter((t) => !inHq.has(t.id)).map((t) => v(t.d[k], t.d.team));
  for (const { h, kids } of hqs) {
    const kv = kids.map((t) => v(t.d[k], t.d.team)), own = v(h[k], h.team);
    rows.push(...kids.map((t, i) => row(ref(`team-${t.id}`, esc(t.name)), kv[i]!)), row(`${esc(h.name)} 자체 비용`, own, "mut", false), row(`${esc(h.name)} 합계`, add([...kv, own]), "sum"));
    earners.push(...kv, own);
  }
  // 팀·본부에 들지 않는 부서(경영관리 등): 위 줄들과 회사 전체의 차이를 한 줄로 보여 표가 더하면 맞게 한다.
  const shown = new Set([...teams.map((t) => t.id), ...hqs.map((x) => x.h.id)]), rest = add(ds.filter((d) => !shown.has(d.id)).map((d) => v(d[k], d.team)));
  if ([rest.rev, rest.gp, rest.salary, rest.sga, rest.op].some((x) => Math.abs(x) >= 0.5)) rows.push(row("공통 부서", rest, "", Math.abs(rest.rev) >= 0.5, false));
  const all = add(ds.map((d) => v(d[k], d.team)));
  const company: V = { ...all, heads: add(earners).heads };
  const who = hqs.length ? hqs.map((x) => esc(x.h.name)).join("·") : "팀";
  rows.push(row(`회사 전체<span class="sub">인원은 ${who} 합계</span>`, company, "sum"));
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
  rows.push(wide(`+ 영업외 수익${ni.text}`, eok(ni.total)), wide(`− 영업외 비용${no.text}`, eok(no.total)), wide("<b>세전이익</b>", `<b>${eok(company.op + ni.total - no.total)}</b>`, "sum"));
  // 숫자가 많아 굵게는 영업이익·1인당 영업이익·세전 이익만(사용자 2026-12-02). 합계 줄은 굵게 대신 위 선으로 나눈다.
  return grid(["구분", "매출|n", "팀 <br>총이익|n", "이익률|n", "급여|n", "판관비|n", "<b>영업이익</b>|n", k === "month" ? "인원|n" : "평균 <br>인원|n", "<b>1인당 <br>영업이익</b>|n", "급여 <br>대비|n"], rows).replace('<table class="grid', '<table class="grid teamop');
}
/** 팀 목표(연 매출 목표·목표 수익률)를 넣은 팀이 있을 때만: 누계와 견주는 작은 표. */
function teamGoalTable(m: ReportModel): string {
  const ts = m.teams.flatMap((t) => { const d = m.deptPL?.find((x) => x.id === t.id); return d && (t.targetYear || t.targetRate != null) ? [{ t, d }] : []; });
  if (!ts.length) return "";
  // 목표와 실제를 칸마다 하나씩(한 칸에 「실제 · 미달(차이)」를 섞으면 칸 제목과 어긋나 보임, 사용자 2026-12-02). 숫자는 모두 같은 꼴(소수 한 자리 %).
  // 연말 예상 수익률: 올해 전망이 있고 목표 수익률을 넣은 팀이 있을 때(사용자 2026-12-11 「수익률 달성 표시가 없어」).
  const ahead = !!m.outlook && ts.some(({ t }) => t.targetRate != null && teamOutlook(m, t));
  return grid(["팀", "매출 연 목표|n", "매출 누계|n", "달성률|n", "목표 수익률|n", "실제 수익률|n", "차이|n", ...(ahead ? ["연말 예상 <br>수익률|n", "연말 차이|n"] : [])], ts.map(({ t, d }) => {
    const r = teamGrossRate(d.ytd);
    const gap = r == null || t.targetRate == null ? "—" : rateGap(r - t.targetRate);
    const yo = ahead ? teamOutlook(m, t) : null;
    return `<tr><td>${ref(`team-${t.id}`, esc(t.name))}</td>${n(t.targetYear ? eok(t.targetYear) : "—")}${n(eok(t.actualYtd))}${n(pct(t.targetYear ? t.actualYtd / t.targetYear : null, 0))}` +
      `${n(t.targetRate == null ? "—" : pctPt(t.targetRate))}${n(pctPt(r))}${n(gap)}${ahead ? `${n(pctPt(yo?.rate ?? null))}${n(rateGap(yo?.gap ?? null))}` : ""}</tr>`;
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
    ...(small.length ? [row(`그 밖 ${cnt(small.length)}곳`, tot(small, "month"), tot(small, "ytd"))] : [])],
    row("합계", tot(all, "month"), tot(all, "ytd"), "th"));
}
/** 지난주 보고보다 바뀐 4주 일정(큰 것 5건). 기록이 없으면 빈 글자. */
function changesTable(m: ReportModel) {
  const xs = m.planChanges;
  if (!xs?.length) return "";
  const top = inThenOut(xs.slice(0, 5));   // 증감이 큰 5건을 고른 뒤 입금·출금으로 묶는다(큰 출금이 입금에 밀려 빠지지 않게)
  const what = (x: (typeof xs)[number]) => (earlyWord(x) || (x.before === 0 ? "신규" : x.after === 0 ? "제외" : x.after > x.before ? "증액" : "감액"));
  return grid(["구분", "내용", "전주|n", "금주|n", "잔액 증감|n"], top.map((x) =>
    `<tr><td>${x.kind === "들어옴" ? "입금 예정" : "출금 예정"}</td><td>${esc(x.label)} ${what(x)}</td>${n(eok(x.before))}${n(eok(x.after))}${n(signedEok(x.diff))}</tr>`),
    `<tr><th colspan="4">변동 ${cnt(xs.length)}건 계</th>${n(signedEok(sum2(xs)))}</tr>`);
}
const sum2 = (xs: { diff: number }[]) => xs.reduce((a, x) => a + x.diff, 0);
/** 회사 손익 표 아래 설명(월간·연간 공통): 장부 값 그대로·시산표 대조·잠정·장부에 없는 요청·감가상각. */
function profitRemark(m: ReportModel) {
  // 상세 설명(장부 값 그대로·장부에 없는 지급 요청·감가상각·지난달 이익 등)은 지움(사용자 2026-12-02). 시산표와 다를 때 경고 한 줄만.
  const r = m.profit.recon;
  return r && !r.rows.every((x) => Math.abs(x.trial - x.report) < 1) ? remark("<b>위하고 시산표와 다름, 자료 › 점검 참조.</b>") : "";
}
// ───────── 결산 요약·결산표(연간) ─────────

export const secSum = (st: Statement, ss: StatementSection[]) => st.rows.filter((r) => ss.includes(r.section)).reduce((a, r) => a + r.amount, 0);
// 본문과 붙임의 자산·부채는 같은 합계를 쓴다. 손익 대조는 별도로 계산한다.
function statementSheet(st: Statement) {
  const acc = (sec: StatementSection) => {
    const rs = st.rows.filter((r) => r.section === sec), names = rowNames(rs);
    return rs.map((r, i) => `<tr><td>${esc(names[i]!)}</td>${n(amt(r.amount))}</tr>`);
  };
  const subt = (label: string, v: number, strong = false) => `<tr class="${strong ? "strong" : "subtotal"}"><th>${label}</th>${n(amt(v))}</tr>`;
  return { st, acc, subt, assets: secSum(st, ["유동자산", "비유동자산"]), liabilities: secSum(st, ["유동부채", "비유동부채"]) };
}
type Sheet = ReturnType<typeof statementSheet>;
/** 연간 손익 실적(결산 전 장부). 작년·재작년 칸은 그해 같은 날까지, 증감은 작년과만(재작년 칸은 그 장부가 있을 때만, 사용자 카드 2026-12-27). 계정별 금액은 붙임 손익계산서(사용자 2026-12-01). */
function yearPL(m: ReportModel): string {
  const p = m.profit.ytd, py = m.prevYear ?? null, py2 = m.prevYear2 ?? null, y = m.asOf.slice(0, 4), s = py?.same, t = py?.now, s2 = py2?.same;
  // now = 올해 칸, same = 작년과 견줄 올해 값(작년과 같은 날까지)
  const line = (name: string, now: number, was2: number | undefined, was: number | undefined, same: number | undefined, kind?: "tot", cell = eok(now)): FlowRow =>
    ({ name, kind, cells: py ? [...(py2 ? [was2 == null ? "—" : eok(was2)] : []), was == null ? "—" : eok(was), cell, dif(same ?? now, was)] : [cell] });
  const op = profitOf(p), opWas2 = s2 && s2.revenue - s2.cost, opWas = s && s.revenue - s.cost, opSame = t && t.revenue - t.cost;
  const rWas = s ? profitPct(s.revenue, opWas!) : null, rSame = t ? profitPct(t.revenue, opSame!) : null;
  // 올해 칸은 뒤 날짜로 미리 넣은 전표도 세어 증감이 두 칸의 차이와 다를 때만 한 줄.
  const cutDay = s && t && (t.revenue !== p.revenue || t.cost !== p.cost || t.nonOpIncome !== (p.nonOpIncome ?? 0) || t.nonOpExpense !== (p.nonOpExpense ?? 0));
  return flowTable(["구분", ...[py2, py].flatMap((x) => (x ? [`${x.year}년 동기|n`] : [])), `${y}년${provMark(p)}|n`, ...(py ? [py2 ? "전년 대비|n" : "증감|n"] : [])], [
    line("매출", p.revenue, s2?.revenue, s?.revenue, t?.revenue),
    line("비용(원가 + 판관비)", p.cost, s2?.cost, s?.cost, t?.cost),
    line("영업이익", op, opWas2, opWas, opSame, "tot", figE("profit-ytd", op)),
    { name: "영업이익률", cells: py ? [...(s2 ? [pctPt(profitPct(s2.revenue, opWas2!))] : []), pctPt(rWas), pctPt(profitPct(p.revenue, op)), rWas == null || rSame == null ? "—" : signedPctPt(rSame - rWas)] : [pctPt(profitPct(p.revenue, op))] },
    ...(p.nonOpIncome == null ? [] : [line("영업외수익", p.nonOpIncome, s2?.nonOpIncome, s?.nonOpIncome, t?.nonOpIncome), line("영업외비용", p.nonOpExpense ?? 0, s2?.nonOpExpense, s?.nonOpExpense, t?.nonOpExpense),
      line("세전이익", preTaxOf(p), s2 && opWas2! + s2.nonOpIncome - s2.nonOpExpense, s && opWas! + s.nonOpIncome - s.nonOpExpense, t && opSame! + t.nonOpIncome - t.nonOpExpense, "tot")]),
  ], "s3", "", py2 ? 2 : py ? 1 : 0) + (cutDay ? remark(`손익 증감은 올해도 ${mdKo(s.until)}까지로 비교.`) : "") + profitRemark(m);
}
/** 연간 재무 상태(결산 전 장부): 작년 말과 견줌(재작년 말은 자료가 있으면 숫자만). 결산표가 없으면 빈 글자. 계정별은 붙임 재무상태표. */
function yearBS(m: ReportModel, sheet: Sheet | null): string {
  if (!sheet) return "";
  const { assets: a, liabilities: l } = sheet, pe = sheet.st.prevEnd ?? null, pe2 = (pe && sheet.st.prevEnd2) || null, y = +m.asOf.slice(0, 4);
  const line = (name: string, id: string, now: number, of: (e: { assets: number; liabilities: number }) => number, kind?: "tot"): FlowRow => { const c = (k: string, v: number, t?: string) => figB(`x-bs.${id}.${k}`, v, t); return { name, kind, cells: [...(pe2 ? [c("prev2", of(pe2))] : []), ...(pe ? [c("prev", of(pe)), c("now", now), c("diff", now - of(pe), dif(now, of(pe)))] : [c("now", now)])] }; };
  return flowTable(["구분", ...(pe2 ? [`${y - 2}년 말|n`] : []), ...(pe ? [`${y - 1}년 말|n`] : []), `${y}년|n`, ...(pe ? [pe2 ? "전년 대비|n" : "증감|n"] : [])],
    [line("자산 총계", "assets", a, (e) => e.assets), line("부채 총계", "liabilities", l, (e) => e.liabilities), line("자본 총계(자산 − 부채)", "equity", a - l, (e) => e.assets - e.liabilities, "tot")], "s3", "", pe2 ? 2 : pe ? 1 : 0);
}
/** 붙임: 재무상태표(계정별, 원 단위). 올해 이익(결산 전) = 자산 − 부채 − 자본 계정. */
function balanceSheetAnnex(sheet: Sheet): { title: string; body: string } {
  const { acc, subt, st } = sheet;
  const { assets: a, liabilities: l } = sheet, cap = secSum(st, ["자본"]), earn = a - l - cap;
  const plNet = secSum(st, ["매출", "영업외수익"]) - secSum(st, ["원가", "판관비", "영업외비용", "법인세"]);
  return { title: "재무상태표(결산 전)", body: grid(["계정과목", "금액(원)|n"], [
    ...acc("유동자산"), subt("유동자산 계", secSum(st, ["유동자산"])), ...acc("비유동자산"), subt("비유동자산 계", secSum(st, ["비유동자산"])), subt("자산 총계", a, true),
    ...acc("유동부채"), subt("유동부채 계", secSum(st, ["유동부채"])), ...acc("비유동부채"), subt("비유동부채 계", secSum(st, ["비유동부채"])), subt("부채 총계", l, true),
    ...acc("자본"), `<tr><td>올해 이익(결산 전)</td>${n(amt(earn))}</tr>`, subt("자본 총계", a - l, true), subt("부채와 자본 총계", a, true),
  ]) + (Math.abs(earn - plNet) < 1 ? "" : remark(`<b>올해 이익이 붙임 손익계산서와 ${wonT(earn - plNet)} 다름(자료 › 점검 참조)</b>`)) };
}
/** 붙임: 손익계산서(계정별, 원 단위). 위하고 손익계산서 순서. */
function incomeAnnex(sheet: Sheet): { title: string; body: string } {
  const { acc, subt, st } = sheet;
  const rev = secSum(st, ["매출"]), cogs = secSum(st, ["원가"]), sga = secSum(st, ["판관비"]), ni = secSum(st, ["영업외수익"]), ne = secSum(st, ["영업외비용"]), tax = secSum(st, ["법인세"]);
  const op = opProfit({ revenue: rev, cost: cogs, sga });
  return { title: "손익계산서(결산 전)", body: grid(["계정과목", "금액(원)|n"], [
    ...acc("매출"), subt("매출 계", rev), ...acc("원가"), subt("원가 계", cogs), subt("매출총이익(매출 − 원가)", rev - cogs),
    ...acc("판관비"), subt("판관비 계", sga), subt("영업이익", op, true),
    ...acc("영업외수익"), subt("영업외수익 계", ni), ...acc("영업외비용"), subt("영업외비용 계", ne), subt("세전이익", op + ni - ne, true),
    ...(tax ? [...acc("법인세"), subt("법인세를 뺀 이익", op + ni - ne - tax, true)] : []),
  ]) };
}
/** 외상매출금 현황(월간·연간): 장부 잔액과 연체. 건별은 주간 보고·본인 확인표. */
function arTable(m: ReportModel) {
  const od = m.overdue, late = od.filter(isLongLate);
  return groupTable(["구분", "내용", "건수|n", "금액|n"], [
    { g: "외상매출금 잔액", cells: [`${md(m.asOf)} 장부 기준`, "—", m.arTotal == null ? "—" : eok(m.arTotal)] },
    { g: "연체", cells: ["입금 예정일 경과", `${cnt(od.length)}건`, figE("ar", sum(od))] },
    late.length && { g: "30일 초과 연체", cells: ["연체 중 30일 초과", `${cnt(late.length)}건`, eok(sum(late))] },
  ], "ft wa");
}
/** 차입금 표(위하고 차입금현황). 만기가 지났는데 잔액이 남은 것은 눈에 띄게. */
/** 장부(시산표)의 차입금 잔액: 단기차입금 260·유동성장기부채 264·사채 291·장기차입금 293. 결산표가 없으면 null. */
export function ledgerLoans(m: ReportModel): number | null {
  return m.statement ? m.statement.rows.filter((r) => inAny(r.code.slice(0, 3), LOANS)).reduce((a, r) => a + r.amount, 0) : null;
}
/** 지난 보고는 차입처별 목록을 비우므로, 결산표까지 없으면 차입금이 있는지 알 수 없다. */
const loansUnknown = (m: ReportModel) => !!m.past && ledgerLoans(m) === null;
/** 차입금 한 건의 잔액: 장부(그 거래처코드의 차입금 계정) 잔액. */
export const loanBal = (x: Loan) => x.ledger ?? x.balance;
/** 차입금 한 건의 근거 항목 코드. */
export const loanRef = (x: Loan, i: number) => `x-loans.${x.key || i}`;
/** 만기가 지났는데 잔액이 남은 차입금: 새 만기일을 넣기 전에는 이자 전표(장부 근거)가 이어지는지와 「만기 확인 필요」. */
const loanExpNote = (x: Loan) => (x.interestAfterDue ? `${dot(x.interestAfterDue)}까지 이자 납부, 만기 확인 필요` : "만기 후 이자 전표 없음, 만기 확인 필요");
function loanTable(m: ReportModel) {
  const ls = m.loans ?? [];
  const sum = ls.reduce((a, x) => a + loanBal(x), 0), led = ledgerLoans(m);
  // 지난 보고는 차입처별 목록이 없다: 「없음」은 장부 잔액도 0일 때만.
  if (!ls.length) return `<p class="plain">${led ? `장부 잔액 ${figB("x-loans.ledger", led)}(차입처별 내역 없음)` : loansUnknown(m) ? "미확인" : "없음"}</p>`;
  const rest = led === null ? 0 : led - sum;
  return grid(["차입처", "만기", "잔액(장부)|n"], ls.map((x, i) =>
    `<tr><td>${esc(x.name)}<span class="sub">${x.kind ? `${esc(x.kind)} 상환` : x.pay ? "분할 상환(장부 상환 기록)" : "상환 방식 모름"}</span></td><td>${x.due ? dot(x.due) : "모름"}${x.expired ? ` <b>지남</b><span class="sub">${loanExpNote(x)}</span>` : x.dueFrom === "입력" ? `<span class="sub">${x.dueState === "예정" ? "연장 예정(미확정)" : x.dueState === "상환" ? "상환 예정" : "연장 만기(직접 입력)"}</span>` : ""}</td>${n(figB(loanRef(x, i), loanBal(x)))}</tr>`),
    `<tr><th colspan="2">계 (${cnt(ls.length)}건)</th>${n(figB("x-loans.sum", sum))}</tr>` +
    (led !== null && Math.abs(rest) >= 0.5 ? `<tr><th colspan="2">장부(시산표) 차입금 계정 잔액</th>${n(figB("x-loans.ledger", led))}</tr>` : "")) +
    // 상세 안내는 지우고(사용자 2026-12-02) 장부끼리 안 맞을 때 경고 한 줄만
    (led !== null && Math.abs(rest) >= 0.5 ? remark(`<b>시산표 차입금 잔액이 차입처별 합계와 ${wonT(Math.abs(rest))} 다름</b>`) : "");
}
/** 카드사 거래처 이름(「카드사_끝번호」, calc/keys cardTradeOf 한 규칙)을 대표가 읽는 말로: 「카드 대금(카드사 끝번호)」(사용자 2026-12-04). */
const cardLabel = (s: string) => { const c = cardTradeOf(s); return c ? `카드 대금(${c.company} ${c.tail})` : s; };
function inOutAnnex(m: ReportModel) {
  const lm = m.lastMonth;
  const rows = (xs: { id: string; label: string; amount: number }[], pre: string, kind: string) =>
    xs.map((x, i) => `<tr>${i === 0 ? `<td rowspan="${xs.length}">${kind}</td>` : ""}<td>${ref(`${pre}-${x.id}`, esc(cardLabel(x.label)))}</td>${n(figE(`${pre}-${x.id}`, x.amount))}</tr>`);
  return grid(["구분", "적요", "금액|n"], [...rows(lm.inItems, "in", "입금"), `<tr class="subtotal"><th colspan="2">입금 합계</th>${n(eok(lm.inTotal))}</tr>`,
    ...rows(lm.outItems, "out", "출금"), `<tr class="subtotal"><th colspan="2">출금 합계</th>${n(eok(lm.outTotal))}</tr>`,
    ...(lm.deposit ? [`<tr><th colspan="2">정기예금 ${lm.deposit > 0 ? "예치" : "해지"}(위 합계에 없음)</th>${n(eok(Math.abs(lm.deposit)))}</tr>`] : [])]);
}

/** 보고서(그 보고의 모델 mm)의 숫자 링크를 근거 화면(본인 확인표, 모델 own)에 맞춘다. 모든 보고서가 이 한 규칙을 거친다.
 *  ① 달이 달라 다른 숫자로 가는 것은 뗀다. 예: 11/30 기준 월간은 11월 입출금, 본인 확인표는 10월 입출금 → in0 이 다른 거래처를 가리킴.
 *     지급 주가 다르면(지난 지급 주·다음 지급 주) 금요일 출금·4주 자금 숫자도 이번 주 것과 달라 뗀다.
 *  ② 올해 표에 없는 프로젝트는 작년·재작년 표의 줄로 잇는다(1월에 보는 12월 보고).
 *  ③ 근거 화면에 그 줄이 없으면 뗀다(누르면 까닭 없이 할 일 화면이 열리던 것). has: 근거 화면에 그 항목이 있는지. lost: ③으로 뗀 항목을 알린다(점검용). */
export function linkToOwn(html: string, mm: ReportModel, own: ReportModel, has: (ref: string) => boolean, lost?: (ref: string) => void): string {
  const salesOff = mm.monthSales.month !== own.monthSales.month || mm.profit.month.label !== own.profit.month.label;
  const flowOff = mm.lastMonth.month !== own.lastMonth.month;
  const weekOff = mm.fourWeeks.payDate !== own.fourWeeks.payDate;
  const first = own.yearMonths[0]?.month;
  const off = (r: string) => (salesOff && /^(sales|profit-|o-dept|team-)/.test(r)) || (flowOff && /^(inout$|in-|out-)/.test(r)) || (weekOff && /^(pay$|pay-|payg-|req-|fw-)/.test(r)) || (first !== undefined && /^flow-/.test(r) && r < `flow-${first}`);   // 1월에 보는 12월 말 잔액: 근거 화면은 올해 1월부터
  const seen = new Map<string, string | null>();
  const find = (r: string) => {
    if (off(r)) return null;
    const t = [r, ...(r.startsWith("proj-") ? [r.replace("proj-", "projp-"), r.replace("proj-", "projp2-")] : [])].find(has) ?? null;
    if (t === null) lost?.(r);
    return t;
  };
  const to = (r: string) => { if (!seen.has(r)) seen.set(r, find(r)); return seen.get(r)!; };
  return html.replace(/<a class="ref" href="#own\/([^"]*)">([\s\S]*?)<\/a>/g, (a, x: string, inner: string) => { const r = unescapeHtml(x), t = to(r); return t === null ? inner : t === r ? a : `<a class="ref" href="#own/${esc(t)}">${inner}</a>`; });
}

// ───────── 올해 전망(제안서 2차 3장, 사용자 카드 2026-12-11 「B 맨 앞 그림」): 월간·연간 「연말 전망」 항목 ─────────
type Outlook = NonNullable<ReportModel["outlook"]>;
/** 연말 전망 본문: 확정 + 확보 = 연말 전망(인트라넷에 등록된 프로젝트만, 새 일감은 넣지 않음, 사용자 2026-12-17). 끝 줄은 연간 목표 대비 막대. */
function outlookTable(m: ReportModel, o: Outlook): string {
  const rest = (id: string, f: (c: Outlook["end"]) => number) => [figB(`x-outlook.${id}.ytd`, f(o.ytd)), figB(`x-outlook.${id}.rest`, f(o.end) - f(o.ytd)), figB(`x-outlook.${id}.end`, f(o.end))], rate = (c: Outlook["end"]) => pct(profitRatio(c.revenue, c.operating));
  const goal = [o.target && `목표 대비 ${signedEok(o.end.revenue - o.target)}`, o.prev && `전월 전망 ${eok(o.prev.revenue)}`].filter(Boolean).join(", ");
  return groupTable(["구분", "내용", "확정|n", "잔여 확보|n", "연말 전망|n"], [
    { g: "매출", cells: [goal || "확정 및 확보 매출", ...rest("rev", (c) => c.revenue)] },
    { g: "영업이익", cells: [`이익률 ${rate(o.end)}(확정 ${rate(o.ytd)})`, ...rest("op", (c) => c.operating)] },
  ], "ft w5", goalBar({ sure: o.ytd.revenue, secured: Math.max(0, o.end.revenue - o.ytd.revenue), target: o.target }));
}
/** 총괄의 전망 줄. */
const outlookGist = (o: Outlook | null): Gist | null => o && { g: "전망", name: "연말 매출", amt: figB("x-outlook.rev.end", o.end.revenue), diff: o.prev ? figB("x-outlook.diff", o.end.revenue - o.prev.revenue, dif(o.end.revenue, o.prev.revenue)) : "—",
  note: o.target ? `연간 목표 ${eok(o.target)}, ${o.toTarget ? `${eok(o.toTarget)} 미달` : "달성"}` : "확정 및 확보 매출" };
/** 붙임: 팀별 달성률 그림과 연말 전망 산출 기준(사용자 카드 2026-12-11: 보고서 설명 금지의 예외로 붙임에만). 둘 다 없으면 붙임도 없음. */
function goalAnnex(m: ReportModel): { title: string; body: string }[] {
  const o = m.outlook ?? null, chart = teamChart(m);
  if (!o && !chart) return [];
  const p = (b: string, t: string) => `<p class="plain"><b>${b}</b>: ${t}</p>`;
  const basis = o && p("확정", `장부에 반영된 매출·영업이익(${dot(toIso(o.basis))} 전표 기준${toIso(o.basis) > toIso(m.asOf) ? ", 미리 넣은 전표 포함" : ""}).`) +
    p("확보", "인트라넷에 등록된 프로젝트의 잔여 매출(견적 − 장부 매출)과 잔여 원가, 잔여 판관비. 결산·세금 화면의 연말 예상과 같은 값. 미등록 수주는 제외. 매출이 끝난 프로젝트의 잔여 매출도 제외.") +
    p("연말 전망", "확정 + 확보.");
  if (!chart) return [{ title: "연말 전망 산출 기준", body: basis! }];
  return [basis ? { title: "팀별 달성률 및 연말 전망 산출 기준", body: subs([["팀별 매출 목표 달성률", chart], ["연말 전망 산출 기준", basis]]) } : { title: "팀별 달성률", body: chart }];
}
/** 부서별 실적(누계만, 사용자 2026-12-02). 팀 손익 자료에 따라 표가 다르다. withMonth: 월간. */
const deptBody = (m: ReportModel, withMonth: boolean) => subs(hasTeamOp(m) ? [["영업이익", teamOpTable(m, "ytd")], ["목표 대비 실적", teamGoalTable(m)]]
  : [hasTeamGp(m) ? ["팀 총이익", teamGpTable(m, withMonth)] : ["팀별 매출", teamTable(m, withMonth)], ["영업외 손익", deptNonOpTable(m, withMonth)]]);
/** 팀 연말 예상 수익률과 목표 대비. 없으면 null. */
function teamOutlook(m: ReportModel, t: ReportModel["teams"][number]) {
  const x = m.outlook?.teams.find((y) => y.id === t.id);
  if (!x || x.rate == null) return null;
  return { rate: x.rate, gap: t.targetRate == null ? null : x.rate - t.targetRate };
}

/** 지난 달 보고(그 달 말일까지 다시 센 것)에서 앞날 숫자 자리에 쓰는 말. */
export const PAST_NOTE = "지난 보고라 다시 낼 수 없음(그때 자금계획을 남겨 두지 않음). 그 뒤 실제 잔액은 이번 달 보고에.";
/** 월간 손익 실적: 그 달·전월·누계를 매출 − 원가 − 판관비 = 영업이익 차례로. */
function monthPL(m: ReportModel): string {
  type P = { revenue: number; cost: number; sga?: number; nonOpIncome?: number; nonOpExpense?: number };
  const { month: mo, ytd } = m.profit, pm = m.prevMonth, was: P | null = pm && { revenue: pm.sales, cost: pm.sales - pm.profit, sga: pm.sga, nonOpIncome: pm.nonOpIncome, nonOpExpense: pm.nonOpExpense };
  const sales = (x: P) => x.revenue;
  const line = (name: string, f: (x: P) => number | undefined, kind?: "tot" | "in", refs?: [string, string]): FlowRow => {
    const a = f(mo), b = was ? f(was) : undefined, c = f(ytd);
    const won = (v: number | undefined, r?: string) => (r && v != null ? figE(r, v) : eok(v)), share = (v: number | undefined, x: P) => (v == null ? null : f === sales ? x.revenue ? 1 : null : profitRatio(x.revenue, v));
    return { name, kind, cells: [won(a, refs?.[0]), pct(share(a, mo)), won(b), a == null ? "—" : dif(a, b), won(c, refs?.[1]), pct(share(c, ytd))] };
  };
  const less = (a: number | undefined, b: number | undefined) => (a == null || b == null ? undefined : a - b), op = (x: P) => x.revenue - x.cost;
  const be = m.breakeven;
  return flowTable(["구분", `${esc(mo.label)}${provMark(mo)}|n`, "매출 대비|n", `${pm ? month(pm.month) : "전월"}|n`, "증감|n", `${esc(ytd.label)}${provMark(ytd)}|n`, "매출 대비|n"], [
    line("매출", sales),
    ...(mo.sga != null && ytd.sga != null ? [line("매출원가", (x) => less(x.cost, x.sga), "in"), line("매출총이익", (x) => (x.sga == null ? undefined : op(x) + x.sga)), line("판매비와관리비", (x) => x.sga, "in")] : [line("비용(원가 + 판관비)", (x) => x.cost)]),
    line("영업이익", op, "tot", ["profit-month", "profit-ytd"]),
    ...([mo, ytd].some((x) => x.nonOpIncome != null) ? [line("영업외수익", (x) => x.nonOpIncome, "in"), line("영업외비용", (x) => x.nonOpExpense, "in"),
      line("세전이익", (x) => (x.nonOpIncome == null ? undefined : op(x) + x.nonOpIncome - (x.nonOpExpense ?? 0)), "tot")] : []),
  ], "s6", "", 0) +
    // 손익분기는 뜻과 계산을 한 줄로(사용자 2026-12-17 요청, 보고서 설명 금지의 예외). 계산 글은 calc/breakeven.ts brief 한 곳.
    (be?.amount != null && be.brief ? remark(`${month(m.monthSales.month)} 매출 손익분기 ${m.monthSales.sales >= be.amount ? "초과" : "<b>미달</b>"}. ${esc(be.brief)}`) : "") + profitRemark(m);
}
/** 월간 자금수지: 지난달 실적과 자금계획을 받는 3개월 뒤 달까지(사용자 2026-12-04) 계획을 한 표로. 끝 줄은 날짜별 잔액 막대(사용자 카드 2026-12-25). */
function monthFlow(m: ReportModel): string {
  const lm = m.lastMonth, y = m.asOf.slice(0, 4), fs = m.past ? [] : withExpected(planWindow(m), 0), none = m.fourWeeks.noBalance, bal = (v: string) => (none ? "—" : v);
  const dep = lm.deposit ?? 0;   // 정기예금에 넣은 금액(뺀 금액 −): 입금·출금에 없음
  // 장부일이 달 중간이면 첫 계획 달의 입금·출금은 장부일 뒤 것만이라, 월초부터 장부일까지 든 몫을 한 줄로 적어 이월 + 입금 − 출금 = 차월 이월이 맞게 한다.
  const f0 = fs[0], booked = f0 ? f0.end - f0.in + f0.out + (f0.deposit ?? 0) - lm.end : 0;
  const big = (f: MonthFlow) => f.events.filter((e) => e.amount >= BIG_EVENT).map((e) => `${md(e.date)} ${esc(e.label)}<br>${eok(e.amount)}`).join("<br>") || "—";
  const last = fs.at(-1), low = lowestDay(m);
  return flowTable(["구분", `${month(lm.month)}${mark(lm.complete)}<br>실적|n`, ...fs.map((f) => `${month(f.month, y)}${mark(f.complete)}<br>${f.noPlan ? "계획 없음" : "계획"}|n`)], [
    { name: "전월 이월", cells: [bal(eok(lm.start)), ...fs.map((_f, i) => bal(eok(i ? fs[i - 1]!.end : lm.end)))] },
    !none && Math.abs(booked) >= 0.5 && { name: `${md(m.asOf)}까지 장부 반영분`, cells: ["—", signedEok(booked), ...fs.slice(1).map(() => "—")] },
    { name: "입금", cells: [figE("inout", lm.inTotal), ...fs.map((f) => inCell(f, eok))] },
    { name: "출금", cells: [figE("inout", lm.outTotal), ...fs.map((f) => eok(f.out))] },
    fs.some((f) => big(f) !== "—") && { name: "주요 지출", kind: "in", cells: ["—", ...fs.map(big)] },
    { name: "입출금 차액", cells: [signedEok(lm.inTotal - lm.outTotal), ...fs.map((f) => signedEok(f.in - f.out))] },
    dep && { name: `예금 ${dep > 0 ? "예치" : "해지"}`, cells: [eok(Math.abs(dep)), ...fs.map(() => "—")] },
    { name: "차월 이월", kind: "tot", cells: [bal(figE(`flow-${lm.month}`, lm.end)), ...fs.map((f) => bal(figE(`flow-${f.month}`, f.end)))] },
  ], "s4", none ? "" : cashMonthBars({ days: m.cashDays, months: [lm.month, ...fs.map((f) => f.month)], low, minCash: m.minCash })) +
    (!none && last && last.endExp !== last.end ? remark(`추정 입출금 포함 시 ${month(last.month, y)} 말 잔액 ${eokT(last.endExp)}.`) : "") + (m.past ? remark(PAST_NOTE) : "");
}
export function renderCeoMonth(m: ReportModel, _st: ViewState, added: Added = []): string {
  const lm = m.lastMonth, p = m.profit, pm = m.prevMonth, od = m.overdue, ol = m.outlook ?? null;
  const ML = month(lm.month), CUM = esc(p.ytd.label), low = lowestDay(m), none = m.fourWeeks.noBalance;
  return paper({ m, kind: "월간", ceo: true, title: `${lm.month.slice(0, 4)}년 ${ML} 월간 보고`,
    period: `${dot(`${lm.month}-01`)} ~ ${dot(periodEnd(lm.month, m.asOf))}`,
    gist: gistTable("전월 대비", [
      { g: "손익", name: `매출${mark(m.monthSales.complete)}`, amt: figE("sales", m.monthSales.sales), diff: dif(m.monthSales.sales, pm?.sales), note: `${CUM} ${eok(p.ytd.revenue)}` },
      { g: "손익", name: `영업이익${provMark(p.month)}`, amt: figE("profit-month", profitOf(p.month)), diff: dif(profitOf(p.month), pm?.profit), note: `누계 ${eok(profitOf(p.ytd))}, 이익률 ${pctPt(profitPct(p.ytd.revenue, profitOf(p.ytd)))}` },
      { g: "자금", name: `${ML} 말 잔액${mark(lm.complete)}`, amt: none ? "—" : figE(`flow-${lm.month}`, lm.end), diff: none ? "—" : dif(lm.end, lm.start), note: none ? NO_BAL : "장부 기준" },
      !m.past && { g: "자금", name: "3개월 최저 잔액", amt: low ? eok(low.balance) : "—", diff: "—", note: low ? `${md(low.date)}, ${lowNote(m, low.balance)}` : none ? NO_BAL : "자금계획 없음" },
      { g: "채권", name: "연체 외상매출금", amt: figE("ar", sum(od)), diff: dif(sum(od), pm?.overdue), note: od.length ? `${cnt(od.length)}건` : "없음" },
      outlookGist(ol),
    ]),
    body: items([
      ["손익 실적", monthPL(m)],
      ol && ["연말 전망", outlookTable(m, ol)],
      ["외상매출금 현황", arTable(m)],
      [m.past ? "자금수지 실적" : "자금수지 실적 및 계획", monthFlow(m)],
      [`부서별 실적(${CUM}${provMark(p.ytd)})`, deptBody(m, true)],
      ...added,
    ]),
    // 붙임의 예상(추정) 금액은 지움(사용자 2026-12-02)
    attach: [...goalAnnex(m), { title: `${ML} 주요 입출금 내역`, body: inOutAnnex(m) }], pending: anyPending(m) });
}

// ───────── 대표 연간 ─────────
// 대표의 질문: ①올해 목표 이뤘나 ②얼마 남았나(이익) ③돈은 연초보다 늘었나, 내년 상반기는 괜찮나 ④어떤 프로젝트가 돈을 벌고 잃었나

/** 프로젝트 줄. lead: 줄 맨 앞에 붙일 구분 칸(상위·하위). */
function projRow(m: ReportModel, p: Project, lead = "") {
  const r = projectRates(p), b = projectBudget(p);
  return `<tr${lead ? ` class="g1"` : ""}${edRow("proj", p.id)}>${lead}${pnoCell(p.id)}<td class="pj">${pjT(ref(`proj-${p.id}`, esc(p.name)), p.name)}${edTag(m, "proj", p.id, "name")}</td><td>${esc(teamName(m, p.teamId))}${edTag(m, "proj", p.id, "teamId")}</td>${n(figE(`proj-${p.id}`, p.planRevenue) + edTag(m, "proj", p.id, "planRevenue"))}${n(eok(ledgerRevenue(p)))}${n(eok(b.spent))}${n(eok(ledgerProfit(p)))}${n(pctPt(r.ledger))}<td>${edTag(m, "proj", p.id, "done")}${p.done ? "완료" : "진행"}${edTag(m, "proj", p.id, "planCost")}</td></tr>`;
}
export function renderCeoYear(m: ReportModel, _st: ViewState, added: Added = []): string {
  const y = m.asOf.slice(0, 4), p = m.profit, py = m.prevYear ?? null;
  const dec = m.sixMonths.find((f) => f.month === `${y}-12`) ?? lastOf(m.yearMonths);
  const low = lowestMonth(m.nextYear, "end");
  // 내년 달의 예상은 올해 남은 달(12월)의 예상에 이어 쌓는다(월간 보고의 6개월 표와 같은 값이 되게).
  const carry = expectedCarry(m.sixMonths, m.nextYear[0]?.month);
  // 「내년 상반기」는 6월까지 다 있을 때만. 전망이 5월까지면 「내년 1~5월」(실제 2026-12-01: 6개월 전망이 5월에서 끝남).
  const nyLast = m.nextYear.length ? +lastOf(m.nextYear).month.slice(5) : 0;
  const nyLabel = nyLast === 6 || !nyLast ? "내년 상반기" : `내년 1~${nyLast}월`;
  // 올해 달마다: 지난 달은 장부, 이번 달부터는 계획(sixMonths). 같은 달이 둘 다 있으면 장부에 든 입출금과 앞으로의 계획을 더한다(앞 달 말 + 입금 − 출금 = 그 달 말, 표 제목 「12월은 계획」·요지 「올해 말(계획)」과 같은 값).
  const planned = new Set(m.sixMonths.map((f) => f.month)), booked = new Map(m.yearMonths.filter((f) => f.month <= m.asOf.slice(0, 7)).map((f) => [f.month, f]));
  const yearRows = [...m.yearMonths.filter((f) => !planned.has(f.month)), ...m.sixMonths.map((f) => { const b = booked.get(f.month); return b ? withBooked(f, b) : f; })].filter((f) => f.month.startsWith(y)).sort((a, b) => a.month.localeCompare(b.month));
  const tY = m.teams.reduce((a, t) => a + t.targetYear, 0);
  const { top, bottom } = topBottomProfit(shownProjects(m.projects));
  const first = m.yearMonths[0];
  const start = first ? first.end - first.in + first.out + (first.deposit ?? 0) : null;
  const rate = profitPct(p.ytd.revenue, profitOf(p.ytd));
  // 장부 원가가 장부 매출보다 많은 프로젝트: 끝난 것(손해 확정)과 진행 중(매출이 아직 덜 잡힌 것)을 가른다.
  const weak = shownProjects(m.projects).filter((x) => { const r = projectRates(x); return r.ledger != null && r.ledger < 0; });
  const lossDone = weak.filter((x) => x.done), lossOpen = weak.filter((x) => !x.done);
  const none = m.fourWeeks.noBalance;
  const loans = m.loans ?? [], loanExp = loans.filter((x) => x.expired);
  const opWas = py ? py.same.revenue - py.same.cost : null;
  const yr = monthsParts(m, yearRows, y, `${y}년 월말 잔액`, { mixed: true }), nx = monthsParts(m, m.nextYear, y, "월말 잔액", { carry });
  const stm = m.statement ? statementSheet(m.statement) : null;
  const ol = m.outlook ?? null, od = m.overdue, debt = ledgerLoans(m) ?? loans.reduce((a, x) => a + loanBal(x), 0);
  const growth = py && py.same.revenue > 0 ? `전년 동기 대비 ${signedPct(py.now.revenue / py.same.revenue - 1)}` : "";
  const group = (g: string, xs: Project[]) => xs.map((x, i) => projRow(m, x, i ? "" : `<th class="g"${xs.length > 1 ? ` rowspan="${xs.length}"` : ""}>${g}</th>`));
  return paper({ m, kind: "연간", ceo: true, title: `${y}년 연간 경영 보고`,
    period: `${dot(`${y}-01-01`)} ~ ${dot(m.asOf)}`,
    gist: gistTable("증감", [
      { g: "손익", name: `매출${provMark(p.ytd)}`, amt: eok(p.ytd.revenue), diff: py ? dif(py.now.revenue, py.same.revenue) : "—", note: [growth, tY && `목표의 ${pct(p.ytd.revenue / tY, 0)}`].filter(Boolean).join(", ") || "장부 기준" },
      { g: "손익", name: `영업이익${provMark(p.ytd)}`, amt: figE("profit-ytd", profitOf(p.ytd)), diff: py ? dif(py.now.revenue - py.now.cost, opWas) : "—", note: `이익률 ${pctPt(rate)}` },
      { g: "자금", name: "연말 잔액(계획)", amt: none ? "—" : figE(`flow-${dec.month}`, dec.end), diff: none ? "—" : dif(dec.end, start), note: none ? NO_BAL : start == null ? "자금계획 기준" : `연초 ${eok(start)} 대비` },
      { g: "자금", name: `${nyLabel} 월말 최저 잔액`, amt: low && !none ? figE(`flow-${low.month}`, low.end) : "—", diff: "—", note: none ? NO_BAL : low ? `${month(low.month, y)} 말, ${lowNote(m, low.end)}` : "자금계획 없음" },
      { g: "채권·채무", name: "연체 외상매출금", amt: figE("ar", sum(od)), diff: "—", note: od.length ? `${cnt(od.length)}건` : "없음" },
      { g: "채권·채무", name: "차입금", amt: debt ? figB("x-loans.debt", debt) : "—", diff: "—", note: loans.length ? `${cnt(loans.length)}건, ${loanExp.length ? `<b>만기 경과 ${cnt(loanExp.length)}건</b>` : "만기 경과 없음"}` : debt ? "장부 기준" : loansUnknown(m) ? "미확인" : "없음" },
      { g: "프로젝트", name: "완료 건 손실", amt: lossDone.length ? eok(lossDone.reduce((a, x) => a + ledgerProfit(x), 0)) : "—", diff: "—", note: [lossDone.length ? `${cnt(lossDone.length)}건` : "없음", lossOpen.length && `진행 중 원가 초과 ${cnt(lossOpen.length)}건`].filter(Boolean).join(", ") },
      outlookGist(ol),
    ]),
    body: items([
      ["손익 실적(결산 전)", yearPL(m)],
      ol && ["연말 전망", outlookTable(m, ol)],
      ["재무 상태(결산 전)", yearBS(m, stm)],
      [`부서별 실적(${esc(p.ytd.label)}${provMark(p.ytd)})`, deptBody(m, false)],
      ["자금수지 실적 및 계획", subs([[`${y}년(12월은 계획)`, yr.table], m.nextYear.length > 0 && [`${nyLabel} 계획`, nx.table]])],
      ["외상매출금 및 차입금 현황", subs([["외상매출금", arTable(m)], ["차입금", loanTable(m)]])],
      top.length + bottom.length > 0 && ["프로젝트 손익 현황", grid(["구분", "번호", "프로젝트", "팀", "계약 금액|n", "매출|n", "원가|n", "이익|n", "수익률|n", "상태"], [...group("상위", top), ...group("하위", bottom)], "", "wp")],
      ...added,
    ]),
    attach: [{ title: "매출·자금 추이", body: subs([
      ["월별 매출과 영업이익", columnsChart({ label: "월별 매출과 이익", x: m.plMonths.map((x) => `${+x.month.slice(5)}월`), pendingLast: !p.ytd.complete || !!p.month.provisional,
        a: { label: "매출", values: m.plMonths.map((x) => x.revenue) }, b: { label: "영업이익", values: m.plMonths.map((x) => x.revenue - x.cost) } })],
      !!yr.chart && [`${y}년 월말 잔액`, yr.chart], !!nx.chart && [`${nyLabel} 월말 잔액`, nx.chart]]) }, ...goalAnnex(m), ...(stm ? [balanceSheetAnnex(stm), incomeAnnex(stm)] : [])], pending: anyPending(m) });
}

/** 팀 손익: 이번 달·올해 누계 매출 − 비용(원가 + 판관비) = 이익. 같은 부서 손익(deptPL)에서. 없으면 "자료 없음". */
function teamPL(m: ReportModel, t: ReportModel["teams"][number], mo: string) {
  const d = m.deptPL?.find((x) => x.id === t.id);
  if (!d) return `<p class="plain">부서 손익 자료 없음</p>`;
  const cols = [d.month, d.ytd];
  const line = (label: string, v: (x: (typeof cols)[number]) => number, strong = false) => `<tr${strong ? ` class="strong"` : ""}><td>${label}</td>${cols.map((x) => n(strong ? figE("o-dept", v(x)) : eok(v(x)))).join("")}</tr>`;
  return grid(["구분", `${mo}|n`, `올해 누계${provMark(m.profit.ytd)}|n`], [
    line("매출", (x) => x.revenue), line("비용(원가 + 판관비)", (x) => x.cost + x.sga), line("이익", opProfit, true),
    // 비용이 아직 0원(전표가 안 들어온 달)이면 100%로 잘 된 것처럼 읽히므로 「—」(2026-12-04 제안서 16번)
    `<tr><td>영업이익률</td>${cols.map((x) => n(pct(marginRatio(x.revenue, x.cost + x.sga)))).join("")}</tr>`,
  ]);
}

/** 팀장 보고 수익률 달성(사용자 2026-12-11): 목표 수익률을 넣은 팀만. 지금 = 팀 누계(매출 − 원가 − 프로젝트 판관비) ÷ 매출, 연말 예상 = 올해 전망(확정 + 확보). */
function teamRateLine(m: ReportModel, t: ReportModel["teams"][number]) {
  const d = m.deptPL?.find((x) => x.id === t.id);
  if (t.targetRate == null || !d) return "";
  const r = teamGrossRate(d.ytd);
  const yo = teamOutlook(m, t);
  return grid(["수익률", "목표 수익률|n", "지금 수익률|n", "차이|n", ...(yo ? ["연말 예상 수익률|n", "연말 차이|n"] : [])],
    [`<tr><td>올해 누계</td>${n(pctPt(t.targetRate))}${n(pctPt(r))}${n(r == null ? "—" : rateGap(r - t.targetRate))}${yo ? `${n(pctPt(yo.rate))}${n(rateGap(yo.gap))}` : ""}</tr>`]);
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
    return `<tr${edRow("proj", p.id)}>${pnoCell(p.id)}<td class="pj">${pjT(ref(`proj-${p.id}`, esc(p.name)), p.name)}${edTag(m, "proj", p.id, "name", "teamId")}</td><td class="cl">${clT(esc(p.client), p.client)}</td>${n(figE(`proj-${p.id}`, p.planRevenue) + edTag(m, "proj", p.id, "planRevenue"))}${n(eok(ledgerRevenue(p)))}${n(eok(b.spent))}${n(pctPt(r.ledger))}<td>${edTag(m, "proj", p.id, "planCost")}${p.done ? "끝남" : hasBudget(p) ? `남은 예산 ${b.remain === null ? "모름" : eokAxis(b.remain)}` : "—"}</td></tr>`;
  });
  const items: Issue[] = [
    ...watch.map((p) => { const r = projectRates(p); return { kind: "수익률", target: ref(`proj-${p.id}`, projName(p.id, p.name)), what: `장부 원가가 장부 매출보다 많음(수익률 ${pctPt(r.ledger)})`, amount: null, todo: "남은 매출·비용 확인" }; }),
  ];
  return paper({ m, lead: picker, kind: `팀${m.teams.indexOf(t) + 1}`, title: `${t.name} ${month(m.monthSales.month)} 실적 보고`, to: `${t.name}장`, signTo: "팀장",
    period: `${dot(`${m.monthSales.month}-01`)} ~ ${dot(periodEnd(m.monthSales.month, m.asOf))}`,
    gist: `<p class="gist-line">${t.targetYear ? `올해 실적은 연 목표의 ${pct(t.actualYtd / t.targetYear, 0)}이고, ` : ""}살펴볼 프로젝트는 ${cnt(items.length)}건입니다.</p>` +
      grid(["확인할 것", "실적|n", ...(t.targetYear ? ["연 목표|n", "달성률|n"] : [])], [
        `<tr><td>${mo}</td>${n(figE(`team-${t.id}`, t.actualMonth))}${t.targetYear ? `${n("—")}${n("—")}` : ""}</tr>`,
        `<tr class="strong"><td>올해 누계</td>${n(figE(`team-${t.id}`, t.actualYtd))}${t.targetYear ? `${n(eok(t.targetYear))}${n(pct(t.targetYear ? t.actualYtd / t.targetYear : null, 0))}` : ""}</tr>`]) + teamRateLine(m, t),
    body:
      // 팀장이 할 일(확인 필요 사항)을 맨 앞에(2026-12-04 제안서 16번: 인쇄 3쪽 맨 뒤에 있었음)
      item(1, "확인 필요 사항", issueTable(items)) +
      item(2, "팀 손익", teamPL(m, t, `${month(m.monthSales.month)}${mark(m.monthSales.complete && !m.profit.month.provisional)}`)) +
      item(3, "프로젝트 수익률", grid(["번호", "프로젝트", "거래처", "계약 금액|n", "매출(장부)|n", "원가(장부)|n", "수익률|n", "예산"], rows)),
    attach: [], pending: !m.monthSales.complete || !!m.profit.month.provisional || !!provMark(m.profit.ytd) });
}
