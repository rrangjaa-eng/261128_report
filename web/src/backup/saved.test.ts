import { describe, it, expect } from "vitest";
import { memoryBackend } from "../localstore";
import { readSettings } from "./settings";
import { mergeSaved, mergedAny, describePoint, localExtras, fetchSavedState, makeCloudBase, type SavedState } from "./saved";
import { FIXES_KEY, readFixes } from "../calc/fixes";
import { SAVED_AT_KEY, trackedBackend, readSavedAt } from "./savedAt";
import { TRANSFER_KEY, addLog, readLog, type LogEntry } from "../transfer/history";
import { makeBackup, readBackup } from "./format";
import type { Captures } from "../localstore";
import { readBackupSnapshot } from "./snapshot";

describe("클라우드 값 더하기", () => {
  it("빈 브라우저에 거래처 잇기·결산 답을 채운다", async () => {
    const b = memoryBackend();
    const r = await mergeSaved(b, { madeAt: null, checkFixes: { trades: { 가나상사: { code: "00123", name: "가나상사", at: "x" } }, seen: { k: { at: "y" } } }, settings: { "closing-answers": { q1: "예" }, minCash: 0 }, reportEdits: {} });
    expect(r.fixes).toBe(2); expect(r.settings).toEqual(["최소 보유현금", "결산 질문 답"]); expect(mergedAny(r)).toBe(true);
    expect(readFixes(await b.get(FIXES_KEY)).trades.가나상사.code).toBe("00123");
    expect(await b.get("closing-answers")).toEqual({ q1: "예" });
  });
  it("이 브라우저에 이미 있는 값은 그대로 둔다", async () => {
    const b = memoryBackend();
    await b.set(FIXES_KEY, { trades: { 가나상사: { code: "00999", name: "가나", at: "now" } } });
    await b.set("closing-answers", { q1: "아니오" });
    const r = await mergeSaved(b, { madeAt: null, checkFixes: { trades: { 가나상사: { code: "00123", name: "가나상사", at: "x" } } }, settings: { "closing-answers": { q1: "예" } }, reportEdits: {} });
    expect(mergedAny(r)).toBe(false);
    expect(readFixes(await b.get(FIXES_KEY)).trades.가나상사.code).toBe("00999");
    expect(await b.get("closing-answers")).toEqual({ q1: "아니오" });
  });
  it("목록 한 줄 설명", () => {
    expect(describePoint({ name: "n", madeAt: null, has: { fixes: ["trades", "seen"], settings: ["closing-answers"], edits: 2, transfers: false } })).toBe("거래처 연결 · 확인함(문제 없음) · 결산 질문 답 · 대표 보고 수정값 2항목");
    // 수정 종류 이름은 첫 화면 할 일과 같은 이름표 하나(calc/fixes.ts FIX_NAMES, 사용자 카드 2026-12-18)
    expect(describePoint({ name: "n", madeAt: null, has: { fixes: ["planPairs", "vouchers", "amounts"], settings: [], edits: 0, transfers: false } })).toBe("자금계획 대응 전표 선택 · 출금 대응 전표 선택 · 금액 다른 지급 요청 확인");
    expect(describePoint({ name: "n", madeAt: null, has: { fixes: [], settings: [], edits: 0, transfers: true } })).toBe("이체 파일 기록");
    expect(describePoint({ name: "n", madeAt: null, has: null })).toBe("내용 요약을 남기기 전의 기록");
  });
});

const EMPTY = { madeAt: null, checkFixes: {}, settings: {}, reportEdits: {} };
const T1 = "2026-12-01T09:00:00.000Z", T2 = "2026-12-02T09:00:00.000Z";
const BACKUP_NOW = new Date(T1);

describe("칸마다 더 최근 값", () => {
  it("클라우드가 더 최근이면 클라우드 값이 이긴다", async () => {
    const b = memoryBackend();
    await b.set("minCash", 100); await b.set(SAVED_AT_KEY, { "s:minCash": { at: T1 } });
    const r = await mergeSaved(b, { ...EMPTY, settings: { minCash: 500 }, savedAt: { "s:minCash": { at: T2 } } });
    expect(r.settings).toEqual(["최소 보유현금"]);
    expect(await b.get("minCash")).toBe(500);
    expect(readSavedAt(await b.get(SAVED_AT_KEY))["s:minCash"].at).toBe(T2);
  });
  it("이 브라우저가 더 최근이면 이 브라우저 값이 남는다", async () => {
    const b = memoryBackend();
    await b.set("minCash", 100); await b.set(SAVED_AT_KEY, { "s:minCash": { at: T2 } });
    const r = await mergeSaved(b, { ...EMPTY, settings: { minCash: 500 }, savedAt: { "s:minCash": { at: T1 } } });
    expect(mergedAny(r)).toBe(false);
    expect(await b.get("minCash")).toBe(100);
  });
  it("결산 답은 안쪽 칸마다 견준다(한 칸이 있어도 나머지는 따로)", async () => {
    const b = memoryBackend();
    await b.set("closing-answers", { a: "로컬새것", b: "로컬옛것" });
    await b.set(SAVED_AT_KEY, { "s:closing-answers/a": { at: T2 }, "s:closing-answers/b": { at: T1 } });
    await mergeSaved(b, { ...EMPTY, settings: { "closing-answers": { a: "클라우드옛것", b: "클라우드새것", c: "클라우드만" } }, savedAt: { "s:closing-answers/a": { at: T1 }, "s:closing-answers/b": { at: T2 }, "s:closing-answers/c": { at: T1 } } });
    expect(await b.get("closing-answers")).toEqual({ a: "로컬새것", b: "클라우드새것", c: "클라우드만" });
  });
  it("점검 정한 것·대표 보고 고친 값도 칸마다 최근 값", async () => {
    const b = memoryBackend();
    await b.set(FIXES_KEY, { trades: { 가: { code: "00001", name: "가", at: "" }, 나: { code: "00002", name: "나", at: "" } } });
    await b.set(SAVED_AT_KEY, { "f:trades/가": { at: T1 }, "f:trades/나": { at: T2 } });
    const ed = (value: number) => ({ kind: "pay", key: "k", field: "amount", value, orig: 1, at: "" });
    await b.set("reportEdits", { "pay|k|amount": ed(5) }); await b.set(SAVED_AT_KEY, { ...(await b.get(SAVED_AT_KEY) as object), "e:pay|k|amount": { at: T1 } });
    const r = await mergeSaved(b, { ...EMPTY, checkFixes: { trades: { 가: { code: "00009", name: "가", at: "" }, 나: { code: "00008", name: "나", at: "" } } }, reportEdits: { "pay|k|amount": ed(7) },
      savedAt: { "f:trades/가": { at: T2 }, "f:trades/나": { at: T1 }, "e:pay|k|amount": { at: T2 } } });
    const f = readFixes(await b.get(FIXES_KEY));
    expect(f.trades.가.code).toBe("00009"); expect(f.trades.나.code).toBe("00002");
    expect(((await b.get("reportEdits")) as Record<string, { value: number }>)["pay|k|amount"].value).toBe(7);
    expect(r.fixes).toBe(1); expect(r.edits).toBe(1);
  });
  it("지움 표시: 이 브라우저에서 더 나중에 지웠으면 클라우드 값이 되살아나지 않는다", async () => {
    const b = memoryBackend();
    await b.set(SAVED_AT_KEY, { "f:seen/x": { at: T2, del: true }, "s:closing-answers/q": { at: T2, del: true } });
    await b.set("closing-answers", { keep: 1 });
    const r = await mergeSaved(b, { ...EMPTY, checkFixes: { seen: { x: { at: "" } } }, settings: { "closing-answers": { q: "예" } }, savedAt: { "f:seen/x": { at: T1 }, "s:closing-answers/q": { at: T1 } } });
    expect(mergedAny(r)).toBe(false);
    expect(readFixes(await b.get(FIXES_KEY)).seen).toEqual({});
    expect(await b.get("closing-answers")).toEqual({ keep: 1 });
  });
  it("지움 표시: 클라우드에서 더 나중에 지웠으면 이 브라우저 값도 지운다", async () => {
    const b = memoryBackend();
    await b.set(FIXES_KEY, { seen: { x: { at: "" } } });
    await b.set(SAVED_AT_KEY, { "f:seen/x": { at: T1 } });
    const r = await mergeSaved(b, { ...EMPTY, savedAt: { "f:seen/x": { at: T2, del: true } } });
    expect(r.fixes).toBe(1);
    expect(readFixes(await b.get(FIXES_KEY)).seen).toEqual({});
  });
  it("시각 없는 예전 자료는 예전 방식: 있으면 그대로, 없으면 채움", async () => {
    const b = memoryBackend();
    await b.set("closing-answers", { a: "로컬" });
    const r = await mergeSaved(b, { ...EMPTY, settings: { "closing-answers": { a: "클라우드", b: "채움" }, minCash: 3 } });
    expect(await b.get("closing-answers")).toEqual({ a: "로컬", b: "채움" });
    expect(await b.get("minCash")).toBe(3);
    expect(r.settings.sort()).toEqual(["결산 질문 답", "최소 보유현금"].sort());
  });
  // 2026-12-28: 오래 안 쓴 PC의 시각 없는 옛 값이 시각 있는 새 값을 이겨 결산 답·보고 보관본이 옛것으로 돌아갔다.
  it("한쪽만 시각이 있으면 시각 있는 쪽이 이긴다(지움 표시도 같다)", async () => {
    const b = memoryBackend();
    await b.set("minCash", 1); await b.set("closing-answers", { a: "옛것", gone: "옛것", mine: "옛것" });
    await b.set(SAVED_AT_KEY, { "s:closing-answers/mine": { at: T1 } });
    await mergeSaved(b, { ...EMPTY, settings: { minCash: 9, "closing-answers": { a: "새것", mine: "시각 없는 값" } },
      savedAt: { "s:minCash": { at: T2 }, "s:closing-answers/a": { at: T2 }, "s:closing-answers/gone": { at: T2, del: true } } });
    expect(await b.get("minCash")).toBe(9);
    expect(await b.get("closing-answers")).toEqual({ a: "새것", mine: "옛것" });
  });
  it("값 없이 시각만 남은 칸은 지움으로 보지 않는다", async () => {
    const b = memoryBackend();
    await b.set("minCash", 1);
    await mergeSaved(b, { ...EMPTY, savedAt: { "s:minCash": { at: T2 } } });
    expect(await b.get("minCash")).toBe(1);
  });
});

describe("바뀐 시각 적기(trackedBackend)", () => {
  it("바뀐 칸만 적고, 같은 값 다시 저장은 적지 않는다", async () => {
    const raw = memoryBackend(); let t = T1;
    const b = trackedBackend(raw, () => new Date(t));
    await b.set("closing-answers", { a: 1, b: 2 });
    t = T2;
    await b.set("closing-answers", { a: 1, b: 3 });
    const sa = readSavedAt(await raw.get(SAVED_AT_KEY));
    expect(sa["s:closing-answers/a"].at).toBe(T1); expect(sa["s:closing-answers/b"].at).toBe(T2);
    await b.set("minCash", 5); await b.set("minCash", 5);
    expect(readSavedAt(await raw.get(SAVED_AT_KEY))["s:minCash"].at).toBe(T2);
    await b.set("uploads", { x: 1 });
    expect(Object.keys(readSavedAt(await raw.get(SAVED_AT_KEY))).some((k) => k.includes("uploads"))).toBe(false);
  });
  it("지우면 지움 표시를 남기고, 합칠 때 되살아나지 않는다", async () => {
    const raw = memoryBackend(); let t = T1;
    const b = trackedBackend(raw, () => new Date(t));
    await b.set(FIXES_KEY, { seen: { x: { at: "" }, y: { at: "" } } });
    t = T2;
    await b.set(FIXES_KEY, { seen: { y: { at: "" } } });
    expect(readSavedAt(await raw.get(SAVED_AT_KEY))["f:seen/x"]).toEqual({ at: T2, del: true });
    await mergeSaved(raw, { ...EMPTY, checkFixes: { seen: { x: { at: "" } } }, savedAt: { "f:seen/x": { at: T1 } } });
    expect(Object.keys(readFixes(await raw.get(FIXES_KEY)).seen)).toEqual(["y"]);
  });
});

describe("이체 파일 기록", () => {
  const e = (madeAt: string, file: string): LogEntry => ({ madeAt, payDate: "20261204", file, items: [{ sig: "20261204|00001|1000|A|1", tradeName: "가나", amount: 1000 }] });
  it("클라우드 기록을 합치고(같은 것은 하나), 올릴 백업에 실렸다가 다시 읽힌다", async () => {
    const b = memoryBackend();
    await addLog(b, e("2026-12-01T01:00:00.000Z", "a.xlsx"));
    const r = await mergeSaved(b, { ...EMPTY, transferLog: [e("2026-12-01T01:00:00.000Z", "a.xlsx"), e("2026-11-20T01:00:00.000Z", "b.xlsx")] });
    expect(r.transfers).toBe(1); expect(mergedAny(r)).toBe(true);
    expect((await readLog(b)).map((x) => x.file)).toEqual(["b.xlsx", "a.xlsx"]);
    const caps: Captures = {};
    const bk = makeBackup({ extension: caps, uploads: caps, now: new Date(T1), transferLog: await readLog(b), savedAt: { "s:minCash": { at: T1 } } });
    const back = readBackup(JSON.stringify(bk));
    expect(back.ok && back.backup.transferLog?.length).toBe(2);
    expect(back.ok && back.backup.savedAt).toEqual({ "s:minCash": { at: T1 } });
  });
  it("이미 있는 기록이라도 클라우드 것에 만들 때의 건수(of)가 더 적혀 있으면 채워 저장하고, 더 알 것이 없으면 그대로 둔다", async () => {
    const b = memoryBackend(), old = e("2026-12-01T01:00:00.000Z", "a.xlsx"), full = { ...old, items: [{ ...old.items[0]!, of: 3 }] };
    await addLog(b, old);
    const r = await mergeSaved(b, { ...EMPTY, transferLog: [full] });
    expect((await readLog(b))[0]!.items[0]!.of).toBe(3);
    expect(r.transfers).toBe(1); expect(mergedAny(r)).toBe(true);
    for (const same of [full, old]) expect((await mergeSaved(b, { ...EMPTY, transferLog: [same] })).transfers).toBe(0);
    expect((await readLog(b))[0]!.items[0]!.of).toBe(3);
  });
  it("정해 둔 칸만 남긴다(계좌 같은 다른 칸은 올리지 않는다)", async () => {
    const dirty = [{ ...e(T1, "a.xlsx"), account: "123-456-789012", items: [{ sig: "s", tradeName: "가", amount: 1, account: "123456789012" }] }];
    const b = memoryBackend(); await b.set(TRANSFER_KEY, dirty);
    const out = JSON.stringify(await readLog(b));
    expect(out).not.toContain("123");
    expect(out).toContain('"sig":"s"');
  });
});

describe("직접 정한 값 되살리기(옛 시점)", () => {
  it("없거나 지운 칸만 옛 값으로 채우고 지금 시각을 찍는다. 값이 있는 칸은 그대로", async () => {
    const b = memoryBackend(); const now = new Date("2026-12-03T00:00:00.000Z");
    await b.set("closing-answers", { keep: "지금값" });
    await b.set("minCash", 7);
    await b.set(SAVED_AT_KEY, { "s:closing-answers/gone": { at: T2, del: true } });
    const old = { ...EMPTY, settings: { "closing-answers": { keep: "옛값", gone: "옛지운값", lost: "옛없던값" }, minCash: 1, minCash2: 0, loanDue: "2027-01-01" }, checkFixes: { seen: { x: { at: "" } } }, savedAt: { "s:minCash": { at: "2030-01-01T00:00:00.000Z" } } };
    const r = await mergeSaved(b, old, { restore: true, now });
    expect(await b.get("closing-answers")).toEqual({ keep: "지금값", gone: "옛지운값", lost: "옛없던값" });
    expect(await b.get("minCash")).toBe(7);
    expect(await b.get("loanDue")).toBe("2027-01-01");
    expect(Object.keys(readFixes(await b.get(FIXES_KEY)).seen)).toEqual(["x"]);
    const sa = readSavedAt(await b.get(SAVED_AT_KEY));
    expect(sa["s:closing-answers/gone"]).toEqual({ at: now.toISOString() });
    expect(sa["s:loanDue"].at).toBe(now.toISOString());
    expect(sa["f:seen/x"].at).toBe(now.toISOString());
    expect(r.fixes).toBe(1);
  });
});

// 코덱스 검토 화면 틀 H05(2026-12-16): 저장본 없음(404)과 읽기 실패를 가른다. 실패면 빈 값을 최신본으로 올리지 않는다.
describe("클라우드 값 받기: 없음과 실패를 가름", () => {
  const res = (status: number, body: unknown = {}) => (async () => ({ ok: status >= 200 && status < 300, status, json: async () => body })) as unknown as typeof fetch;
  it.each([2027, 2030])("200은 값, 404는 없음, 502·503·네트워크 오류는 실패(%i)", async (y) => {
    expect(await fetchSavedState("", res(200, { madeAt: `${y}-01-05T00:00:00Z`, settings: {} }))).toMatchObject({ kind: "ok", v: { madeAt: `${y}-01-05T00:00:00Z` } });
    expect(await fetchSavedState("", res(404))).toEqual({ kind: "none" });
    expect((await fetchSavedState("", res(503))).kind).toBe("failed");
    expect((await fetchSavedState("", res(502))).kind).toBe("failed");
    expect((await fetchSavedState("", (async () => { throw new Error("끊김"); }) as unknown as typeof fetch)).kind).toBe("failed");
  });
  it("처음에 못 받았으면 올리기 전에 다시 받아 더하고, 그래도 못 받으면 올리지 않는다", async () => {
    const states: SavedState[] = [{ kind: "failed", error: "502" }, { kind: "failed", error: "502" }, { kind: "ok", v: { madeAt: null, checkFixes: {}, settings: {}, reportEdits: {}, savedAt: {}, transferLog: [] } }];
    const applied: unknown[] = [];
    const gate = makeCloudBase(async () => states.shift()!, async (v) => { applied.push(v); });
    expect(await gate.ready()).toBe(false);   // 시작 때 실패
    expect(await gate.ready()).toBe(false);   // 올리기 전 다시 받아도 실패 → 올리지 않음
    expect(await gate.ready()).toBe(true);    // 받아서 더한 뒤에만 올림
    expect(await gate.ready()).toBe(true);    // 한 번 받으면 다시 묻지 않음
    expect(applied).toHaveLength(1);
  });
  it("저장본이 없으면(새 버킷) 바로 올려도 된다, 더하다 멈추면 올리지 않는다", async () => {
    expect(await makeCloudBase(async () => ({ kind: "none" }), async () => {}).ready()).toBe(true);
    const ok: SavedState = { kind: "ok", v: { madeAt: null, checkFixes: {}, settings: {}, reportEdits: {}, savedAt: {}, transferLog: [] } };
    expect(await makeCloudBase(async () => ok, async () => { throw new Error("저장 실패"); }).ready()).toBe(false);
  });
  it("동시에 물어도 받기·더하기는 한 번만 한다", async () => {
    const ok: SavedState = { kind: "ok", v: { madeAt: null, checkFixes: {}, settings: {}, reportEdits: {}, savedAt: {}, transferLog: [] } };
    let gets = 0, applies = 0;
    const gate = makeCloudBase(async () => { gets++; await new Promise((r) => setTimeout(r, 5)); return ok; }, async () => { applies++; });
    expect(await Promise.all([gate.ready(), gate.ready(), gate.ready()])).toEqual([true, true, true]);
    expect([gets, applies]).toEqual([1, 1]);
  });
  it("again: 이미 받았어도 다시 받아 다른 PC의 값을 더하고, 먼저 시작한 받기 뒤에 새로 받는다", async () => {
    const at = (madeAt: string): SavedState => ({ kind: "ok", v: { madeAt, checkFixes: {}, settings: {}, reportEdits: {}, savedAt: {}, transferLog: [] } });
    const states: SavedState[] = [at("1"), at("2"), at("3"), { kind: "failed", error: "502" }];
    const applied: unknown[] = [];
    const gate = makeCloudBase(async () => { await new Promise((r) => setTimeout(r, 2)); return states.shift()!; }, async (v) => { applied.push(v.madeAt); });
    const first = gate.ready();
    expect(await gate.again()).toBe(true);   // 도는 중이던 옛 받기(1)가 아니라 새로 받은 값(2)까지
    expect(await first).toBe(true);
    expect(applied).toEqual(["1", "2"]);
    expect(await gate.again()).toBe(true);
    expect(applied).toEqual(["1", "2", "3"]);
    expect(await gate.again()).toBe(false);   // 못 받으면 알린다(파일 만들기를 보류)
    expect(await gate.ready()).toBe(true);
  });
});

describe("올릴 값 읽기 실패", () => {
  it("설정·이체 기록·바뀐 시각을 못 읽으면 빠진 채 올리지 않고 멈춘다", async () => {
    const broken = { ...memoryBackend(), get: async () => { throw new Error("읽기 실패"); } };
    await expect(readSettings(broken)).rejects.toThrow();
    await expect(localExtras(broken)).rejects.toThrow();
  });
});

describe("클라우드 값 더하기: 이 브라우저 값을 못 읽으면", () => {
  it.each([2027, 2030])("빈 값 위에 클라우드 값만 써서 덮지 않고 멈춘다(%i)", async (y) => {
    let sets = 0;
    const broken = { get: async () => { throw new Error("읽기 실패"); }, set: async () => { sets++; } };
    const v = { madeAt: `${y}-01-05T00:00:00Z`, checkFixes: { seen: { a: { at: "1" } } }, settings: { minCash: 1 }, reportEdits: {}, savedAt: {}, transferLog: [] };
    await expect(mergeSaved(broken, v as never)).rejects.toThrow();
    expect(sets).toBe(0);
  });
});

// 사후 검토(2026-12-17): 값만 저장하고 시각을 못 찍으면, 나중에 클라우드 합치기에서 더 늦은 클라우드 값이 방금 고친 값을 덮는다.
// 그래서 옛 값·시각 목록을 못 읽으면 저장하지 않고 실패로 알린다(updateStored 와 같은 규칙).
describe("고친 시각 적기: 못 읽으면 저장하지 않는다(땜빵 조사 묶음 1·사후 검토)", () => {
  const T0 = new Date("2026-12-17T00:00:00Z");
  it("시각 목록을 못 읽으면 옛 시각 목록을 이 칸 하나로 덮지 않고 저장도 하지 않는다", async () => {
    const inner = memoryBackend();
    await inner.set(SAVED_AT_KEY, { "s:minCash": { at: T1 }, "s:teamTargets": { at: T1 } });
    let fail = false;
    const flaky = { get: async (k: string) => { if (fail && k === SAVED_AT_KEY) throw new Error("x"); return inner.get(k); }, set: inner.set };
    const b = trackedBackend(flaky, () => T0);
    fail = true;
    await expect(b.set("minCash", 7)).rejects.toThrow();
    expect(await inner.get("minCash")).toBeUndefined();
    expect(readSavedAt(await inner.get(SAVED_AT_KEY))).toEqual({ "s:minCash": { at: T1 }, "s:teamTargets": { at: T1 } });
  });
  it("옛 값을 못 읽으면 모든 칸을 지금 고친 것으로 적지 않고 저장도 하지 않는다", async () => {
    const inner = memoryBackend();
    await inner.set(FIXES_KEY, { trades: { 가: { code: "1", name: "가", at: "x" } } });
    let fail = false;
    const flaky = { get: async (k: string) => { if (fail && k === FIXES_KEY) throw new Error("x"); return inner.get(k); }, set: inner.set };
    const b = trackedBackend(flaky, () => T0);
    fail = true;
    await expect(b.set(FIXES_KEY, { trades: { 가: { code: "1", name: "가", at: "x" }, 나: { code: "2", name: "나", at: "y" } } })).rejects.toThrow();
    expect(readSavedAt(await inner.get(SAVED_AT_KEY))["f:trades/가"]).toBeUndefined();
    fail = false;
    expect(Object.keys((await inner.get(FIXES_KEY) as { trades: object }).trades)).toEqual(["가"]);   // 저장 안 됨
  });
});

it("빈 브라우저도 지움 시각을 받아 옛 값의 부활을 막고 새 값은 받는다", async () => {
  const b = memoryBackend();
  const path = "s:teamTargets/a";
  const base = { madeAt: null, checkFixes: {}, reportEdits: {} };
  const savedAt = { [path]: { at: "2026-12-02", del: true as const }, "f:seen/b": { at: "2026-12-02", del: true as const }, "e:c": { at: "2026-12-02", del: true as const } };
  await mergeSaved(b, { ...base, settings: {}, savedAt });
  expect((await localExtras(b)).savedAt).toEqual(savedAt);
  const sync = (at: string) => mergeSaved(b, { ...base, settings: { teamTargets: { a: 1 } }, savedAt: { [path]: { at } } });
  await sync("2026-12-01");
  expect(await b.get("teamTargets")).toBeUndefined();
  await sync("2026-12-03");
  expect(await b.get("teamTargets")).toEqual({ a: 1 });
});

it("같은 보고 종류의 서로 다른 기간과 재확정 전 제출본을 합치고 반복해도 중복되지 않는다", async () => {
  const b = memoryBackend();
  const doc = (day:string) => ({confirmed:true, at:day+"T00:00:00Z",asOf:day,html:day});
  await b.set("reportArchive",{year:{"2024":doc("2025-01-01"),"2025":doc("2026-01-01")}});
  const cloud = {madeAt:null,checkFixes:{},reportEdits:{},settings:{reportArchive:{year:{"2025":doc("2026-01-02")}}}};
  await mergeSaved(b,cloud);
  await mergeSaved(b,cloud);
  expect(await b.get("reportArchive")).toEqual({year:{"2024":doc("2025-01-01"),"2025":{...doc("2026-01-02"),previous:[doc("2026-01-01")]}}});
});
it("클라우드 병합과 동시에 저장한 이체 기록은 양쪽 모두 남는다", async () => {
  const b = memoryBackend();
  const row = (file:string)=>({madeAt:"2026-12-01T00:00:00.000Z",payDate:"20261201",file,items:[{sig:file,tradeName:"a",amount:1}]});
  await Promise.all(["a","b"].map(file=>mergeSaved(b,{madeAt:null,checkFixes:{},reportEdits:{},settings:{},transferLog:[row(file)]})));
  expect((await readLog(b)).map(x=>x.file).sort()).toEqual(["a","b"]);
});

it("두 PC에서 같은 지급일의 다른 체크를 저장하고 하나를 해제하면 그 한 건만 해제된다", async () => {
  const a = memoryBackend(), b = memoryBackend();
  const date = "20261204", key = "payoutChecks";
  const write = (disk: typeof a, off:string[], day:number) => trackedBackend(disk,()=>new Date(Date.UTC(2026,11,day))).set(key,off.length ? {[date]:{off,add:[]}} : {});
  const sync = async (to: typeof a, from: typeof a) => mergeSaved(to,{madeAt:null,settings:await readSettings(from),checkFixes:{},reportEdits:{},...await localExtras(from)});
  await write(a,["x"],1); await write(b,["y"],2);
  await sync(a,b);
  expect(await a.get(key)).toEqual({[date]:{off:["x","y"],add:[]}});
  await write(a,["x"],3); await sync(b,a); await sync(a,b);
  expect(await b.get(key)).toEqual({[date]:{off:["x"],add:[]}});
  expect(await a.get(key)).toEqual(await b.get(key));
});

it("A를 마지막으로 해제한 기기의 날짜 삭제는 다른 기기가 제외한 B를 해제하지 않는다", async ()=>{
  const date="20261204", a=memoryBackend(), b=memoryBackend();
  const write=(disk:typeof a, off:string[], at:string)=>trackedBackend(disk,()=>new Date(at)).set("payoutChecks",off.length?{[date]:{off,add:[]}}:{});
  await write(a,["A"],T1); await write(b,["B"],T1); await write(a,[],T2);
  await mergeSaved(b,{...EMPTY,settings:await readSettings(a), ...await localExtras(a)});
  expect(await b.get("payoutChecks")).toEqual({[date]:{off:["B"],add:[]}});
});
it("옛 제외 기록을 사용자가 복원하면 예전 삭제 표시 대신 복원 시각을 남긴다",async()=>{
  const b=memoryBackend(), at="2026-12-03T00:00:00.000Z", key="p:20261204/off/A";
  await b.set(SAVED_AT_KEY,{[key]:{at:T2,del:true}});
  const checks={"20261204":{off:["A"],add:[]}};
  await mergeSaved(b,{...EMPTY,settings:{payoutChecks:checks}},{restore:true,now:new Date(at)});
  await mergeSaved(b,EMPTY);
  expect(await b.get("payoutChecks")).toEqual(checks);
  expect((await localExtras(b)).savedAt[key]).toEqual({at});
});

// 저장 점검(2026-12-25): 직접 넣은 칸·조문 확인 기록도 백업, 저장하면 한 곳에서 클라우드에 다시 올린다.
describe("직접 넣은 값은 모두 백업에 실린다", () => {
  it("경영 살핌 직접 넣는 칸·조문 확인 기록을 다른 기기에서 되살린다", async () => {
    const pc = trackedBackend(memoryBackend(), () => BACKUP_NOW);
    await pc.set("watchNotes", { leave: [{ month: "2026-11", days: "3" }] });
    await pc.set("closing-articles", { "법|1|0": { hash: "h", effective: "20260101" } });
    const snap = await readBackupSnapshot(pc);
    const other = memoryBackend();
    const r = await mergeSaved(other, { madeAt: null, ...snap });
    // 되살린 줄은 이름(id)을 지닌다: 다음에 합칠 때 같은 줄로 알아보게.
    expect(await other.get("watchNotes")).toEqual({ leave: [{ month: "2026-11", days: "3", id: "2026-11|3" }] });
    expect(await other.get("closing-articles")).toEqual({ "법|1|0": { hash: "h", effective: "20260101" } });
    expect(r.settings).toHaveLength(2);
  });
  it("백업하는 값이 바뀔 때만 알린다(이체 기록 포함, 같은 값·이 기기만의 값은 아님)", async () => {
    let n = 0;
    const b = trackedBackend(memoryBackend(), () => BACKUP_NOW, () => { n++; });
    await b.set("watchNotes", { leave: [] , giftAcct: [{ code: "1" }] }); expect(n).toBe(1);
    await b.set("watchNotes", { leave: [] , giftAcct: [{ code: "1" }] }); expect(n).toBe(1);
    await addLog(b, { madeAt: "2026-12-01T00:00:00.000Z", payDate: "20261204", file: "f", items: [] }); expect(n).toBe(2);
    await b.set("lastCollectDiff", { a: 1 }); expect(n).toBe(2);
  });
  it("저장에 실패하면 알리지 않는다", async () => {
    let n = 0;
    const b = trackedBackend({ get: async () => undefined, set: async () => { throw new Error("꽉 참"); } }, () => BACKUP_NOW, () => { n++; });
    await expect(b.set("minCash", 1)).rejects.toThrow();
    expect(n).toBe(0);
  });
});

describe("법인세 연말 예상 기록은 달마다 합친다(두 기기)", () => {
  const est = (month: string, day: string, pretax = 1) => ({ year: +month.slice(0, 4), month, day, pretax });
  it.each([2026, 2027, 2030])("다른 기기에만 있는 달을 잃지 않고, 같은 달은 나중 날 것(%i)", async (y) => {
    const a = memoryBackend();
    await a.set("closing-estlog", [est(`${y}10`, `${y}1031`), est(`${y}11`, `${y}1105`, 5)]);
    await a.set("savedAt", { "s:closing-estlog": { at: `${y}-12-02T00:00:00.000Z` } });
    const cloud = [est(`${y}09`, `${y}0930`), est(`${y}11`, `${y}1130`, 7)];
    await mergeSaved(a, { madeAt: null, checkFixes: {}, reportEdits: {}, settings: { "closing-estlog": cloud }, savedAt: { "s:closing-estlog": { at: `${y}-12-01T00:00:00.000Z` } } });
    expect(await a.get("closing-estlog")).toEqual([est(`${y}09`, `${y}0930`), est(`${y}10`, `${y}1031`), est(`${y}11`, `${y}1130`, 7)]);
  });
  it("같은 달을 같은 날 다시 남겼으면 나중에 저장한 값(글자 순서가 아님)", async () => {
    const at = (h: string) => ({ "s:closing-estlog": { at: `2026-12-31T${h}:00:00.000Z` } });
    for (const [mine, theirs, mineAt, theirsAt] of [[1000, 900, "05", "01"], [900, 1000, "01", "05"]] as const) {
      const a = memoryBackend();
      await a.set("closing-estlog", [est("202612", "20261231", mine)]); await a.set("savedAt", at(mineAt));
      await mergeSaved(a, { madeAt: null, checkFixes: {}, reportEdits: {}, settings: { "closing-estlog": [est("202612", "20261231", theirs)] }, savedAt: at(theirsAt) });
      expect(await a.get("closing-estlog")).toEqual([est("202612", "20261231", 1000)]);
    }
  });
  it("지난 시점 되살리기는 지금 있는 달을 바꾸지 않고 없는 달만 채운다", async () => {
    const a = memoryBackend();
    await a.set("closing-estlog", [est("202611", "20261105", 5)]);
    await mergeSaved(a, { madeAt: null, checkFixes: {}, reportEdits: {}, settings: { "closing-estlog": [est("202610", "20261031"), est("202611", "20261130", 7)] } }, { restore: true, now: BACKUP_NOW });
    expect(await a.get("closing-estlog")).toEqual([est("202610", "20261031"), est("202611", "20261105", 5)]);
  });
});

// 2026-12-28: 결산 답은 해 안에 묶여 있어 묶음 통째로 한쪽을 골랐고, 다른 PC의 답 6개가 이 PC의 답 13개를 덮었다.
describe("해·날짜로 묶인 설정도 안쪽 칸마다 견준다", () => {
  const Y = "s:closing-answers/byYear/2026/";
  const from = async (b: ReturnType<typeof memoryBackend>) => ({ madeAt: null, ...await readBackupSnapshot(b) });
  it("두 기기가 같은 해의 다른 답을 고치면 둘 다 남는다", async () => {
    const a = memoryBackend(), b = memoryBackend();
    const base = { byYear: { "2026": { p: 1, q: 1, r: 1 } } };
    await a.set("closing-answers", base); await b.set("closing-answers", base);
    await trackedBackend(a, () => new Date(T1)).set("closing-answers", { byYear: { "2026": { p: 2, q: 1, r: 1 } } });
    await trackedBackend(b, () => new Date(T2)).set("closing-answers", { byYear: { "2026": { p: 1, q: 3 } } });
    expect(readSavedAt(await a.get(SAVED_AT_KEY))).toEqual({ [`${Y}p`]: { at: T1 } });
    expect(readSavedAt(await b.get(SAVED_AT_KEY))).toEqual({ [`${Y}q`]: { at: T2 }, [`${Y}r`]: { at: T2, del: true } });
    await mergeSaved(a, await from(b)); await mergeSaved(b, await from(a));
    expect(await a.get("closing-answers")).toEqual({ byYear: { "2026": { p: 2, q: 3 } } });
    expect(await b.get("closing-answers")).toEqual(await a.get("closing-answers"));
    expect(await b.get(SAVED_AT_KEY)).toEqual(await a.get(SAVED_AT_KEY));
  });
  it("묶음 통째 시각만 있는 예전 기록: 같은 칸은 늦은 묶음, 한쪽에만 있는 칸은 남는다", async () => {
    const b = memoryBackend();
    await b.set("closing-answers", { byYear: { "2026": { both: "앞", lost: "답" } } });
    await b.set(SAVED_AT_KEY, { "s:closing-answers/byYear": { at: T1 } });
    await mergeSaved(b, { ...EMPTY, settings: { "closing-answers": { byYear: { "2026": { both: "뒤" } } } }, savedAt: { "s:closing-answers/byYear": { at: T2 } } });
    expect(await b.get("closing-answers")).toEqual({ byYear: { "2026": { both: "뒤", lost: "답" } } });
    expect(await b.get(SAVED_AT_KEY)).toEqual({ [`${Y}both`]: { at: T2 }, [`${Y}lost`]: { at: T1 } });
  });
  it("시각 없는 칸이 상대 묶음의 시각을 얻지 않는다", async () => {
    const b = memoryBackend();
    await b.set("teamTargets", { "2026": { old: 1 } });
    await mergeSaved(b, { ...EMPTY, settings: { teamTargets: { "2026": { new: 2 } } }, savedAt: { "s:teamTargets/2026": { at: T2 } } });
    expect(await b.get("teamTargets")).toEqual({ "2026": { old: 1, new: 2 } });
    expect(await b.get(SAVED_AT_KEY)).toEqual({ "s:teamTargets/2026/new": { at: T2 } });
  });
  it("묶음을 통째로 지운 예전 표시는 그보다 앞선 칸을 지우고, 뒤에 적은 칸은 남긴다", async () => {
    const b = memoryBackend();
    await b.set("transferSplits", { "20261211": { t1: [1] }, "20261218": { t2: [2] } });
    await b.set(SAVED_AT_KEY, { "s:transferSplits/20261211": { at: T1 }, "s:transferSplits/20261218/t2": { at: "2026-12-03T00:00:00.000Z" } });
    await mergeSaved(b, { ...EMPTY, savedAt: { "s:transferSplits/20261211": { at: T2, del: true }, "s:transferSplits/20261218": { at: T2, del: true } } });
    expect(await b.get("transferSplits")).toEqual({ "20261211": {}, "20261218": { t2: [2] } });
  });
  it("지난 시점 되살리기: 그해 답이 일부 있어도 빠진 답만 채운다", async () => {
    const b = memoryBackend(); const now = new Date("2026-12-28T00:00:00.000Z");
    await b.set("closing-answers", { byYear: { "2026": { keep: "지금" } } });
    await b.set(SAVED_AT_KEY, { "s:closing-answers/byYear": { at: T1 } });
    await mergeSaved(b, { ...EMPTY, settings: { "closing-answers": { byYear: { "2026": { keep: "옛", lost: "되살림" } } } } }, { restore: true, now });
    expect(await b.get("closing-answers")).toEqual({ byYear: { "2026": { keep: "지금", lost: "되살림" } } });
    expect(await b.get(SAVED_AT_KEY)).toEqual({ [`${Y}keep`]: { at: T1 }, [`${Y}lost`]: { at: now.toISOString() } });
  });
  it("바뀐 것이 없으면 저장된 모양(빈 해 포함)을 그대로 둔다", async () => {
    const b = memoryBackend(); const v = { byYear: { "2027": {}, "2026": { p: 1 } }, x: 1 };
    await b.set("closing-answers", v);
    const r = await mergeSaved(b, { ...EMPTY, settings: { "closing-answers": { x: 1, byYear: { "2026": { p: 1 } } } } });
    expect(mergedAny(r)).toBe(false);
    expect(JSON.stringify(await b.get("closing-answers"))).toBe(JSON.stringify(v));
  });
});

describe("확정하지 않은 예전 보고 보관본", () => {
  const doc = (at: string, extra = {}) => ({ at, asOf: at.slice(0, 10), html: at, ...extra });
  const month = (d: unknown) => ({ reportArchive: { month: { "2026-11": d } } });
  it("늦게 보관한 쪽을 쓰고, 이전 판은 쌓지 않는다", async () => {
    const b = memoryBackend();
    await b.set("reportArchive", month(doc(T1)).reportArchive);
    await mergeSaved(b, { ...EMPTY, settings: month(doc(T2)) });
    expect(await b.get("reportArchive")).toEqual(month(doc(T2)).reportArchive);
    await mergeSaved(b, { ...EMPTY, settings: month(doc(T1)) });
    expect(await b.get("reportArchive")).toEqual(month(doc(T2)).reportArchive);
  });
  it("늦게 보관했어도 확정본을 이기지 못한다", async () => {
    const b = memoryBackend();
    await b.set("reportArchive", month(doc(T1, { confirmed: true })).reportArchive);
    await mergeSaved(b, { ...EMPTY, settings: month(doc(T2)) });
    expect(((await b.get("reportArchive")) as any).month["2026-11"]).toMatchObject({ at: T1, confirmed: true });
  });
  it("지난 시점 되살리기도 더 늦게 보관한 것만 가져오고 비교용 숫자도 함께 옮긴다", async () => {
    const b = memoryBackend(); const now = new Date("2026-12-28T00:00:00.000Z");
    await b.set("reportArchive", { month: { "2026-11": doc(T1), "2026-10": doc(T2) } });
    await b.set("reportHistory", { months: { "2026-11": { n: 1 } } });
    await mergeSaved(b, { ...EMPTY, settings: { reportArchive: { month: { "2026-11": doc(T2), "2026-10": doc(T1) } }, reportHistory: { months: { "2026-11": { n: 2 } } } } }, { restore: true, now });
    expect(await b.get("reportArchive")).toEqual({ month: { "2026-11": doc(T2), "2026-10": doc(T2) } });
    expect(await b.get("reportHistory")).toEqual({ months: { "2026-11": { n: 2 } } });
    expect(readSavedAt(await b.get(SAVED_AT_KEY))["s:reportArchive/month"]).toEqual({ at: now.toISOString() });
  });
});
