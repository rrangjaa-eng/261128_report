// 고객 변화(재작년 분개장도 있으면 재작년 매출을 곁들인다. 가르는 기준은 작년과 올해만): 작년과 올해 매출 거래처를 거래처 코드로 견줘 신규·계속·올해 거래 없음으로 가른다.
// 작년 분개장이 없으면 모두 신규로 보이므로 계산하지 않는다(null).
import type { JournalLine } from "./journal";
import { hasTradeCode, tradeKey } from "./keys";
import { byTrade } from "./sales";

export interface ClientGroup { n: number; now: number; before: number; /** 재작년 매출(재작년 분개장이 있을 때만). */ before2?: number; /** 매출 큰 순(올해 거래 없음은 작년 매출 순) 거래처 이름. */ names: string[] }
export interface ClientChange {
  year: string; added: ClientGroup; kept: ClientGroup; gone: ClientGroup;
  /** 재작년에만 매출이 있던 곳(재작년 분개장이 있을 때만). */
  old?: ClientGroup;
  /** 매출 합계(장부 매출 그대로) = 묶음들 + rest. */
  now: number; before: number; before2?: number;
  /** 가르지 못한 매출: 거래처 코드가 없거나, 취소가 더 커서 0보다 작은 거래처. */
  rest: { now: number; before: number; before2?: number };
}

export function clientChange(prev: JournalLine[] | null, lines: JournalLine[], year: string, to: string, prev2: JournalLine[] | null = null): ClientChange | null {
  if (!prev?.length) return null;
  const py = String(+year - 1);
  const rowsOf = (ls: JournalLine[], from: string, end: string) => byTrade(ls, from, end, "sales");
  const now = rowsOf(lines, `${year}0101`, to), before = rowsOf(prev, `${py}0101`, `${py}1231`), before2 = prev2?.length ? rowsOf(prev2, `${+year - 2}0101`, `${+year - 2}1231`) : null;
  const coded = (rs: typeof now) => new Map(rs.filter((r) => hasTradeCode(r.tradeCode) && r.amount > 0).map((r) => [tradeKey(r.tradeCode), r]));
  const a = coded(now), b = coded(before), b2 = before2 && coded(before2);
  const group = (keys: string[]): ClientGroup => ({
    n: keys.length, now: keys.reduce((s, k) => s + (a.get(k)?.amount ?? 0), 0), before: keys.reduce((s, k) => s + (b.get(k)?.amount ?? 0), 0), ...(b2 ? { before2: keys.reduce((s, k) => s + (b2.get(k)?.amount ?? 0), 0) } : {}),
    names: keys.map((k) => (a.get(k) ?? b.get(k) ?? b2?.get(k))!.tradeName),
  });
  const ak = [...a.keys()], bk = [...b.keys()];   // byTrade 가 큰 순으로 준다
  const added = group(ak.filter((k) => !b.has(k))), kept = group(ak.filter((k) => b.has(k))), gone = group(bk.filter((k) => !a.has(k)));
  const sum = (rs: typeof now) => rs.reduce((s, r) => s + r.amount, 0), n = sum(now), p = sum(before);
  const out: ClientChange = { year, added, kept, gone, now: n, before: p, rest: { now: n - added.now - kept.now, before: p - kept.before - gone.before } };
  if (!before2 || !b2) return out;
  const old = group([...b2.keys()].filter((k) => !a.has(k) && !b.has(k))), p2 = sum(before2);
  return { ...out, old, before2: p2, rest: { ...out.rest, before2: p2 - [added, kept, gone, old].reduce((s, g) => s + g.before2!, 0) } };
}
