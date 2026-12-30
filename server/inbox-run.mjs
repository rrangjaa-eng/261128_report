// 업무일지 「지금 읽기」(사용자 2026-12-30 「메일과 드라이브를 읽어오는 것도 내가 추가로 버튼을 눌러서」):
// 메일·드라이브를 읽는 Claude 예약 작업(docs/worklog-inbox.md) 하나를 지금 한 번 더 시작하게 한다. 서버가 메일·드라이브를 직접 읽지 않고, 보내는 자료도 없다.
// 열쇠(INBOX_RUN_KEY)는 그 작업을 시작하는 것만 된다. 화면으로 내보내지 않는다.
// 시작하기 전에 버킷 worklog/inbox-ask.json 에 누른 때를 먼저 적는다: 두 번 누르거나 두 기기에서 눌러도 한 번만 시작하고, 새로고침해도 읽는 중인지 안다.
import { INBOX, isObj, makeJsonStore } from "./worklog.mjs";

export const ASK = "worklog/inbox-ask.json";
/** 누른 뒤 이만큼 지나도 다 읽지 못했으면 다시 누를 수 있다. */
export const RUN_WAIT = 20 * 60_000;
const FIRE_WAIT = 15_000;   // 화면이 기다리는 30초(web/src/askServer.ts) 안에 답한다

const time = (v) => (typeof v === "string" ? Date.parse(v) : NaN);
/** 누른 때 뒤로 끝까지 읽은 적이 없나(readAt = 예약 작업이 시작한 시각, 끝나야 적힘). */
export const runOpen = (askedAt, readAt) => !Number.isNaN(time(askedAt)) && !(time(readAt) >= time(askedAt));
/** 아직 읽는 중으로 볼 때인가(서버와 화면이 함께 씀). */
export const runReading = (askedAt, readAt, now) => runOpen(askedAt, readAt) && now - time(askedAt) < RUN_WAIT;
/** 진행을 볼 수 있는 Claude 주소만. */
export const runUrl = (v) => { try { const u = new URL(String(v)); return u.origin === "https://claude.ai" ? u.href : ""; } catch { return ""; } };

const WHY = {
  400: "Claude 예약 작업이 시작을 받지 않습니다. 작업이 멈춰 있는지 확인하세요",
  401: "예약 작업을 시작하는 열쇠가 맞지 않습니다. 열쇠를 새로 만들어 넣어야 합니다",
  404: "Claude 예약 작업을 찾지 못했습니다. 작업을 지웠거나 새로 만들었는지 확인하세요",
  429: "Claude 사용 한도에 걸렸습니다. 잠시 뒤 다시 누르세요",
};
WHY[403] = WHY[401];

export function makeInboxRun({ bucket, token, key, routine, fetchFn = globalThis.fetch, now = () => new Date() }) {
  const on = !!(key && routine);
  const ask = makeJsonStore({ bucket, token, fetchFn, name: ASK, max: 10_000, valid: (v) => isObj(v) && v.version === 1, what: "읽기 요청" });
  const inbox = makeJsonStore({ bucket, token, fetchFn, name: INBOX, what: "메일·드라이브 초안" });
  const runOf = (d) => { const url = runUrl(d?.url); return { on: true, ...(Number.isNaN(time(d?.askedAt)) ? {} : { askedAt: d.askedAt, ...(url ? { url } : {}) }) }; };
  const write = (v, gen) => ask.put(JSON.stringify({ version: 1, ...v }), gen);

  return {
    /** 쓸 수 있는지, 마지막으로 누른 때와 진행 주소. */
    async state() {
      if (!on) return { on: false };
      return runOf((await ask.get()).data);
    },
    /** → {status: 200, run, already?(이미 읽는 중), unsure?(시작됐는지 모름)} | {status, error} */
    async start() {
      if (!on) return { status: 503, error: "예약 작업을 시작하는 열쇠가 아직 없습니다" };
      const [was, box] = await Promise.all([ask.get(), inbox.get()]);
      if (was.status !== 200) return { status: 502, error: "저장 칸을 읽지 못했습니다. 잠시 뒤 다시 누르세요" };
      if (runReading(was.data?.askedAt, box.data?.readAt, now().getTime())) return { status: 200, already: true, run: runOf(was.data) };
      const askedAt = now().toISOString(), mark = await write({ askedAt }, was.generation);
      if (mark.status === 409) return { status: 200, already: true, run: runOf(mark.data) };
      if (mark.status !== 200) return { status: 502, error: "저장 칸에 적지 못했습니다. 잠시 뒤 다시 누르세요" };
      let r;
      try {
        r = await fetchFn(`https://api.anthropic.com/v1/claude_code/routines/${encodeURIComponent(routine)}/fire`, {
          method: "POST", headers: { authorization: `Bearer ${key}`, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: "{}",
          redirect: "error", signal: AbortSignal.timeout(FIRE_WAIT) });
      } catch { return { status: 200, unsure: true, run: { on: true, askedAt } }; }   // 시작됐을 수 있으므로 적은 때를 그대로 둔다
      if (!r.ok) {
        await write({}, mark.generation);
        return { status: 502, error: WHY[r.status] ?? "Claude 쪽에서 시작하지 못했습니다. 잠시 뒤 다시 누르세요" };
      }
      const run = runOf({ askedAt, url: (await r.json().catch(() => ({})))?.claude_code_session_url });
      if (run.url) await write({ askedAt, url: run.url }, mark.generation);   // 못 적어도 읽기는 이미 시작됐다(진행 주소만 빠짐)
      return { status: 200, run };
    },
  };
}
