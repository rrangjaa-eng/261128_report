// 이체 파일을 만든 기록(이 브라우저에만). 계좌번호는 남기지 않고 지급 표(sig)·거래처·금액만.
// 같은 지급을 45일 안에 다시 파일에 담으면 알린다(두 번 보내지 않게).
import { updateStored, type Backend } from "../localstore";
import type { TransferLine } from "./build";

const KEY = "transferLog";
export const TRANSFER_KEY = KEY;
const KEEP_DAYS = 400;
export const REPEAT_DAYS = 45;
/** 이 때(ISO)보다 KEEP_DAYS 앞부터 남긴다. 저장·합치기가 함께 쓴다. */
export const logCut = (at: string) => new Date(Date.parse(at) - KEEP_DAYS * 86_400_000).toISOString();

export interface LogEntry { madeAt: string; payDate: string; file: string; items: { sig: string; tradeName: string; amount: number }[] }

export async function readLog(b: Backend): Promise<LogEntry[]> {
  return readLogs(await b.get(KEY));
}

export async function addLog(b: Backend, e: LogEntry): Promise<void> {
  const cut = logCut(e.madeAt);
  await updateStored(b, KEY, readLogs, log => [...log.filter(x => x.madeAt >= cut), e]);
}

/** 저장소·클라우드에서 읽은 기록을 알려진 칸(만든 때·지급일·파일 이름·지급 표 sig/거래처/금액)만 남겨 읽는다. 계좌 같은 다른 칸은 버린다. */
export function readLogs(v: unknown): LogEntry[] {
  if (!Array.isArray(v)) return [];
  const out: LogEntry[] = [];
  for (const e of v as Record<string, unknown>[]) {
    if (!e || typeof e !== "object" || typeof e.madeAt !== "string" || typeof e.payDate !== "string" || typeof e.file !== "string" || !Array.isArray(e.items)) continue;
    const items = (e.items as Record<string, unknown>[])
      .filter((i) => !!i && typeof i === "object" && typeof i.sig === "string" && typeof i.tradeName === "string" && typeof i.amount === "number")
      .map((i) => ({ sig: i.sig as string, tradeName: i.tradeName as string, amount: i.amount as number }));
    out.push({ madeAt: e.madeAt, payDate: e.payDate, file: e.file, items });
  }
  return out;
}

/** 이 브라우저 기록과 클라우드 기록을 합친다. 파일을 만든 기록은 지우는 화면이 없고 한 번 만들면 바뀌지 않으므로, 같은 기록(만든 때+파일)은 하나로 두고 없는 것만 더한다. */
export function mergeLogs(local: LogEntry[], cloud: LogEntry[]): { merged: LogEntry[]; added: number } {
  const have = new Set(local.map((e) => `${e.madeAt}|${e.file}`));
  const add = cloud.filter((e) => !have.has(`${e.madeAt}|${e.file}`));
  const all = [...local, ...add].sort((a, b) => a.madeAt.localeCompare(b.madeAt));
  const cut = all.length ? logCut(all[all.length - 1].madeAt) : "";
  return { merged: all.filter((e) => e.madeAt >= cut), added: add.filter((e) => e.madeAt >= cut).length };
}

/** 나눈 줄은 같은 지급을 여러 줄이 함께 가지므로 지급마다 한 번만 남긴다. */
export const logItems = (lines: TransferLine[]) =>
  [...new Map(lines.flatMap((l) => l.picks.map((p) => [p.sig, { sig: p.sig, tradeName: p.tradeName, amount: p.amount }] as const))).values()];

/** 이번 줄의 지급 중 최근 days 안에 만든 파일에 이미 담긴 것 → [거래처, 금액, 예전 만든 때, 예전 파일]. */
export function repeats(log: LogEntry[], lines: TransferLine[], now: string, days = REPEAT_DAYS) {
  const from = new Date(Date.parse(now) - days * 86_400_000).toISOString();
  const out: { sig: string; tradeName: string; amount: number; madeAt: string; file: string }[] = [];
  const seen = new Set<string>();
  for (const l of lines) for (const p of l.picks) {
    if (seen.has(p.sig)) continue;
    seen.add(p.sig);
    const hit = [...log].reverse().find((e) => e.madeAt >= from && e.items.some((i) => i.sig === p.sig || (!!p.oldSig && i.sig === p.oldSig)));
    if (hit) out.push({ sig: p.sig, tradeName: p.tradeName, amount: p.amount, madeAt: hit.madeAt, file: hit.file });
  }
  return out;
}
