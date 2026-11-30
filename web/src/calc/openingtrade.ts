// 거래처별 기초 잔액: 위하고 초기이월 자료에는 거래처 칸이 없어(실제 2026-11-30: 17줄 모두 없음) 미수·미지급 잔액을 거래처별로 알 수 없었다.
// 작년 분개장(원장)에서 그 계정의 거래처별 순증감을 구해, 그 합이 초기이월 금액과 정확히 같을 때만 초기이월 줄을 거래처별 줄로 나눈다.
// (작년이 첫 회계연도라 작년 초 잔액이 0 이면 같아진다. 다르면 작년 초 잔액을 모르는 것이라 나누지 않고 그대로 둔다 = 거래처 모름.)
// 금액 합은 초기이월 그대로이고, 거래처코드가 없는 작년 줄이 있는 계정도 나누지 않는다. 이름으로 잇지 않는다.
import { groupOf, openingToBalance } from "./accounts";
import { parseAmount } from "./money";
import type { JournalLine, RawRow } from "./journal";
import { tradeKey } from "./keys";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
/** 거래처별로 나눠 볼 계정(앞 세 자리): 외상매출금·외상매입금·미지급금·예수금·미지급비용. */
export const OPENING_BY_TRADE = ["108", "251", "253", "254", "262"];

export function openingByTrade(openingRows: RawRow[], prevLines: JournalLine[] | null): { rows: RawRow[]; split: { account: string; trades: number; amount: number }[]; kept: { account: string; reason: string }[] } {
  const split: { account: string; trades: number; amount: number }[] = [], kept: { account: string; reason: string }[] = [];
  if (!prevLines?.length) return { rows: openingRows, split, kept };
  // 작년 원장: 계정코드(다섯 자리) → 거래처 → 차변 − 대변
  const net = new Map<string, Map<string, { code: string; name: string; v: number }>>();
  for (const l of prevLines) {
    if (!OPENING_BY_TRADE.includes(groupOf(l.account) ?? "")) continue;
    const m = net.get(l.account) ?? net.set(l.account, new Map()).get(l.account)!;
    const k = tradeKey(l.tradeCode);
    const x = m.get(k) ?? { code: l.tradeCode, name: l.tradeName, v: 0 };
    x.v += l.debit - l.credit; if (!x.name) x.name = l.tradeName;
    m.set(k, x);
  }
  const rows: RawRow[] = [];
  for (const r of openingRows) {
    const code = str(r.cd_acctit), amt = parseAmount(r.mn_amt);
    if (!OPENING_BY_TRADE.includes(groupOf(code) ?? "") || tradeKey(r.cd_trade) || amt === null) { rows.push(r); continue; }
    const bal = openingToBalance(code, amt, str(r.nm_acctit)), m = net.get(code);
    if (bal === null || !m) { rows.push(r); if (m === undefined && amt) kept.push({ account: code, reason: "작년 분개장에 이 계정 줄이 없음" }); continue; }
    const sum = [...m.values()].reduce((a, x) => a + x.v, 0);
    if (Math.abs(sum - bal) > 0.5) { rows.push(r); kept.push({ account: code, reason: `작년 분개장 순증감(${Math.round(sum)})이 초기이월(${Math.round(bal)})과 다름` }); continue; }
    if ((m.get("")?.v ?? 0) !== 0) { rows.push(r); kept.push({ account: code, reason: "거래처코드 없는 작년 줄이 있음" }); continue; }
    const sign = bal === amt ? 1 : -1; // mn_amt 은 정상 방향 금액
    let n = 0;
    for (const [k, x] of m) {
      if (!k || Math.abs(x.v) < 0.5) continue;
      rows.push({ ...r, mn_amt: sign * x.v + 0, cd_trade: x.code, nm_trade: x.name });
      n++;
    }
    split.push({ account: code, trades: n, amount: amt });
  }
  return { rows, split, kept };
}
