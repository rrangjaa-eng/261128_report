// 해별 장부 자료 층(2026-12-17 연도 넘어갈 때 점검 「가」). 모은 자료(확장·올린 자료를 합친 것)를 계산하기 전에 한 번만 해별로 가른다.
// 계산은 「계산할 해(book.year)」의 자료를 늘 같은 이름으로 받는다:
//   wehago_journal = 계산할 해 분개장, wehago_journal_prev = 그 앞 해 분개장(조각 열쇠의 해로 가름 — 서버 병합·그냥 본 화면으로 섞여 들어온 다른 해 조각은 빠짐)
//   wehago_trial_balance = 기준일이 계산할 해인 시산표, wehago_trial_balance_prev = 앞 해 12/31 시산표
//   …_prev2·_prev3 = 그 앞 해(재작년)와 3년 전의 분개장·12/31 시산표. 견주는 칸에만 쓴다. 3년 전은 작년 결산·작년 보고를 다시 셀 때의 재작년이다(closing/prioryear.ts, 사용자 2026-12-27)
//   wehago_opening(_trade) = 계산할 해 초기이월, wehago_opening_prev(_trade_prev) = 앞 해 초기이월
// 계산할 해: 오늘의 해. 단 오늘의 해 분개장에 오늘까지 전표가 하나도 없으면(1월 첫 전표 전) 앞 해 — 화면이 사라지지 않고 작년 말 기준으로 보인다.
// 위하고가 아직 새해로 이월하지 않았으면(그해 초기이월이 없거나 모두 0) 작년 말 잔액(작년 초기이월 + 작년 전표)을 그해 초기이월로 쓰고,
// 시산표도 그 잔액 + 올해 전표로 사이트가 센다(받은 시산표에는 이월 전 잔액이 빠져 있어 쓰지 않음).
// 받은 자료 자체(확장 저장소·버킷 백업)는 바꾸지 않는다. 화면 계산에 넘기는 사본만 만든다.
import { linesOf } from "./how";
import { str } from "./str";
import type { Captures } from "../localstore";
import type { Part } from "../profile";
import { normalizeJournal, normDate, receivedDay, receivedLimit, yearEndMark, type RawRow } from "./journal";
import { normalizeOpening, accountBalances } from "./ledger";
import { balanceProfit } from "./profit";
import { prevYearJournal } from "./prev";
import { ACCOUNT_CODES, groupOf, kindOf, naturalAmount } from "./accounts";
/** 이월이익잉여금 묶음(375). */
const RET = ACCOUNT_CODES.retained.prefixes[0];
import { isKnown, ledgerTrades, openingByTrade, openingTradesOf, tradeChainOf, tradePartCode, type TradeChain } from "./openingtrade";
import { parseAmount } from "./money";
import { seoulYmd, toIso, mdKo } from "./util";

export interface BookYear {
  /** 계산할 해(YYYY). */
  year: string;
  /** 오늘의 해(YYYY). year 보다 크면 올해 분개장에 아직 전표가 없어 작년 말 기준으로 보여 주는 것. */
  todayYear: string;
  /** 위하고가 아직 이월하지 않아 사이트가 작년 말 잔액으로 초기이월·시산표를 센 것. */
  selfCarried: boolean;
  /** 화면에 한 줄로 알릴 말. 없으면 빈 글. */
  note: string;
}

const J = "wehago_journal", JP = "wehago_journal_prev", TB = "wehago_trial_balance", TBP = "wehago_trial_balance_prev";
/** 재작년·3년 전 자리: [이름 끝, 몇 해 전, 화면 이름]. */
const OLDER = [["2", 2, "재작년"], ["3", 3, "3년 전"]] as const;
const OP = "wehago_opening", OPP = "wehago_opening_prev", OT = "wehago_opening_trade", OTP = "wehago_opening_trade_prev";
const param = (key: string, name: string) => new RegExp(`(?:^|&)${name}=([^&]*)`).exec(key)?.[1] ?? null;
const isList = (e: Entry) => e.key.split("&")[0] === "bsflist_01";
type Entry = { source: string; key: string; part: Part };
const entriesOf = (c: Captures, s: string): Entry[] => Object.entries(c[s]?.parts ?? {}).map(([key, part]) => ({ source: s, key, part }));
const newest = (xs: Entry[]) => xs.reduce<Entry | null>((m, x) => (!m || x.part.at > m.part.at ? x : m), null);

/** 조각 열쇠에 적힌 해: 시작일·기간 첫날·연도·계획월. 없으면 null. */
function keyYear(key: string): string | null {
  for (const n of ["start_date", "ac_start_date", "dt_from", "date", "year"]) {
    const v = param(key, n);
    if (v && /^\d{4}/.test(v)) return v.slice(0, 4);
  }
  return null;
}
/** 기수 → 해: 열쇠에 기수와 해가 함께 적힌 조각(분개장·자금계획·카드)에서 모은다. 기수는 해마다 하나씩 늘므로, 그 기수의 조각이 없으면(오래된 분개장이 정리됨) 아는 기수 중 가장 가까운 것에서 센다. 아는 기수가 없으면 null. */
type GisuYear = (gisu: string | null) => string | null;
function gisuYears(c: Captures): GisuYear {
  const m = new Map<string, string>();
  for (const s of Object.keys(c)) for (const [key] of Object.entries(c[s]?.parts ?? {})) {
    const g = param(key, "gisu"), y = keyYear(key);
    if (g && /^\d+$/.test(g) && y && !m.has(String(+g))) m.set(String(+g), y);
  }
  return (g) => {
    if (!g || !m.size) return null;
    const near = [...m.keys()].reduce((a, b) => (Math.abs(+b - +g) < Math.abs(+a - +g) ? b : a));
    return String(+m.get(near)! + +g - +near);
  };
}
// 조각의 해·기수 읽기 세 가지는 확장(extension/src/auto-lib.js 작년 자리로 옮기기·0줄 분개장)도 이것을 쓴다(중복 계산 묶음 11).
type PartLike = { rows?: unknown[]; info?: Record<string, unknown> };
/** 분개장 조각의 해: 열쇠의 시작일, 없으면 줄 날짜에 가장 많은 해. */
export function journalPartYear(key: string, part?: PartLike): string | null {
  const y = keyYear(key);
  if (y) return y;
  const n = new Map<string, number>();
  for (const r of part?.rows ?? []) { const d = normDate((r as RawRow).da_date); if (d) n.set(d.slice(0, 4), (n.get(d.slice(0, 4)) ?? 0) + 1); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
const trialAsOfKey = (key: string, part?: PartLike) => normDate(part?.info?.기준일) ?? normDate(param(key, "search_date"));
const trialAsOf = (e: Entry) => trialAsOfKey(e.key, e.part);
/** 시산표 조각의 해: 기준일, 없으면 열쇠의 search_date. */
export const trialPartYear = (key: string, part?: PartLike): string | null => trialAsOfKey(key, part)?.slice(0, 4) ?? null;
/** 초기이월 조각의 기수: 열쇠의 gisu, 없으면 줄의 gisu(모두 같을 때만). */
export function openingPartGisu(key: string, part?: PartLike): string | null {
  const g = param(key, "gisu");
  if (g && /^\d+$/.test(g)) return String(+g);
  const gs = [...new Set((part?.rows ?? []).map((r) => str((r as RawRow).gisu)).filter((x) => /^\d+$/.test(x) && +x > 0).map((x) => String(+x)))];
  return gs.length === 1 ? gs[0]! : null;
}
const openingYear = (e: Entry, gy: GisuYear) => gy(openingPartGisu(e.key, e.part));
const isReal = (e: Entry | null) => !!e && e.part.rows.some((r) => (parseAmount((r as RawRow).mn_amt) ?? 0) !== 0);
const capture = (label: string, es: Entry[]) => ({ label, parts: Object.fromEntries(es.map((e) => [e.key, e.part])) });

/** 분개장 조각이 담은 기간: 줄이 있나, 1월 1일부터인가, 어느 날까지인가(조회 끝 날과 받은 날 중 이른 날). 열쇠에 기간이 없는 예전 조각은 1월 1일부터·받은 날까지로 본다. */
type JPart = { key: string; part: { at?: string; rows: unknown[] } };
function journalSpan(e: JPart, y: string): { lines: boolean; fromJan1: boolean; through: string } {
  const from = normDate(param(e.key, "start_date") ?? param(e.key, "dt_from")), to = normDate(param(e.key, "end_date") ?? param(e.key, "dt_to"));
  const got = receivedDay(e.part.at) ?? "";
  return { lines: e.part.rows.length > 0, fromJan1: !from || from <= `${y}0101`, through: to && (!got || to < got) ? to : got };
}
/** 같은 해(y) 분개장 조각 a 가 b 보다 그해 장부로 나은가(전수 조사 A1, 2026-12-23). 화면(yearView)과 확장(보관한 작년 분개장 고르기)이 이 하나를 쓴다.
 *  평소 위하고에서 한 달만 조회해도 조각이 받아지므로 가장 늦게 받은 것만 고르면 그 한 달이 그해 장부가 된다.
 *  ① 줄이 있는 것(새해 「지금 모으기」의 빈 조각이 이기지 않게) ② 1월 1일부터 ③ 더 늦은 날까지 담은 것 ④ 늦게 받은 것. */
export function betterJournalPart(a: JPart, b: JPart, y: string): boolean {
  const x = journalSpan(a, y), z = journalSpan(b, y);
  if (x.lines !== z.lines) return x.lines;
  if (x.fromJan1 !== z.fromJan1) return x.fromJan1;
  if (x.through !== z.through) return x.through > z.through;
  return String(a.part.at ?? "") > String(b.part.at ?? "");
}

/** 분개장: 두 자리(올해·작년)의 조각을 해별로 모아 해마다 그해 장부를 가장 많이 담은 조각 하나(betterJournalPart). */
function journalsByYear(c: Captures): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const e of [...entriesOf(c, J), ...entriesOf(c, JP)]) {
    const y = journalPartYear(e.key, e.part);
    if (!y) continue;
    const o = out.get(y);
    if (!o || betterJournalPart(e, o, y)) out.set(y, e);
  }
  return out;
}

/** 해별 분개장 줄(해마다 그해 장부를 가장 많이 담은 조각 하나). 수집 전후 견줌처럼 해를 넘겨 견줄 때 쓴다. */
export const journalRowsByYear = (c: Captures): Map<string, RawRow[]> => new Map([...journalsByYear(c)].map(([y, e]) => [y, e.part.rows as RawRow[]]));

/** 초기이월 조각과 계정별 거래처 값을 해별로. yearOf: 초기이월 조각의 해(모르면 null). 거래처 값은 열쇠에 해가 없어 같은 자리의 가장 늦은 초기이월 목록(bsflist_01)의 해를 따른다. */
function openingsByYear(c: Captures, yearOf: (e: Entry) => string | null, fallback: (source: string) => string | null) {
  const ops = [...entriesOf(c, OP), ...entriesOf(c, OPP)];
  const tradesAt = (opSource: string, source: string) => {
    const last = newest(entriesOf(c, opSource).filter(isList)), y = last ? yearOf(last) : fallback(opSource);
    return entriesOf(c, source).map((e) => ({ e, y }));
  };
  const ots = [...tradesAt(OP, OT), ...tradesAt(OPP, OTP)];
  return { list: (y: string) => ops.filter((e) => yearOf(e) === y), trades: (y: string) => ots.filter((x) => x.y === y).map((x) => x.e) };
}

/** y년 초기이월: 받은 조각들(list)·그중 계정 목록(main)·계정별 거래처 값(trades, 그중 받아 둔 조각 = held). carried = 위하고 것이 없거나 0원이라 앞 해 말 잔액으로 사이트가 센 것. */
type YearOpening = { list: Entry[]; main: Entry | null; trades: Entry[]; held: Entry[]; carried: ReturnType<typeof carryForward> | null };
const SITE = "사이트 계산";
const bySite = (e: Entry) => e.part.info?.자료 === SITE;
const siteEntry = (key: string, at: string, rows: RawRow[], info: Record<string, unknown>): Entry => ({ source: "site", key, part: { at, rows, info: { 자료: SITE, ...info } } });
const tradesOf = (es: Entry[]) => openingTradesOf(es.map((e) => [e.key, e.part]));

/**
 * y년 초기이월을 앞 해에서 이어 만든다. 계산(yearView)과 확장의 해 넘기기(openingToKeep)가 이 하나를 쓴다.
 * 받은 초기이월이 있으면 그것 + 계정별 거래처 값(받아 둔 조각, 없는 계정은 앞 해 초 거래처별 잔액 + 앞 해 전표).
 * 보관해 둔 조각이 사이트가 계산한 것(info.자료)이면 받은 값으로 보지 않고 다시 센다: 근거인 분개장이 그 뒤 바뀌었을 수 있다. 앞 해 자료가 정리돼 다시 셀 수 없을 때만 그대로 쓴다.
 * 없거나 모두 0원(이월 전)이면 앞 해 초기이월 + 앞 해 전표로 센다. 앞 해 것도 없으면 그 앞 해에서 같은 방법으로 온다(분개장이 있는 해까지).
 */
function openingAt(y: string, open: ReturnType<typeof openingsByYear>, js: Map<string, Entry>): YearOpening {
  const py = String(+y - 1), list = open.list(y), own = open.trades(y), main = newest(list.filter(isList)), j = js.get(py);
  const got: YearOpening = { list, main, trades: own, held: own, carried: null };
  if (!j) return got;
  const before = openingAt(py, open, js), jRows = j.part.rows as RawRow[];
  // 점검(prev.ts prevYearJournal)에서 못 쓴다고 본 분개장으로는 거래처별 값을 만들지 않는다: 빠진 행이 있는 채로 다음 해 시작 잔액이 되면 뒤에서는 드러나지 않는다.
  const usable = !jRows.length || !!prevYearJournal(jRows, +y).lines;
  const chain = !usable ? tradeChainOf(null, false) : tradeChainOf(before.main && { rows: before.main.part.rows as RawRow[], trades: tradesOf(before.trades) }, !!main && openingPartGisu(main.key, main.part) === "2");
  // 만든 값의 때 = 쓴 자료(앞 해 초기이월·거래처별 값까지) 중 가장 늦은 때(백업에서 되돌린 것은 되돌린 때: 합치기가 견주는 때와 같게).
  const used = [j, ...(before.main ? [before.main] : []), ...before.trades];
  const at = (...es: Entry[]) => [...used, ...es].map((e) => e.part.put || e.part.at).sort().at(-1)!;
  const tradeEntries = (t: Map<string, RawRow[]>, when: string, 근거: string) => [...t].map(([code, rows]) => siteEntry(code, when, rows, { 근거, 계정코드: code }));
  // 앞 해 초기이월이 0원 목록뿐이면(그 해도 이월 전에 받음) 앞 해 말 잔액을 알 수 없다. 첫 회계연도(1기)만 정말 0원이다.
  const canCarry = !!before.main && (isReal(before.main) || openingPartGisu(before.main.key, before.main.part) === "1");
  // 받아 둔 조각 = 받은 것 + 사이트가 계산해 둔 것 중 앞 해 초 거래처별 잔액을 이제 몰라 다시 셀 수 없는 것.
  const held = own.filter((e) => !bySite(e) || !isKnown(chain, tradePartCode(e.key, e.part) ?? ""));
  const recount = bySite(main ?? j) && canCarry && usable && !held.length;   // 계정 금액도 사이트가 센 것이면 통째로 다시 센다
  if (isReal(main) && !recount) {
    const made = ledgerTrades(main!.part.rows as RawRow[], usable ? normalizeJournal(jRows).lines : [], tradesOf(held), chain);
    return { ...got, held, trades: [...held.filter((e) => !made.has(tradePartCode(e.key, e.part) ?? "")), ...tradeEntries(made, at(main!), `${py}년 초 거래처별 잔액 + ${py}년 전표`)] };
  }
  if (!before.main || !canCarry) return got;
  const all = carryForward(before.main.part.rows as RawRow[], jRows, chain), carried = usable ? all : { whole: all.whole, opening: all.whole, trades: new Map<string, RawRow[]>() }, when = at(), 근거 = `${py}년 초기이월 + ${py}년 전표`;
  const made = siteEntry(`bsflist_01&gisu=site-${y}`, when, carried.whole, { 근거 });
  return { list: [made], main: made, trades: tradeEntries(carried.trades, when, 근거), held: [], carried };
}

/** 확장용: 새 기수(gisu) 초기이월을 받아 올해 자리를 바꾸기 전에 작년 자리에 둘 것 = 바로 앞 기수의 초기이월과 계정별 거래처 값(extension/src/auto-lib.js yearSave).
 *  앞 기수 것을 못 받았거나 0원 목록만 받았어도 장부로 만들어 둔다: 여기서 끊기면 그 뒤 해의 거래처별 값을 만들 수 없다. 못 만들면 null. */
export function openingToKeep(c: Captures, gisu: number): { list: Record<string, Part>; trades: Record<string, Part> } | null {
  const gy = gisuYears(c), y = gy(String(gisu - 1));
  if (!y || !newest(entriesOf(c, OP).filter(isList))) return null;
  const o = openingAt(y, openingsByYear(c, (e) => openingYear(e, gy), () => null), journalsByYear(c));
  const parts = (es: Entry[]) => Object.fromEntries(es.map((e) => [e.key, e.part]));
  if (!isReal(o.main)) return null;
  return { list: o.carried ? { [`bsflist_01&gisu=${gisu - 1}`]: o.main!.part } : parts(o.list), trades: parts(o.trades) };
}

/** 모은 자료 → 계산할 해 기준으로 가른 사본과 그 해 정보. today = YYYYMMDD(서울). 같은 자료·같은 날이면 같은 결과 객체(다시 계산 안 함). */
const memo = new WeakMap<Captures, Map<string, { captures: Captures; book: BookYear }>>();
export function yearView(c: Captures, today: string): { captures: Captures; book: BookYear } {
  let m = memo.get(c);
  if (!m) memo.set(c, (m = new Map()));
  let r = m.get(today);
  if (!r) { m.clear(); m.set(today, (r = yearViewOnce(c, today))); }
  return r;
}
function yearViewOnce(c: Captures, today: string): { captures: Captures; book: BookYear } {
  const todayYear = today.slice(0, 4), gy = gisuYears(c);
  // 분개장: 두 이름의 조각을 해별로 모아 해마다 그해 장부를 가장 많이 담은 조각 하나(betterJournalPart).
  const jByYear = journalsByYear(c);
  // 그해 분개장에서 받은 날까지의 전표 날짜(날짜순). 뒤 날짜로 미리 넣은 전표만 있으면 아직 그해 장부가 없는 것이다(기준일을 못 정해 화면이 빈다, 2026-12-24).
  const datesOf = (y: string): string[] => {
    const p = jByYear.get(y)?.part, limit = receivedLimit(receivedDay(p?.at), today);
    return ((p?.rows ?? []) as RawRow[]).map((r) => normDate(r.da_date)).filter((d): d is string => !!d && d <= limit).sort();
  };
  const hasLines = (y: string) => datesOf(y).length > 0;
  const prevOfToday = String(+todayYear - 1);
  const year = !hasLines(todayYear) && jByYear.has(prevOfToday) ? prevOfToday : todayYear;
  const py = String(+year - 1);

  const out: Captures = { ...c };
  // 받은 조각을 그대로 다 쓰면 받은 객체 그대로 둔다(계산이 받은 자료 객체로 한 번만 정리해 두는 것을 그대로 쓰게).
  const put = (name: string, label: string, es: Entry[]) => {
    const own = c[name];
    if (own && es.length === Object.keys(own.parts).length && es.every((e) => e.source === name)) out[name] = own;
    else if (es.length) out[name] = capture(label, es); else delete out[name];
  };
  const jl = (s: string, fallback: string) => c[s]?.label ?? fallback;
  put(J, jl(J, "위하고 분개장"), [jByYear.get(year)].filter((e): e is Entry => !!e));
  put(JP, jl(JP, "위하고 작년 분개장"), [jByYear.get(py)].filter((e): e is Entry => !!e));
  for (const [n, back, ko] of OLDER) put(`${JP}${n}`, `위하고 ${ko} 분개장`, [jByYear.get(String(+year - back))].filter((e): e is Entry => !!e));

  // 시산표: 기준일이 계산할 해인 조각들(가장 늦은 기준일을 계산이 고름), 앞 해는 12/31 조각 하나.
  const tbs = [...entriesOf(c, TB), ...entriesOf(c, TBP)];
  const tbCur = tbs.filter((e) => trialAsOf(e)?.startsWith(year));
  const yearEndTrial = (y: string) => { const e = newest(tbs.filter((x) => trialAsOf(x) === `${y}1231`)); return e ? [e] : []; };
  put(TB, jl(TB, "위하고 합계잔액시산표"), tbCur);
  put(TBP, jl(TBP, "위하고 작년 말 시산표"), yearEndTrial(py));
  for (const [n, back, ko] of OLDER) put(`${TBP}${n}`, `위하고 ${ko} 말 시산표`, yearEndTrial(String(+year - back)));

  // 초기이월: 기수로 해를 안다. 기수를 모르는 조각은 그 자리의 해로 둔다(올해 자리 = 계산할 해, 작년 자리 = 앞 해: 예전과 같게).
  // 확장(0.11.21)은 기수가 바뀐 받기에서 예전 초기이월을 작년 자리(wehago_opening_prev·_trade_prev)로 옮겨 둔다.
  const open = openingsByYear(c, (e) => openingYear(e, gy) ?? (e.source === OPP ? py : year), (s) => (s === OPP ? py : year));
  const cur = openingAt(year, open, jByYear), prev = openingAt(py, open, jByYear);
  put(OP, jl(OP, "위하고 거래처별초기이월"), cur.list);
  put(OPP, jl(OPP, "위하고 작년 거래처별초기이월"), prev.list);
  // 올해 거래처 값은 받은 조각만 넘긴다: 없는 계정은 계산이 나눈다(openingtrade.ts bookOpeningByTrade). 작년 것은 그 계산의 시작 잔액이라 장부로 채운 것을 넘긴다.
  put(OT, jl(OT, "위하고 계정별 거래처 초기이월"), cur.held);
  put(OTP, jl(OTP, "위하고 작년 계정별 거래처 초기이월"), prev.trades);

  // 위하고가 아직 이월하지 않음: 그해 초기이월(bsflist_01)이 없거나 모두 0 → 작년 말 잔액으로 사이트가 센다.
  const selfCarried = !!cur.carried;
  if (cur.carried) {
    const { at, info } = cur.main!.part, carry = cur.carried;
    out[OP] = { label: jl(OP, "위하고 거래처별초기이월"), parts: { [cur.main!.key]: { at, rows: carry.opening, info } } };
    if (cur.trades.length) out[OT] = capture(jl(OT, "위하고 계정별 거래처 초기이월"), cur.trades); else delete out[OT];
    // 시산표: 받은 그해 시산표는 이월 전이라 잔액이 빠져 있다 → 작년 말 잔액 + 올해 전표로 센다(기준일 = 분개장을 받은 날까지 올해 마지막 전표일, 없으면 1월 1일).
    const cj = jByYear.get(year);
    const curRows = (cj?.part.rows ?? []) as RawRow[];
    const asOf = datesOf(year).at(-1) ?? `${year}0101`;
    out[TB] = { label: jl(TB, "위하고 합계잔액시산표"), parts: { [`site-carry&search_date=${asOf}`]: { at: [at, cj?.part.at ?? ""].sort().at(-1)!, rows: trialRows(carry.opening, curRows, asOf), info: { ...info, 근거: `${info!.근거} + ${year}년 전표`, 기준일: toIso(asOf), 기준일근거: "사이트 계산(작년 말 잔액 + 올해 전표)" } } } };
  }
  const notes: string[] = [];
  if (year !== todayYear) notes.push(`${todayYear}년 분개장에 아직 전표가 없어 ${year}년 말 기준으로 보여 줍니다.`);
  if (selfCarried) notes.push(`위하고가 아직 ${year}년으로 이월하지 않아 ${py}년 말 잔액(${py}년 초기이월 + ${py}년 전표)을 ${year}년 초기이월로 썼습니다.`);
  // 위하고 이월 전인데 작년 초기이월이나 작년 분개장이 없어 스스로 셀 수 없음: 잔액이 0부터 시작하니 알린다.
  if (year === todayYear && !isReal(cur.main) && !selfCarried && jByYear.get(year)) notes.push(`${year}년 초기이월이 비어 있어 잔액을 0부터 셉니다. 위하고가 아직 이월하지 않았으면 자료 수집에서 작년 분개장과 작년 거래처별초기이월을 받아 주세요.`);
  // 새해에 쓰는 작년 분개장이 작년 안에 받은 것(확장이 옮겨 둔 것)이면 그 뒤 전표가 빠져 있을 수 있다. 12/31까지 다 받은 표시(지문기준일)가 있으면 괜찮다.
  const ly = `${+todayYear - 1}`, lj = jByYear.get(ly);
  if (lj && seoulYmd(lj.part.at) < `${todayYear}0101` && yearEndMark(lj.part.info) !== `${ly}1231`) {
    const d = seoulYmd(lj.part.at);
    notes.push(`${ly}년 분개장은 ${mdKo(d)}에 받은 것이라 그 뒤 전표가 빠져 있을 수 있습니다. 자료 수집에서 작년 분개장을 받으면 맞춰집니다.`);
  }
  return { captures: out, book: { year, todayYear, selfCarried, note: linesOf(...notes) } };
}

/**
 * 작년 초기이월 + 작년 전표 → 올해 초기이월 줄(bsflist_01 모양: cd_acctit·nm_acctit·mn_amt 정상 방향 금액).
 * 자산·부채·자본만. 손익 계정이 아직 이익잉여금으로 대체되지 않았으면(마감 전) 그 합을 이월이익잉여금 줄에 더한다.
 * 거래처별로 나눌 수 있는 계정은 거래처 칸을 채운 줄로 나누고(규칙은 openingtrade.ts openingByTrade 한 곳, chain = 작년 초 거래처별 잔액),
 * 계정별 거래처 값(mn_tr)도 함께 만든다(차입금 등 거래처별 잔액을 쓰는 계산용). whole = 나누기 전 계정별 금액(다음 해로 이어 갈 때 씀).
 */
export function carryForward(prevOpeningRows: RawRow[], prevJournalRows: RawRow[], chain: TradeChain): { whole: RawRow[]; opening: RawRow[]; trades: Map<string, RawRow[]> } {
  const lines = normalizeJournal(prevJournalRows).lines, bal = accountBalances(normalizeOpening(prevOpeningRows).entries, lines);
  // 계정 이름·잔액은 calc/ledger.ts accountBalances 한 곳, 손익 합은 calc/profit.ts balanceProfit 한 곳(중복 계산 묶음 6).
  const names = new Map([...bal].filter(([, b]) => b.name).map(([code, b]) => [code, b.name]));
  const pl = -balanceProfit(bal);   // 차변−대변(이익이면 음수)
  const bs: [string, number][] = [];
  for (const [code, b] of bal) {
    const k = kindOf(code);
    if (k === "자산" || k === "부채" || k === "자본") bs.push([code, b.balance]);
  }
  // 손익 합(차변−대변)이 남았으면 이월이익잉여금(375)에 넘긴다: 이익이면 대변(−).
  if (Math.abs(pl) >= 0.5) {
    const re = bs.find(([code]) => groupOf(code) === RET) ?? (bs.push([`${RET}00`, 0]), bs.at(-1)!);
    re[1] += pl;
    if (!names.has(re[0])) names.set(re[0], "이월이익잉여금");
  }
  const whole: RawRow[] = [];
  for (const [code, b] of bs.sort(([a], [z]) => a.localeCompare(z))) {
    if (Math.abs(b) < 0.5) continue;
    const name = names.get(code) ?? "", amt = naturalAmount(code, b, name);
    if (amt !== null) whole.push({ cd_acctit: code, nm_acctit: name, mn_amt: amt });
  }
  return { whole, opening: openingByTrade(whole, lines, null, chain.start).rows, trades: ledgerTrades(whole, lines, null, chain) };
}

/** 초기이월 줄 + 올해 전표(asOf 까지) → 시산표 줄(cd_acctit·nm_acctitpr·llp 차변 잔액·rrp 대변 잔액). */
function trialRows(opening: RawRow[], curRows: RawRow[], asOf: string): RawRow[] {
  const bal = accountBalances(normalizeOpening(opening).entries, normalizeJournal(curRows).lines, asOf);
  return [...bal].sort(([a], [b]) => a.localeCompare(b)).map(([code, b]) => ({ cd_acctit: code, nm_acctitpr: b.name, llp: b.balance > 0 ? b.balance : 0, rrp: b.balance < 0 ? -b.balance + 0 : 0 }));
}
