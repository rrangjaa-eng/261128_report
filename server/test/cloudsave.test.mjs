import { describe, it, expect } from "vitest";
import { gzipSync, gunzipSync } from "node:zlib";
import { makeCloudSave, readBody, historyName, LATEST } from "../cloudsave.mjs";

const backup = (extra = {}) => ({ kind: "report-261128-backup", version: 1, madeAt: "2026-11-30T07:00:00.000Z",
  extension: { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [{ 금액: 1 }] } } } }, uploads: {}, ...extra });
const gz = (o) => gzipSync(Buffer.from(JSON.stringify(o)));

function fakeGcs(start = null) {
  const store = new Map(start ? [[LATEST, start]] : []);
  const calls = [];
  const metas = new Map();
  const snapshots = new Map();
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET", auth: init.headers?.authorization });
    if (url.includes("/upload/")) {
      const text = init.body.toString("latin1");
      const meta = JSON.parse(text.split("\r\n\r\n")[1].split("\r\n--")[0]);
      snapshots.set(meta.name, init.body.subarray(text.indexOf("\r\n\r\n", text.indexOf("\r\n\r\n")+4)+4, text.lastIndexOf("\r\n--")));
      store.set(meta.name, meta.metadata.sha256); metas.set(meta.name, meta.metadata);
      return { ok: true, status: 200, json: async () => ({}) };
    }
    const name = decodeURIComponent(url.split("/o/")[1].split("?")[0]);
    if (!store.has(name)) return { ok: false, status: 404, json: async () => ({}) };
    if (url.includes("alt=media")) return {ok:true,status:200,arrayBuffer:async()=>snapshots.get(name) ?? gz(backup())};
    return { ok: true, status: 200, json: async () => ({ generation:"1", metadata: metas.get(name) ?? { sha256: store.get(name) } }) };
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
    // 칸마다 바뀐 시각(지움 표시)·이체 파일 기록: 없으면 예전 지문과 같고, 있으면 달라진다
    expect(fingerprint(backup({ savedAt: {}, transferLog: [] }))).toBe(fingerprint(backup()));
    expect(fingerprint(backup({ savedAt: { "f:seen/a": { at: "t", del: true } } }))).not.toBe(fingerprint(backup()));
    expect(fingerprint(backup({ transferLog: [{ madeAt: "t", payDate: "d", file: "f", items: [] }] }))).not.toBe(fingerprint(backup()));
  });
});

describe("본인 버킷에 두기", () => {
  it("새로 저장하면 onSaved 에 기록 이름과 읽은 백업을 넘긴다(자금계획 기록이 다시 받지 않게), 같은 내용이면 안 부른다", async () => {
    const g = fakeGcs(), got = [];
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-11-30T07:35:01Z"), onSaved: async (n, b) => { got.push([n, b.kind]); } });
    const r = await save(gz(backup()));
    expect(r).not.toHaveProperty("backup");
    expect(got).toEqual([["history/2026-11-30T16-35-01.json.gz", "report-261128-backup"]]);
    await save(gz(backup()));
    expect(got).toHaveLength(1);
  });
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
    const fx = { seen: { a: { at: "1" }, b: { at: "2" } } };
    expect(await save(gz(backup({ checkFixes: fx, settings: { minCash: 1 } })))).toMatchObject({ name: "history/2026-12-01-edits.json.gz" });
    // 서울 날짜가 바뀌면 그날 파일
    t = "2026-12-01T15:00:01Z";
    expect(await save(gz(backup({ checkFixes: fx, settings: { minCash: 2 } })))).toMatchObject({ name: "history/2026-12-02-edits.json.gz" });
    // 모은 자료가 바뀌면(수집) 시각 이름으로 새 기록
    t = "2026-12-01T23:40:00Z";
    expect(await save(gz(backup({ uploads: { x: { label: "x", parts: {} } }, settings: { minCash: 2 } })))).toMatchObject({ name: "history/2026-12-02T08-40-00.json.gz" });
    expect([...g.store.keys()].filter((k) => k.startsWith("history/")).sort()).toEqual([
      "history/2026-12-01-edits.json.gz", "history/2026-12-01T20-11-55.json.gz", "history/2026-12-02-edits.json.gz", "history/2026-12-02T08-40-00.json.gz"]);
  });
  it("정한 값이 없어지거나 줄어든 저장은 그날 기록을 덮어쓰지 않고 새 기록으로 남긴다(앞 기록 보존)", async () => {
    const g = fakeGcs();
    let t = "2026-12-01T11:00:00Z";
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date(t) });
    await save(gz(backup()));
    t = "2026-12-01T11:20:00Z";
    expect(await save(gz(backup({ settings: { links: { a: "1", b: "2" }, minCash: 5 } })))).toMatchObject({ name: "history/2026-12-01-edits.json.gz" });
    const kept = g.store.get("history/2026-12-01-edits.json.gz");
    // 사이트 자료를 지운 뒤: 항목이 없어진 저장
    t = "2026-12-01T12:00:00Z";
    expect(await save(gz(backup({ settings: { minCash: 5 } })))).toMatchObject({ saved: true, name: "history/2026-12-01T21-00-00.json.gz" });
    // 항목은 있지만 내용이 줄어든 저장
    t = "2026-12-01T12:01:00Z";
    // 그 뒤 같은 날 저장(다시 늘어도)은 그날 기록을 덮어쓰지 않는다 → 줄기 전 기록이 그대로 남는다
    expect(await save(gz(backup({ settings: { links: { c: "3" }, minCash: 5 } })))).toMatchObject({ name: "history/2026-12-01T21-01-00.json.gz" });
    expect(g.store.get("history/2026-12-01-edits.json.gz")).toBe(kept);
    expect(kept).not.toBeUndefined();
    // 다음 날부터는 다시 그날 기록 하나
    t = "2026-12-02T03:00:00Z";
    expect(await save(gz(backup({ settings: { links: { c: "3", d: "4" }, minCash: 5 } })))).toMatchObject({ name: "history/2026-12-02-edits.json.gz" });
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

import { makeCloudRead } from "../cloudsave.mjs";
import { gunzipSync as gunzip2, gzipSync as gzip2 } from "node:zlib";

describe("최신 자료 읽기(읽기 전용 보기)", () => {
  const token = async () => "t";
  const res = (status, buf) => ({ status, ok: status >= 200 && status < 300, arrayBuffer: async () => buf });
  it("풀려서 온 본문은 다시 압축해 돌려준다", async () => {
    const calls = [];
    const read = makeCloudRead({ bucket: "b", token, fetchFn: async (u, o) => { calls.push([u, o]); return res(200, Buffer.from('{"a":1}')); } });
    const r = await read();
    expect(r.status).toBe(200);
    expect(gunzip2(r.gz).toString()).toBe('{"a":1}');
    expect(calls[0][0]).toContain("/o/latest.json.gz?alt=media");
    expect(calls[0][1].headers.authorization).toBe("Bearer t");
  });
  it("압축된 채로 오면 그대로, 없으면 404, 실패는 502", async () => {
    const gz = gzip2(Buffer.from("{}"));
    expect((await makeCloudRead({ bucket: "b", token, fetchFn: async () => res(200, gz) })()).gz.equals(gz)).toBe(true);
    expect((await makeCloudRead({ bucket: "b", token, fetchFn: async () => res(404, Buffer.alloc(0)) })()).status).toBe(404);
    expect((await makeCloudRead({ bucket: "b", token, fetchFn: async () => res(500, Buffer.alloc(0)) })()).status).toBe(502);
    expect((await makeCloudRead({ bucket: "b", token, fetchFn: async () => { throw new Error("x"); } })()).status).toBe(502);
  });
});

// 제안서 2차 5-2 2번(2026-12-11): 옛 자료를 가진 탭·PC가 저장해도 버킷 최신본의 자료가 과거로 돌아가지 않는다.
// 자료(확장·엑셀)마다 받은 시각을 견주어, 최신본 쪽이 더 새것이면 그 자료는 최신본 것을 남긴다. 본인이 정한 값은 보낸 것을 쓴다.
describe("옛 자료로 최신본 덮지 않기", () => {
  function gcsWithBodies() {
    const bodies = new Map(), metas = new Map();
    const fetchFn = async (url, init = {}) => {
      if (url.includes("/upload/")) {
        const t = init.body.toString("latin1");
        const meta = JSON.parse(t.split("\r\n\r\n")[1].split("\r\n--")[0]);
        const start = t.indexOf("\r\n\r\n", t.indexOf("content-type: application/json\r\n\r\n", t.indexOf("\r\n--") + 4)) + 4;
        const end = t.lastIndexOf("\r\n--");
        bodies.set(meta.name, init.body.subarray(start, end)); metas.set(meta.name, meta.metadata);
        return { ok: true, status: 200, json: async () => ({}) };
      }
      const name = decodeURIComponent(url.split("/o/")[1].split("?")[0]);
      if (!bodies.has(name)) return { ok: false, status: 404, json: async () => ({}) };
      if (url.includes("alt=media")) { const b = bodies.get(name); return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) }; }
      return { ok: true, status: 200, json: async () => ({ generation:"1", metadata: metas.get(name) }) };
    };
    const latest = () => JSON.parse(gunzipSync(bodies.get(LATEST)).toString("utf8"));
    return { fetchFn, latest };
  }
  it("옛 확장이 보낸 조각에 삭제 표시도 함께 있으면 버린 조각을 실제 저장에서도 제외한다", async () => {
    const g = gcsWithBodies();
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn });
    const source = { label: "분개장", at: "2026-12-02", parts: {}, removed: { a: "2026-12-01" } };
    await save(gz(backup({ extension: { wehago_journal: source } })));
    const stale = { ...source, parts: { a: { at: "2026-12-01", rows: [1] } } };
    await save(gz(backup({ extension: { wehago_journal: stale }, settings: { minCash: 1 } })));
    expect(g.latest().extension.wehago_journal).toEqual(source);
  });

  it("최신본에서 뺀 조각은 다른 PC가 예전 것을 보내도 되살리지 않고 나중 수집만 받는다", async () => {
    const g = gcsWithBodies();
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn });
    const removed = { a: "2026-12-01" };
    const source = { label: "분개장", at: "2026-12-02", parts: {}, removed };
    await save(gz(backup({ extension: { wehago_journal: source } })));
    await save(gz(backup({ extension: ext("2026-12-01"), settings: { minCash: 1 } })));
    expect(g.latest().extension.wehago_journal).toEqual(source);
    await save(gz(backup({ extension: ext("2026-12-03") })));
    expect(g.latest().extension.wehago_journal.parts.a.at).toBe("2026-12-03");
  });

  const ext = (journalAt, planAt) => ({
    wehago_journal: { label: "분개장", parts: { a: { at: journalAt, rows: [{ 금액: journalAt }] } } },
    ...(planAt ? { wehago_plan: { label: "자금계획", parts: { p: { at: planAt, rows: [{ 금액: planAt }] } } } } : {}),
  });

  it("최신본보다 오래된 자료는 최신본 것을 남기고, 더 새 자료와 정한 값은 보낸 것을 쓴다", async () => {
    const g = gcsWithBodies();
    let t = "2026-12-10T01:00:00Z";
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date(t) });
    await save(gz(backup({ extension: ext("2026-12-10T00:00:00Z", "2026-12-09T00:00:00Z"), settings: { minCash: 1 } })));
    t = "2026-12-10T02:00:00Z";
    // 아침에 열어 둔 탭: 분개장은 옛것, 자금계획은 더 새것, 정한 값은 바꿈
    const r = await save(gz(backup({ extension: ext("2026-12-09T00:00:00Z", "2026-12-10T01:30:00Z"), settings: { minCash: 2 } })));
    expect(r).toMatchObject({ saved: true, kept: ["wehago_journal"] });
    const l = g.latest();
    expect(l.extension.wehago_journal.parts.a.at).toBe("2026-12-10T00:00:00Z");
    expect(l.extension.wehago_plan.parts.p.at).toBe("2026-12-10T01:30:00Z");
    expect(l.settings).toEqual({ minCash: 2 });
  });

  it("최신본에만 있는 자료는 남긴다", async () => {
    const g = gcsWithBodies();
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-12-10T01:00:00Z") });
    await save(gz(backup({ extension: ext("2026-12-10T00:00:00Z", "2026-12-09T00:00:00Z") })));
    const r = await save(gz(backup({ extension: ext("2026-12-10T00:00:00Z"), settings: { minCash: 3 } })));
    expect(r.kept).toEqual(["wehago_plan"]);
    expect(g.latest().extension.wehago_plan).toBeTruthy();
  });

  it("옛 탭이 조각 하나만 새로 받아도, 나머지 조각은 최신본의 더 새 것을 남긴다", async () => {
    const g = gcsWithBodies();
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-12-10T01:00:00Z") });
    const j = (parts) => ({ wehago_journal: { label: "분개장", parts } });
    await save(gz(backup({ extension: j({ a: { at: "2026-12-10T00:00:00Z", rows: [1] }, b: { at: "2026-12-10T00:00:00Z", rows: [2] } }) })));
    // 다른 PC: a·b 는 어제 것, c 하나만 방금 받음
    const r = await save(gz(backup({ extension: j({ a: { at: "2026-12-09T00:00:00Z", rows: [0] }, b: { at: "2026-12-09T00:00:00Z", rows: [0] }, c: { at: "2026-12-10T00:30:00Z", rows: [3] } }) })));
    expect(r).toMatchObject({ saved: true, kept: ["wehago_journal"] });
    const p = g.latest().extension.wehago_journal.parts;
    expect([p.a.rows, p.b.rows, p.c.rows]).toEqual([[1], [2], [3]]);
  });

  it("보낸 쪽이 새로 모으며 뺀 조각은 다시 넣지 않는다", async () => {
    const g = gcsWithBodies();
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-12-10T01:00:00Z") });
    const j = (parts) => ({ wehago_journal: { label: "분개장", parts } });
    await save(gz(backup({ extension: j({ a: { at: "2026-12-09T00:00:00Z", rows: [1] }, old: { at: "2026-12-09T00:00:00Z", rows: [9] } }) })));
    await save(gz(backup({ extension: j({ a: { at: "2026-12-10T00:00:00Z", rows: [2] } }) })));
    expect(Object.keys(g.latest().extension.wehago_journal.parts)).toEqual(["a"]);
  });

  it("옛 자료만 보내고 정한 값도 같으면 다시 쓰지 않는다", async () => {
    const g = gcsWithBodies();
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-12-10T01:00:00Z") });
    await save(gz(backup({ extension: ext("2026-12-10T00:00:00Z") })));
    expect(await save(gz(backup({ extension: ext("2026-12-09T00:00:00Z") })))).toMatchObject({ saved: false, same: true });
    expect(g.latest().extension.wehago_journal.parts.a.at).toBe("2026-12-10T00:00:00Z");
  });
});

import { sourceTimes } from "../cloudsave.mjs";
import { mergeSource } from "../source-merge.mjs";
// 코덱스 검토 서버 H03: 정상으로 받아 비워진 자료(조각 0개)가 최신본의 옛 조각으로 되살아나던 것.
describe("비워진 자료는 되살리지 않는다", () => {
  it.each([2027, 2030])("%i년: 자료를 통째로 다시 받은 시각(at)보다 앞서 받은 최신본 조각은 남기지 않는다", (Y) => {
    const latest = { label: "자금계획 상세", parts: { a: { at: `${Y}-01-02T00:00:00Z`, rows: [{ x: 1 }] } } };
    const sent = { label: "자금계획 상세", at: `${Y}-01-05T00:00:00Z`, parts: {} };
    const r = mergeSource(sent, latest);
    expect(Object.keys(r.source.parts)).toEqual([]);
    expect(r.kept).toBe(0);
    expect(sourceTimes({ extension: { s: sent } })["extension/s"]).toBe(`${Y}-01-05T00:00:00Z`);
    // 다른 PC가 그 뒤에 받은 조각은 남긴다
    const later = { label: "자금계획 상세", parts: { a: { at: `${Y}-01-06T00:00:00Z`, rows: [{ x: 1 }] } } };
    expect(mergeSource(sent, later).kept).toBe(1);
  });
});

// 땜빵 조사 묶음 1(2026-12-17): 일부러 뺀 조각인지를 두 PC 시계로 짐작하지 않는다 — 뺀 조각의 받은 시각(removed)으로 바로 안다.
describe("뺀 조각은 시계가 아니라 뺀 기록으로 안다", () => {
  const part = (at) => ({ at, rows: [{ x: 1 }] });
  it("시계가 늦은 PC가 뺀 조각을 다른 PC 최신본에서 되살리지 않는다", () => {
    const latest = { label: "카드", parts: { a: part("2026-12-10T00:00:00Z") } };
    const sent = { label: "카드", at: "2026-12-05T00:00:00Z", parts: {}, removed: { a: "2026-12-10T00:00:00Z" } };
    expect(Object.keys(mergeSource(sent, latest).source.parts)).toEqual([]);
  });
  // 사후 검토(2026-12-17): 받은 시각이 다르다고 되살리면, 두 PC가 같은 조각을 따로 받은 경우 뺀 조각(열쇠가 바뀐 옛 조각 등)이 되살아나 두 번 센다.
  // 뺀 기록에 있는 조각은 받은 시각과 상관없이 뺀다. 다른 PC가 그 조각을 정말 새로 받았으면 그 PC가 다음에 보낼 때 자기 조각으로 다시 넣는다.
  // 검토(2026-12-17): 뺀 기록은 그 PC가 다시 받을 때까지 남으므로, 「언제나 뺌」이면 뺀 뒤 다른 PC가 새로 받은 조각이 저장마다 생겼다 없어진다.
  // 자료를 통째로 늦게 받은 쪽(at)의 조각 모음을 따른다: 보낸 쪽이 통째로 받은 뒤에 다른 PC가 받은 조각만 남긴다.
  it("뺀 뒤 다른 PC가 새로 받은 조각(보낸 쪽이 통째로 받은 때보다 늦음)은 남긴다", () => {
    const latest = { label: "카드", parts: { a: part("2026-12-13T00:00:00Z") } };
    const sent = { label: "카드", at: "2026-12-12T00:00:00Z", parts: {}, removed: { a: "2026-12-10T00:00:00Z" } };
    expect(mergeSource(sent, latest).kept).toBe(1);
  });
  it("다른 PC가 따로 받은 같은 조각이라도 보낸 쪽이 통째로 받은 때보다 앞이면 되살리지 않는다(두 번 세지 않게)", () => {
    const latest = { label: "카드", parts: { a: part("2026-12-11T00:00:00Z") } };
    const sent = { label: "카드", at: "2026-12-12T00:00:00Z", parts: {}, removed: { a: "2026-12-10T00:00:00Z" } };
    expect(Object.keys(mergeSource(sent, latest).source.parts)).toEqual([]);
  });
  it("보낸 쪽에 통째로 받은 때도 조각 시각도 없으면 뺀 조각을 되살리지 않는다", () => {
    const latest = { label: "카드", parts: { a: part("2026-12-13T00:00:00Z") } };
    const sent = { label: "카드", parts: {}, removed: { a: "2026-12-10T00:00:00Z" } };
    expect(Object.keys(mergeSource(sent, latest).source.parts)).toEqual([]);
  });
  it("뺀 기록이 있어도 보낸 쪽이 몰랐던 다른 조각은 남긴다", () => {
    const latest = { label: "카드", parts: { b: part("2026-12-01T00:00:00Z") } };
    const sent = { label: "카드", at: "2026-12-12T00:00:00Z", parts: {}, removed: { a: "2026-12-10T00:00:00Z" } };
    expect(Object.keys(mergeSource(sent, latest).source.parts)).toEqual(["b"]);
  });
});

import { HISTORY_NAME, SNAPSHOT_NAME } from "../cloudsave.mjs";
it("같은 초의 시각 기록은 구분하고 같은 밀리초 충돌도 새 이름으로 만든다", async () => {
  const now = () => new Date("2026-12-01T00:00:00.100Z");
  expect(historyName(now())).not.toBe(historyName(new Date("2026-12-01T00:00:00.800Z")));
  const g = fakeGcs(), attempts = [];
  const save = makeCloudSave({ bucket: "b", token: async () => "T", now, fetchFn: async (url, opt) => {
    if (url.includes("/upload/") && opt.body.includes("history/")) {
      attempts.push(url);
      if (attempts.length === 1) return { ok: false, status: 412 };
    }
    return g.fetchFn(url, opt);
  } });
  const r = await save(gz(backup()));
  expect(attempts).toHaveLength(2);
  expect(attempts.every(url => url.includes("ifGenerationMatch=0"))).toBe(true);
  expect(r.saved).toBe(true);
  expect(r.name).not.toBe(historyName(now()));
  expect(SNAPSHOT_NAME.test(r.name) && HISTORY_NAME.test(r.name)).toBe(true);
});

it("같은 자료를 가진 오래된 기기가 최신 제출본과 비교용 숫자를 지우지 않는다", async () => {
  const { mergeLatest, needMerge, editSizes, sourceSigs } = await import("../cloudsave.mjs");
  const doc = { confirmed:true, at:"2026-12-01T00:00:00Z", asOf:"2026-11-30", html:"a" };
  const settings = {reportArchive:{month:{"2026-11":doc}},reportHistory:{months:{"2026-11":{profit:2}}}};
  const latest = backup({settings}), sent = backup();
  expect(mergeLatest(sent,latest).backup.settings).toEqual(settings);
  expect(needMerge({editSizes:editSizes(latest),srcSig:sourceSigs(latest)},sent)).toBe(true);
});

it.each([2026, 2030])("법인세 연말 추정 기록은 두 기기 것을 달마다 합친다(%i)", async (y) => {
  const { mergeLatest } = await import("../cloudsave.mjs");
  const est = (m, d, pretax) => ({ year: y, month: `${y}${m}`, day: `${y}${m}${d}`, pretax });
  const at = t => ({ savedAt: { "s:closing-estlog": { at: `${y}-12-0${t}T00:00:00.000Z` } } });
  const x = backup({ settings: { "closing-estlog": [est("10", "31", 1), est("11", "05", 2)] }, ...at(1) });
  const z = backup({ settings: { "closing-estlog": [est("09", "30", 3), est("11", "30", 4)] }, ...at(2) });
  const want = [est("09", "30", 3), est("10", "31", 1), est("11", "30", 4)];
  expect(mergeLatest(x, z).backup.settings["closing-estlog"]).toEqual(want);
  expect(mergeLatest(z, x).backup.settings["closing-estlog"]).toEqual(want);
});

it("연말 추정: 같은 날 다시 남긴 달은 나중에 저장한 값이 어느 방향으로 합쳐도 남는다", async () => {
  const { mergeLatest } = await import("../cloudsave.mjs");
  const mk = (pretax, h) => backup({ settings: { "closing-estlog": [{ year: 2026, month: "202612", day: "20261231", pretax }] }, savedAt: { "s:closing-estlog": { at: `2026-12-31T${h}:00:00.000Z` } } });
  const newer = mk(1000, "05"), older = mk(900, "01");
  for (const [a, b] of [[newer, older], [older, newer]]) expect(mergeLatest(a, b).backup.settings["closing-estlog"][0].pretax).toBe(1000);
});

// PC를 바꿔도 최신 자료가 보이게(2026-12-28): 사이트를 열 때 본문 없이 지문만 먼저 견준다.
describe("최신본 지문만 읽기", () => {
  const token = async () => "t", ok = (metadata) => ({ ok: true, status: 200, json: async () => ({ generation: "3", metadata }) });
  const read = async (fetchFn) => (await import("../cloudsave.mjs")).makeCloudSig({ bucket: "b", token, fetchFn })();
  it("최신본의 해시와 자료별 지문을 준다(본문은 받지 않음)", async () => {
    const urls = [];
    const r = await read(async (u) => { urls.push(u); return ok({ sha256: "s", srcSig: '{"extension/a":"1"}', madeAt: "x" }); });
    expect(r).toEqual({ status: 200, sha256: "s", srcSig: { "extension/a": "1" } });
    expect(urls).toHaveLength(1);
    expect(urls[0]).not.toContain("alt=media");
  });
  it("없으면 404, 실패는 502", async () => {
    expect((await read(async () => ({ ok: false, status: 404 }))).status).toBe(404);
    expect((await read(async () => ({ ok: false, status: 500 }))).status).toBe(502);
    expect((await read(async () => { throw new Error("x"); })).status).toBe(502);
  });
});

// 2026-12-29: 고친 값마다 이름을 꼬리표에 적어, 40건쯤 더 쌓이면 버킷이 저장을 거절(400)할 뻔했다. 꼬리표에는 건수가 늘지 않는 값만 적는다.
describe("꼬리표 크기", () => {
  /** 실제 버킷처럼 꼬리표가 8,192바이트를 넘으면 400. */
  const strict = (g) => async (url, init) => {
    if (url.includes("/upload/")) {
      const m = JSON.parse(init.body.toString("utf8").split("\r\n\r\n")[1].split("\r\n--")[0]).metadata;
      const n = Object.entries(m).reduce((a, [k, v]) => a + Buffer.byteLength(k) + Buffer.byteLength(v), 0);
      if (n > 8192) return { ok: false, status: 400 };
      g.last = n;
    }
    return g.fetchFn(url, init);
  };
  const edits = (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`2027-01-04|week.pay.${i}|거래처 이름 ${i} 적요`, { v: `고친 글 ${i}` }]));
  it("고친 값이 2,000건이어도 저장되고, 꼬리표 크기는 1건일 때와 거의 같다", async () => {
    const g = fakeGcs(); let t = 0;
    const save = makeCloudSave({ bucket: "b", token: async () => "T", fetchFn: strict(g), now: () => new Date(Date.UTC(2026, 11, 29, 1, 0, t++)) });
    expect((await save(gz(backup({ reportEdits: edits(1) })))).saved).toBe(true);
    const one = g.last;
    expect(await save(gz(backup({ reportEdits: edits(2000) })))).toMatchObject({ status: 200, saved: true });
    expect(g.last - one).toBeLessThan(10);
  });
  it("그래도 넘치면 요약부터 빼고 저장은 한다. 지문까지 빠지면 다음 저장은 본문을 읽어 합친다", async () => {
    const { fitMeta, metaBytes, META_BYTES, needMerge } = await import("../cloudsave.mjs");
    const base = { sha256: "x".repeat(64), syncSig: "s" };
    expect(fitMeta({ ...base, has: "h", srcSig: "g" })).toEqual({ ...base, has: "h", srcSig: "g" });
    expect(fitMeta({ ...base, has: "h".repeat(9000), srcSig: "g" })).toEqual({ ...base, srcSig: "g" });
    expect(metaBytes(fitMeta({ ...base, has: "h".repeat(9000), srcSig: "가".repeat(4000) }))).toBeLessThan(META_BYTES);
    const b = backup(), { createHash } = await import("node:crypto");
    const sync = createHash("sha256").update(JSON.stringify([b.settings, b.reportEdits, b.checkFixes, b.transferLog, b.savedAt])).digest("hex");
    expect(needMerge({ syncSig: sync, srcSig: null, srcAt: null }, b)).toBe(true);
  });
});
