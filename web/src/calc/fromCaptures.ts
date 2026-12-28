// 모은 자료(확장 getAll + 올린 자료) → 점검에 쓸 원문 줄. 계산은 하지 않고 고르기만 한다.
// 자료 이름·조각 열쇠·info 는 확장 0.4.0(extension/src/lib.js captureKey, auto-lib.js screenInfo)을 따른다.
import { addDays, seoulDayOf } from "./util";
import type { Captures } from "../localstore";
import { dataParts, receivedAt, type Part } from "../profile";
import type { RawRow } from "./journal";
import { normDate, receivedDay, yearEndMark } from "./journal";
import { dedupeAcrossParts, planRowKey, rowKey } from "./parts";
import { yearListRows } from "./yearLists";
import { withPlanDirection } from "./plandir";
import { paymentRow } from "./intranetRows";
import { sameQuoRows, type QuoConflict } from "./payreq";
import { listGaps } from "./listgaps";
import { fixPaymentDates, type PayDateFix } from "./paydate";
import { applyProjectLinks, type CheckFixes } from "./fixes";
import { oldProjectRows } from "./oldintranet";
import { journalWithExcel } from "./excelJournal";
import { CARD_EXCEL, CARD_TRADE } from "./recurring";
import { openingTradesOf, tradeChainOf, tradeStartOf, type TradeChain, type TradeStart } from "./openingtrade";
import { openingPartGisu } from "./yearview";

export interface CheckInputs {
  /** wehago_journal 의 모든 조각 줄(중복 제거 전). */
  journalRows: RawRow[];
  /** 장부(분개장)·자금계획을 받은 날(서울, YYYYMMDD). 기준일은 이날보다 뒤로 가지 않는다(journal.ts receivedLimit). 모르면 null. */
  bookDay: string | null;
  planDay: string | null;
  /** wehago_opening 의 bsflist_01 조각. 여럿이면 가장 늦게 받은 것. 없으면 null. */
  opening: { part: string; rows: RawRow[] } | null;
  /** wehago_trial_balance 에서 기준일이 가장 늦은 조각. asOf 는 YYYYMMDD, 모르면 null. day 는 받은 날. */
  trial: { part: string; rows: RawRow[]; asOf: string | null; asOfFrom: string; day: string | null } | null;
  /** 자료마다 받은 줄 수와 화면 전체 건수(모든 조각에 전체건수가 있을 때만 더함, 아니면 null). */
  counts: { source: string; label: string; received: number; reported: number | null }[];
  /** 잇는 키 점검용 원문 줄(없으면 빈 목록). 자금계획은 상세(거래처 줄), 초기이월은 모든 조각.
   *  조각끼리 겹친 같은 줄은 한 번만(parts.ts). 뺀 줄 수는 overlap. */
  /** wehago_journal_prev(작년 분개장) 줄. 자료가 없으면 null. 올해 journalRows 와 절대 합치지 않는다. */
  prevJournalRows?: RawRow[] | null;
  /** wehago_trial_balance_prev(작년 12/31 시산표). asOf 는 info.기준일(YYYYMMDD), 모르면 null. 자료가 없으면 null. */
  prevTrial?: { rows: RawRow[]; asOf: string | null } | null;
  /** 재작년 분개장·재작년 12/31 시산표(calc/yearview.ts 가 가름). 견주는 칸에만 쓴다. 자료가 없으면 없음. */
  prev2JournalRows?: RawRow[];
  prev2Trial?: { rows: RawRow[]; asOf: string | null };
  /** wehago_fixed_assets(위하고 고정자산관리대장, 확장 0.9.5). year 는 받은 해(화면 기본 = 그해). 자료가 없으면 null. */
  fixedAssets?: { rows: RawRow[]; year: number | null } | null;
  /** wehago_card(위하고 신용카드 카드사 매입, 전표상태 포함). 자료가 없으면 null. */
  cardRows?: RawRow[] | null;
  /** 받은 신용카드 목록에 카드사 목록(ty_trade 15)이 아닌 줄이 있어 쓰지 않았다(2026-12-08). 이때 cardRows 는 null. */
  cardNotCompany?: boolean;
  planRows?: RawRow[]; loanRows?: RawRow[]; openingAllRows?: RawRow[]; projectRows?: RawRow[]; paymentRows?: RawRow[];
  /** wehago_opening_trade(확장 0.9.7~0.11.44 가 받아 둔 것): 거래처별초기이월에서 계정마다 받은 거래처별 값. 없는 계정은 작년 장부로 나눈다(openingtrade.ts). 계정코드 → 줄. 자료가 없으면 null. */
  openingTrades?: Map<string, RawRow[]> | null;
  /** 작년 초기이월(wehago_opening_prev 의 bsflist_01 + 작년 계정별 거래처 값, calc/yearview.ts 가 가름). 없으면 null.
   *  rows: 작년 초 잔액(작년 말 장부 = 이것 + 작년 전표). byTrade: 거래처별 잔액(합이 작년 초기이월과 같은 계정만). */
  prevOpening?: { rows: RawRow[]; byTrade: TradeStart } | null;
  /** 올해 초기이월을 거래처별로 나눌 때 작년 순증감에 더하는 작년 초 거래처별 잔액(openingtrade.ts bookOpeningByTrade). */
  tradeChain?: TradeChain;
  /** 올린 예전 인트라넷 프로젝트 줄(지금 줄 모양으로 바꾼 것). 없으면 null. */
  oldProjectRows?: RawRow[] | null;
  /** 인트라넷 목록 번호(1..가장 큰 번호) 중 빠진 것. 자료가 없거나 번호 칸이 없으면 목록에 없음. */
  /** 지급 요청 날짜를 등록일 근거로 바로잡은 것과 정할 수 없는 것(paydate.ts). 계산은 고친 줄을 쓴다. */
  payDateFixes?: PayDateFix[];
  listGaps?: { source: string; label: string; max: number; have: number; missing: number[] }[];
  /** 내년 인트라넷 목록이라고 받은 것이 올해 목록과 같을 때 그 줄 수(내년 목록을 못 받은 것). 아니면 없음. */
  nextListSame?: number;
  /** 인트라넷 목록의 해 → 그 목록을 받은 때(yearLists.ts). */
  listAt?: Record<"project" | "payment", Record<string, string>>;
  /** 자료마다 다른 조각에 또 들어 있어 뺀 줄 수(0 인 자료는 없음). */
  overlap?: { source: string; label: string; dropped: number }[];
  /** 같은 견적 번호인데 금액·거래처·프로젝트·지급요청일 중 다른 것이 있어 두 건으로 센 지급요청(payreq.ts sameQuoRows). 「확인 필요」. */
  payQuoConflicts?: QuoConflict[];
}

/** 장부를 받은 날. 한 해를 다 받은 표시(journal.ts yearEndMark)가 있으면 그해가 끝난 뒤 받은 것으로 본다(다음 해 1월 1일). */
function bookDayOf(c: Captures, day: string | null): string | null {
  const full = dataParts(c.wehago_journal).map(([, p]) => yearEndMark(p.info)).filter((d): d is string => !!d).sort().at(-1);
  return day && full && day <= full ? addDays(full, 1) : day;
}
const COUNTED = ["wehago_journal", "wehago_trial_balance", "wehago_opening"];
const entries = (c: Captures, source: string): [string, Part][] => Object.entries(c[source]?.parts ?? {});
// 장부 줄 묶음은 받은 자료(그 출처 객체)가 같으면 같은 배열을 돌려준다 → normalizeJournal 결과를 화면끼리 함께 쓴다(journal.ts).
const rowsMemo = new WeakMap<object, RawRow[]>();
const allRows = (c: Captures, source: string): RawRow[] => {
  const src = c[source];
  if (!src) return [];
  let rows = rowsMemo.get(src);
  if (!rows) { rows = Object.freeze(entries(c, source).flatMap(([, p]) => p.rows)) as RawRow[]; rowsMemo.set(src, rows); }
  return rows;
};
const latest = <T extends [string, Part]>(xs: T[]) => xs.reduce<T | null>((m, x) => (!m || x[1].at > m[1].at ? x : m), null);

const openingKey = (r: RawRow, part: string) => `${part.split("&")[0]}|${rowKey(r)}`;   // 함수가 하나여야 담아 둔 것을 다시 씀
// 조각 사이 같은 줄 빼기도 받은 자료(그 출처 객체)와 열쇠 함수가 같으면 한 번만 한다(2026-12-04: 한 번 열 때 72번 돌던 것).
const dedupeMemo = new WeakMap<object, Map<unknown, { rows: RawRow[]; dropped: number }>>();
function dedupeOnce(c: Captures, s: string, keyOf: (r: RawRow, part: string) => string): { rows: RawRow[]; dropped: number } {
  const src = c[s];
  if (!src) return { rows: [], dropped: 0 };
  let m = dedupeMemo.get(src);
  if (!m) dedupeMemo.set(src, (m = new Map()));
  let r = m.get(keyOf);
  if (!r) {
    r = dedupeAcrossParts(entries(c, s).map(([key, p]) => ({ key, at: p.at, rows: p.rows as RawRow[] })), keyOf);
    Object.freeze(r.rows);
    m.set(keyOf, r);
  }
  return r;
}

// 신용카드 조각: 카드사 목록 + 엑셀로 올린 자료(확장 0.11.2, 조각 info.자료 = "엑셀", 사용자 2026-12-08 롯데카드).
// 카드사 목록에 이미 있는 사용(카드·사용일·가맹점·금액이 같음)은 엑셀 쪽을 뺀다(같은 사용을 두 번 세지 않게). 같은 것이 엑셀에 더 많으면 남는 만큼만 둔다.
// bad: 엑셀 표시가 없는 조각에 카드사 목록(ty_trade 15)이 아닌 줄이 있음, 또는 엑셀 조각에 카드사 값(15)·잘못 받았던 값(6, 국세청 자료로 보임)의 줄이 있음. 받은 자료가 같으면 한 번만 계산한다.
const cardMemo = new WeakMap<object, { rows: RawRow[]; dropped: number; bad: boolean }>();
const cardUseKey = (r: RawRow) => [r.cd_ctrade, r.da_sbook, r.nm_trade, r.mn_total].map((v) => String(v ?? "")).join("|");
// 「진단」 조각(확장 0.11.9, 못 받은 까닭)은 자료가 아니다. 그것뿐이면 카드 자료가 없는 것(null).
function cardRowsOf(src: NonNullable<Captures[string]>): { rows: RawRow[]; dropped: number; bad: boolean } | null {
  let r = cardMemo.get(src);
  if (r) return r;
  const real = dataParts(src);
  if (!real.length) return null;
  const ps = real.map(([key, p]) => ({ key, at: p.at, rows: p.rows as RawRow[], excel: p.info?.자료 === CARD_EXCEL }));
  const main = dedupeAcrossParts(ps.filter((p) => !p.excel), rowKey);
  const excel = dedupeAcrossParts(ps.filter((p) => p.excel), rowKey);
  const seen = new Map<string, number>();
  for (const x of main.rows) seen.set(cardUseKey(x), (seen.get(cardUseKey(x)) ?? 0) + 1);
  const extra = excel.rows.filter((x) => { const k = cardUseKey(x), n = seen.get(k) ?? 0; if (n > 0) seen.set(k, n - 1); return n === 0; });
  r = { rows: Object.freeze([...main.rows, ...extra]) as RawRow[], dropped: main.dropped + excel.dropped, bad: main.rows.some((x) => x.ty_trade !== undefined && String(x.ty_trade) !== CARD_TRADE) || excel.rows.some((x) => [CARD_TRADE, "6"].includes(String(x.ty_trade))) };
  cardMemo.set(src, r);
  return r;
}

/** fixes = 본인이 점검에서 직접 정한 것(calc/fixes.ts). 프로젝트 잇기와 지급요청일은 여기서 줄에 반영한다. */
// 같은 자료·같은 내용의 직접 정한 값이면 한 번만 읽고 함께 쓴다(2026-12-04 되풀이 계산 고침: 한 화면에 8번 읽던 것).
// 직접 정한 값은 다시 읽으면 내용이 같아도 새 객체라 내용(글)으로 견준다. 줄에 반영하는 두 가지(프로젝트 잇기·지급요청일)만 보므로 확인함 등을 저장해도 다시 읽지 않는다.
// 고칠 때마다 쌓이지 않게 자료마다 4개까지만 둔다.
const inputsMemo = new WeakMap<object, Map<string, CheckInputs>>();
export function inputsFromCaptures(raw: Captures, fixes?: CheckFixes | null): CheckInputs {
  const c = withPlanDirection(raw);   // 자금계획 상세에 입금·지급(자금항목 코드로)
  const read = { projects: fixes?.projects ?? {}, payDates: fixes?.payDates ?? {} }, t = JSON.stringify(read);
  let byFix = inputsMemo.get(c);
  if (!byFix) inputsMemo.set(c, (byFix = new Map()));
  let r = byFix.get(t);
  if (!r) {
    if (byFix.size >= 4) byFix.delete(byFix.keys().next().value!);
    byFix.set(t, (r = inputsOnce(c, read)));
  }
  return r;
}
function inputsOnce(c: Captures, fixes: Pick<CheckFixes, "projects" | "payDates">): CheckInputs {
  // 엑셀로 올린 분개장이 확장 것보다 늦게 받은 것이면 그 달만 엑셀 줄로(사용자 카드 2026-12-11, excelJournal.ts).
  const xj = journalWithExcel(c.wehago_journal, c.upload_journal);
  const journalRows = xj.months.length ? xj.rows : allRows(c, "wehago_journal");

  const op = latest(entries(c, "wehago_opening").filter(([k]) => k.split("&")[0] === "bsflist_01"));
  const opening = op ? { part: op[0], rows: op[1].rows } : null;

  let trial: CheckInputs["trial"] = null;
  const tps = entries(c, "wehago_trial_balance").map(([k, p]) => ({ k, p, asOf: normDate(p.info?.기준일) }));
  if (tps.length) {
    // 기준일이 가장 늦은 조각, 같으면 늦게 받은 것. 기준일 없는 조각은 다른 게 없을 때만.
    const best = tps.reduce((m, x) => {
      const a = x.asOf ?? "", b = m.asOf ?? "";
      return a > b || (a === b && x.p.at > m.p.at) ? x : m;
    });
    trial = { part: best.k, rows: best.p.rows, asOf: best.asOf, asOfFrom: best.asOf ? String(best.p.info?.기준일근거 ?? "") : "", day: receivedDay(best.p.at) };
  }

  const counts = COUNTED.filter((s) => c[s]).map((source) => {
    const ps = entries(c, source).map(([, p]) => p);
    const received = ps.reduce((n, p) => n + p.rows.length, 0);
    const all = ps.length > 0 && ps.every((p) => typeof p.info?.전체건수 === "number");
    const reported = all ? ps.reduce((n, p) => n + (p.info!.전체건수 as number), 0) : null;
    return { source, label: c[source]!.label, received, reported };
  });

  const yearEndTrial = (s: string) => { const e = latest(entries(c, s)); return e ? { rows: e[1].rows as RawRow[], asOf: normDate(e[1].info?.기준일) } : null; };
  const trial2 = yearEndTrial("wehago_trial_balance_prev2");
  // 같은 줄이 다른 조각에 또 있으면 한 번만(같은 건을 두 번 세지 않게).
  const overlap: NonNullable<CheckInputs["overlap"]> = [];
  const once = (s: string, keyOf: (r: RawRow, part: string) => string) => {
    const r = dedupeOnce(c, s, keyOf);
    if (r.dropped) overlap.push({ source: s, label: c[s]!.label, dropped: r.dropped });
    return r.rows;
  };
  // 인트라넷 목록(프로젝트·지급요청): 올해 ± 1년을 한 규칙으로 합친다(yearLists.ts). 맨 위 합계 줄은 뺌. 번호가 1부터 빠짐없는지는 목록마다 원래 번호로.
  const gaps: NonNullable<CheckInputs["listGaps"]> = [];
  const lists = (kind: "project" | "payment") => {
    const r = yearListRows(c, kind);
    for (const [s, n] of Object.entries(r.dropped)) overlap.push({ source: s, label: c[s]!.label, dropped: n });
    for (const b of r.bySource) { const g = listGaps(b.rows); if (g) gaps.push({ source: b.source, label: c[b.source]!.label, ...g }); }
    return r;
  };
  const proj = lists("project");
  const projectRows = applyProjectLinks(proj.rows, fixes.projects);
  const nextListSame = proj.nextSame;
  const payLists = lists("payment"), payRaw = payLists.rows;
  // 신용카드: 카드사 목록(줄의 조회 조건 값 ty_trade 15)만 쓴다. 다른 조건 목록(국세청 등)이 섞였으면 통째로 쓰지 않는다 — 전표상태가 장부와 달라 확정 대기·카드 대금이 틀린다(2026-12-08 실제).
  const card = c.wehago_card ? cardRowsOf(c.wehago_card) : null;
  if (card?.dropped) overlap.push({ source: "wehago_card", label: c.wehago_card!.label, dropped: card.dropped });
  const cardAll = card?.rows ?? null, cardBad = !!card?.bad;
  // 같은 견적 번호(quo_num) 두 줄: 내용이 같으면 늦은 번호 한 건, 다르면 두 건 + 「확인 필요」(payreq.ts sameQuoRows, 사용자 카드 2026-12-23).
  const quo = sameQuoRows(payRaw.map(paymentRow));
  const pay = fixPaymentDates(quo.rows, fixes.payDates);
  return {
    journalRows, opening, trial, counts, bookDay: bookDayOf(c, xj.lastDay), planDay: receivedDay(receivedAt(c.wehago_plan_detail)),
    prevJournalRows: c.wehago_journal_prev ? allRows(c, "wehago_journal_prev") : null,
    prevTrial: yearEndTrial("wehago_trial_balance_prev"),
    ...(c.wehago_journal_prev2 ? { prev2JournalRows: allRows(c, "wehago_journal_prev2") } : {}), ...(trial2 ? { prev2Trial: trial2 } : {}),
    cardRows: cardBad ? null : cardAll, ...(cardBad ? { cardNotCompany: true } : {}),
    fixedAssets: fixedAssetsOf(entries(c, "wehago_fixed_assets")),
    // 차입금현황은 받을 때의 목록이라 가장 늦게 받은 조각 하나만(시산표처럼, 옛 조각에만 남은 갚은 차입금은 세지 않음. 전수 조사 A2).
    planRows: once("wehago_plan_detail", planRowKey), loanRows: (latest(dataParts(c.wehago_loans) as [string, Part][])?.[1].rows as RawRow[] | undefined) ?? [],
    openingAllRows: once("wehago_opening", openingKey),
    openingTrades: openingTradesOf(entries(c, "wehago_opening_trade")),
    ...prevOpeningOf(c),
    projectRows, paymentRows: pay.rows, payDateFixes: pay.fixes, oldProjectRows: oldProjectRows(c),
    ...(proj.years.length || payLists.years.length ? { listAt: { project: proj.yearAt, payment: payLists.yearAt } } : {}), listGaps: gaps, overlap, ...(nextListSame ? { nextListSame } : {}), ...(quo.conflicts.length ? { payQuoConflicts: quo.conflicts } : {}),
  };
}

/** 고정자산관리대장: 가장 늦게 받은 조각 하나(화면을 받을 때마다 통째로 바뀜). 받은 해는 info.기준연도, 없으면 받은 때의 해. */
function fixedAssetsOf(es: [string, Part][]): CheckInputs["fixedAssets"] {
  const last = latest(es);
  if (!last) return null;
  const p = last[1];
  const y = Number(String(p.info?.기준연도 ?? seoulDayOf(String(p.at ?? ""))).slice(0, 4));
  return { rows: p.rows, year: Number.isInteger(y) && y > 2000 ? y : null };
}

/** 작년 초기이월(bsflist_01, 가장 늦게 받은 것)과 그 거래처별 잔액. 자료가 없으면 null. 올해 초기이월이 2기 것이면 작년이 첫 회계연도라 작년 초 잔액은 0원이다. */
function prevOpeningOf(c: Captures): Pick<CheckInputs, "prevOpening" | "tradeChain"> {
  const list = (s: string) => latest(entries(c, s).filter(([k]) => k.split("&")[0] === "bsflist_01"));
  const op = list("wehago_opening_prev"), cur = list("wehago_opening"), first = !!cur && openingPartGisu(...cur) === "2";
  if (!op) return { prevOpening: null, tradeChain: tradeChainOf(null, first) };
  const rows = op[1].rows as RawRow[], trades = openingTradesOf(entries(c, "wehago_opening_trade_prev"));
  return { prevOpening: { rows, byTrade: tradeStartOf(rows, trades) }, tradeChain: tradeChainOf({ rows, trades }, first) };
}
