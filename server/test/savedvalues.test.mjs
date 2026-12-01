import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { makeSavedValues } from "../savedvalues.mjs";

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
  it("기록 이름이 아니면 거절", async () => {
    expect((await fake(objs).get("../x")).status).toBe(400);
    expect((await fake(objs).get("latest.json.gz")).status).toBe(400);
  });
  it("시점 목록: 값이 바뀐 곳만, 최근 것부터", async () => {
    const r = await fake(objs).points();
    expect(r.points.map((p) => p.name)).toEqual(["history/2026-12-02T00-44-06.json.gz", "history/2026-12-01T20-15-40.json.gz"]);
    expect(r.points[1].counts).toEqual({ fixes: { trades: 1 }, settings: ["closing-answers"], edits: 0 });
    const g = await fake(objs).get("history/2026-12-01T20-20-11.json.gz");
    expect(g.checkFixes.trades.가.code).toBe("1");
  });
});
