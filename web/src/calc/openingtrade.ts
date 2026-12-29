// 거래처별 기초 잔액: 위하고 초기이월 자료에는 거래처 칸이 없어(실제 2026-11-30: 17줄 모두 없음) 미수·미지급 잔액을 거래처별로 알 수 없었다.
// 작년 분개장(원장)에서 그 계정의 거래처별 순증감을 구해, 그 합이 초기이월 금액과 정확히 같을 때만 초기이월 줄을 거래처별 줄로 나눈다.
// 작년 초 거래처별 잔액(prevStart)이 있으면 거기에 더한다(작년이 첫 회계연도면 0에서 시작). 다르면 나누지 않고 그대로 둔다 = 거래처 모름.
// 2026-12-28부터 위하고에서는 계정 금액만 받는다(사용자 카드 「작년 장부로 만들기」): 모든 재무상태표 계정을 이렇게 나누고, 예전에 받아 둔 위하고 거래처 값은 합이 맞는 동안 먼저 쓴다.
// 금액 합은 초기이월 그대로이고, 거래처코드가 없는 작년 줄이 있는 계정도 나누지 않는다. 이름으로 잇지 않는다.
import { str } from "./str";
import { naturalAmount, openingToBalance } from "./accounts";
import { parseAmount } from "./money";
import type { JournalLine, RawRow } from "./journal";
import { tradeKey } from "./keys";
import { DIAG_PART } from "../profile";

/** 위하고 계정별 거래처 값(확장 0.9.7)에서 금액으로 볼 칸 후보. 실제 응답(2026-12-01)은 mn_tr. 응답 모양을 받은 뒤 확정한다: 합이 초기이월과 원 단위로 같은 칸만 쓴다. */
const TRADE_AMOUNT = ["mn_tr", "mn_amt", "mn_forw", "mn_jan", "mn_janac", "mn_bal", "mn_balance", "tot"];

/** 위하고 계정별 거래처 줄 → [{code, name, v}] (합이 amt 와 같은 금액 칸으로). 맞는 칸이 없거나 거래처코드 없는 금액 줄이 있으면 null. */
export function wehagoTradeSplit(rows: RawRow[], amt: number): { code: string; name: string; v: number }[] | null {
  const withTrade = rows.filter((r) => tradeKey(r.cd_trade));
  if (!withTrade.length) return null;
  for (const f of TRADE_AMOUNT) {
    const vals = withTrade.map((r) => parseAmount(r[f]));
    if (vals.some((v) => v === null)) continue;
    const sum = (vals as number[]).reduce((a, v) => a + v, 0);
    if (Math.abs(sum - amt) > 0.5) continue;
    // 거래처코드 없는 줄에 금액이 있으면(합계 줄이 아닌데) 나누지 않는다.
    if (rows.some((r) => !tradeKey(r.cd_trade) && (parseAmount(r[f]) ?? 0) !== 0 && Math.abs((parseAmount(r[f]) ?? 0) - amt) > 0.5)) return null;
    return withTrade.map((r, i) => ({ code: str(r.cd_trade), name: str(r.nm_trade), v: vals[i] as number })).filter((x) => Math.abs(x.v) >= 0.5);
  }
  return null;
}

/**
 * 초기이월 줄 → 거래처(tradeKey)별 잔액(차변 − 대변). 초기이월 금액을 잔액으로 바꾸는 곳은 여기 한 곳(중복 계산 묶음 8):
 * 미수·미지급·예수금·미지급비용·지급 시기 시작 잔액이 모두 이것을 쓴다. 금액을 못 읽거나 계정 편(차변·대변)을 모르는 줄은 뺀다(금액 그대로 쓰지 않음).
 * keep: 볼 계정. unknown: 거래처 칸이 없는 줄의 잔액 합. total: keep 계정 전부의 잔액 합.
 * unsure: 거래처별 금액을 모르는 계정 → 그 몫의 잔액(못 읽은 금액은 0)(거래처 칸 없는 금액이 있거나 금액을 못 읽음). 「모르는 몫이 없나」는 unknown 합이 아니라 이것으로 본다(계정끼리 부호가 달라 상쇄될 수 있다). unread: 금액을 못 읽은 줄 수.
 */
export function openingTradeBalances(rows: readonly RawRow[], keep: (code: string) => boolean): { byTrade: Map<string, { code: string; name: string; bal: number }>; unknown: number; total: number; unsure: Map<string, number>; unread: number } {
  const byTrade = new Map<string, { code: string; name: string; bal: number }>();
  const unsure = new Map<string, number>(), doubt = (code: string, v: number) => unsure.set(code, (unsure.get(code) ?? 0) + v);
  let unknown = 0, total = 0, unread = 0;
  for (const r of rows) {
    const code = str(r.cd_acctit);
    if (!keep(code)) continue;
    const amt = parseAmount(r.mn_amt);
    if (amt === null) { unread++; doubt(code, 0); continue; }
    const bal = openingToBalance(code, amt, str(r.nm_acctit));
    if (bal === null) { unread++; doubt(code, 0); continue; }
    total += bal;
    const t = tradeKey(r.cd_trade);
    if (!t) { unknown += bal; if (Math.abs(bal) > 0.5) doubt(code, bal); continue; }
    const x = byTrade.get(t) ?? byTrade.set(t, { code: str(r.cd_trade), name: str(r.nm_trade), bal: 0 }).get(t)!;
    x.bal += bal;
  }
  return { byTrade, unknown, total, unsure, unread };
}

/** 전표의 계정 → 거래처 → 순증감(차변 − 대변). start 가 있으면 그 잔액에 더한다. */
function netByTrade(lines: readonly JournalLine[], keep: (code: string) => boolean, start?: TradeStart | null): TradeStart {
  const net: TradeStart = new Map([...(start ?? [])].map(([acct, m]) => [acct, new Map([...m].map(([k, x]) => [k, { ...x }]))]));
  for (const l of lines) {
    if (!keep(l.account)) continue;
    const m = net.get(l.account) ?? net.set(l.account, new Map()).get(l.account)!;
    const k = tradeKey(l.tradeCode);
    const x = m.get(k) ?? { code: l.tradeCode, name: l.tradeName, v: 0 };
    x.v += l.debit - l.credit; if (!x.name) x.name = l.tradeName;
    m.set(k, x);
  }
  return net;
}

/** 작년 잔액이 올해 초기이월로 넘어왔나: 거래처별 이월이 있거나, 작년 증감이 거래처마다 0이라 넘어올 것이 없다. 작년에 남은 것이 있는데 이월이 비었으면 아직 이월 전이다(위하고는 1월에 한동안 그렇다). */
export const carriedOver = (openTrades: number, prevNets: Iterable<number>): boolean => openTrades > 0 || [...prevNets].every((v) => Math.abs(v) <= 0.5);

/** 올해 초 거래처별 잔액을 믿을 수 없는 계정: 모르는 몫이 있거나 아직 이월 전. 계정마다 따로 본다.
 *  chain: 작년 초 거래처별 잔액. 주면 작년 증감에 더해, 작년에 다 갚아 0원으로 넘어온 계정을 아직 이월 전으로 보지 않는다. */
export function openingGaps(rows: readonly RawRow[], prevLines: readonly JournalLine[] | null, keep: (code: string) => boolean, chain?: TradeChain | null): Set<string> {
  const out = new Set(openingTradeBalances(rows, keep).unsure.keys());
  const start = new Map([...(prevLines && chain ? chain.start : [])].filter(([acct]) => keep(acct)));
  for (const [acct, m] of netByTrade(prevLines ?? [], keep, start)) {
    if (!carriedOver(openingTradeBalances(rows, (c) => c === acct).byTrade.size, [...m.values()].map((x) => x.v))) out.add(acct);
  }
  // 작년 초 잔액이 있는데 거래처별로 모르는 계정: 작년 증감이 없었어도 넘어온 잔액이 있어야 한다. 이월이 비었으면 모르는 것이다.
  if (prevLines && chain && chain.unknown !== "all") for (const acct of chain.unknown) if (keep(acct) && !openingTradeBalances(rows, (c) => c === acct).byTrade.size) out.add(acct);
  return out;
}

/** 계정 → 거래처(tradeKey) → 잔액(차변 − 대변). */
export type TradeStart = Map<string, Map<string, { code: string; name: string; v: number }>>;

/** 계정별 거래처 값 조각의 계정코드(info.계정코드, 없으면 조각 열쇠). 「진단」 조각이거나 계정코드가 아니면 null. */
export function tradePartCode(key: string, part: { info?: Record<string, unknown> }): string | null {
  const code = String(part.info?.계정코드 ?? key).trim();
  return key === DIAG_PART || !/^\d{3,}$/.test(code) ? null : code;
}

/** 계정별 거래처 값 조각(확장 0.9.7): 조각 열쇠(또는 info.계정코드)가 계정코드. 「진단」 조각은 뺀다. 같은 계정이 여럿이면 늦게 받은 것. 없으면 null. */
export function openingTradesOf(es: [string, { at: string; rows: unknown[]; info?: Record<string, unknown> }][]): Map<string, RawRow[]> | null {
  const by = new Map<string, { at: string; rows: unknown[] }>();
  for (const [k, p] of es) {
    const code = tradePartCode(k, p);
    if (!code) continue;
    const old = by.get(code);
    if (!old || p.at > old.at) by.set(code, p);
  }
  return by.size ? new Map([...by].map(([k, p]) => [k, p.rows as RawRow[]])) : null;
}

/**
 * 어느 해 초기이월 → 거래처별로 나뉜 계정의 거래처별 잔액(차변 − 대변). 계정별 거래처 값(위하고 것 또는 ledgerTrades 가 장부로 만든 것)으로 나뉜 계정만(합이 초기이월과 같을 때).
 * 다음 해 초기이월을 「이 잔액 + 그해 전표 거래처별 증감」으로 나눌 때 쓴다(둘째 해부터는 작년 초 잔액이 0 이 아니다).
 */
export function tradeStartOf(openingRows: RawRow[], wehagoTrades: Map<string, RawRow[]> | null): TradeStart {
  const out: TradeStart = new Map();
  if (!wehagoTrades?.size) return out;
  const split = openingByTrade(openingRows, null, wehagoTrades);
  for (const { account } of split.split) {
    const m = new Map<string, { code: string; name: string; v: number }>();
    for (const [t, x] of openingTradeBalances(split.rows, (c) => c === account).byTrade) m.set(t, { code: x.code, name: x.name, v: x.bal });
    if (m.size) out.set(account, m);
  }
  return out;
}

/**
 * 어느 해 초의 거래처별 시작 잔액(start)과 그것을 모르는 계정(unknown, "all" = 전부 모름). 둘 다 아닌 계정은 0원인 것을 안다.
 * 모르는 계정은 0부터 세어 합이 같을 때만 쓰고, 다르다고 알리지 않는다(맞을 수가 없는 계정).
 */
export interface TradeChain { start: TradeStart; unknown: ReadonlySet<string> | "all" }

/**
 * before: 그해 초기이월 줄과 계정별 거래처 값. 없거나 0원 줄뿐이면(위하고 이월 전) first(그해가 첫 회계연도)일 때만 모두 0원으로 안다.
 * 거래처 없는 0원 줄(NO_TRADES)은 「거래처가 하나도 없음을 안다」이다. 줄이 없는 조각(위하고가 거래처를 관리하지 않는 계정에 준 것)은 모름이다.
 * 합이 그해 초기이월과 다른 거래처 값도 시작 잔액으로는 쓴다: 그해 초기이월이 옛것이었으면 다음 해 합이 다시 맞는다. 맞는지는 늘 다음 해 초기이월과 견줘 정한다(openingByTrade).
 */
export function tradeChainOf(before: { rows: RawRow[]; trades: Map<string, RawRow[]> | null } | null, first: boolean): TradeChain {
  if (!before?.rows.some((r) => parseAmount(r.mn_amt))) return { start: new Map(), unknown: first ? new Set() : "all" };
  const start = tradeStartOf(before.rows, before.trades);
  for (const r of before.rows) {
    const code = str(r.cd_acctit), ps = before.trades?.get(code), sign = openingToBalance(code, 1, str(r.nm_acctit));
    if (start.has(code) || !ps?.length || !sign || ps.some((x) => parseAmount(x.mn_tr) === null || (!tradeKey(x.cd_trade) && parseAmount(x.mn_tr) !== 0))) continue;
    start.set(code, new Map(ps.filter((x) => tradeKey(x.cd_trade)).map((x) => [tradeKey(x.cd_trade), { code: str(x.cd_trade), name: str(x.nm_trade), v: sign * parseAmount(x.mn_tr)! }])));
  }
  return { start, unknown: new Set(before.rows.filter((r) => parseAmount(r.mn_amt) !== 0 && !start.has(str(r.cd_acctit))).map((r) => str(r.cd_acctit))) };
}
/** 그해 초 거래처별 잔액을 아는 계정인가(0원인 것을 아는 것 포함). */
export const isKnown = (chain: TradeChain, acct: string) => chain.unknown !== "all" && !chain.unknown.has(acct);

/** 거래처별로 나누지 않은 계정과 까닭. diff: 작년 장부로 더한 거래처별 합(ledger)이 초기이월(opening)과 다른 것(차변 − 대변). 거래처코드 없는 줄이 있거나 작년 초 거래처별 잔액을 모르는 계정에는 없다(bookOpeningByTrade). */
export interface KeptOpening { account: string; reason: string; diff?: { ledger: number; opening: number } }

/**
 * wehagoTrades: 위하고 거래처별초기이월에서 계정마다 받은 거래처별 값(계정코드 → 줄). 있으면 이것을 먼저 쓴다(장부 값 그대로).
 * 합이 초기이월과 다르면 쓰지 않고 작년 분개장으로 나누는 방법으로 넘어간다.
 * prevStart: 작년 초 거래처별 잔액(tradeStartOf). 있으면 작년 순증감에 더한다(작년이 첫 해가 아니어도 나눌 수 있게).
 */
export function openingByTrade(openingRows: RawRow[], prevLines: JournalLine[] | null, wehagoTrades?: Map<string, RawRow[]> | null, prevStart?: TradeStart | null): { rows: RawRow[]; split: { account: string; trades: number; amount: number; from?: string }[]; kept: KeptOpening[] } {
  const split: { account: string; trades: number; amount: number; from?: string }[] = [], kept: KeptOpening[] = [];
  if (wehagoTrades?.size) {
    const rest: RawRow[] = [], done: RawRow[] = [];
    for (const r of openingRows) {
      const code = str(r.cd_acctit), amt = parseAmount(r.mn_amt), wt = wehagoTrades.get(code);
      if (!wt || tradeKey(r.cd_trade) || amt === null) { rest.push(r); continue; }
      const xs = wehagoTradeSplit(wt, amt);
      if (!xs) { rest.push(r); kept.push({ account: code, reason: "위하고 계정별 거래처 값의 합이 초기이월과 다름" }); continue; }
      for (const x of xs) done.push({ ...r, mn_amt: x.v + 0, cd_trade: x.code, nm_trade: x.name });
      split.push({ account: code, trades: xs.length, amount: amt, from: "위하고" });
    }
    const more = openingByTrade(rest, prevLines, null, prevStart);
    return { rows: [...done, ...more.rows], split: [...split, ...more.split], kept: [...kept, ...more.kept] };
  }
  // 작년 분개장이 없으면(null) 나누지 않는다. 받았는데 전표가 한 줄도 없으면 작년 초 거래처별 잔액이 그대로 이어진 것이다(그 잔액을 모르면 나눌 것이 없다).
  if (!prevLines || (!prevLines.length && !prevStart?.size)) return { rows: openingRows, split, kept };
  // 작년 원장: 계정코드(다섯 자리) → 거래처 → 차변 − 대변. 초기이월에 있는 계정을 모두 본다.
  const codes = new Set(openingRows.map((r) => str(r.cd_acctit)));
  const net = netByTrade(prevLines, (c) => codes.has(c), prevStart);
  const rows: RawRow[] = [];
  for (const r of openingRows) {
    const code = str(r.cd_acctit), amt = parseAmount(r.mn_amt);
    if (tradeKey(r.cd_trade) || amt === null) { rows.push(r); continue; }
    const bal = openingToBalance(code, amt, str(r.nm_acctit)), m = net.get(code);
    if (bal === null) { rows.push(r); continue; }
    if (!m) { rows.push(r); if (amt) kept.push({ account: code, reason: "작년 분개장에 이 계정 행이 없음", diff: { ledger: 0, opening: bal } }); continue; }
    if ((m.get("")?.v ?? 0) !== 0) { rows.push(r); kept.push({ account: code, reason: "거래처코드 없는 작년 행이 있음" }); continue; }
    const sum = [...m.values()].reduce((a, x) => a + x.v, 0);
    if (Math.abs(sum - bal) > 0.5) { rows.push(r); kept.push({ account: code, reason: `작년 분개장 순증감(${Math.round(sum)})이 초기이월(${Math.round(bal)})과 다름`, diff: { ledger: sum, opening: bal } }); continue; }
    const xs = naturalTrades(m, code, str(r.nm_acctit));
    for (const x of xs) rows.push({ ...r, mn_amt: x.v, cd_trade: x.code, nm_trade: x.name });
    split.push({ account: code, trades: xs.length, amount: amt, from: "작년 분개장" });
  }
  return { rows, split, kept };
}

/** 거래처별 잔액(차변 − 대변) → 정상 방향 금액(합계가 0원인 계정도 방향을 안다), 0원 거래처는 뺀다(zeros 면 남긴다). */
function naturalTrades(m: ReadonlyMap<string, { code: string; name: string; v: number }>, acct: string, name: string, zeros = false): { code: string; name: string; v: number }[] {
  const sign = naturalAmount(acct, 1, name) ?? 1;
  return [...m].filter(([k, x]) => k && (zeros || Math.abs(x.v) >= 0.5)).map(([, x]) => ({ ...x, v: sign * x.v + 0 }));
}

/** 장부에 줄이 없어 거래처별 잔액이 모두 0원인 것을 안다는 표시 줄. 줄을 비워 두면 「모름」과 구별되지 않아 다음 해에 어긋남 알림이 멈춘다. */
const NO_TRADES: RawRow = { cd_trade: "", nm_trade: "", mn_tr: 0 };

/**
 * 장부로 만든 계정별 거래처 값(위하고 조각과 같은 꼴: cd_trade·nm_trade·mn_tr 정상 방향 금액). 합이 맞는 조각(have)이 이미 있는 계정은 빼고 준다.
 * 다음 해 초기이월을 나눌 때 시작 잔액이 되므로 해마다 이어 간다(calc/yearview.ts openingAt, 확장은 해가 바뀔 때 작년 자리에 함께 보관).
 * 작년 초 잔액을 아는데 합만 초기이월과 다른 계정도 준다: 그해에는 합이 달라 쓰이지 않고 알리며, 다음 해 시작 잔액으로만 쓴다(tradeChainOf).
 */
export function ledgerTrades(openingRows: RawRow[], prevLines: JournalLine[], have: Map<string, RawRow[]> | null, chain: TradeChain): Map<string, RawRow[]> {
  const { split, kept } = openingByTrade(openingRows, prevLines, have, chain.start);
  const differs = new Set(kept.filter((k) => k.diff && isKnown(chain, k.account)).map((k) => k.account));
  const codes = new Set([...split.filter((x) => x.from === "작년 분개장" && x.trades).map((x) => x.account), ...differs]);
  const net = netByTrade(prevLines, (c) => codes.has(c), chain.start), out = new Map<string, RawRow[]>();
  for (const r of openingRows) {
    const code = str(r.cd_acctit), m = codes.has(code) ? net.get(code) : null;
    // 합이 다른 계정은 0원 거래처도 남긴다: 빠지면 다음 해에 0원인 것을 「모름」으로 보아 알림이 멈춘다.
    const xs = m ? naturalTrades(m, code, str(r.nm_acctit), differs.has(code)) : [];
    if (xs.length) out.set(code, xs.map((x) => ({ cd_trade: x.code, nm_trade: x.name, mn_tr: x.v })));
    else if (differs.has(code)) out.set(code, [NO_TRADES]);
  }
  return out;
}

/** 거래처별 시작 잔액(tradeStartOf)을 초기이월 줄 꼴(계정·거래처·정상 방향 금액)로. 작년 거래처별 계산(작년 미수 등)에 초기이월로 넣을 때 쓴다. */
export function tradeStartRows(start: TradeStart): RawRow[] {
  const out: RawRow[] = [];
  for (const [acct, m] of start) for (const t of m.values()) out.push({ cd_acctit: acct, cd_trade: t.code, nm_trade: t.name, mn_amt: naturalAmount(acct, t.v) ?? t.v });
  return out;
}

/**
 * 거래처별 시작 잔액(start)이 초기이월의 그 계정들(pick)을 모두 나눴나. 0원 아닌 계정이 하나라도 빠졌으면 false.
 * 빠진 계정을 시작 잔액 0으로 보면, 작년 초 잔액을 받은 입금·낸 지급이 작년 새 매출·매입을 지운 것처럼 셈해진다.
 */
export function tradeStartCovers(openingRows: RawRow[], start: TradeStart, pick: (acct: string) => boolean): boolean {
  return openingRows.every((r) => {
    const code = str(r.cd_acctit), amt = parseAmount(r.mn_amt);
    return !pick(code) || !amt || start.has(code);
  });
}

/**
 * 올해 초기이월을 거래처별로 나눈 줄 — 대표 보고(fromCalc)와 결산(closing/build·taxes)이 이 한 함수로 같은 값을 쓴다.
 * inp: inputsFromCaptures 결과(초기이월 전체·계정별 거래처 값·작년 초 거래처별 잔액), prevLines: 작년 분개장.
 * 작년 초 거래처별 잔액을 모르는 계정은 합이 같을 수 없으므로 「합이 다름」(diff)으로 보지 않는다.
 */
export function bookOpeningByTrade(inp: { openingAllRows?: RawRow[] | null; openingTrades?: Map<string, RawRow[]> | null; tradeChain?: TradeChain }, prevLines: JournalLine[] | null) {
  const chain = inp.tradeChain ?? tradeChainOf(null, false), r = openingByTrade(inp.openingAllRows ?? [], prevLines, inp.openingTrades, chain.start);
  return { ...r, kept: r.kept.map((k) => (k.diff && !isKnown(chain, k.account) ? { account: k.account, reason: "작년 초 거래처별 잔액을 모름" } : k)) };
}
