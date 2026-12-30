// 고객 변화(재작년 분개장도 있으면 재작년 매출을 곁들인다. 가르는 기준은 작년과 올해만): 작년과 올해 매출 거래처를 거래처 코드로 견줘 신규·계속·올해 거래 없음으로 가른다.
// 작년 분개장이 없으면 모두 신규로 보이므로 계산하지 않는다(null).
import type { JournalLine } from "./journal";
import { hasTradeCode, tradeKey } from "./keys";
import { byTrade } from "./sales";

/** 거래처 한 곳의 해별 매출. */
export interface ClientRow { code: string; name: string; now: number; before: number; before2?: number }
export interface ClientGroup { n: number; now: number; before: number; /** 재작년 매출(재작년 분개장이 있을 때만). */ before2?: number; /** 매출 큰 순(올해 거래 없음은 작년 매출 순) 거래처 이름. */ names: string[]; /** 거래처별 줄(names 와 같은 순). 줄 합 = now·before·before2. */ rows: ClientRow[] }
export interface ClientChange {
  year: string; added: ClientGroup; kept: ClientGroup; gone: ClientGroup;
  /** 재작년에만 매출이 있던 곳(재작년 분개장이 있을 때만). */
  old?: ClientGroup;
  /** 매출 합계(장부 매출 그대로) = 묶음들 + rest. */
  now: number; before: number; before2?: number;
  /** 가르지 못한 매출: 거래처 코드가 없거나, 취소가 더 커서 0보다 작은 거래처. */
  rest: { now: number; before: number; before2?: number; rows: ClientRow[] };
}

export function clientChange(prev: JournalLine[] | null, lines: JournalLine[], year: string, to: string, prev2: JournalLine[] | null = null): ClientChange | null {
  if (!prev?.length) return null;
  const py = String(+year - 1);
  const rowsOf = (ls: JournalLine[], from: string, end: string) => byTrade(ls, from, end, "sales");
  const now = rowsOf(lines, `${year}0101`, to), before = rowsOf(prev, `${py}0101`, `${py}1231`), before2 = prev2?.length ? rowsOf(prev2, `${+year - 2}0101`, `${+year - 2}1231`) : null;
  const coded = (rs: typeof now) => new Map(rs.filter((r) => hasTradeCode(r.tradeCode) && r.amount > 0).map((r) => [tradeKey(r.tradeCode), r]));
  const a = coded(now), b = coded(before), b2 = before2 && coded(before2);
  type Of = Map<string, (typeof now)[number]>;
  const rowsIn = (keys: string[], x: Of, y: Of, z: Of | null) => keys.map((k): ClientRow => {
    const r = (x.get(k) ?? y.get(k) ?? z?.get(k))!;
    return { code: r.tradeCode, name: r.tradeName, now: x.get(k)?.amount ?? 0, before: y.get(k)?.amount ?? 0, ...(z ? { before2: z.get(k)?.amount ?? 0 } : {}) };
  });
  const group = (keys: string[]): ClientGroup => {
    const rows = rowsIn(keys, a, b, b2);
    return { n: keys.length, now: rows.reduce((s, r) => s + r.now, 0), before: rows.reduce((s, r) => s + r.before, 0), ...(b2 ? { before2: rows.reduce((s, r) => s + r.before2!, 0) } : {}), names: rows.map((r) => r.name), rows };
  };
  // 묶음에 넣지 못한 줄: 그해 줄 가운데 위 표(a·b·b2)에 없는 것.
  const left = (rs: typeof now, used: Of): Of => new Map(rs.filter((r) => !used.has(tradeKey(r.tradeCode))).map((r) => [tradeKey(r.tradeCode), r]));
  const la = left(now, a), lb = left(before, b), lb2 = before2 && b2 && left(before2, b2);
  const restRows = rowsIn([...new Set([...la.keys(), ...lb.keys(), ...(lb2?.keys() ?? [])])], la, lb, lb2);
  const ak = [...a.keys()], bk = [...b.keys()];   // byTrade 가 큰 순으로 준다
  const added = group(ak.filter((k) => !b.has(k))), kept = group(ak.filter((k) => b.has(k))), gone = group(bk.filter((k) => !a.has(k)));
  const sum = (rs: typeof now) => rs.reduce((s, r) => s + r.amount, 0), n = sum(now), p = sum(before);
  const out: ClientChange = { year, added, kept, gone, now: n, before: p, rest: { now: n - added.now - kept.now, before: p - kept.before - gone.before, rows: restRows } };
  if (!before2 || !b2) return out;
  const old = group([...b2.keys()].filter((k) => !a.has(k) && !b.has(k))), p2 = sum(before2);
  return { ...out, old, before2: p2, rest: { ...out.rest, before2: p2 - [added, kept, gone, old].reduce((s, g) => s + g.before2!, 0) } };
}
