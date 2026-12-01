// 거래처별 회수 성적표(제안 13): 거래처코드로 묶어 매출채권 회수 실적을 한 표로 보인다.
// 새 계산을 만들지 않고 이미 있는 것을 모은다.
//   - 다 받은 매출·남은 매출채권: receivables.ts TradeReceivable(settled·open, 먼저 난 매출부터 들어온 돈으로 지움)
//   - 올해 매출: sales.ts byTrade(매출 계정 대변−차변, 장부 값 그대로)
//   - 거래처는 거래처코드로만 묶는다(keys.ts tradeKey). 코드 없는 거래처는 표에서 빼고 수만 알린다(collection.ts 와 같은 기준).
// 점수·등급은 없다. 숫자를 그대로 보인다.
import type { JournalLine } from "./journal";
import type { TradeReceivable } from "./receivables";
import { byTrade } from "./sales";
import { tradeKey } from "./keys";
import { esc, won } from "../report/format";

/** 매출 입금 보통 기준(docs/RULES.md 3: 세금계산서 작성일 60일 뒤). */
export const NORMAL_DAYS = 60;
/** 「최근 느려짐」: 최근 다 받은 건수, 판단에 필요한 최소 전체 건수(최근 3 + 그 앞 2), 전체 평균보다 긴 배수·일수. */
export const RECENT_N = 3;
export const SLOW_MIN_COUNT = 5;
export const SLOW_RATIO = 1.3;
export const SLOW_MIN_GAP_DAYS = 14;
/** 거래처 자신의 평균을 믿는 최소 기록 수(inflow.ts MIN_HABIT 과 같음). */
export const MIN_RECORDS = 2;

export interface ScoreRow {
  tradeCode: string; tradeName: string;
  /** 올해(yearStart~asOf) 장부 매출 */
  sales: number;
  /** 올해 다 받은 건수·금액 */
  settledCount: number; settledAmount: number;
  /** 금액 가중 평균 회수일, 가장 오래 걸린 날. 다 받은 건이 없으면 null */
  avgDays: number | null; maxDays: number | null;
  /** 60일 넘겨 받은 금액 ÷ 다 받은 금액 (0~1). 다 받은 건이 없으면 null */
  overRatio: number | null;
  /** 지금 남은 매출채권 잔액, 그중 날짜 있는 가장 오래된 것의 경과일(없으면 null) */
  openBalance: number; oldestAge: number | null;
  /** 최근 3건 가중 평균(판단했을 때만) */
  recentAvg: number | null;
  slowing: boolean;
}
export interface Scorecard {
  rows: ScoreRow[];
  total: { sales: number; settledCount: number; settledAmount: number; avgDays: number | null; maxDays: number | null; overRatio: number | null; openBalance: number; oldestAge: number | null };
  /** 코드가 없어 표에서 뺀 거래처 수(올해 매출·회수·잔액 중 하나라도 있는 곳만 셈) */
  noCode: number;
  how: string;
}

const EPS = 1e-6;
const wavg = (xs: { days: number; amount: number }[]) => {
  const a = xs.reduce((s, x) => s + x.amount, 0);
  return a > EPS ? Math.round(xs.reduce((s, x) => s + x.days * x.amount, 0) / a) : null;
};
const hasCode = (code: string) => /^\d+$/.test(code.trim()) && !!tradeKey(code);

/**
 * 거래처별 성적표. trades: receivables(...).trades, lines: 분개장 줄, yearStart·asOf: YYYYMMDD.
 * sort: "oldest"(기본, 남은 채권 오래된 순) | "balance"(잔액 큰 순) | "avg"(평균 회수일 긴 순).
 */
export function scorecard(trades: TradeReceivable[], lines: JournalLine[], yearStart: string, asOf: string, sort: "oldest" | "balance" | "avg" = "oldest"): Scorecard {
  const sales = new Map<string, number>();
  for (const r of byTrade(lines, yearStart, asOf, "sales")) { const k = tradeKey(r.tradeCode); if (k && hasCode(r.tradeCode)) sales.set(k, (sales.get(k) ?? 0) + r.amount); }
  const rows: ScoreRow[] = [];
  const seen = new Set<string>();
  let noCode = 0;
  for (const t of trades) {
    const open = t.open.filter((o) => o.amount > EPS);
    const xs = t.settled.filter((s) => s.paidOn >= yearStart && s.paidOn <= asOf && s.amount > 0);
    const key = tradeKey(t.tradeCode);
    const sl = hasCode(t.tradeCode) ? sales.get(key) ?? 0 : 0;
    const bal = open.reduce((s, o) => s + o.amount, 0);
    if (!xs.length && !open.length && Math.abs(sl) < EPS) continue;
    if (!hasCode(t.tradeCode)) { noCode++; continue; }
    if (seen.has(key)) continue; // 같은 코드가 두 줄이면 첫 줄만(receivables 가 이미 묶음)
    seen.add(key);
    const settledAmount = xs.reduce((s, x) => s + x.amount, 0);
    const ages = open.map((o) => o.ageDays).filter((a): a is number => a !== null);
    // 최근 느려짐: 다 받은 날(paidOn) 가장 최근 3건 가중 평균이 전체 가중 평균의 1.3배 이상이고 14일 넘게 길 때. 5건 미만이면 판단하지 않음.
    const avg = wavg(xs);
    const recent = [...xs].sort((a, b) => (a.paidOn < b.paidOn ? 1 : a.paidOn > b.paidOn ? -1 : 0)).slice(0, RECENT_N);
    const recentAvg = xs.length >= SLOW_MIN_COUNT ? wavg(recent) : null;
    const slowing = recentAvg !== null && avg !== null && recentAvg >= avg * SLOW_RATIO && recentAvg - avg >= SLOW_MIN_GAP_DAYS;
    rows.push({
      tradeCode: t.tradeCode, tradeName: t.tradeName, sales: sl,
      settledCount: xs.length, settledAmount, avgDays: avg, maxDays: xs.length ? Math.max(...xs.map((x) => x.days)) : null,
      overRatio: settledAmount > EPS ? xs.filter((x) => x.days > NORMAL_DAYS).reduce((s, x) => s + x.amount, 0) / settledAmount : null,
      openBalance: bal, oldestAge: ages.length ? Math.max(...ages) : null, recentAvg, slowing,
    });
  }
  const age = (r: ScoreRow) => r.oldestAge ?? -1;
  rows.sort((a, b) => sort === "balance" ? b.openBalance - a.openBalance : sort === "avg" ? (b.avgDays ?? -1) - (a.avgDays ?? -1)
    : age(b) - age(a) || b.openBalance - a.openBalance);
  const all = rows.flatMap((r) => xs2(trades, r, yearStart, asOf));
  const allAmt = all.reduce((s, x) => s + x.amount, 0);
  const ages = rows.map((r) => r.oldestAge).filter((a): a is number => a !== null);
  const total = {
    sales: rows.reduce((s, r) => s + r.sales, 0),
    settledCount: all.length, settledAmount: allAmt, avgDays: wavg(all), maxDays: all.length ? Math.max(...all.map((x) => x.days)) : null,
    overRatio: allAmt > EPS ? all.filter((x) => x.days > NORMAL_DAYS).reduce((s, x) => s + x.amount, 0) / allAmt : null,
    openBalance: rows.reduce((s, r) => s + r.openBalance, 0), oldestAge: ages.length ? Math.max(...ages) : null,
  };
  const how = `기간 ${yearStart.slice(0, 4)}년 ${+yearStart.slice(4, 6)}월 ${+yearStart.slice(6, 8)}일 ~ ${+asOf.slice(4, 6)}월 ${+asOf.slice(6, 8)}일, 거래처코드(숫자)로 묶음. `
    + `올해 매출 = 매출 계정 대변 − 차변(장부 값). 다 받은 건 = 먼저 난 매출부터 들어온 돈으로 지웠을 때 올해 다 받은 매출(매출일부터 마지막 입금일까지 걸린 날). `
    + `평균 회수일 = Σ(걸린 날 × 금액) ÷ Σ금액(금액 가중). ${NORMAL_DAYS}일 넘김 비율 = 걸린 날이 ${NORMAL_DAYS}일을 넘긴 다 받은 금액 ÷ 다 받은 금액. `
    + `남은 잔액·가장 오래된 경과일 = 아직 안 지워진 매출(기준일까지, 날짜를 아는 것만 경과일). `
    + `「최근 느려짐」 = 다 받은 건이 ${SLOW_MIN_COUNT}건 이상인 거래처에서, 최근에 다 받은 ${RECENT_N}건의 가중 평균이 그 거래처 올해 전체 가중 평균의 ${SLOW_RATIO}배 이상이면서 ${SLOW_MIN_GAP_DAYS}일 넘게 길 때(건수가 적으면 판단하지 않음; 배수·일수는 정한 값이 아니라 어림 기준). `
    + `합계의 평균은 모든 다 받은 건을 한꺼번에 가중한 값. 코드 없는 거래처 ${noCode}곳은 표에서 뺐습니다. 점수·등급은 매기지 않습니다.`;
  return { rows, total, noCode, how };
}

/** 한 행의 다 받은 건(합계 계산용). */
function xs2(trades: TradeReceivable[], r: ScoreRow, from: string, to: string) {
  const t = trades.find((x) => x.tradeCode === r.tradeCode);
  return (t?.settled ?? []).filter((s) => s.paidOn >= from && s.paidOn <= to && s.amount > 0);
}

export interface LateTrade {
  tradeCode: string; tradeName: string;
  /** 기준 일수: 그 거래처 평균 회수일(기록 2건 이상) 아니면 60일. basis 에 근거 문장. */
  limit: number; basis: string;
  /** limit 을 넘긴 남은 매출 */
  items: { date: string; amount: number; ageDays: number }[];
  amount: number; oldestAge: number;
}

/**
 * 지금 남은 채권의 경과일이 그 거래처 자신의 평균 회수일(올해 다 받은 기록 2건 이상, 아니면 60일)을 넘긴 거래처.
 * 이미 있는 것: advice.ts 「aging」은 모든 거래처에 60일 고정, inflow.ts stale 은 자금계획에 없는 미수만 그 거래처 최대·평균 중 큰 날을 넘길 때(평균 자체는 아님).
 * 그래서 「자기 평균 초과」는 이 함수만 한다. 기록은 from(YYYYMMDD) 이후 다 받은 건.
 */
export function lateTrades(trades: TradeReceivable[], from: string): LateTrade[] {
  const out: LateTrade[] = [];
  for (const t of trades) {
    if (!hasCode(t.tradeCode)) continue;
    const xs = t.settled.filter((s) => s.paidOn >= from && s.amount > 0);
    const own = xs.length >= MIN_RECORDS ? wavg(xs) : null;
    const limit = own ?? NORMAL_DAYS;
    const items = t.open.filter((o) => o.date && o.ageDays !== null && o.ageDays > limit && o.amount > EPS).map((o) => ({ date: o.date!, amount: o.amount, ageDays: o.ageDays! }));
    if (!items.length) continue;
    out.push({
      tradeCode: t.tradeCode, tradeName: t.tradeName, limit,
      basis: own !== null ? `이 거래처 올해 평균 회수일 ${own}일(다 받은 ${xs.length}건)` : `다 받은 기록이 ${MIN_RECORDS}건 미만이라 ${NORMAL_DAYS}일 가정`,
      items, amount: items.reduce((s, x) => s + x.amount, 0), oldestAge: Math.max(...items.map((x) => x.ageDays)),
    });
  }
  return out.sort((a, b) => b.oldestAge - a.oldestAge || b.amount - a.amount);
}

const days = (n: number | null) => (n === null ? "–" : `${n}일`);
const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

/** 성적표를 표 HTML 로. */
export function scorecardHtml(c: Scorecard): string {
  const head = ["거래처", "올해 매출", "다 받은 건수", "다 받은 금액", "평균 회수일", "가장 오래 걸린 날", `${NORMAL_DAYS}일 넘겨 받은 비율`, "남은 매출채권", "가장 오래된 것"];
  const tr = c.rows.map((r) => `<tr><td>${esc(r.tradeName || r.tradeCode)}${r.tradeName ? ` <span class="meta">${esc(r.tradeCode)}</span>` : ""}${r.slowing ? ` <span class="pending" title="최근 3건 평균 ${r.recentAvg}일, 전체 평균 ${r.avgDays}일">최근 느려짐</span>` : ""}</td>`
    + `<td class="n">${won(r.sales)}</td><td class="n">${r.settledCount}</td><td class="n">${won(r.settledAmount)}</td><td class="n">${days(r.avgDays)}</td><td class="n">${days(r.maxDays)}</td><td class="n">${pct(r.overRatio)}</td><td class="n">${won(r.openBalance)}</td><td class="n">${days(r.oldestAge)}</td></tr>`).join("");
  const t = c.total;
  const foot = `<tr><th>합계·전체 가중 평균</th><td class="n">${won(t.sales)}</td><td class="n">${t.settledCount}</td><td class="n">${won(t.settledAmount)}</td><td class="n">${days(t.avgDays)}</td><td class="n">${days(t.maxDays)}</td><td class="n">${pct(t.overRatio)}</td><td class="n">${won(t.openBalance)}</td><td class="n">${days(t.oldestAge)}</td></tr>`;
  return `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${tr || `<tr><td colspan="${head.length}">올해 매출·회수·남은 매출채권이 있는 거래처가 없습니다.</td></tr>`}</tbody><tfoot>${foot}</tfoot></table>`
    + (c.noCode ? `<p class="meta">거래처코드가 없는 ${c.noCode}곳은 표에서 뺐습니다.</p>` : "")
    + `<details class="how"><summary>계산 방법</summary><p class="meta">${esc(c.how)}</p></details>`;
}

/** 자기 평균을 넘긴 거래처 목록 HTML. */
export function lateTradesHtml(xs: LateTrade[]): string {
  if (!xs.length) return `<p class="meta">남은 매출채권 중 그 거래처 평균 회수일을 넘긴 것이 없습니다.</p>`;
  return `<table><thead><tr><th>거래처</th><th>기준</th><th>넘긴 금액</th><th>가장 오래된 것</th></tr></thead><tbody>`
    + xs.map((x) => `<tr><td>${esc(x.tradeName || x.tradeCode)}</td><td>${esc(x.basis)}</td><td class="n">${won(x.amount)}</td><td class="n">${x.oldestAge}일</td></tr>`).join("")
    + `</tbody></table><details class="how"><summary>계산 방법</summary><p class="meta">남은 매출의 매출일부터 기준일까지 경과일이 기준 일수를 넘긴 것을 거래처별로 모음. 기준 일수 = 그 거래처 올해 다 받은 건의 금액 가중 평균 회수일(2건 이상), 없으면 ${NORMAL_DAYS}일.</p></details>`;
}
