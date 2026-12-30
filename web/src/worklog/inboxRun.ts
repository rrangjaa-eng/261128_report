// 업무일지 「오늘」의 「지금 읽기」 줄(사용자 2026-12-30): 메일·드라이브를 어디까지 읽었는지와, 예약 작업을 지금 한 번 더 시작하는 단추.
// 시작과 두 번 누름 막기는 서버(server/inbox-run.mjs). 여기는 상태를 읽어 보이고 누르기만 한다. 새 줄은 inbox.ts 의 초안으로 온다.
import { RUN_WAIT, runUrl } from "../../../server/inbox-run.mjs";
import { isObj } from "../../../server/worklog.mjs";
import { askServer, whyFailed } from "../askServer";
import { say } from "../calc/how";
import { cnt } from "../calc/money";
import { mdDot, seoulHm, seoulIso } from "../calc/util";
import { esc } from "../report/format";
import type { Source } from "./model";

const STATES = ["idle", "reading", "late"] as const;
/** on = 열쇠가 있어 쓸 수 있음, state = 서버가 정한 상태(late: 기다리는 시간이 지남), askedAt = 마지막으로 누른 때, url = 진행을 볼 Claude 주소. */
export interface InboxRun { on: boolean; state: (typeof STATES)[number]; askedAt?: string; url?: string }
export function runOf(v: unknown): InboxRun | null {
  if (!isObj(v) || typeof v.on !== "boolean") return null;
  const url = runUrl(v.url), state = v.on ? STATES.find((s) => s === v.state) : "idle";
  if (!state) return null;
  return { on: v.on, state, ...(typeof v.askedAt === "string" && !Number.isNaN(Date.parse(v.askedAt)) ? { askedAt: v.askedAt } : {}), ...(url ? { url } : {}) };
}

type Line = Pick<Source, "from" | "id">;
/** 화면이 들고 있는 것. wait = 끝나기를 기다리는 읽기를 누른 때, before = 그 읽기를 시작한 뒤 처음 본 줄(새 줄을 세는 기준). */
export interface Watch { run: InboxRun | null; msg: string; wait: string | null; before: readonly string[] | null }
export const NO_WATCH: Watch = { run: null, msg: "", wait: null, before: null };
const keysOf = (xs: readonly Line[]) => xs.map((x) => `${x.from}|${x.id}`);

/** 누른 결과를 받았을 때. 시작하지 못했으면 기다리던 것을 버리고 까닭만 남긴다. */
export const applyAsk = (w: Watch, r: { run: InboxRun | null; msg: string }): Watch => ({ run: r.run ?? w.run, msg: r.msg, wait: r.run?.askedAt ?? null, before: null });
/** 초안을 새로 읽었을 때(x = null: 못 읽음). 상태를 모르면 앞 상태를 그대로 두고 계속 기다린다. */
export function runStep(w: Watch, x: { run?: InboxRun | undefined; items: readonly Line[]; readAt?: string | undefined } | null, now: number): Watch {
  const run = x?.run;
  if (!x || !run) return w.run?.state === "reading" && w.run.askedAt && now - Date.parse(w.run.askedAt) >= RUN_WAIT ? { ...w, run: { ...w.run, state: "late" }, msg: "" } : w;
  if (run.state === "reading") {
    const same = w.wait !== null && w.wait === run.askedAt;
    return { run, msg: same ? w.msg : "", wait: run.askedAt ?? null, before: (same && w.before) || keysOf(x.items) };
  }
  if (run.state === "late") {
    const next = { ...w, run, msg: w.run?.state === "reading" ? "" : w.msg };
    return w.wait || w.msg ? next : { ...next, wait: run.askedAt ?? null, before: keysOf(x.items) };   // 늦어진 뒤에 연 창도 끝나면 알린다
  }
  if (!w.wait) return { ...w, run };
  const done = !!x.readAt && Date.parse(x.readAt) >= Date.parse(w.wait);   // 누른 때가 지워진 것(시작 실패)은 다 읽은 것이 아니다
  return { run, msg: done ? newLines(w.before, keysOf(x.items)) : "", wait: null, before: null };
}
/** 다시 볼 때까지(ms). 읽는 중이면 20초, 늦어지면 1분마다. 누른 지 두 시간이 넘으면 그만 본다(null). */
export const lookAgain = (w: Watch, now: number): number | null => (!w.wait || now - Date.parse(w.wait) > 120 * 60_000 ? null : w.run?.state === "late" ? 60_000 : 20_000);
/** 다 읽은 뒤의 결과 한 줄. */
function newLines(before: readonly string[] | null, after: readonly string[]): string {
  if (!before) return "다 읽었습니다.";
  const had = new Set(before), n = after.filter((k) => !had.has(k)).length;
  return n ? `새 줄 ${cnt(n)}건을 「확인할 줄」에 올렸습니다.` : "새로 올릴 줄이 없었습니다.";
}

const when = (iso: string) => `${mdDot(seoulIso(iso))} ${seoulHm(iso)}`;
export function runHtml({ run, msg }: Watch, readAt: string | undefined, busy: boolean): string {
  const s = run?.on ? run.state : null, at = run?.askedAt;
  const link = run?.url && (s === "reading" || s === "late") ? ` <a class="link-btn" href="${esc(run.url)}" target="_blank" rel="noopener noreferrer">진행 보기</a>` : "";
  const text = busy ? "읽기를 시작하는 중입니다."
    : msg ? msg
    : s === "reading" ? `${at ? `${seoulHm(at)}에 시작해 ` : ""}읽는 중입니다. 끝나면 새 줄이 「확인할 줄」에 뜹니다.`
    : s === "late" ? `${at ? `${when(at)}에 시작한 ` : ""}읽기가 아직 끝나지 않았습니다.`
    : run && !run.on ? "「지금 읽기」는 열쇠를 넣으면 켜집니다." : "";
  if (!run && !readAt && !text) return "";
  return `<div class="wl-run"><div class="meta" role="status">메일·드라이브${readAt ? ` ${when(readAt)}까지 읽음` : ""}${text ? `<div class="wl-sub">${say(text)}${link}</div>` : ""}</div>${run?.on ? `<button type="button" class="tool-btn" data-inboxrun=""${busy || s === "reading" ? " disabled" : ""}>지금 읽기</button>` : ""}</div>`;
}

/** 누르기. msg = 그 자리에 보일 말(잘 시작했으면 빈 글). run 이 null 이면 시작하지 못함. */
export async function askRun(fetchFn: typeof fetch = askServer): Promise<{ run: InboxRun | null; msg: string }> {
  const fail = (why: string) => ({ run: null, msg: `읽기를 시작하지 못했습니다. ${why}.` });
  try {
    const r = await fetchFn("/api/worklog-inbox/run", { method: "POST", headers: { "content-type": "application/json", "x-report-save": "1" }, body: "{}" });
    const j = await r.json().catch(() => null) as { error?: string; unsure?: boolean; run?: unknown } | null, run = runOf(j?.run);
    if (!r.ok || !run) return { ...fail(j?.error ?? `서버 오류(${r.status})`), run };
    return { run, msg: j!.unsure ? "시작했는지 답을 받지 못했습니다. 다 읽었는지 계속 확인합니다." : "" };
  } catch (e) { return fail(whyFailed(e)); }
}
