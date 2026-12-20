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
  it("확장이 없으면 올린 자료만 담고 확장은 빠졌다고 표시한다", async () => {
    const store = makeStore(memoryBackend());
    await store.replaceAll(up);
    const ask: Ask = async () => ({ ok: false, error: "없음" });
    const b = await collectBackup({ ask, store, now });
    expect(b.uploads).toEqual(up);
    expect(b.extension).toEqual({});
    expect(b.extensionSkipped).toBe(true);
  });
  it("확장이 있는데 오류로 답하면 백업을 만들지 않는다", async () => {
    const ask: Ask = async () => ({ ok: true, value: { ok: false, error: "고장" } });
    await expect(collectBackup({ ask, store: makeStore(memoryBackend()), now })).rejects.toThrow("고장");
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
  it("확장이 없으면 올린 자료만 되살리고 확장은 못 했다고 알린다", async () => {
    const store = makeStore(memoryBackend());
    const ask: Ask = async () => ({ ok: false, error: "없음" });
    const r = await restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store });
    expect(r.extension).toBe("unreachable");
    expect(await store.loadUploads()).toEqual(up);
  });
  it("확장 없이 만든 백업은 확장 자료를 건드리지 않는다", async () => {
    const store = makeStore(memoryBackend());
    const sent: unknown[] = [];
    const ask: Ask = async (m) => { sent.push(m); return { ok: true, value: { ok: true } }; };
    const b = { ...makeBackup({ extension: {}, uploads: up, now }), extensionSkipped: true as const };
    const r = await restoreBackup(b, { ask, store });
    expect(sent).toEqual([]);
    expect(r.extension).toBe("notInBackup");
    expect(await store.loadUploads()).toEqual(up);
  });
  it("올린 자료 저장이 실패하면 확장 자료는 건드리지 않는다", async () => {
    const mem = memoryBackend();
    const store = makeStore({ ...mem, set: async () => { throw new Error("저장 공간 부족"); } });
    const sent: unknown[] = [];
    const ask: Ask = async (m) => { sent.push(m); return { ok: true, value: { ok: true } }; };
    await expect(restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store })).rejects.toThrow("저장 공간 부족");
    expect(sent).toEqual([]);
  });
  it("확장이 거절하면 올린 자료는 그대로 둔다", async () => {
    const store = makeStore(memoryBackend());
    await store.replaceAll({ old: { label: "옛것", parts: {} } });
    const ask: Ask = async () => ({ ok: true, value: { ok: false, error: "모르는 자료 이름: x" } });
    await expect(restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store })).rejects.toThrow("모르는 자료 이름: x");
    expect(Object.keys(await store.loadUploads())).toEqual(["old"]);
  });
});

import { localExtras } from "./saved";
import { repeats } from "../transfer/history";
import { readBackup } from "./format";
it("수동 백업 파일을 빈 브라우저에 복원하면 수정 시각과 이체 중복 경고가 남는다", async () => {
  const backend = memoryBackend();
  const ask: Ask = async () => ({ ok: true, value: { ok: true, captures: ext } });
  const at = now.toISOString(), item = { sig: "s", tradeName: "예시", amount: 1 };
  const savedAt = { "s:minCash": { at } };
  await backend.set("savedAt", savedAt);
  await backend.set("transferLog", [{ madeAt: at, payDate: "20261130", file: "예시", items: [item] }]);
  const file = await collectBackup({ backend, now, ask, store: makeStore(backend), settings: { minCash: 1 } });
  const read = readBackup(JSON.stringify(file));
  if (!read.ok) throw Error(read.error);
  const dest = memoryBackend();
  await restoreBackup(read.backup, { ask, store: makeStore(dest), backend: dest });
  const restored = await localExtras(dest);
  expect(restored.savedAt).toEqual(savedAt);
  const pick = { ...item, id: "s", key: "s", date: "20261130", tradeCode: "x", itemName: "예시" };
  const line = { picks: [pick], bank: "", bankName: "", number: "", holder: "", amount: 1, tradeCode: "x", tradeName: "예시", key: "x" };
  expect(repeats(restored.transferLog, [line], at)).toHaveLength(1);
});

it("수동 백업도 한 번에 읽은 자료·수정값·변경 시각·이체 이력만 담는다", async () => {
  const at = now.toISOString();
  const savedAt = { "s:minCash": { at }, "f:seen/k": { at }, "e:edit": { at } };
  const edit = { kind: "pay", key: "k", field: "amount", orig: 1, value: 2, at };
  const log = { madeAt: at, payDate: "20261130", file: "test", items: [] };
  const all = new Map<string, unknown>(Object.entries({ uploads: up, minCash: 2, reportEdits: { edit }, checkFixes: { seen: { k: { at } } }, savedAt, transferLog: [log], accounts: "제외" }));
  let reads = 0;
  const backend: import("../localstore").Backend = {
    async get(key) { return key === "minCash" ? 1 : all.get(key); },
    async set() { throw Error("읽기만 가능"); },
    async atomic(keys, change) {
      reads++;
      expect(keys).not.toContain("accounts");
      expect(change(new Map(keys.map(k => [k, all.get(k)]))).size).toBe(0);
    },
  };
  const ask: Ask = async () => ({ ok: true, value: { ok: true, captures: ext } });
  const file = await collectBackup({ backend, ask, store: makeStore(backend), now });
  expect(reads).toBe(1);
  expect(file).toMatchObject({ uploads: up, settings: { minCash: 2 }, savedAt, transferLog: [log], reportEdits: { edit }, checkFixes: { seen: { k: { at } } } });
  expect(JSON.stringify(file)).not.toContain("제외");
});

it("브라우저 읽기가 중단되거나 확장 응답의 자료가 빠지면 불완전한 파일을 만들지 않는다", async () => {
  const backend = { ...memoryBackend(), atomic: async () => { throw Error("중단"); } };
  const store = makeStore(backend);
  const ask: Ask = async () => ({ ok: true, value: { ok: true, captures: ext } });
  await expect(collectBackup({ backend, ask, store, now })).rejects.toThrow("중단");
  await expect(collectBackup({ ask: async () => ({ ok: true, value: { ok: true } }), store, now })).rejects.toThrow();
});

it("올린 자료에 알 수 없는 임시 항목이 있으면 백업을 보류한다", async () => {
  const backend = memoryBackend(), store = makeStore(backend);
  await store.replaceAll({ temp: { label: "임시", parts: {} } });
  const ask: Ask = async () => ({ ok: true, value: { ok: true, captures: ext } });
  await expect(collectBackup({ backend, ask, store, now })).rejects.toThrow("올린 자료");
});
