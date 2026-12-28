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
import { str } from "./str";
import type { Captures } from "../localstore";
import type { Part } from "../profile";
import { normalizeJournal, normDate, receivedDay, receivedLimit, yearEndMark, type RawRow } from "./journal";
import { normalizeOpening, accountBalances } from "./ledger";
import { balanceProfit } from "./profit";
import { ACCOUNT_CODES, groupOf, kindOf, naturalAmount } from "./accounts";
/** 이월이익잉여금 묶음(375). */
const RET = ACCOUNT_CODES.retained.prefixes[0];
import { ledgerTrades, openingByTrade, openingTradesOf, tradePartCode, tradeStartOf, type TradeStart } from "./openingtrade";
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
/** 기수 → 해: 열쇠에 기수와 해가 함께 적힌 조각(분개장·자금계획·카드)에서 모은다. */
function gisuYears(c: Captures): Map<string, string> {
  const m = new Map<string, string>();
  for (const s of Object.keys(c)) for (const [key] of Object.entries(c[s]?.parts ?? {})) {
    const g = param(key, "gisu"), y = keyYear(key);
    if (g && /^\d+$/.test(g) && y && !m.has(String(+g))) m.set(String(+g), y);
  }
  return m;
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
const openingYear = (e: Entry, gy: Map<string, string>) => {
  const g = openingPartGisu(e.key, e.part);
  return (g && gy.get(g)) ?? null;
};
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

/**
 * y년 계정별 거래처 값: 받아 둔 조각 + 없는 계정은 장부로(y−1년 초 거래처별 잔액 + y−1년 전표, 합이 초기이월과 같을 때만).
 * y−1년 초 잔액도 같은 방법으로 만든다(보관하는 초기이월이 두 해뿐이라 거기서 끝난다). 더할 것이 없으면 받은 조각 그대로.
 */
function withLedgerTrades(y: string, open: ReturnType<typeof openingsByYear>, js: Map<string, Entry>): Entry[] {
  const own = open.trades(y), py = String(+y - 1);
  const main = newest(open.list(y).filter(isList)), j = js.get(py), before = newest(open.list(py).filter(isList));
  if (!main || !j) return own;
  const tradesOf = (es: Entry[]) => openingTradesOf(es.map((e) => [e.key, e.part]));
  const start = before ? tradeStartOf(before.part.rows as RawRow[], tradesOf(withLedgerTrades(py, open, js))) : null;
  const made = ledgerTrades(main.part.rows as RawRow[], normalizeJournal(j.part.rows as RawRow[]).lines, tradesOf(own), start);
  if (!made.size) return own;
  const at = [main.part.at, j.part.at].sort().at(-1)!;
  return [...own.filter((e) => !made.has(tradePartCode(e.key, e.part) ?? "")),
    ...[...made].map(([code, rows]) => ({ source: "site", key: code, part: { at, rows, info: { 자료: "사이트 계산", 근거: `${py}년 초 거래처별 잔액 + ${py}년 전표`, 계정코드: code } } }))];
}

/** 확장용: 올해 자리(wehago_opening)에 있는 초기이월의 계정별 거래처 값 조각. 해가 바뀌어 작년 자리로 옮길 때 이것을 보관해야 다음 해에도 시작 잔액을 안다(extension/src/auto-lib.js yearSave). */
export function storedOpeningTrades(c: Captures): Record<string, Part> {
  const gy = gisuYears(c), last = newest(entriesOf(c, OP).filter(isList)), y = last && openingYear(last, gy);
  const es = y ? withLedgerTrades(y, openingsByYear(c, (e) => openingYear(e, gy), () => null), journalsByYear(c)) : entriesOf(c, OT);
  return Object.fromEntries(es.map((e) => [e.key, e.part]));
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
  const opCur = open.list(year), opPrev = open.list(py);
  // 작년 거래처 값은 다음 계산의 시작 잔액이라 없는 계정을 장부로 채운다. 올해 것은 계산이 나눈다(openingtrade.ts bookOpeningByTrade).
  const otCur = open.trades(year), otPrev = withLedgerTrades(py, open, jByYear);
  put(OP, jl(OP, "위하고 거래처별초기이월"), opCur);
  put(OPP, jl(OPP, "위하고 작년 거래처별초기이월"), opPrev);
  put(OT, jl(OT, "위하고 계정별 거래처 초기이월"), otCur);
  put(OTP, jl(OTP, "위하고 작년 계정별 거래처 초기이월"), otPrev);

  // 위하고가 아직 이월하지 않음: 그해 초기이월(bsflist_01)이 없거나 모두 0 → 작년 말 잔액으로 사이트가 센다.
  const curMain = newest(opCur.filter(isList));
  const prevMain = newest(opPrev.filter(isList));
  const pj = jByYear.get(py);
  let selfCarried = false;
  if (!isReal(curMain) && prevMain && pj) {
    const carry = carryForward(prevMain.part.rows as RawRow[], pj.part.rows as RawRow[], tradeStartOf(prevMain.part.rows as RawRow[], openingTradesOf(otPrev.map((e) => [e.key, e.part]))));
    const at = [prevMain.part.at, pj.part.at].sort().at(-1)!;
    const info = { 자료: "사이트 계산", 근거: `${py}년 초기이월 + ${py}년 전표` };
    out[OP] = { label: jl(OP, "위하고 거래처별초기이월"), parts: { [`bsflist_01&gisu=site-${year}`]: { at, rows: carry.opening, info } } };
    if (carry.trades.size) out[OT] = { label: jl(OT, "위하고 계정별 거래처 초기이월"), parts: Object.fromEntries([...carry.trades].map(([code, rows]) => [code, { at, rows, info: { ...info, 계정코드: code } }])) };
    else delete out[OT];
    // 시산표: 받은 그해 시산표는 이월 전이라 잔액이 빠져 있다 → 작년 말 잔액 + 올해 전표로 센다(기준일 = 분개장을 받은 날까지 올해 마지막 전표일, 없으면 1월 1일).
    const cur = jByYear.get(year);
    const curRows = (cur?.part.rows ?? []) as RawRow[];
    const asOf = datesOf(year).at(-1) ?? `${year}0101`;
    out[TB] = { label: jl(TB, "위하고 합계잔액시산표"), parts: { [`site-carry&search_date=${asOf}`]: { at: [at, cur?.part.at ?? ""].sort().at(-1)!, rows: trialRows(carry.opening, curRows, asOf), info: { ...info, 근거: `${info.근거} + ${year}년 전표`, 기준일: toIso(asOf), 기준일근거: "사이트 계산(작년 말 잔액 + 올해 전표)" } } } };
    selfCarried = true;
  }
  const notes: string[] = [];
  if (year !== todayYear) notes.push(`${todayYear}년 분개장에 아직 전표가 없어 ${year}년 말 기준으로 보여 줍니다.`);
  if (selfCarried) notes.push(`위하고가 아직 ${year}년으로 이월하지 않아 ${py}년 말 잔액(${py}년 초기이월 + ${py}년 전표)을 ${year}년 초기이월로 썼습니다.`);
  // 위하고 이월 전인데 작년 초기이월이나 작년 분개장이 없어 스스로 셀 수 없음: 잔액이 0부터 시작하니 알린다.
  if (year === todayYear && !isReal(curMain) && !selfCarried && jByYear.get(year)) notes.push(`${year}년 초기이월이 비어 있어 잔액을 0부터 셉니다. 위하고가 아직 이월하지 않았으면 자료 수집에서 작년 분개장과 작년 거래처별초기이월을 받아 주세요.`);
  // 새해에 쓰는 작년 분개장이 작년 안에 받은 것(확장이 옮겨 둔 것)이면 그 뒤 전표가 빠져 있을 수 있다. 12/31까지 다 받은 표시(지문기준일)가 있으면 괜찮다.
  const ly = `${+todayYear - 1}`, lj = jByYear.get(ly);
  if (lj && seoulYmd(lj.part.at) < `${todayYear}0101` && yearEndMark(lj.part.info) !== `${ly}1231`) {
    const d = seoulYmd(lj.part.at);
    notes.push(`${ly}년 분개장은 ${mdKo(d)}에 받은 것이라 그 뒤 전표가 빠져 있을 수 있습니다. 자료 수집에서 작년 분개장을 받으면 맞춰집니다.`);
  }
  return { captures: out, book: { year, todayYear, selfCarried, note: notes.join(" ") } };
}

/**
 * 작년 초기이월 + 작년 전표 → 올해 초기이월 줄(bsflist_01 모양: cd_acctit·nm_acctit·mn_amt 정상 방향 금액).
 * 자산·부채·자본만. 손익 계정이 아직 이익잉여금으로 대체되지 않았으면(마감 전) 그 합을 이월이익잉여금 줄에 더한다.
 * 거래처별로 나눌 수 있는 계정은 거래처 칸을 채운 줄로 나누고(규칙은 openingtrade.ts openingByTrade 한 곳, start = 작년 초 거래처별 잔액),
 * 계정별 거래처 값(mn_tr)도 함께 만든다(차입금 등 거래처별 잔액을 쓰는 계산용).
 */
export function carryForward(prevOpeningRows: RawRow[], prevJournalRows: RawRow[], start: TradeStart): { opening: RawRow[]; trades: Map<string, RawRow[]> } {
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
  return { opening: openingByTrade(whole, lines, null, start).rows, trades: ledgerTrades(whole, lines, null, start) };
}

/** 초기이월 줄 + 올해 전표(asOf 까지) → 시산표 줄(cd_acctit·nm_acctitpr·llp 차변 잔액·rrp 대변 잔액). */
function trialRows(opening: RawRow[], curRows: RawRow[], asOf: string): RawRow[] {
  const bal = accountBalances(normalizeOpening(opening).entries, normalizeJournal(curRows).lines, asOf);
  return [...bal].sort(([a], [b]) => a.localeCompare(b)).map(([code, b]) => ({ cd_acctit: code, nm_acctitpr: b.name, llp: b.balance > 0 ? b.balance : 0, rrp: b.balance < 0 ? -b.balance + 0 : 0 }));
}
