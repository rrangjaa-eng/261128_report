import { describe, it, expect } from "vitest";
import { gzipSync } from "node:zlib";
import { makeSavedValues } from "../savedvalues.mjs";

const bk = (fx, settings = {}) => ({ kind: "report-261128-backup", version: 1, madeAt: "2026-12-01T11:20:11.000Z", extension: { big: 1 }, uploads: {}, checkFixes: fx, settings });
function fake(objs, bad = () => false) {
  const fetchFn = async (url) => {
    if (url.includes("/o?prefix=")) return { ok: true, status: 200, json: async () => ({ items: Object.keys(objs).filter((n) => n.startsWith("history/")).map((name) => ({ name })) }) };
    const name = decodeURIComponent(url.split("/o/")[1].split("?")[0]);
    if (!objs[name]) return { ok: false, status: 404 };
    if (bad(name)) return { ok: false, status: 503 };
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
  it("시점 목록: 값이 바뀐 곳만, 최근 것부터", async () => {
    const r = await fake(objs).points();
    expect(r.points.map((p) => p.name)).toEqual(["history/2026-12-02T00-44-06.json.gz", "history/2026-12-01T20-15-40.json.gz"]);
    expect(r.points[1].counts).toEqual({ fixes: { trades: 1 }, settings: ["closing-answers"], edits: 0, transfers: 0 });
    const g = await fake(objs).get("history/2026-12-01T20-20-11.json.gz");
    expect(g.checkFixes.trades.가.code).toBe("1");
  });
  it("그날 「정한 값」 기록(-edits)도 목록에 들고, 만든 시각 순서로 선다(덮어써지므로 담아 두지 않음)", async () => {
    const at = (t, fx) => ({ ...bk(fx), madeAt: t });
    const o = {
      "latest.json.gz": bk({ trades: {} }),
      "history/2026-12-02T09-00-00.json.gz": at("2026-12-02T00:00:00.000Z", { trades: { 가: { code: "1" } } }),
      "history/2026-12-02-edits.json.gz": at("2026-12-02T03:00:00.000Z", { trades: { 가: { code: "1" }, 나: { code: "2" } } }),
    };
    const s = fake(o);
    expect((await s.points()).points.map((p) => p.name)).toEqual(["history/2026-12-02-edits.json.gz", "history/2026-12-02T09-00-00.json.gz"]);
    o["history/2026-12-02-edits.json.gz"] = at("2026-12-02T04:00:00.000Z", { trades: { 가: { code: "1" }, 나: { code: "2" }, 다: { code: "3" } } });
    expect(Object.keys((await s.get("history/2026-12-02-edits.json.gz")).checkFixes.trades)).toHaveLength(3);
    expect((await s.points()).points[0].counts.fixes.trades).toBe(3);
  });
});

// 사후 검토(2026-12-17): 백업 하나를 못 읽으면 그 시점이 목록에서 조용히 빠지던 것 → 빠진 수를 알린다.
describe("시점 목록: 못 읽은 기록", () => {
  it("못 읽은 기록 수를 warn 으로 알리고, 읽은 것만 보인다", async () => {
    const objs = { "history/2026-12-01T20-15-40.json.gz": bk({ trades: { 가: { code: "1" } } }), "history/2026-12-02T00-44-06.json.gz": bk({ trades: {} }) };
    const r = await fake(objs, (n) => n.includes("12-02T")).points();
    expect(r.status).toBe(200);
    expect(r.points.map((p) => p.name)).toEqual(["history/2026-12-01T20-15-40.json.gz"]);
    expect(r.warn).toContain("1곳");
  });
});

it("일별 기록을 다시 못 읽으면 앞서 담은 옛 시점을 선택할 수 없다", async () => {
  const name = "history/2026-12-01-edits.json.gz";
  let bad = false;
  const objs = { [name]: bk({}) };
  const service = fake(objs, () => bad);
  expect((await service.points()).points).toHaveLength(1);
  bad = true;
  objs[name].madeAt = "2026-12-01T12:00:00.000Z";
  expect((await service.points()).points).toHaveLength(0);
  bad = false;
  expect((await service.points()).points[0].madeAt).toBe(objs[name].madeAt);
});

it("이체 파일 기록만 바뀐 시점도 목록에 나오고 건수가 보인다", async () => {
  const log = [{ madeAt: "2026-12-02T00:00:00.000Z", payDate: "20261204", file: "f", items: [] }];
  const objs = {
    "history/2026-12-01T20-15-40.json.gz": bk({ trades: {} }),
    "history/2026-12-02T09-00-00.json.gz": { ...bk({ trades: {} }), madeAt: "2026-12-02T00:00:00.000Z", transferLog: log },
  };
  const { points } = await fake(objs).points();
  expect(points.map(p => [p.name, p.counts.transfers])).toEqual([["history/2026-12-02T09-00-00.json.gz", 1], ["history/2026-12-01T20-15-40.json.gz", 0]]);
});
