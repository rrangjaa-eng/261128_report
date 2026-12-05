import { describe, it, expect } from "vitest";
import { memoryBackend } from "../localstore";
import { mergeSaved, mergedAny, describePoint } from "./saved";
import { FIXES_KEY, readFixes } from "../calc/fixes";
import { SAVED_AT_KEY, trackedBackend, readSavedAt } from "./savedAt";
import { TRANSFER_KEY, addLog, readLog, type LogEntry } from "../transfer/history";
import { makeBackup, readBackup } from "./format";
import type { Captures } from "../localstore";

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
    expect(describePoint({ name: "n", madeAt: null, counts: { fixes: { trades: 93, seen: 7, projects: 0 }, settings: ["closing-answers"], edits: 0 } })).toBe("거래처 연결 93건 · 확인 완료 7건 · 결산 질문 답");
  });
});

const EMPTY = { madeAt: null, checkFixes: {}, settings: {}, reportEdits: {} };
const T1 = "2026-12-01T09:00:00.000Z", T2 = "2026-12-02T09:00:00.000Z";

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
  it("한쪽만 시각이 있어도: 이 브라우저 값이 있으면 그대로", async () => {
    const b = memoryBackend();
    await b.set("minCash", 1);
    await mergeSaved(b, { ...EMPTY, settings: { minCash: 9 }, savedAt: { "s:minCash": { at: T2 } } });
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
