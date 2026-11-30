import { describe, it, expect } from "vitest";
import { collectBackup, restoreBackup, type Ask } from "./ui";
import { makeBackup } from "./format";
import { makeStore, memoryBackend } from "../localstore";

const ext = { wehago_plan: { label: "위하고 자금계획(목록)", parts: { k: { at: "t", rows: [{ a: 1 }] } } } };
const up = { upload_journal: { label: "분개장(엑셀)", parts: {} } };
const now = new Date("2026-11-30T09:05:00");

describe("백업 받기", () => {
  it("확장 자료와 올린 자료를 함께 담는다", async () => {
    const store = makeStore(memoryBackend());
    await store.replaceAll(up);
    const ask: Ask = async () => ({ ok: true, value: { ok: true, captures: ext } });
    const b = await collectBackup({ ask, store, now });
    expect(b).toEqual(makeBackup({ extension: ext, uploads: up, now }));
  });
  it("확장이 답하지 않으면 백업을 만들지 않는다", async () => {
    const ask: Ask = async () => ({ ok: false, error: "없음" });
    await expect(collectBackup({ ask, store: makeStore(memoryBackend()), now })).rejects.toThrow(/확장 프로그램/);
  });
});

describe("백업에서 되살리기", () => {
  it("확장에 restore 를 보내고 올린 자료를 바꾼다", async () => {
    const store = makeStore(memoryBackend());
    await store.replaceAll({ old: { label: "옛것", parts: {} } });
    const sent: unknown[] = [];
    const ask: Ask = async (m) => { sent.push(m); return { ok: true, value: { ok: true } }; };
    await restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store });
    expect(sent).toEqual([{ type: "restore", captures: ext }]);
    expect(await store.loadUploads()).toEqual(up);
  });
  it("확장이 거절하면 올린 자료는 그대로 둔다", async () => {
    const store = makeStore(memoryBackend());
    await store.replaceAll({ old: { label: "옛것", parts: {} } });
    const ask: Ask = async () => ({ ok: true, value: { ok: false, error: "모르는 자료 이름: x" } });
    await expect(restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store })).rejects.toThrow("모르는 자료 이름: x");
    expect(Object.keys(await store.loadUploads())).toEqual(["old"]);
  });
});
