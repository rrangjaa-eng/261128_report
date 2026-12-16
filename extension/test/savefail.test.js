// 평소 조회 자료 저장이 실패하면 「성공」으로 답하지 않고 확장 단추에 「!」로 알린다(점검 7단계, 2026-12-16).
import { describe, it, expect, vi } from "vitest";

async function boot(setImpl) {
  vi.resetModules();
  let onMsg;
  const badge = { text: "", title: "" };
  globalThis.chrome = {
    runtime: { getManifest: () => ({ version: "0" }), onMessage: { addListener: (f) => { onMsg = f; } }, onMessageExternal: { addListener: () => {} } },
    storage: { local: { get: async () => ({}), set: setImpl, remove: async () => {} }, onChanged: { addListener: () => {} } },
    action: { setBadgeText: async ({ text }) => { badge.text = text; }, setTitle: async ({ title }) => { badge.title = title; } },
    tabs: { onRemoved: { addListener: () => {} }, onUpdated: { addListener: () => {} } },
    windows: { onRemoved: { addListener: () => {} } },
  };
  await import("../src/background.js");
  await new Promise((r) => setTimeout(r, 0));
  const send = (m) => new Promise((ok) => { if (!onMsg(m, { tab: { id: 1 } }, ok)) { /* 바로 답함 */ } });
  return { send, badge };
}
const msg = { type: "captured", source: "wehago_journal", key: "k", rows: [{ a: 1 }] };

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
