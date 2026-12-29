// 확장 배경: 직접 연 화면은 요청서만 저장(8-5), 확장 창·사이트에 마지막 수집 결과(8-1·8-15), 끝나면 알림(8-16), 자료를 지우면 기록도 지움. 문제 분석 2026-12-29 묶음 8.
import { describe, it, expect, vi, afterEach } from "vitest";
import { COLLECT_LOG } from "../src/runlog.js";

async function boot(state = {}) {
  vi.resetModules();
  let onMsg, onExt;
  const notes = [];
  globalThis.chrome = {
    runtime: { getManifest: () => ({ version: "0" }), getPlatformInfo: () => {}, onMessage: { addListener: (f) => { onMsg = f; } }, onMessageExternal: { addListener: (f) => { onExt = f; } } },
    storage: { local: { get: async (k) => (typeof k === "string" ? { [k]: structuredClone(state[k]) } : structuredClone(state)), set: async (v) => { Object.assign(state, structuredClone(v)); }, remove: async () => {} }, onChanged: { addListener: () => {} } },
    action: { setBadgeText: async () => {}, setTitle: async () => {} },
    notifications: { create: (id, o) => { notes.push({ id, ...o }); } },
    tabs: { query: async () => [], create: async () => ({ id: 7 }), remove: async () => {}, onRemoved: { addListener: () => {} }, onUpdated: { addListener: () => {} } },
    windows: { remove: async () => {}, onRemoved: { addListener: () => {} } },
  };
  await import("../src/background.js");
  await new Promise((r) => setTimeout(r, 0));
  const send = (m) => new Promise((ok) => { onMsg(m, { tab: { id: 1 } }, ok); });
  const sendExt = (m) => new Promise((ok) => { onExt(m, {}, ok); });
  return { send, sendExt, state, notes };
}
afterEach(() => { delete globalThis.chrome; });

describe("본인이 직접 연 위하고 화면", () => {
  it.each(["wehago_journal", "wehago_trial_balance", "wehago_plan", "wehago_plan_detail", "wehago_loans", "wehago_fixed_assets"])("%s: 기간·조건이 다른 조회가 모아 둔 자료에 섞이지 않게 저장하지 않는다", async (source) => {
    const { send, state } = await boot({ captures: {} });
    expect((await send({ type: "captured", source, key: "k", rows: [{ a: 1 }] })).ok).toBe(true);
    expect(state.captures).toEqual({});
  });
});

const last = { plan: { at: "2026-12-29T01:00:00Z", state: "못 함", note: "로그인" } };
const run = { startedAt: "2026-12-29T00:59:00Z", finishedAt: "2026-12-29T01:00:00Z", steps: [{ id: "plan", label: "위하고 자금계획", state: "못 함", note: "로그인" }] };

it("확장이 다시 시작한 뒤에도 사이트가 묻는 상태에 마지막 수집을 답한다", async () => {
  const { sendExt } = await boot({ [COLLECT_LOG]: { run, last } });
  expect(await sendExt({ type: "status" })).toMatchObject({ ok: true, running: false, finishedAt: run.finishedAt, steps: run.steps, last });
});
it("확장 창에 자료마다 받은 때와 마지막 수집 결과를 준다", async () => {
  const { send } = await boot({ captures: { wehago_plan: { label: "x", at: "2026-12-20T00:00:00Z", parts: { a: { at: "2026-12-20T00:00:00Z", rows: [{}, {}] } } } }, [COLLECT_LOG]: { run, last } });
  expect((await send({ type: "summary" })).wehago_plan).toMatchObject({ rows: 2, at: "2026-12-20T00:00:00Z" });
  expect(await send({ type: "lastRun" })).toMatchObject({ steps: run.steps });
});
it("모은 자료를 지우면 수집 기록도 지운다", async () => {
  const { send, sendExt } = await boot({ captures: {}, [COLLECT_LOG]: { run, last } });
  await send({ type: "clear" });
  expect(await sendExt({ type: "status" })).toMatchObject({ steps: [], last: {} });
});
it("수집이 끝나면 컴퓨터 알림으로 결과를 알린다", async () => {
  const { sendExt, notes } = await boot({});
  await sendExt({ type: "collect", only: ["plan"] });   // 위하고 화면이 없어 바로 못 함
  await vi.waitFor(() => expect(notes).toHaveLength(1));
  expect(notes[0].title).toContain("1가지를 받지 못했습니다");
  expect(notes[0].message).toContain("위하고 자금계획");
});
