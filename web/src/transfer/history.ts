// 이체 파일을 만든 기록(브라우저와 백업 공통). 계좌번호는 남기지 않고 지급 표(sig)·거래처·금액만.
// 같은 지급을 45일 안에 다시 파일에 담으면 알린다(두 번 보내지 않게).
import { updateStored, type Backend } from "../localstore";
import { tradeKey } from "../calc/keys";
import { matchesPayout, payoutGroup, payoutNth, voucherOfSig } from "../payouts/keys";
import type { TransferLine, TransferPick } from "./build";

import { readLogs, mergeLogs, type LogEntry } from "../../../server/transfer-ledger.mjs";
export { readLogs, mergeLogs, logCut, type LogEntry } from "../../../server/transfer-ledger.mjs";

const KEY = "transferLog";
export const TRANSFER_KEY = KEY;
export const REPEAT_DAYS = 45;

export async function readLog(b: Backend): Promise<LogEntry[]> {
  return readLogs(await b.get(KEY));
}

export async function addLog(b: Backend, e: LogEntry): Promise<void> {
  await updateStored(b, KEY, readLogs, log => mergeLogs(log, [e]).merged);
}

/** 나눈 줄은 같은 지급을 여러 줄이 함께 가지므로 지급마다 한 번만 남긴다. */
export const logItems = (lines: TransferLine[]) =>
  [...new Map(lines.flatMap((l) => l.picks.map((p) => [p.sig, { sig: p.sig, tradeName: p.tradeName, amount: p.amount }] as const))).values()];

/** 최근 45일 안에 만든 기록, 새것부터. */
const recentLog = (log: LogEntry[], now: string) => log.filter((e) => Date.parse(e.madeAt) >= Date.parse(now) - REPEAT_DAYS * 86_400_000).reverse();

/** 만든 파일에 같은 금액으로 들어 있지 않은 지급 수. 서로 구분되지 않는 같은 지급은 낼 건수에서 기록에 든 건수를 뺀다(두 번 만든 같은 지급은 한 번만 셈). */
export function notMade(log: LogEntry[], picks: readonly TransferPick[], now: string): number {
  const stored = [...new Set(recentLog(log, now).flatMap((e) => e.items.map((i) => i.sig)))];
  const groups = new Map<string, Map<string, TransferPick>>();
  for (const p of picks) { const g = payoutGroup(p.key); (groups.get(g) ?? groups.set(g, new Map()).get(g)!).set(p.key, p); }
  let n = 0;
  for (const g of groups.values()) { const ps = [...g.values()]; n += Math.max(0, ps.length - new Set(stored.filter((sig) => ps.some((p) => matchesPayout(p, sig))).map(payoutNth)).size); }
  return n;
}

/** was = 지난 파일에 담긴 금액(같은 전표인데 금액이 다를 때만). */
export interface Repeat { sig: string; tradeName: string; amount: number; madeAt: string; file: string; was?: number }
/** 이번 줄의 지급 중 최근 45일 안에 만든 파일에 이미 담긴 것. 똑같은 지급이 없으면 같은 전표가 다른 금액으로 담겼는지도 본다(2026-12-29 문제 분석 2-3).
 *  rows = 지금 자금계획의 지급 모두: 한 전표를 나눠 낸 다른 줄로 담긴 것은 이 줄의 옛 금액으로 보지 않는다. */
export function repeats(log: LogEntry[], lines: readonly (Partial<TransferLine> & { picks: TransferPick[] })[], now: string, rows: readonly TransferPick[] = lines.flatMap((l) => l.picks)): Repeat[] {
  const recent = recentLog(log, now);
  const out: Repeat[] = [];
  const seen = new Set<string>();
  for (const l of lines) for (const p of l.picks) {
    if (seen.has(p.sig)) continue;
    seen.add(p.sig);
    const base = { sig: p.sig, tradeName: p.tradeName, amount: p.amount };
    const hit = recent.find((e) => e.items.some((i) => matchesPayout(p, i.sig)));
    if (hit) { out.push({ ...base, madeAt: hit.madeAt, file: hit.file }); continue; }
    if (!p.legacy?.startsWith("ref:")) continue;
    for (const e of recent) {
      const was = e.items.find((i) => i.amount !== p.amount && voucherOfSig(i.sig) === p.legacy && !rows.some((q) => matchesPayout(q, i.sig)));
      if (was) { out.push({ ...base, madeAt: e.madeAt, file: e.file, was: was.amount }); break; }
    }
  }
  return out;
}

/** 지급 표(sig)의 거래처코드(tradeKey). 세 꼴: 원전표 ref:코드-날짜순번@금액 · 원전표 없음 row:날짜:코드:… · 2026-12-17 전 날짜|코드|…. 겹친 지급은 part: 안에 앞의 꼴이 들어 있다. */
export function tradeOfSig(sig: string): string {
  const s = sig.startsWith("part:") ? decodeURIComponent(sig.split(":")[1]!) : sig;
  return tradeKey((s.startsWith("ref:") ? /^ref:([^-@]+)-/.exec(s)?.[1] : s.startsWith("row:") ? s.split(":")[2] : s.split("|")[1]) ?? "");
}
/** 거래처코드(tradeKey) → 만든 파일에서 가장 늦은 지급일(YYYYMMDD). before 를 주면 그 날보다 앞선 것만. */
export function lastSent(log: LogEntry[], before = "99999999"): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of log) if (e.payDate < before) for (const i of e.items) {
    const k = tradeOfSig(i.sig);
    if (k && e.payDate > (out.get(k) ?? "")) out.set(k, e.payDate);
  }
  return out;
}
