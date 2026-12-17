// 받을 돈(외상매출금)·줄 돈(외상매입금·미지급금). 초기이월 + 분개장.
// 미수 경과일: 거래처마다 먼저 난 매출부터 들어온 돈으로 지운다(먼저 들어온 돈은 작년 잔액부터).
import { cnt, parseAmount, wonT } from "./money";
import { inAny, inGroup, openingToBalance, TRADE_PAYABLES, type Group } from "./accounts";
import type { JournalLine, RawRow } from "./journal";
import { daysBetween, lineId } from "./util";
import { evIso, type CheckResult, type Evidence } from "./checks";
import { NO_TRADE, tradeKey } from "./keys";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const EPS = 1e-6;

export interface OpenItem { date: string | null; amount: number; ageDays: number | null; evidence: string }
/** 다 받은 매출 한 건: 매출일 → 마지막으로 지운 입금일. */
export interface SettledItem { date: string; paidOn: string; days: number; amount: number }
export interface TradeReceivable {
  tradeCode: string; tradeName: string; balance: number; open: OpenItem[];
  /** 올해 다 받은 매출(날짜를 아는 것만). 입금 습관(collection.ts)에 쓴다. */
  settled: SettledItem[];
  /** 이번 해 매출보다 더 들어와 작년(거래처 모름) 잔액 회수로 본 금액. */
  lastYearCollected: number;
}
export interface Receivables {
  trades: TradeReceivable[];
  /** 거래처를 모르는 작년 잔액(초기이월에 거래처 칸이 없을 때). 초기이월 자료가 없으면 null. */
  lastYearUnknown: number | null;
  accountBalance: number | null;
  check: CheckResult;
}

interface OpeningByTrade { total: number; byTrade: Map<string, { code: string; name: string; amount: number }>; unknown: number }

/** 초기이월 원문 중 그 묶음 계정 줄. 거래처 칸(cd_trade)이 있으면 거래처별, 없으면 거래처 모름. */
function openingFor(rows: RawRow[], g: Group): OpeningByTrade {
  const o: OpeningByTrade = { total: 0, byTrade: new Map(), unknown: 0 };
  for (const r of rows) {
    const code = str(r.cd_acctit);
    if (!inGroup(code, g)) continue;
    const amt = parseAmount(r.mn_amt);
    if (amt === null) continue;
    const bal = openingToBalance(code, amt, str(r.nm_acctit));
    if (bal === null) continue;
    const natural = g === "receivable" ? bal : -bal; // 정상 방향 금액
    o.total += natural;
    const t = tradeKey(r.cd_trade); // 자료마다 앞 0 개수가 달라 tradeKey 로 맞춘다
    if (t) { const x = o.byTrade.get(t) ?? { code: str(r.cd_trade), name: str(r.nm_trade), amount: 0 }; x.amount += natural; o.byTrade.set(t, x); }
    else o.unknown += natural;
  }
  return o;
}

const inc = (l: JournalLine) => Math.max(l.debit, 0) + Math.max(-l.credit, 0);
const dec = (l: JournalLine) => Math.max(l.credit, 0) + Math.max(-l.debit, 0);
const byDate = (a: JournalLine, b: JournalLine) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) || (inc(b) > 0 ? 1 : 0) - (inc(a) > 0 ? 1 : 0);

/**
 * 거래처의 작년 말 잔액(올해 초기이월 amount)이 작년 어느 매출에서 남은 것인지 작년 분개장으로 찾는다.
 * 작년 초 잔액 = amount − 작년 늘어남 + 작년 줄어듦(그 거래처 것만)으로 거꾸로 구해, 그 잔액부터 먼저 지운다.
 * 남은 줄의 합은 늘 amount 와 같다(금액은 초기이월 그대로, 날짜만 붙임). 재작년 이전 몫은 날짜 없음으로 남는다.
 */
function datedOpening(amount: number, prev: JournalLine[], code: string, asOf: string): OpenItem[] {
  const sorted = [...prev].sort(byDate);
  const start = amount - sorted.reduce((s, l) => s + inc(l) - dec(l), 0);
  const queue: OpenItem[] = [];
  if (start > EPS) queue.push({ date: null, amount: start, ageDays: null, evidence: `op:${code}` });
  let credit = start < -EPS ? -start : 0;
  for (const l of sorted) {
    if (inc(l) > EPS) queue.push({ date: l.date, amount: inc(l), ageDays: daysBetween(l.date, asOf), evidence: lineId(l) });
    credit += dec(l);
    while (credit > EPS && queue.length) {
      const q = queue[0]!;
      const use = Math.min(q.amount, credit);
      q.amount -= use; credit -= use;
      if (q.amount <= EPS) queue.shift();
    }
  }
  // 작년 줄만으로 설명이 안 되면(남은 지울 돈이 있음 = 자료가 서로 안 맞음) 짐작하지 않고 날짜 없음 그대로.
  const sum = queue.reduce((s, q) => s + q.amount, 0);
  if (credit > EPS || Math.abs(sum - amount) > 0.5) return [{ date: null, amount, ageDays: null, evidence: `op:${code}` }];
  return queue;
}

/**
 * 외상매출금(가정 5 receivable) 거래처별 잔액과 경과일, asOf(YYYYMMDD) 기준. 점검 7 포함.
 * prevLines(작년 분개장 1/1~12/31 전부, 있으면): 초기이월 잔액에 작년 매출일을 붙인다. 잔액·합계는 바뀌지 않는다.
 */
export function receivables(lines: JournalLine[], openingRows: RawRow[] | null, asOf: string, prevLines: JournalLine[] | null = null): Receivables {
  const prevBy = new Map<string, JournalLine[]>();
  for (const l of prevLines ?? []) {
    if (!inGroup(l.account, "receivable")) continue;
    const k = tradeKey(l.tradeCode);
    if (k) (prevBy.get(k) ?? prevBy.set(k, []).get(k)!).push(l);
  }
  const op = openingRows ? openingFor(openingRows, "receivable") : null;
  // 묶는 열쇠는 tradeKey(앞 0 뗀 코드), 보이는 코드는 처음 본 원문 그대로.
  const by = new Map<string, { code: string; name: string; lines: JournalLine[] }>();
  for (const l of lines) {
    if (l.date > asOf || !inGroup(l.account, "receivable")) continue;
    const k = tradeKey(l.tradeCode);
    const x = by.get(k) ?? { code: k ? l.tradeCode : "", name: k ? l.tradeName : NO_TRADE, lines: [] };
    if (!x.name) x.name = l.tradeName;
    x.lines.push(l); by.set(k, x);
  }
  for (const [k, v] of op?.byTrade ?? []) if (!by.has(k)) by.set(k, { code: v.code, name: v.name, lines: [] });

  const trades: TradeReceivable[] = [];
  let collectedUnknown = 0;
  for (const [key, x] of by) {
    const code = x.code;
    // 같은 날은 매출(늘어남) 먼저. 음수 차변은 줄어듦, 음수 대변은 늘어남으로 본다.
    const sorted = [...x.lines].sort(byDate);
    const queue: OpenItem[] = [];
    const lastYear = op?.byTrade.get(key)?.amount ?? 0;
    if (lastYear > EPS) queue.push(...(prevBy.has(key) ? datedOpening(lastYear, prevBy.get(key)!, code, asOf) : [{ date: null, amount: lastYear, ageDays: null, evidence: `op:${code}` }]));
    // 거래처 작년 잔액이 음수(선수)면 뒤 매출을 먼저 지울 돈으로 들고 간다.
    let credit = lastYear < -EPS ? -lastYear : 0, extra = 0;
    const settled: SettledItem[] = [];
    const orig = new Map<OpenItem, number>(queue.map((q) => [q, q.amount]));
    for (const l of sorted) {
      if (inc(l) > EPS) { const q = { date: l.date, amount: inc(l), ageDays: daysBetween(l.date, asOf), evidence: lineId(l) }; queue.push(q); orig.set(q, q.amount); }
      const paying = dec(l) > EPS;
      credit += dec(l);
      while (credit > EPS && queue.length) {
        const q = queue[0]!;
        const use = Math.min(q.amount, credit);
        q.amount -= use; credit -= use;
        if (q.amount <= EPS) {
          queue.shift();
          if (paying && q.date) settled.push({ date: q.date, paidOn: l.date, days: daysBetween(q.date, l.date), amount: orig.get(q) ?? 0 });
        }
      }
      // 지울 매출이 없는데 들어온 돈 → 작년(거래처 모름) 잔액 회수로 본다(가정).
      if (credit > EPS) { extra += credit; credit = 0; }
    }
    collectedUnknown += extra;
    const balance = queue.reduce((s, q) => s + q.amount, 0);
    trades.push({ tradeCode: code, tradeName: x.name, balance: balance + 0, open: queue, settled, lastYearCollected: extra });
  }
  trades.sort((a, b) => b.balance - a.balance);

  const id = "receivables", title = "거래처별 미수 합";
  const tradeTable = { title: `거래처 ${cnt(trades.length)}곳`, heads: ["거래처코드", "거래처", "남은 매출 건", "미수 잔액(원)"], rows: trades.map((t) => [t.tradeCode, t.tradeName, String(t.open.length), t.balance] as (string | number)[]) };
  if (!op) {
    return { trades, lastYearUnknown: null, accountBalance: null, check: { id, title, status: "unknown", detail: "초기이월 자료가 없어 외상매출금 잔액과 맞춰 볼 수 없습니다.", evidence: { facts: [["초기이월", "없음"], ["기준일", evIso(asOf)]], tables: [tradeTable] } } };
  }
  const lastYearUnknown = op.unknown - collectedUnknown + 0;
  // 맞춰 볼 숫자는 따로 셈: 초기이월 합 + 분개장 차변 − 대변.
  const accountBalance = op.total + lines.filter((l) => l.date <= asOf && inGroup(l.account, "receivable")).reduce((s, l) => s + l.debit - l.credit, 0) + 0;
  const sum = trades.reduce((s, t) => s + t.balance, 0) + lastYearUnknown;
  const evidence: Evidence = {
    facts: [["견준 것", "거래처별 미수 합 + 작년 잔액 중 거래처 모르는 몫 = 외상매출금 잔액(초기이월 + 분개장 차변 − 대변)"], ["기준일", evIso(asOf)], ["외상매출금 잔액", wonT(accountBalance, "모름")], ["초기이월 합", wonT(op.total, "모름")], ["거래처 합", wonT(sum - lastYearUnknown, "모름")], ["작년 잔액 중 거래처 모름(남은 것)", wonT(lastYearUnknown, "모름")], ["차이", wonT(sum - accountBalance, "모름")]],
    tables: [tradeTable],
  };
  let check: CheckResult;
  if (Math.abs(sum - accountBalance) > EPS) check = { id, title, status: "fail", detail: `거래처 합(${sum})이 외상매출금 잔액(${accountBalance})과 다릅니다.`, evidence };
  else if (lastYearUnknown < -EPS) check = { id, title, status: "fail", detail: `작년 잔액보다 ${-lastYearUnknown} 더 회수된 것으로 나옵니다. 거래처 칸이나 계정 분류를 확인해야 합니다.`, evidence };
  else check = { id, title, status: "ok", detail: `거래처 ${cnt(trades.length)}곳 합과 작년 잔액(거래처 미확인)을 더하면 외상매출금 잔액과 같습니다.`, evidence };
  return { trades, lastYearUnknown, accountBalance, check };
}

/** 외상매입금·미지급금 거래처별 잔액(대변−차변). 0 은 빼고 큰 것부터. */
export function payables(lines: JournalLine[], openingRows: RawRow[] | null, asOf: string): { trades: { tradeCode: string; tradeName: string; balance: number }[]; total: number; unknownOpening: number | null } {
  const m = new Map<string, { tradeCode: string; tradeName: string; balance: number }>();
  const add = (code: string, name: string, v: number) => {
    const k = tradeKey(code);
    const x = m.get(k) ?? { tradeCode: k ? code : "", tradeName: k ? name : NO_TRADE, balance: 0 };
    x.balance += v; if (!x.tradeName) x.tradeName = name; m.set(k, x);
  };
  let unknownOpening: number | null = null;
  if (openingRows) {
    unknownOpening = 0;
    for (const g of TRADE_PAYABLES) {
      const o = openingFor(openingRows, g);
      for (const [, v] of o.byTrade) add(v.code, v.name, v.amount);
      unknownOpening += o.unknown;
    }
  }
  for (const l of lines) {
    if (l.date > asOf || !inAny(l.account, TRADE_PAYABLES)) continue;
    add(l.tradeCode, l.tradeName, l.credit - l.debit);
  }
  const trades = [...m.values()].filter((t) => Math.abs(t.balance) > EPS).sort((a, b) => b.balance - a.balance);
  return { trades, total: trades.reduce((s, t) => s + t.balance, 0) + (unknownOpening ?? 0), unknownOpening };
}

/**
 * 입금 습관(지난 1년, collection.ts)용: 작년 분개장으로 센 거래처별 「다 받은 매출」을 올해 것 앞에 붙인다(연도 넘어갈 때 점검 13번).
 * 1월엔 올해 다 받은 매출이 거의 없어 습관이 비었다. 잔액·남은 매출(open)은 올해 것 그대로, 작년에만 있던 거래처는 잔액 0.
 * 올해 계산이 작년 매출일을 붙여 지운 것(작년 말 잔액 → 올해 입금)은 올해 settled 에 있고, 작년 settled 는 작년 안 입금만이라 겹치지 않는다.
 */
export function withPriorSettled(trades: TradeReceivable[], prior: TradeReceivable[] | null): TradeReceivable[] {
  if (!prior?.length) return trades;
  const keyOf = (t: TradeReceivable) => tradeKey(t.tradeCode) || t.tradeCode;
  const past = new Map<string, TradeReceivable>();
  for (const t of prior) if (t.settled.length) past.set(keyOf(t), t);
  if (!past.size) return trades;
  const out = trades.map((t) => { const p = past.get(keyOf(t)); return p ? { ...t, settled: [...p.settled, ...t.settled] } : t; });
  const seen = new Set(trades.map(keyOf));
  for (const [k, p] of past) if (!seen.has(k)) out.push({ tradeCode: p.tradeCode, tradeName: p.tradeName, balance: 0, open: [], settled: p.settled, lastYearCollected: 0 });
  return out;
}
