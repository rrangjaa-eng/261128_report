// 업무일지 「오늘」의 「지금 읽기」 줄(사용자 2026-12-30): 메일·드라이브를 어디까지 읽었는지와, 예약 작업을 지금 한 번 더 시작하는 단추.
// 시작과 두 번 누름 막기는 서버(server/inbox-run.mjs). 여기는 상태를 읽어 보이고 누르기만 한다. 새 줄은 inbox.ts 의 초안으로 온다.
import { runOpen, runReading, runUrl } from "../../../server/inbox-run.mjs";
import { isObj } from "../../../server/worklog.mjs";
import { askServer, whyFailed } from "../askServer";
import { cnt } from "../calc/money";
import { mdDot, seoulHm, seoulIso } from "../calc/util";
import { esc } from "../report/format";
import type { Source } from "./model";

/** on = 열쇠가 있어 쓸 수 있음, askedAt = 마지막으로 누른 때, url = 진행을 볼 Claude 주소. */
export interface InboxRun { on: boolean; askedAt?: string; url?: string }
export function runOf(v: unknown): InboxRun | null {
  if (!isObj(v) || typeof v.on !== "boolean") return null;
  const url = runUrl(v.url);
  return { on: v.on, ...(typeof v.askedAt === "string" && !Number.isNaN(Date.parse(v.askedAt)) ? { askedAt: v.askedAt } : {}), ...(url ? { url } : {}) };
}
export type RunState = "off" | "idle" | "reading" | "late";
export function runState(run: InboxRun | null, readAt: string | undefined, now: number): RunState {
  if (!run?.on) return "off";
  if (runReading(run.askedAt, readAt, now)) return "reading";
  return runOpen(run.askedAt, readAt) ? "late" : "idle";
}

const when = (iso: string) => `${mdDot(seoulIso(iso))} ${seoulHm(iso)}`;
export function runHtml(a: { run: InboxRun | null; readAt: string | undefined; now: number; busy: boolean; msg: string }): string {
  const { run, readAt } = a, s = runState(run, readAt, a.now), wait = a.busy || s === "reading";
  const link = run?.url && (s === "reading" || s === "late") ? ` <a class="link-btn" href="${esc(run.url)}" target="_blank" rel="noopener noreferrer">진행 보기</a>` : "";
  const say = a.busy ? "읽기를 시작하는 중입니다." : s === "reading" ? `${a.msg ? `${a.msg} ` : ""}${seoulHm(run!.askedAt)}에 시작해 읽는 중입니다. 끝나면 새 줄이 「확인할 줄」에 뜹니다.` : a.msg || (s === "late" ? `${when(run!.askedAt!)}에 시작한 읽기가 아직 끝나지 않았습니다.` : run && !run.on ? "「지금 읽기」는 열쇠를 넣으면 켜집니다." : "");
  if (!run && !readAt && !say) return "";
  return `<div class="wl-run"><p class="meta" role="status">메일·드라이브${readAt ? ` ${when(readAt)}까지 읽음` : ""}${say ? `<span class="wl-sub">${esc(say)}${link}</span>` : ""}</p>${run?.on ? `<button type="button" class="tool-btn" data-inboxrun=""${wait ? " disabled" : ""}>지금 읽기</button>` : ""}</div>`;
}

/** 누르기. msg = 그 자리에 보일 말(잘 시작했으면 빈 글). run 이 null 이면 시작하지 못함. */
export async function askRun(fetchFn: typeof fetch = askServer): Promise<{ run: InboxRun | null; msg: string }> {
  const fail = (why: string) => ({ run: null, msg: `읽기를 시작하지 못했습니다. ${why}.` });
  try {
    const r = await fetchFn("/api/worklog-inbox/run", { method: "POST", headers: { "content-type": "application/json", "x-report-save": "1" }, body: "{}" });
    const j = await r.json().catch(() => null) as { error?: string; already?: boolean; unsure?: boolean; run?: unknown } | null, run = runOf(j?.run);
    if (!r.ok || !run) return fail(j?.error ?? `서버 오류(${r.status})`);
    return { run, msg: j!.already ? "이미 읽고 있습니다." : j!.unsure ? "시작했는지 답을 받지 못했습니다. 다 읽었는지 계속 확인합니다." : "" };
  } catch (e) { return fail(whyFailed(e)); }
}
const keyOf = (x: Pick<Source, "from" | "id">) => `${x.from}|${x.id}`;
/** 다 읽은 뒤의 결과 한 줄. */
export function newLines(before: readonly Pick<Source, "from" | "id">[], after: readonly Pick<Source, "from" | "id">[]): string {
  const had = new Set(before.map(keyOf)), n = after.filter((x) => !had.has(keyOf(x))).length;
  return n ? `새 줄 ${cnt(n)}건을 「확인할 줄」에 올렸습니다.` : "새로 올릴 줄이 없었습니다.";
}
