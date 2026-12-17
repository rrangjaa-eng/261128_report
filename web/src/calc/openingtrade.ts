// 거래처별 기초 잔액: 위하고 초기이월 자료에는 거래처 칸이 없어(실제 2026-11-30: 17줄 모두 없음) 미수·미지급 잔액을 거래처별로 알 수 없었다.
// 작년 분개장(원장)에서 그 계정의 거래처별 순증감을 구해, 그 합이 초기이월 금액과 정확히 같을 때만 초기이월 줄을 거래처별 줄로 나눈다.
// (작년이 첫 회계연도라 작년 초 잔액이 0 이면 같아진다. 다르면 작년 초 잔액을 모르는 것이라 나누지 않고 그대로 둔다 = 거래처 모름.)
// 금액 합은 초기이월 그대로이고, 거래처코드가 없는 작년 줄이 있는 계정도 나누지 않는다. 이름으로 잇지 않는다.
import { inAny, openingToBalance, type CodeSet } from "./accounts";
import { parseAmount } from "./money";
import type { JournalLine, RawRow } from "./journal";
import { tradeKey } from "./keys";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
/** 거래처별로 나눠 볼 계정(앞 세 자리): 외상매출금·외상매입금·미지급금·예수금·미지급비용. */
export const OPENING_BY_TRADE: readonly CodeSet[] = ["receivable", "payable", "accrued", "withholding", "accruedExpense"];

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
 * wehagoTrades: 위하고 거래처별초기이월에서 계정마다 받은 거래처별 값(계정코드 → 줄). 있으면 이것을 먼저 쓴다(장부 값 그대로).
 * 합이 초기이월과 다르면 쓰지 않고 작년 분개장으로 나누는 방법으로 넘어간다.
 */
export function openingByTrade(openingRows: RawRow[], prevLines: JournalLine[] | null, wehagoTrades?: Map<string, RawRow[]> | null): { rows: RawRow[]; split: { account: string; trades: number; amount: number; from?: string }[]; kept: { account: string; reason: string }[] } {
  const split: { account: string; trades: number; amount: number; from?: string }[] = [], kept: { account: string; reason: string }[] = [];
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
    const more = openingByTrade(rest, prevLines);
    return { rows: [...done, ...more.rows], split: [...split, ...more.split], kept: [...kept, ...more.kept] };
  }
  if (!prevLines?.length) return { rows: openingRows, split, kept };
  // 작년 원장: 계정코드(다섯 자리) → 거래처 → 차변 − 대변
  const net = new Map<string, Map<string, { code: string; name: string; v: number }>>();
  for (const l of prevLines) {
    if (!inAny(l.account, OPENING_BY_TRADE)) continue;
    const m = net.get(l.account) ?? net.set(l.account, new Map()).get(l.account)!;
    const k = tradeKey(l.tradeCode);
    const x = m.get(k) ?? { code: l.tradeCode, name: l.tradeName, v: 0 };
    x.v += l.debit - l.credit; if (!x.name) x.name = l.tradeName;
    m.set(k, x);
  }
  const rows: RawRow[] = [];
  for (const r of openingRows) {
    const code = str(r.cd_acctit), amt = parseAmount(r.mn_amt);
    if (!inAny(code, OPENING_BY_TRADE) || tradeKey(r.cd_trade) || amt === null) { rows.push(r); continue; }
    const bal = openingToBalance(code, amt, str(r.nm_acctit)), m = net.get(code);
    if (bal === null || !m) { rows.push(r); if (m === undefined && amt) kept.push({ account: code, reason: "작년 분개장에 이 계정 행이 없음" }); continue; }
    const sum = [...m.values()].reduce((a, x) => a + x.v, 0);
    if (Math.abs(sum - bal) > 0.5) { rows.push(r); kept.push({ account: code, reason: `작년 분개장 순증감(${Math.round(sum)})이 초기이월(${Math.round(bal)})과 다름` }); continue; }
    if ((m.get("")?.v ?? 0) !== 0) { rows.push(r); kept.push({ account: code, reason: "거래처코드 없는 작년 행이 있음" }); continue; }
    const sign = bal === amt ? 1 : -1; // mn_amt 은 정상 방향 금액
    let n = 0;
    for (const [k, x] of m) {
      if (!k || Math.abs(x.v) < 0.5) continue;
      rows.push({ ...r, mn_amt: sign * x.v + 0, cd_trade: x.code, nm_trade: x.name });
      n++;
    }
    split.push({ account: code, trades: n, amount: amt, from: "작년 분개장" });
  }
  return { rows, split, kept };
}
