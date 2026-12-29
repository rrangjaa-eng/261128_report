import { describe, it, expect, vi } from "vitest";
import { collectBackup, restoreBackup, savedText, worklogText, type Ask } from "./ui";
import { describeBackup, makeBackup, readBackup } from "./format";
import { emptyWorklog, type Worklog } from "../worklog/model";
import { mergeSources } from "../../../server/source-merge.mjs";
import { makeStore, memoryBackend } from "../localstore";

const ext: import("../localstore").Captures = { wehago_plan: { label: "위하고 자금계획(목록)", parts: { k: { at: "t", rows: [{ a: 1 }] } } } };
const up = { upload_journal: { label: "위하고 분개장(엑셀)", parts: { "a.xlsx": { at: "2026-11-01T00:00:00.000Z", rows: [] } } } };
const AT = "2026-12-28T00:00:00.000Z", then = () => new Date(AT);
const put = (c: import("../localstore").Captures, at = AT) => Object.fromEntries(Object.entries(c).map(([k, s]) => [k, { ...s, at, parts: Object.fromEntries(Object.entries(s.parts).map(([p, v]) => [p, { ...v, put: at }])) }]));
const putUp = Object.fromEntries(Object.entries(put(up)).map(([k, { at: _, ...s }]) => [k, s]));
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

describe("백업의 업무일지(사용자 카드 2026-12-29)", () => {
  const log = { ...emptyWorklog(), entries: [{ id: "a", date: "2026-12-01", text: "일지", qty: [], createdAt: "x", updatedAt: "x" }] } as unknown as Worklog;
  const none: Ask = async () => ({ ok: false, error: "없음" });
  const worklog = (w: Worklog | null, fill: (w: Worklog) => Promise<{ added: number; sent: boolean } | null> = async () => ({ added: 1, sent: true })) => ({ read: async () => w, fill: vi.fn(fill) });
  it("서버에서 읽은 업무일지를 담고 건수를 보인다. 파일로 읽어도 그대로다", async () => {
    const b = await collectBackup({ ask: none, store: makeStore(memoryBackend()), now, worklog: worklog(log) });
    expect(b.worklog).toEqual(log);
    expect(describeBackup(b).join()).toContain("업무일지 1건");
    const r = readBackup(JSON.stringify(b)); expect(r.ok && r.backup.worklog).toEqual(log);
    expect(readBackup(JSON.stringify({ ...b, worklog: { entries: 1 } }))).toEqual({ ok: false, error: "백업 파일 모양이 맞지 않습니다(업무일지)." });
  });
  it("서버의 일지를 못 읽으면 일지 없이 만들고 빠졌다고 말한다", async () => {
    const d = { ask: none, store: makeStore(memoryBackend()), now, worklog: worklog(null) };
    const b = await collectBackup(d);
    expect([b.worklog, b.worklogSkipped]).toEqual([undefined, true]);
    expect(savedText(b)).toContain("업무일지를 읽지 못해 업무일지는 빠졌습니다");
  });
  it("되돌리기는 다른 자료를 모두 되돌린 뒤 일지를 채운다. 일지를 못 채워도 나머지는 되돌린 것이다", async () => {
    const order: string[] = [], base = { ask: none, store: makeStore(memoryBackend()), now: then, reread: async () => { order.push("reread"); } };
    const b = makeBackup({ extension: {}, uploads: up, now, extensionSkipped: true, worklog: log });
    const ok = worklog(log, async () => { order.push("fill"); return { added: 1, sent: true }; });
    expect((await restoreBackup(b, { ...base, worklog: ok })).worklog).toEqual({ added: 1, sent: true });
    expect(order).toEqual(["reread", "fill"]); expect(ok.fill).toHaveBeenCalledWith(log);
    expect(worklogText({ added: 1, sent: true })).toBe("업무일지에 없던 1건을 채웠습니다.");
    expect(worklogText({ added: 0, sent: true })).toBe("업무일지는 빠진 것이 없어 그대로 두었습니다.");
    expect(worklogText({ added: 2, sent: false })).toContain("클라우드에는 아직 못 보냈습니다");
    expect(worklogText({ added: 0, rest: true, sent: false })).toBe("일지는 빠진 것이 없고, 작성 이름·결산 소요일 같은 나머지 값을 채웠습니다.\n클라우드에는 아직 못 보냈습니다.\n연결되면 저절로 다시 보냅니다.");
    for (const bad of [worklog(null, async () => null), worklog(null, async () => { throw new Error("x"); })])
      expect((await restoreBackup(b, { ...base, worklog: bad })).worklog).toBeNull();
    expect(worklogText(null)).toContain("업무일지는 채우지 못했습니다");
    expect((await restoreBackup(makeBackup({ extension: {}, uploads: up, now, extensionSkipped: true }), { ...base, worklog: ok })).worklog).toBeUndefined();
  });
});

describe("백업에서 되살리기", () => {
  it("확장에 restore 를 보내고 올린 자료를 바꾼다. 되돌린 조각에는 되돌린 때를 적는다", async () => {
    const store = makeStore(memoryBackend());
    await store.replaceAll({ old: { label: "옛것", parts: { x: { at: "t", rows: [] } } } });
    const sent: unknown[] = [];
    const ask: Ask = async (m) => { sent.push(m); return { ok: true, value: { ok: true, version: "0.11.39", captures: {} } }; };
    await restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store, now: then });
    expect(sent.at(-1)).toEqual({ type: "restore", captures: put(ext) });
    expect(await store.loadUploads()).toEqual(putUp);
  });
  // 2026-12-28: 열 때 클라우드 최신본과 견주므로, 되돌린 자료가 다음에 열 때 도로 바뀌지 않아야 한다.
  it("되돌린 뒤 클라우드의 되돌리기 전 자료와 합쳐도 되돌린 그대로다", async () => {
    const T = "2026-12-20T00:00:00.000Z", newer = { at: T, rows: [{ a: 9 }] };
    const cloud = { extension: { wehago_plan: { label: "x", at: T, parts: { k: newer, more: newer } }, wehago_loans: { label: "y", at: T, parts: { z: newer } } },
      uploads: { upload_journal: { label: "u", parts: { "a.xlsx": newer, "b.xlsx": newer } }, upload_fundplan: { label: "v", parts: { "c.xlsx": newer } } } };
    const store = makeStore(memoryBackend());
    await store.replaceAll(structuredClone(cloud.uploads));
    let kept: import("../localstore").Captures = {};
    const ask: Ask = async (m) => {
      const q = m as { type: string; captures: import("../localstore").Captures };
      if (q.type === "restore") kept = q.captures;
      return { ok: true, value: { ok: true, version: "0.11.39", captures: structuredClone(cloud.extension) } };
    };
    await restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store, now: then });
    const r = mergeSources({ extension: kept, uploads: await store.loadAll() }, cloud);
    const shown = (c: import("../localstore").Captures) => Object.entries(c).flatMap(([s, v]) => Object.entries(v.parts).map(([k, p]) => [s, k, p.rows]));
    expect(shown(r.extension)).toEqual([["wehago_plan", "k", [{ a: 1 }]]]);
    expect(shown(r.uploads)).toEqual([["upload_journal", "a.xlsx", []]]);
  });
  it("이 PC가 받은 적 없는 클라우드의 최신 조각도 되돌린 뒤 다시 들어오지 않고, 클라우드를 확인하지 못하면 되돌리지 않는다", async () => {
    const T = "2026-12-20T00:00:00.000Z", newer = { at: T, rows: [{ a: 9 }] };
    const cloud = { extension: { wehago_plan: { label: "x", at: T, parts: { to27: newer } }, wehago_loans: { label: "y", at: T, parts: { z: newer } } }, uploads: { upload_fundplan: { label: "v", parts: { "c.xlsx": newer } } } };
    const store = makeStore(memoryBackend());
    let kept: import("../localstore").Captures = {};
    const ask: Ask = async (m) => {
      const q = m as { type: string; captures: import("../localstore").Captures };
      if (q.type === "restore") kept = q.captures;
      return { ok: true, value: { ok: true, version: "0.11.39", captures: { wehago_plan: { label: "x", parts: { to04: { at: "2026-12-04T00:00:00.000Z", rows: [] } } } } } };
    };
    const b = makeBackup({ extension: ext, uploads: up, now });
    const down = async (mine: { extension: import("../localstore").Captures; uploads: import("../localstore").Captures }) => ({ ...mine, state: "failed" as const, fill: {}, error: "끊김" });
    await expect(restoreBackup(b, { ask, store, now: then, fresh: down })).rejects.toThrow("아무것도 바꾸지 않았습니다");
    expect([kept, await store.loadAll()]).toEqual([{}, {}]);
    await restoreBackup(b, { ask, store, now: then, fresh: async (mine) => ({ ...mergeSources(mine, cloud), state: "merged" as const, fill: {} }) });
    const r = mergeSources({ extension: kept, uploads: await store.loadAll() }, cloud);
    const names = (c: import("../localstore").Captures) => Object.values(c).flatMap((v) => Object.keys(v.parts));
    expect([names(r.extension), names(r.uploads)]).toEqual([["k"], ["a.xlsx"]]);
  });
  it("되돌린 때를 모르는 옛 확장이면 아무것도 바꾸지 않고 새 확장을 받으라고 알린다", async () => {
    const store = makeStore(memoryBackend());
    const sent: string[] = [];
    const ask: Ask = async (m) => { sent.push((m as { type: string }).type); return { ok: true, value: { ok: true, version: "0.11.38", captures: {} } }; };
    await expect(restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store, now: then })).rejects.toThrow("0.11.39");
    expect(sent).not.toContain("restore");
    expect(await store.loadUploads()).toEqual({});
  });
  it("확장이 판 번호를 알려 주지 않으면 되돌리지 않는다", async () => {
    const store = makeStore(memoryBackend());
    const ask: Ask = async () => ({ ok: true, value: { ok: true, captures: {} } });
    await expect(restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store, now: then })).rejects.toThrow("0.11.39");
    expect(await store.loadUploads()).toEqual({});
  });
  it("백업 파일을 읽어도 지운 기록과 되돌린 때가 남는다", () => {
    const u = { upload_journal: { label: "위하고 분개장(엑셀)", parts: { a: { at: "t", put: AT, rows: [] } }, removed: { b: AT } }, upload_fundplan: { label: "x", parts: {}, removed: { c: AT } } };
    const r = readBackup(JSON.stringify(makeBackup({ extension: {}, uploads: u, now })));
    if (!r.ok) throw Error(r.error);
    expect(r.backup.uploads.upload_journal).toEqual(u.upload_journal);
    expect(r.backup.uploads.upload_fundplan!.removed).toEqual({ c: AT });
    expect(describeBackup(r.backup).filter((l) => l.startsWith("올린 파일"))).toHaveLength(1);   // 다 지운 자료는 든 것으로 세지 않는다
  });
  it("확장이 없으면 올린 자료만 되살리고 확장은 못 했다고 알린다", async () => {
    const store = makeStore(memoryBackend());
    const ask: Ask = async () => ({ ok: false, error: "없음" });
    const r = await restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store, now: then });
    expect(r.extension).toBe("unreachable");
    expect(await store.loadUploads()).toEqual(putUp);
  });
  it("이체 파일 기록까지 다 되돌린 뒤에 화면이 다시 읽는다(먼저 읽으면 되돌린 화면만 중복 지급 경고를 놓친다)", async () => {
    const backend = memoryBackend(), log = { madeAt: AT, payDate: "20261130", file: "예시", items: [] };
    let seen: unknown;
    const b = { ...makeBackup({ extension: {}, uploads: up, now }), extensionSkipped: true as const, transferLog: [log] };
    await restoreBackup(b, { ask: async () => ({ ok: false, error: "없음" }), store: makeStore(backend), backend, now: then, reread: async () => { seen = await backend.get("transferLog"); } });
    expect(seen).toEqual([log]);
  });
  it("확장 없이 만든 백업은 확장 자료를 건드리지 않는다", async () => {
    const store = makeStore(memoryBackend());
    const sent: unknown[] = [];
    const ask: Ask = async (m) => { sent.push(m); return { ok: true, value: { ok: true } }; };
    const b = { ...makeBackup({ extension: {}, uploads: up, now }), extensionSkipped: true as const };
    const r = await restoreBackup(b, { ask, store, now: then });
    expect(sent).toEqual([]);
    expect(r.extension).toBe("notInBackup");
    expect(await store.loadUploads()).toEqual(putUp);
  });
  it("올린 자료 저장이 실패하면 확장 자료는 건드리지 않는다", async () => {
    const mem = memoryBackend();
    const store = makeStore({ ...mem, set: async () => { throw new Error("저장 공간 부족"); } });
    const sent: unknown[] = [];
    const ask: Ask = async (m) => { sent.push(m); return { ok: true, value: { ok: true, version: "0.11.39", captures: {} } }; };
    await expect(restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store })).rejects.toThrow("저장 공간 부족");
    expect(sent.filter((m) => (m as { type: string }).type === "restore")).toEqual([]);
  });
  it("확장이 거절하면 올린 자료는 그대로 둔다", async () => {
    const store = makeStore(memoryBackend());
    await store.replaceAll({ old: { label: "옛것", parts: { x: { at: "t", rows: [] } } } });
    const ask: Ask = async (m) => ({ ok: true, value: (m as { type: string }).type === "restore" ? { ok: false, error: "모르는 자료 이름: x" } : { ok: true, version: "0.11.39", captures: {} } });
    await expect(restoreBackup(makeBackup({ extension: ext, uploads: up, now }), { ask, store })).rejects.toThrow("모르는 자료 이름: x");
    expect(Object.keys(await store.loadUploads())).toEqual(["old"]);
  });
});

import { localExtras } from "./saved";
import { repeats } from "../transfer/history";
import { mergeSaved, type SavedValues } from "./saved";
import { restoreSettings } from "./settings";
import { trackedBackend, type SavedAt } from "./savedAt";
import { mergeStamped } from "../../../server/value-sync.mjs";
import type { Backend } from "../localstore";
it("수동 백업 파일을 빈 브라우저에 복원하면 값은 복원한 시각으로, 이체 중복 경고는 그대로 남는다", async () => {
  const backend = memoryBackend();
  const ask: Ask = async () => ({ ok: true, value: { ok: true, version: "0.11.39", captures: ext } });
  const at = now.toISOString(), item = { sig: "s", tradeName: "예시", amount: 1 };
  const savedAt = { "s:minCash": { at } };
  await backend.set("minCash", 1);
  await backend.set("savedAt", savedAt);
  await backend.set("transferLog", [{ madeAt: at, payDate: "20261130", file: "예시", items: [item] }]);
  const file = await collectBackup({ backend, now, ask, store: makeStore(backend) });
  const read = readBackup(JSON.stringify(file));
  if (!read.ok) throw Error(read.error);
  const dest = memoryBackend();
  const restoredAt = new Date("2026-12-20T00:00:00Z");
  await restoreBackup(read.backup, { ask, store: makeStore(dest), backend: dest, now: () => restoredAt, settings: { restore: async (v) => { await restoreSettings(dest, v); } } });
  const restored = await localExtras(dest);
  expect(restored.savedAt).toEqual({ "s:minCash": { at: restoredAt.toISOString() } });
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
  const ask: Ask = async () => ({ ok: true, value: { ok: true, version: "0.11.39", captures: ext } });
  const file = await collectBackup({ backend, ask, store: makeStore(backend), now });
  expect(reads).toBe(1);
  expect(file).toMatchObject({ uploads: up, settings: { minCash: 2 }, savedAt, transferLog: [log], reportEdits: { edit }, checkFixes: { seen: { k: { at } } } });
  expect(JSON.stringify(file)).not.toContain("제외");
});

it("브라우저 읽기가 중단되거나 확장 응답의 자료가 빠지면 불완전한 파일을 만들지 않는다", async () => {
  const backend = { ...memoryBackend(), atomic: async () => { throw Error("중단"); } };
  const store = makeStore(backend);
  const ask: Ask = async () => ({ ok: true, value: { ok: true, version: "0.11.39", captures: ext } });
  await expect(collectBackup({ backend, ask, store, now })).rejects.toThrow("중단");
  await expect(collectBackup({ ask: async () => ({ ok: true, value: { ok: true } }), store, now })).rejects.toThrow();
});

it("올린 자료에 알 수 없는 임시 항목이 있으면 백업을 보류한다", async () => {
  const backend = memoryBackend(), store = makeStore(backend);
  await store.replaceAll({ temp: { label: "임시", parts: {} } });
  const ask: Ask = async () => ({ ok: true, value: { ok: true, version: "0.11.39", captures: ext } });
  await expect(collectBackup({ backend, ask, store, now })).rejects.toThrow("올린 자료");
});

// 2026-12-23: 복원한 값에 백업의 옛 시각이 찍혀, 클라우드의 더 늦은 값이 이겨 복원 전 값으로 조용히 돌아갔다.
describe("복원한 값은 복원한 순간에 바꾼 값이다", () => {
  const T1 = "2026-12-01T00:00:00.000Z", T2 = "2026-12-10T00:00:00.000Z", T3 = "2026-12-20T00:00:00.000Z";
  const edit = (value: number) => ({ kind: "pay", key: "k", field: "amount", orig: 1, value, at: T1 });
  const ask: Ask = async () => ({ ok: true, value: { ok: true, version: "0.11.39", captures: {} } });
  const cloud = (settings: Record<string, unknown>, savedAt: SavedAt, more: Partial<SavedValues> = {}): SavedValues => ({ madeAt: T2, settings, checkFixes: {}, reportEdits: {}, savedAt, ...more });
  const restore = async (disk: Backend, more: Partial<Parameters<typeof makeBackup>[0]>) => {
    const now = () => new Date(T3), backend = trackedBackend(disk, now);
    const set = (key: string) => ({ restore: async (v: unknown) => { await backend.set(key, v); } });
    await restoreBackup(makeBackup({ extension: {}, uploads: up, now: new Date(T1), ...more }), {
      ask, store: makeStore(backend), backend, now, edits: set("reportEdits"), fixes: set("checkFixes"),
      settings: { restore: async (v) => { await restoreSettings(backend, v); } },
    });
  };

  it("되돌린 확정 전 보고 보관본은 클라우드의 더 늦은 보관본에 도로 바뀌지 않고, 확정본에는 진다", async () => {
    const disk = memoryBackend(), doc = (at: string, more = {}) => ({ at, html: at, ...more });
    const arch = (d: object) => ({ reportArchive: { month: { "202611": d } }, reportHistory: { months: { "202611": { v: (d as { at: string }).at } } } });
    await disk.set("reportArchive", arch(doc(T2)).reportArchive);
    await restore(disk, { settings: arch(doc(T1)) });
    await mergeSaved(disk, cloud(arch(doc(T2)), {}));
    expect(await disk.get("reportArchive")).toMatchObject({ month: { "202611": { html: T1, at: T1 } } });
    expect(await disk.get("reportHistory")).toEqual({ months: { "202611": { v: T1 } } });
    await mergeSaved(disk, cloud(arch(doc(T2, { confirmed: true })), {}));
    expect(await disk.get("reportArchive")).toMatchObject({ month: { "202611": { html: T2 } } });
  });

  it("설정·점검·보고 수정값 모두 클라우드의 옛 값에 지지 않는다", async () => {
    const disk = memoryBackend();
    const paths = ["s:minCash", "s:teamTargets/a", "f:seen/x", "e:edit"];
    const stamps = (at: string) => Object.fromEntries(paths.map((p) => [p, { at }]));
    const newer = cloud({ minCash: 200, teamTargets: { a: 20 } }, stamps(T2), { checkFixes: { seen: { x: { at: T2 } } }, reportEdits: { edit: edit(20) } });
    await mergeSaved(disk, newer);
    await restore(disk, { settings: { minCash: 100, teamTargets: { a: 10 } }, checkFixes: { seen: { x: { at: T1 } } }, reportEdits: { edit: edit(10) }, savedAt: stamps(T1) });
    await mergeSaved(disk, newer);
    expect(await disk.get("minCash")).toBe(100);
    expect(await disk.get("teamTargets")).toEqual({ a: 10 });
    expect(await disk.get("checkFixes")).toMatchObject({ seen: { x: { at: T1 } } });
    expect(await disk.get("reportEdits")).toEqual({ edit: edit(10) });
    // 서버가 합칠 때도 같은 판정이어야 한다.
    const sent = { settings: { minCash: await disk.get("minCash") }, checkFixes: {}, reportEdits: {}, savedAt: (await localExtras(disk)).savedAt };
    expect(mergeStamped(sent, newer).settings.minCash).toBe(100);
  });

  it("이 브라우저 값과 같은 값을 복원해도 다른 기기의 더 늦은 값에 지지 않는다", async () => {
    const disk = memoryBackend();
    await mergeSaved(disk, cloud({ minCash: 100 }, { "s:minCash": { at: T1 } }));
    await restore(disk, { settings: { minCash: 100 }, savedAt: { "s:minCash": { at: T1 } } });
    await mergeSaved(disk, cloud({ minCash: 200 }, { "s:minCash": { at: T2 } }));
    expect(await disk.get("minCash")).toBe(100);
  });

  it("시각이 없는 옛 백업도 복원한 값이 남는다", async () => {
    const disk = memoryBackend();
    await mergeSaved(disk, cloud({ minCash: 100 }, { "s:minCash": { at: T1 } }));
    await restore(disk, { settings: { minCash: 100 } });
    await mergeSaved(disk, cloud({ minCash: 200 }, { "s:minCash": { at: T2 } }));
    expect(await disk.get("minCash")).toBe(100);
  });

  it("백업 때 지워져 있던 칸은 복원 뒤 되살아나지 않는다", async () => {
    const disk = memoryBackend();
    await restore(disk, { settings: { teamTargets: { a: 10 } }, savedAt: { "s:teamTargets/a": { at: T1 }, "s:teamTargets/b": { at: T1, del: true } } });
    await mergeSaved(disk, cloud({ teamTargets: { a: 20, b: 30 } }, { "s:teamTargets/a": { at: T2 }, "s:teamTargets/b": { at: T2 } }));
    expect(await disk.get("teamTargets")).toEqual({ a: 10 });
  });

  it("백업에 없는 설정은 값도 시각도 그대로 둔다", async () => {
    const disk = memoryBackend();
    await mergeSaved(disk, cloud({ minCash: 200 }, { "s:minCash": { at: T2 } }));
    await restore(disk, { settings: { teamTargets: { a: 10 } }, savedAt: { "s:minCash": { at: T1, del: true }, "s:teamTargets/a": { at: T1 } } });
    expect(await disk.get("minCash")).toBe(200);
    expect((await localExtras(disk)).savedAt["s:minCash"]).toEqual({ at: T2 });
  });

  it("백업 때 통째로 비어 있던 설정은 다른 기기의 값을 지우지 않는다", async () => {
    const disk = memoryBackend();
    await restore(disk, { settings: { teamTargets: { a: 10 } }, savedAt: { "s:minCash": { at: T1, del: true } } });
    await mergeSaved(disk, cloud({ minCash: 200 }, { "s:minCash": { at: T2 } }));
    expect(await disk.get("minCash")).toBe(200);
  });

  it("복원한 값을 저장하지 못하면 멈추고, 저장 안 된 값에 복원한 시각을 적지 않는다", async () => {
    const disk = memoryBackend();
    await mergeSaved(disk, cloud({ minCash: 100 }, { "s:minCash": { at: T1 } }));
    await expect(restoreBackup(makeBackup({ extension: {}, uploads: up, now: new Date(T1), settings: { minCash: 50 }, reportEdits: { edit: edit(10) } }), {
      ask, store: makeStore(disk), backend: disk, now: () => new Date(T3),
      edits: { restore: async () => { throw new Error("저장 공간 부족"); } }, settings: { restore: async (v) => { await restoreSettings(disk, v); } },
    })).rejects.toThrow("저장 공간 부족");
    expect((await localExtras(disk)).savedAt["s:minCash"]).toEqual({ at: T1 });
  });

  it("금요일 출금 체크도 건별로 복원한 시각을 남긴다", async () => {
    const disk = memoryBackend(), day = "20261211", at = (t: string) => ({ [`s:payoutChecks/${day}`]: { at: t }, [`p:${day}/off/A`]: { at: t } });
    const newer = cloud({}, { [`s:payoutChecks/${day}`]: { at: T2, del: true }, [`p:${day}/off/A`]: { at: T2, del: true } });
    await mergeSaved(disk, newer);
    await restore(disk, { settings: { payoutChecks: { [day]: { off: ["A"], add: [] } } }, savedAt: at(T1) });
    await mergeSaved(disk, newer);
    expect(await disk.get("payoutChecks")).toEqual({ [day]: { off: ["A"], add: [] } });
  });
});

// 저장 실패를 삼키면 「되살렸습니다」라고 알리고 저장 안 된 값에 새 시각까지 적힌다(검토 2026-12-23).
it("화면의 복원 함수는 저장하지 못하면 알리기만 하지 않고 실패를 넘긴다", async () => {
  const el = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement;
  vi.stubGlobal("addEventListener", () => {}); vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} })); vi.stubGlobal("window", { addEventListener() {} }); vi.stubGlobal("document", { addEventListener() {} });
  const mem = memoryBackend(), broken: Backend = { ...mem, set: async () => { throw new Error("저장 공간 부족"); } };
  const { mountOwn } = await import("../report/ownPage"), { mountReport } = await import("../report/reportPage");
  const own = mountOwn(el, broken, () => "2026-12-23");
  await expect(own.restoreFixes({ seen: { x: { at: "t" } } })).rejects.toThrow("저장 공간 부족");
  const page = mountReport(el, broken, () => "2026-12-23", own);
  await expect(page.restoreEdits({})).rejects.toThrow("저장 공간 부족");
  vi.unstubAllGlobals();
});
