// 평소 조회 자료 저장이 실패하면 「성공」으로 답하지 않고 확장 단추에 「!」로 알린다(점검 7단계, 2026-12-16).
import { describe, it, expect, vi } from "vitest";

async function boot(setImpl, getImpl = async () => ({})) {
  vi.resetModules();
  let onMsg, onExt;
  const badge = { text: "", title: "" };
  globalThis.chrome = {
    runtime: { getManifest: () => ({ version: "0" }), onMessage: { addListener: (f) => { onMsg = f; } }, onMessageExternal: { addListener: (f) => { onExt = f; } } },
    storage: { local: { get: getImpl, set: setImpl, remove: async () => {} }, onChanged: { addListener: () => {} } },
    action: { setBadgeText: async ({ text }) => { badge.text = text; }, setTitle: async ({ title }) => { badge.title = title; } },
    tabs: { onRemoved: { addListener: () => {} }, onUpdated: { addListener: () => {} } },
    windows: { onRemoved: { addListener: () => {} } },
  };
  await import("../src/background.js");
  await new Promise((r) => setTimeout(r, 0));
  const send = (m) => new Promise((ok) => { if (!onMsg(m, { tab: { id: 1 } }, ok)) { /* 바로 답함 */ } });
  const sendExt = (m) => new Promise((ok) => { onExt(m, {}, ok); });
  return { send, sendExt, badge };
}
const msg = { type: "captured", source: "intranet_payment_details", key: "k", rows: [{ a: 1 }] };

describe("평소 조회 자료 저장", () => {
  it("저장이 실패하면 ok:false 와 까닭을 답하고 확장 단추에 「!」", async () => {
    const { send, badge } = await boot(async () => { throw new Error("QUOTA_BYTES"); });
    const r = await send(msg);
    expect(r).toEqual({ ok: false, error: "QUOTA_BYTES" });
    expect(badge.text).toBe("!");
    expect(badge.title).toContain("QUOTA_BYTES");
  });
  it("다음 저장이 되면 「!」를 지운다", async () => {
    let fail = true;
    const { send, badge } = await boot(async () => { if (fail) throw new Error("잠깐 실패"); });
    await send(msg);
    expect(badge.text).toBe("!");
    fail = false;
    expect(await send(msg)).toEqual({ ok: true });
    expect(badge.text).toBe("");
  });
});

// 2026-12-23 실제: 거래처로 검색한 화면·쪽만 넘겨 본 화면이 모아 둔 올해 목록의 같은 쪽을 덮어 프로젝트 10건·지급요청 6건이 빠졌다.
describe("본인이 직접 연 인트라넷 목록 화면", () => {
  it.each(["intranet_projects", "intranet_payments"])("%s: 저장하지 않아 모아 둔 목록을 덮지 않는다", async (source) => {
    const saved = [];
    const { send } = await boot(async (v) => { saved.push(v); });
    const r = await send({ type: "captured", source, key: "page=1", rows: [{ 번호: "1" }], selects: [{ name: "gyear", value: "2026", options: [{ value: "2026", text: "2026" }] }] });
    expect(r.ok).toBe(true);
    expect(saved.filter((v) => v.captures)).toEqual([]);
  });
  it("지급 요청서 보기는 요청마다 따로 두므로 그대로 저장한다", async () => {
    const saved = [];
    const { send } = await boot(async (v) => { saved.push(v); });
    await send({ type: "captured", source: "intranet_payment_details", key: "pro_num=1&quo_num=2&cmd=check", rows: [{ a: 1 }] });
    expect(Object.keys(saved.at(-1).captures.intranet_payment_details.parts)).toEqual(["pro_num=1&quo_num=2&cmd=check"]);
  });
});

// 사후 검토(2026-12-17): 기억한 회사 번호를 못 읽으면 「회사 없음」으로 보아 다른 회사 확인이 꺼지던 것 → 받지 않고 알린다.
describe("기억한 위하고 회사 번호를 못 읽으면", () => {
  it("받은 응답을 저장하지 않고 까닭을 답하며, 다음에 다시 읽는다", async () => {
    let fail = true;
    const saved = [];
    const get = async (k) => { if (k === "wehagoCno" && fail) throw new Error("읽기 실패"); return {}; };
    const { send } = await boot(async (v) => { saved.push(v); }, get);
    const r = await send({ ...msg, cno: "999" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("회사 번호를 읽지 못해");
    expect(saved.filter((v) => v.captures)).toEqual([]);
    fail = false;
    expect(await send({ ...msg, cno: "999" })).toEqual({ ok: true });
  });
  it("확장 창의 회사 표시에는 빈 번호 대신 오류를 준다", async () => {
    const { send } = await boot(async () => {}, async (k) => { if (k === "wehagoCno") throw new Error("읽기 실패"); return {}; });
    expect(await send({ type: "company" })).toEqual({ error: "읽기 실패" });
  });
  it("「지금 모으기」도 시작하지 않고 까닭을 답한다(단계마다 시간 초과로 끝나지 않게)", async () => {
    const { sendExt } = await boot(async () => {}, async (k) => { if (k === "wehagoCno") throw new Error("읽기 실패"); return {}; });
    const r = await sendExt({ type: "collect" });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("회사 번호를 읽지 못해");
  });
});

it("저장 대기 중 지우기를 눌러도 먼저 받은 자료가 되살아나지 않는다", async () => {
  let release, started;
  const wait = new Promise(r => { release = r; }), begun = new Promise(r => { started = r; });
  const state = { captures: { old: {} } };
  const { send } = await boot(async (v) => Object.assign(state, v), async k => {
    const value = structuredClone(state);
    if (k === "captures") { started(); await wait; }
    return value;
  });
  chrome.storage.local.remove = async k => { delete state[k]; };
  const saving = send(msg);
  await begun;
  const clearing = send({ type: "clear" });
  await new Promise(r => setTimeout(r, 0));
  release();
  await saving;
  expect(await clearing).toEqual({ ok: true });
  expect(Object.keys(state.captures ?? {})).toEqual([]);
});

it("평소 조회로 다시 받은 조각은 옛 삭제 표시를 없애고 다른 삭제 표시는 남긴다", async () => {
  const state = { captures: { intranet_payment_details: { label: "상세", parts: {}, removed: { k: "old", b: "other" } } } };
  const { send } = await boot(async (v) => Object.assign(state, v), async () => structuredClone(state));
  expect(await send(msg)).toEqual({ ok: true });
  expect(state.captures.intranet_payment_details.parts.k.rows).toEqual(msg.rows);
  expect(state.captures.intranet_payment_details.removed).toEqual({ b: "other" });
});

// PC를 바꿔도 같은 자료(2026-12-28): 사이트가 클라우드 최신본의 늦은 조각을 이 PC 확장에도 채운다.
describe("클라우드 최신본으로 채우기(merge)", () => {
  const P = (day, n) => ({ at: `2026-12-${day}T00:00:00.000Z`, rows: [{ n }] });
  const world = async (captures, set) => {
    const state = { captures: structuredClone(captures), capturesRev: 1 }, writes = [];
    const io = await boot(set ?? (async (v) => { writes.push(v); Object.assign(state, structuredClone(v)); }), async () => structuredClone(state));
    return { ...io, state, writes };
  };
  it("늦게 받은 조각만 바꾸고, 그 사이 이 PC가 새로 받은 조각은 덮지 않는다. 바뀜 번호는 그대로", async () => {
    const { sendExt, state, writes } = await world({ wehago_journal: { label: "위하고 분개장", parts: { a: P("04", 1), b: P("28", 1) } } });
    const captures = { wehago_journal: { label: "x", parts: { a: P("27", 2), b: P("27", 2) } }, wehago_plan: { label: "x", parts: { p: P("27", 2) } } };
    expect(await sendExt({ type: "merge", captures })).toEqual({ ok: true });
    expect(state.captures.wehago_journal.parts).toEqual({ a: P("27", 2), b: P("28", 1) });
    expect(state.captures.wehago_plan.parts).toEqual({ p: P("27", 2) });
    expect(writes.flatMap(Object.keys)).toEqual(["captures"]);
  });
  it("이 확장이 모르는 자료는 빼고 채우고, 모양이 틀리면 아무것도 바꾸지 않는다", async () => {
    const { sendExt, state, writes } = await world({});
    expect(await sendExt({ type: "merge", captures: { new_kind: { label: "x", parts: {} }, wehago_plan: { label: "x", parts: { p: P("27", 2) } } } })).toEqual({ ok: true });
    expect(Object.keys(state.captures)).toEqual(["wehago_plan"]);
    writes.length = 0;
    expect((await sendExt({ type: "merge", captures: { wehago_plan: { label: "x", parts: [] } } })).ok).toBe(false);
    expect((await sendExt({ type: "merge" })).ok).toBe(false);
    expect(writes).toEqual([]);
  });
  it("저장하지 못하면 까닭을 답한다", async () => {
    const { sendExt } = await world({}, async () => { throw new Error("QUOTA_BYTES"); });
    expect(await sendExt({ type: "merge", captures: { wehago_plan: { label: "x", parts: { p: P("27", 2) } } } })).toEqual({ ok: false, error: "QUOTA_BYTES" });
  });
});
