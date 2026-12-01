import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { makeCloudSave, readBody, historyName, LATEST } from "../cloudsave.mjs";

const backup = (extra = {}) => ({ kind: "report-261128-backup", version: 1, madeAt: "2026-11-30T07:00:00.000Z",
  extension: { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [{ 금액: 1 }] } } } }, uploads: {}, ...extra });
const gz = (o) => gzipSync(Buffer.from(JSON.stringify(o)));

function fakeGcs(start = null) {
  const store = new Map(start ? [[LATEST, start]] : []);
  const calls = [];
  const metas = new Map();
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", auth: init.headers?.authorization });
    if (url.includes("/upload/")) {
      const text = init.body.toString("latin1");
      const meta = JSON.parse(text.split("\r\n\r\n")[1].split("\r\n--")[0]);
      store.set(meta.name, meta.metadata.sha256); metas.set(meta.name, meta.metadata);
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const name = decodeURIComponent(url.split("/o/")[1].split("?")[0]);
    if (!store.has(name)) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ metadata: metas.get(name) ?? { sha256: store.get(name) } }) };
  };
  return { store, calls, fetchFn };
}

describe("지문", () => {
  it("고친 값이 없으면 예전 지문과 같고, 고친 값이 바뀌면 지문도 바뀐다", async () => {
    const { fingerprint } = await import("../cloudsave.mjs");
    expect(fingerprint(backup())).toBe(fingerprint(backup({ reportEdits: {} })));
    expect(fingerprint(backup({ reportEdits: { a: { value: 1 } } }))).not.toBe(fingerprint(backup()));
    expect(fingerprint(backup({ reportEdits: { a: { value: 1 } } }))).not.toBe(fingerprint(backup({ reportEdits: { a: { value: 2 } } })));
    // 점검에서 직접 정한 것: 비어 있으면 예전 지문과 같고, 있으면 달라진다.
    expect(fingerprint(backup({ checkFixes: { trades: {}, seen: {} } }))).toBe(fingerprint(backup()));
    expect(fingerprint(backup({ checkFixes: { trades: { 가: { code: "1" } } } }))).not.toBe(fingerprint(backup()));
    // 본인이 정한 값(최소 보유현금·결산 답 등): 비어 있으면 예전 지문과 같고, 값이 바뀌면 달라져 버킷에 다시 저장한다.
    expect(fingerprint(backup({ settings: {} }))).toBe(fingerprint(backup()));
    expect(fingerprint(backup({ settings: { minCash: 1 } }))).not.toBe(fingerprint(backup()));
    expect(fingerprint(backup({ settings: { minCash: 1 } }))).not.toBe(fingerprint(backup({ settings: { minCash: 2 } })));
  });
});

describe("본인 버킷에 두기", () => {
  it("처음이면 history 와 latest 를 쓰고, 같은 내용이면(시각만 달라도) 다시 쓰지 않는다", async () => {
    const g = fakeGcs();
    const save = makeCloudSave({ bucket: "report-516015-data", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-11-30T07:35:01Z") });
    const r = await save(gz(backup()));
    expect(r).toMatchObject({ status: 200, saved: true, name: "history/2026-11-30T16-35-01.json.gz" });
    expect([...g.store.keys()]).toEqual(["history/2026-11-30T16-35-01.json.gz", LATEST]);
    expect(g.calls.every((c) => c.auth === "Bearer T")).toBe(true);
    const again = await save(gz(backup({ madeAt: "2026-11-30T08:00:00.000Z" })));
    expect(again).toMatchObject({ status: 200, saved: false, same: true });
    expect(g.calls.filter((c) => c.method === "POST")).toHaveLength(2);
  });
  it("본인이 정한 값만 바뀐 저장은 그날 기록 하나에 덮어쓰고, 모은 자료가 바뀌면 새 기록을 남긴다", async () => {
    const g = fakeGcs();
    let t = "2026-12-01T11:11:55Z";
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date(t) });
    await save(gz(backup()));
    t = "2026-12-01T11:12:05Z";
    expect(await save(gz(backup({ checkFixes: { seen: { a: { at: "1" } } } })))).toMatchObject({ saved: true, name: "history/2026-12-01-edits.json.gz" });
    t = "2026-12-01T11:12:12Z";
    expect(await save(gz(backup({ checkFixes: { seen: { a: { at: "1" }, b: { at: "2" } } } })))).toMatchObject({ saved: true, name: "history/2026-12-01-edits.json.gz" });
    t = "2026-12-01T14:59:00Z";
    expect(await save(gz(backup({ settings: { minCash: 1 } })))).toMatchObject({ name: "history/2026-12-01-edits.json.gz" });
    // 서울 날짜가 바뀌면 그날 파일
    t = "2026-12-01T15:00:01Z";
    expect(await save(gz(backup({ settings: { minCash: 2 } })))).toMatchObject({ name: "history/2026-12-02-edits.json.gz" });
    // 모은 자료가 바뀌면(수집) 시각 이름으로 새 기록
    t = "2026-12-01T23:40:00Z";
    expect(await save(gz(backup({ uploads: { x: { label: "x", parts: {} } }, settings: { minCash: 2 } })))).toMatchObject({ name: "history/2026-12-02T08-40-00.json.gz" });
    expect([...g.store.keys()].filter((k) => k.startsWith("history/")).sort()).toEqual([
      "history/2026-12-01-edits.json.gz", "history/2026-12-01T20-11-55.json.gz", "history/2026-12-02-edits.json.gz", "history/2026-12-02T08-40-00.json.gz"]);
  });
  it("자료 지문이 없는 예전 최신본 뒤의 첫 저장은 새 기록으로 남긴다", async () => {
    const g = fakeGcs("old-sha");
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-12-02T01:00:00Z") });
    expect(await save(gz(backup({ settings: { minCash: 1 } })))).toMatchObject({ saved: true, name: "history/2026-12-02T10-00-00.json.gz" });
  });
  it("자료가 바뀌면 다시 쓴다", async () => {
    const g = fakeGcs();
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn });
    await save(gz(backup()));
    const r = await save(gz(backup({ uploads: { x: { label: "x", parts: {} } } })));
    expect(r.saved).toBe(true);
  });
  it("압축 아님·백업 아님·확장 자료 없는 백업은 받지 않는다", () => {
    expect(readBody(Buffer.from("{}")).error).toBeTruthy();
    expect(readBody(gz({ kind: "x" })).error).toBeTruthy();
    expect(readBody(gz(backup({ extensionSkipped: true }))).error).toMatch(/확장 자료 없이/);
    expect(readBody(gz(backup())).backup).toBeTruthy();
  });
  it("저장이 실패하면 502 로 알린다", async () => {
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: async () => ({ ok: false, status: 403, json: async () => ({}) }) });
    expect(await save(gz(backup()))).toMatchObject({ status: 502, saved: false });
  });
  it("history 이름은 서울 시각", () => { expect(historyName(new Date("2026-12-31T15:00:00Z"))).toBe("history/2027-01-01T00-00-00.json.gz"); });
});
