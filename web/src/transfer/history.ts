// 이체 파일을 만든 기록(이 브라우저에만). 계좌번호는 남기지 않고 지급 표(sig)·거래처·금액만.
// 같은 지급을 45일 안에 다시 파일에 담으면 알린다(두 번 보내지 않게).
import type { Backend } from "../localstore";
import type { TransferLine } from "./build";

const KEY = "transferLog";
export const REPEAT_DAYS = 45;

export interface LogEntry { madeAt: string; payDate: string; file: string; items: { sig: string; tradeName: string; amount: number }[] }

export async function readLog(b: Backend): Promise<LogEntry[]> {
  const v = await b.get(KEY);
  return Array.isArray(v) ? (v as LogEntry[]) : [];
}

export async function addLog(b: Backend, e: LogEntry): Promise<void> {
  const cut = new Date(Date.parse(e.madeAt) - 400 * 86_400_000).toISOString();
  await b.set(KEY, [...(await readLog(b)).filter((x) => x.madeAt >= cut), e]);
}

/** 나눈 줄은 같은 지급을 여러 줄이 함께 가지므로 지급마다 한 번만 남긴다. */
export const logItems = (lines: TransferLine[]) =>
  [...new Map(lines.flatMap((l) => l.picks.map((p) => [p.sig, { sig: p.sig, tradeName: p.tradeName, amount: p.amount }] as const))).values()];

/** 이번 줄의 지급 중 최근 days 안에 만든 파일에 이미 담긴 것 → [거래처, 금액, 예전 만든 때, 예전 파일]. */
export function repeats(log: LogEntry[], lines: TransferLine[], now: string, days = REPEAT_DAYS) {
  const from = new Date(Date.parse(now) - days * 86_400_000).toISOString();
  const out: { tradeName: string; amount: number; madeAt: string; file: string }[] = [];
  const seen = new Set<string>();
  for (const l of lines) for (const p of l.picks) {
    if (seen.has(p.sig)) continue;
    seen.add(p.sig);
    const hit = [...log].reverse().find((e) => e.madeAt >= from && e.items.some((i) => i.sig === p.sig));
    if (hit) out.push({ tradeName: p.tradeName, amount: p.amount, madeAt: hit.madeAt, file: hit.file });
  }
  return out;
}
