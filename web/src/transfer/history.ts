// 이체 파일을 만든 기록(브라우저와 백업 공통). 계좌번호는 남기지 않고 지급 표(sig)·거래처·금액만.
// 같은 지급을 45일 안에 다시 파일에 담으면 알린다(두 번 보내지 않게).
import { updateStored, type Backend } from "../localstore";
import { tradeKey } from "../calc/keys";
import { matchesPayout } from "../payouts/keys";
import type { TransferLine } from "./build";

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

/** 이번 줄의 지급 중 최근 days 안에 만든 파일에 이미 담긴 것 → [거래처, 금액, 예전 만든 때, 예전 파일]. */
export function repeats(log: LogEntry[], lines: TransferLine[], now: string, days = REPEAT_DAYS) {
  const from = Date.parse(now) - days * 86_400_000;
  const recent = log.filter(e => Date.parse(e.madeAt) >= from).reverse();
  const out: { sig: string; tradeName: string; amount: number; madeAt: string; file: string }[] = [];
  const seen = new Set<string>();
  for (const l of lines) for (const p of l.picks) {
    if (seen.has(p.sig)) continue;
    seen.add(p.sig);
    const hit = recent.find((e) => e.items.some((i) => matchesPayout(p, i.sig)));
    if (hit) out.push({ sig: p.sig, tradeName: p.tradeName, amount: p.amount, madeAt: hit.madeAt, file: hit.file });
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
