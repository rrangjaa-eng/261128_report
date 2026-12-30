// 업무일지 「지금 읽기」(사용자 2026-12-30 「메일과 드라이브를 읽어오는 것도 내가 추가로 버튼을 눌러서」):
// 메일·드라이브를 읽는 Claude 예약 작업(docs/worklog-inbox.md) 하나를 지금 한 번 더 시작하게 한다. 서버가 메일·드라이브를 직접 읽지 않고, 단추로 시작했다는 말(FIRE_TEXT)만 보낸다.
// 열쇠(INBOX_RUN_KEY)는 그 작업을 시작하는 것만 된다. 화면으로 내보내지 않는다.
// 시작하기 전에 버킷 worklog/inbox-ask.json 에 누른 때를 먼저 적는다: 두 번 누르거나 두 기기에서 눌러도 한 번만 시작하고, 새로고침해도 읽는 중인지 안다.
import { INBOX, isObj, makeJsonStore } from "./worklog.mjs";

export const ASK = "worklog/inbox-ask.json";
/** 누른 뒤 이만큼 지나도 다 읽지 못했으면 다시 누를 수 있다. */
export const RUN_WAIT = 20 * 60_000;
/** 작업에 함께 보내는 말. 이것이 없으면 작업은 지시문에 적힌 정기 시각에 시작한 줄 안다(2026-12-30 결과 글에 「정기 실행」이라고 적음). */
export const FIRE_TEXT = "업무일지 「지금 읽기」 단추로 시작했습니다(08:20·18:40 정기 실행이 아닙니다). 할 일은 같습니다.";
const FIRE_WAIT = 15_000;   // 화면이 기다리는 30초(web/src/askServer.ts) 안에 답한다

const time = (v) => (typeof v === "string" ? Date.parse(v) : NaN);
/** 누른 때 뒤로 끝까지 읽은 적이 없나(readAt = 예약 작업이 시작한 시각, 끝나야 적힘). */
const runOpen = (askedAt, readAt) => !Number.isNaN(time(askedAt)) && !(time(readAt) >= time(askedAt));
/** idle(누를 수 있음) | reading(읽는 중) | late(기다리는 시간이 지남, 다시 누를 수 있음). 서버 시계로 정해 화면에 준다(기기 시계가 달라도 같게). */
export const runState = (askedAt, readAt, now) => (!runOpen(askedAt, readAt) ? "idle" : Math.abs(now - time(askedAt)) < RUN_WAIT ? "reading" : "late");
/** 진행을 볼 수 있는 Claude 주소만. */
export const runUrl = (v) => { try { const u = new URL(String(v)); return u.origin === "https://claude.ai" ? u.href : ""; } catch { return ""; } };

const WHY = {
  400: "Claude 예약 작업이 시작을 받지 않습니다. 작업이 멈춰 있는지 확인하세요",
  401: "예약 작업을 시작하는 열쇠가 맞지 않습니다. 열쇠를 새로 만들어 넣어야 합니다",
  403: "이 Claude 계정에 예약 작업을 바깥에서 시작할 권한이 없습니다. Claude 설정을 확인하세요",
  404: "Claude 예약 작업을 찾지 못했습니다. 작업을 지웠거나 새로 만들었는지 확인하세요",
  429: "Claude 사용 한도에 걸렸습니다. 잠시 뒤 다시 누르세요",
};
const UNSURE = (s) => s > 500 && s !== 503;   // 500·503 은 시작하지 못했다는 답(공식 문서), 502·504 등은 중간에서 끊긴 답이라 시작됐는지 모른다
const nap = (ms) => new Promise((ok) => setTimeout(ok, ms));

export function makeInboxRun({ bucket, token, key: rawKey, routine, fetchFn = globalThis.fetch, now = () => new Date() }) {
  const key = rawKey?.trim(), on = !!(key && routine);
  const ask = makeJsonStore({ bucket, token, fetchFn, name: ASK, max: 10_000, valid: (v) => isObj(v) && v.version === 1, what: "읽기 요청" });
  const inbox = makeJsonStore({ bucket, token, fetchFn, name: INBOX, what: "메일·드라이브 초안" });
  const runOf = (d, readAt) => { const url = runUrl(d?.url); return { on: true, state: runState(d?.askedAt, readAt, now().getTime()), ...(Number.isNaN(time(d?.askedAt)) ? {} : { askedAt: d.askedAt, ...(url ? { url } : {}) }) }; };
  const write = (v, gen) => ask.put(JSON.stringify({ version: 1, ...v }), gen);
  /** 시작하지 못했을 때 적은 때를 지운다(안 지우면 읽는 중으로 남아 누를 수 없다). 지웠으면 true. */
  async function clear(gen) {
    for (let i = 0; i < 3; i++) {
      if (i) await nap(300);
      const r = await write({}, gen);
      if (r.status === 200 || r.status === 409) return true;   // 409 = 앞 번에 지워졌는데 답만 끊겼거나 다른 기기가 새로 적음
    }
    return false;
  }

  return {
    /** 쓸 수 있는지, 지금 상태, 마지막으로 누른 때와 진행 주소. readAt = 초안 칸에 적힌 다 읽은 때. 적어 둔 것을 못 읽으면 null(모름). */
    async state(readAt) {
      if (!on) return { on: false };
      const r = await ask.get();
      return r.status === 200 ? runOf(r.data, readAt) : null;
    },
    /** → {status: 200, run, already?(이미 읽는 중), unsure?(시작됐는지 모름)} | {status, error, run?(적은 때를 못 지워 아직 누를 수 없음)} */
    async start() {
      if (!on) return { status: 503, error: "예약 작업을 시작하는 열쇠가 아직 없습니다" };
      const [was, box] = await Promise.all([ask.get(), inbox.get()]);
      if (was.status !== 200 || box.status !== 200) return { status: 502, error: "저장 칸을 읽지 못했습니다. 잠시 뒤 다시 누르세요" };
      const readAt = box.data?.readAt, already = (d) => { const run = runOf(d, readAt); return run.state === "reading" ? { status: 200, already: true, run } : null; };
      const busy = already(was.data);
      if (busy) return busy;
      const askedAt = now().toISOString(), mine = { askedAt, id: globalThis.crypto.randomUUID() };
      let mark = await write(mine, was.generation);
      if (mark.status !== 200) {   // 다른 기기가 먼저 적었거나, 적혔는데 답만 끊겼을 수 있다: 내가 적은 것이면 이어서 시작
        const cur = mark.status === 409 ? mark : await ask.get();
        if (cur.data?.id === mine.id) mark = { status: 200, generation: cur.generation };
        else { const other = already(cur.data); if (other) return other; }
      }
      if (mark.status !== 200) return { status: 502, error: "저장 칸에 적지 못했습니다. 잠시 뒤 다시 누르세요" };
      const unsure = () => ({ status: 200, unsure: true, run: runOf(mine, readAt) });   // 시작됐을 수 있으므로 적은 때를 그대로 둔다
      let r;
      try {
        r = await fetchFn(`https://api.anthropic.com/v1/claude_code/routines/${encodeURIComponent(routine)}/fire`, {
          method: "POST", headers: { authorization: `Bearer ${key}`, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ text: FIRE_TEXT }),
          redirect: "error", signal: AbortSignal.timeout(FIRE_WAIT) });
      } catch { return unsure(); }
      if (!r.ok) {
        console.error(`메일·드라이브 지금 읽기: Claude 답 ${r.status}`);
        if (UNSURE(r.status)) return unsure();
        const why = WHY[r.status] ?? "Claude 쪽에서 시작하지 못했습니다. 잠시 뒤 다시 누르세요";
        if (await clear(mark.generation)) return { status: 502, error: why };
        return { status: 502, error: `${why}. 단추는 ${RUN_WAIT / 60_000}분 뒤에 다시 켜집니다`, run: runOf(mine, readAt) };
      }
      const run = runOf({ askedAt, url: (await r.json().catch(() => ({})))?.claude_code_session_url }, readAt);
      if (run.url) await write({ ...mine, url: run.url }, mark.generation);   // 못 적어도 읽기는 이미 시작됐다(진행 주소만 빠짐)
      return { status: 200, run };
    },
  };
}
