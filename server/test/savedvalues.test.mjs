import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { makeSavedValues } from "../savedvalues.mjs";
import { editSizes, summaryOf } from "../cloudsave.mjs";

const bk = (fx, settings = {}) => ({ kind: "report-261128-backup", version: 1, madeAt: "2026-12-01T11:20:11.000Z", extension: { big: 1 }, uploads: {}, checkFixes: fx, settings });
function fake(objs) {
  const fetchFn = async (url) => {
    if (url.includes("/o?prefix=")) return { ok: true, status: 200, json: async () => ({ items: Object.keys(objs).filter((n) => n.startsWith("history/")).map((name) => ({ name })) }) };
    const name = decodeURIComponent(url.split("/o/")[1].split("?")[0]);
    if (!objs[name]) return { ok: false, status: 404 };
    const raw = Buffer.from(JSON.stringify(objs[name]));
    const body = name.includes("T20") ? gzipSync(raw) : raw;   // 압축된 것·풀린 것 둘 다
    return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length) };
  };
  return makeSavedValues({ bucket: "b", token: async () => "t", fetchFn });
}

describe("직접 정한 값 꺼내기", () => {
  const objs = {
    "latest.json.gz": bk({ trades: {} }),
    "history/2026-12-01T20-15-40.json.gz": bk({ trades: { 가: { code: "1" } } }, { "closing-answers": { a: 1 } }),
    "history/2026-12-01T20-20-11.json.gz": bk({ trades: { 가: { code: "1" } } }, { "closing-answers": { a: 1 } }),
    "history/2026-12-02T00-44-06.json.gz": bk({ trades: {} }),
  };
  it("최신본은 값만 주고 받은 자료는 주지 않는다", async () => {
    const r = await fake(objs).get("");
    expect(r.status).toBe(200); expect(r.extension).toBeUndefined(); expect(r.checkFixes).toEqual({ trades: {} });
  });
  it("칸마다 바뀐 시각·이체 파일 기록도 주고, 예전 파일에는 빈 것으로 준다", async () => {
    const o = { "latest.json.gz": { ...bk({}), savedAt: { "s:minCash": { at: "t" } }, transferLog: [{ madeAt: "t", payDate: "d", file: "f", items: [] }] }, "history/2026-12-02-edits.json.gz": bk({}) };
    const r = await fake(o).get("");
    expect(r.savedAt).toEqual({ "s:minCash": { at: "t" } }); expect(r.transferLog).toHaveLength(1);
    const old = await fake(o).get("history/2026-12-02-edits.json.gz");
    expect(old.savedAt).toEqual({}); expect(old.transferLog).toEqual([]);
  });
  it("기록 이름이 아니면 거절", async () => {
    expect((await fake(objs).get("../x")).status).toBe(400);
    expect((await fake(objs).get("latest.json.gz")).status).toBe(400);
  });
  it("고른 기록 하나는 값까지 준다", async () => {
    const g = await fake(objs).get("history/2026-12-01T20-20-11.json.gz");
    expect(g.checkFixes.trades.가.code).toBe("1");
  });
});

// 2026-12-28: 목록을 만들려고 기록 400개(하나에 1.4MB)를 모두 풀어 읽다가 서버 메모리를 넘겨 목록이 뜨지 않았다.
// 저장할 때 기록마다 적어 둔 요약(만든 시각·항목별 크기)만 읽는다.
describe("시점 목록", () => {
  const meta = (madeAt, b) => ({ madeAt, ...(b ? { editSizes: JSON.stringify(editSizes(b)) } : {}) });
  const listed = (items) => {
    const urls = [];
    const s = makeSavedValues({ bucket: "b", token: async () => "t", fetchFn: async (url) => { urls.push(url); return { ok: true, status: 200, json: async () => ({ items }) }; } });
    return { s, urls };
  };
  it("기록이 많아도 본문은 하나도 받지 않고, 모두 최근 것부터 보인다", async () => {
    const items = Array.from({ length: 900 }, (_, i) => ({ name: `history/2026-12-02T09-00-00_${String(i).padStart(3, "0")}.json.gz`, metadata: meta(new Date(Date.UTC(2026, 11, 2, 0, 0, i)).toISOString(), bk({ trades: { 가: { code: String(i) } } })) }));
    const { s, urls } = listed(items);
    const r = await s.points();
    expect(r.status).toBe(200); expect(r.points).toHaveLength(900);
    expect(r.points[0].name).toBe(items.at(-1).name);
    expect(urls.filter((u) => !u.includes("/o?prefix="))).toEqual([]);
    for (const u of urls) expect(decodeURIComponent(u)).toContain("metadata(madeAt,has,editSizes)");   // 요약을 달라고 해야 버킷이 준다
  });
  it("그날 「정한 값」 기록도 만든 시각 순서로 서고, 기록이 아닌 이름은 뺀다", async () => {
    const { s } = listed([
      { name: "history/2026-12-02-edits.json.gz", metadata: meta("2026-12-02T03:00:00.000Z", bk({})) },
      { name: "history/2026-12-02T09-00-00.json.gz", metadata: meta("2026-12-02T00:00:00.000Z", bk({})) },
      { name: "history/other.txt" },
    ]);
    expect((await s.points()).points.map((p) => p.name)).toEqual(["history/2026-12-02-edits.json.gz", "history/2026-12-02T09-00-00.json.gz"]);
  });
  it("새 요약(has)과 2026-12-29 앞 요약(editSizes)을 같게 읽는다", async () => {
    const b = { ...bk({ trades: { 가: { code: "1" } } }, { minCash: 5, watchNotes: {} }), reportEdits: { a: { v: "x" }, d: { v: "y" } }, transferLog: [{ file: "f" }] };
    const old = meta("2026-12-02T00:00:00.000Z", b), now = { madeAt: old.madeAt, has: JSON.stringify(summaryOf(editSizes(b))) };
    const { s } = listed([{ name: "history/2026-12-02T09-00-00.json.gz", metadata: old }, { name: "history/2026-12-02T09-00-01.json.gz", metadata: now }]);
    const [x, y] = (await s.points()).points;
    expect(x.has).toEqual(y.has); expect(y.has).toEqual({ fixes: ["trades"], settings: ["minCash"], edits: 2, transfers: true });
  });
  it("담긴 항목을 알리고 빈 항목은 뺀다. 요약이 없는 옛 기록은 모른다고 준다", async () => {
    const b = { ...bk({ trades: { 가: { code: "1" } }, seen: {} }, { minCash: 5, "closing-answers": { a: 1 }, watchNotes: {} }), reportEdits: { "a|b.c|what": { v: "x" }, d: { v: "y" } }, transferLog: [{ file: "f" }] };
    const { s } = listed([{ name: "history/2026-12-02T09-00-00.json.gz", metadata: meta("2026-12-02T00:00:00.000Z", b) }, { name: "history/2026-12-01T09-00-00.json.gz", metadata: meta("2026-12-01T00:00:00.000Z") }]);
    const { points } = await s.points();
    expect(points[0].has).toEqual({ fixes: ["trades"], settings: ["minCash", "closing-answers"], edits: 2, transfers: true });
    expect(points[1].has).toBeNull();
  });
  it("목록을 못 읽으면 까닭을 준다", async () => {
    const s = makeSavedValues({ bucket: "b", token: async () => "t", fetchFn: async () => ({ ok: false, status: 503 }) });
    expect(await s.points()).toMatchObject({ status: 502, error: expect.stringContaining("503") });
  });
});
