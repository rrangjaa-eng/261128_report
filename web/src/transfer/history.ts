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

export async function addLog(b: Backend, ...es: LogEntry[]): Promise<void> {
  await updateStored(b, KEY, readLogs, log => mergeLogs(log, es).merged);
}

/** 나눈 줄은 같은 지급을 여러 줄이 함께 가지므로 지급마다 한 번만 남긴다. all = 그날 지급 모두: 구분되지 않는 같은 지급이 몇 건 가운데 하나였는지(of)도 남긴다. */
export const logItems = (lines: TransferLine[], all: readonly TransferPick[] = lines.flatMap((l) => l.picks)) => {
  const of = (p: TransferPick) => new Set(all.filter((q) => payoutGroup(q.key) === payoutGroup(p.key)).map((q) => q.key)).size;
  return [...new Map(lines.flatMap((l) => l.picks.map((p) => [p.sig, { sig: p.sig, tradeName: p.tradeName, amount: p.amount, of: of(p) }] as const))).values()];
};

/** 최근 45일 안에 만든 기록, 새것부터. */
const recentLog = (log: LogEntry[], now: string) => log.filter((e) => Date.parse(e.madeAt) >= Date.parse(now) - REPEAT_DAYS * 86_400_000).reverse();

/** 서로 구분되지 않는 같은 지급 한 묶음. made = 만든 줄의 차례, of = 마지막 기록을 만들 때의 건수. */
interface Same { rows: Map<string, TransferPick>; made: Set<number>; of?: number }
/** 건수가 줄었으면 만든 것부터 출금돼 자금계획에서 없어진 것으로 보고, 남은 줄에 차례를 다시 매긴다. */
function shrinkTo(g: Same, n: number) {
  if (g.of !== undefined && n < g.of) g.made = new Set(Array.from({ length: Math.max(0, g.made.size - (g.of - n)) }, (_, i) => i + 1));
  g.of = n;
}

/** 그 지급일(payDate)에 낼 지급(picks) 가운데 그날 파일에 같은 금액으로 들어 있지 않은 수. 다른 지급일의 파일은 나눠 내는 다른 회차일 수 있어 만든 것으로 세지 않는다(만들 때 repeats 가 알린다).
 *  서로 구분되지 않는 같은 지급은 만든 줄을 빼고 세고, 같은 지급을 두 번 만든 기록은 한 번만 센다. all = 제외한 것까지 그날 지급 모두(건수가 줄었는지는 이것으로 본다).
 *  자금항목이 적히지 않은 기록은 항목만 다른 지급 모두와 맞지만, 기록 한 건은 지급 한 건에만 짝짓는다. */
export function notMade(log: LogEntry[], picks: readonly TransferPick[], now: string, payDate: string, all: readonly TransferPick[] = picks): number {
  const byGroup = new Map<string, Same>();
  for (const p of [...all, ...picks]) { const g = payoutGroup(p.key); (byGroup.get(g) ?? byGroup.set(g, { rows: new Map(), made: new Set() }).get(g)!).rows.set(p.key, p); }
  const groups = [...byGroup.values()];
  // 건수를 적지 않던 예전 기록도 둘째 건이면 적어도 두 건은 있었다(적어도: 이것으로는 건수를 올리기만 하고 줄었다고 보지 않는다). 첫째 건은 몇 건이었는지 알 수 없어(항목만 다른 지급에도 「…:1」이 붙는다) 그대로 둔다.
  const fits = recentLog(log, now).reverse().filter((e) => e.payDate === payDate)
    .flatMap((e) => e.items.map((i) => ({ nth: payoutNth(i.sig), of: i.of, to: groups.filter((g) => [...g.rows.values()].some((p) => matchesPayout(p, i.sig))) })));
  // 한 지급만 가리키는 기록부터 만든 차례대로 짝짓는다. 여럿에 맞는 기록은 이미 짝지은 것과 같은 지급일 수 있으면 더 세지 않는다.
  for (const { nth, of, to } of fits.sort((a, b) => a.to.length - b.to.length)) {
    const one = to.length === 1 ? to[0]! : null;
    if (one && of) shrinkTo(one, of);
    else if (one && nth > 1) one.of = Math.max(one.of ?? 0, nth);
    if (!to.some((g) => g.made.has(nth))) to[0]?.made.add(nth);
  }
  for (const g of groups) shrinkTo(g, g.rows.size);
  return new Set(picks.filter((p) => !byGroup.get(payoutGroup(p.key))!.made.has(payoutNth(p.key))).map((p) => p.key)).size;
}

/** was = 지난 파일에 담긴 금액(같은 전표인데 금액이 다를 때만). making = 서버에 먼저 적혔지만 파일을 만든 것이 확인되지 않음. */
export interface Repeat { sig: string; tradeName: string; amount: number; madeAt: string; file: string; was?: number; making?: true }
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
    if (hit) { out.push({ ...base, madeAt: hit.madeAt, file: hit.file, ...(hit.making ? { making: true as const } : {}) }); continue; }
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
