import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { makeHandler } from "../app.mjs";
import { makeDocStore } from "../docs.mjs";
import { DOC_KINDS, DOC_MAX } from "../doc-kinds.mjs";

const PDF = Buffer.from("%PDF-1.7\n시험 파일");
// 가짜 버킷: 이름·메타데이터·내용을 받아 두고, 이미 있는 이름이면 412.
function fakeGcs({ perPage = 1000 } = {}) {
  const store = new Map();
  const json = (status, v) => ({ ok: status < 400, status, json: async () => v });
  const fetchFn = async (url, init = {}) => {
    const u = new URL(url);
    if (init.headers?.authorization !== "Bearer T") return json(401, {});
    if (u.pathname.startsWith("/upload/")) {
      const mark = init.headers["content-type"].match(/boundary=(.+)$/)[1], body = Buffer.from(init.body);
      const [, meta, media] = body.toString("latin1").split(`--${mark}`);
      const head = JSON.parse(Buffer.from(meta.split("\r\n\r\n")[1], "latin1").toString("utf8"));
      if (u.searchParams.get("ifGenerationMatch") === "0" && store.has(head.name)) return json(412, {});
      store.set(head.name, { ...head, type: media.match(/content-type: (\S+)/i)[1], data: Buffer.from(media.slice(media.indexOf("\r\n\r\n") + 4, -2), "latin1") });
      return json(200, {});
    }
    if (u.pathname.endsWith("/o")) {
      const all = [...store.keys()].filter((n) => n.startsWith(u.searchParams.get("prefix"))).sort(), from = Number(u.searchParams.get("pageToken") || 0);
      return json(200, { items: all.slice(from, from + perPage).map((name) => ({ name, size: String(store.get(name).data.length), metadata: store.get(name).metadata })), ...(from + perPage < all.length ? { nextPageToken: String(from + perPage) } : {}) });
    }
    const o = store.get(decodeURIComponent(u.pathname.split("/o/")[1]));
    if (!o) return json(404, {});
    return u.searchParams.get("alt") === "media" ? { ok: true, status: 200, arrayBuffer: async () => new Uint8Array(o.data).buffer } : json(200, { metadata: o.metadata });
  };
  return { store, fetchFn };
}
const make = (g = fakeGcs(), t = "2026-12-28T06:00:00.000Z") => { const at = { t }; return { g, at, s: makeDocStore({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date(at.t) }) }; };
const put = (s, over = {}) => s.add({ kind: "articles", name: "정관.pdf", date: "2025-01-13", body: PDF, ...over });

describe("회사 서류 보관", () => {
  it("올리면 목록에 원래 이름·날짜·올린 때·크기가 있고, 같은 내용이 열린다", async () => {
    const { s } = make();
    expect((await put(s)).status).toBe(200);
    const { docs } = await s.list();
    expect(docs).toMatchObject([{ kind: "articles", name: "정관.pdf", date: "2025-01-13", at: "2026-12-28T06:00:00.000Z", size: PDF.length }]);
    const f = await s.file(docs[0].id);
    expect(f).toMatchObject({ status: 200, type: "application/pdf", name: "정관.pdf" });
    expect(f.body.equals(PDF)).toBe(true);
  });
  it("같은 서류를 다시 올려도 앞 파일은 남는다(같은 순간이어도), 새것이 먼저", async () => {
    const { s, at } = make(fakeGcs({ perPage: 1 }));
    await put(s); await put(s);
    at.t = "2026-12-29T06:00:00.000Z";
    await put(s, { name: "새 정관.pdf" });
    expect((await s.list()).docs.map((d) => d.name)).toEqual(["새 정관.pdf", "정관.pdf", "정관.pdf"]);
  });
  it("PDF·PNG·JPG 만, 이름이 아니라 내용으로 가린다", async () => {
    const { s, g } = make();
    expect((await put(s, { body: Buffer.from("<html><script>1</script>"), name: "정관.pdf" })).status).toBe(415);
    expect(g.store.size).toBe(0);
    await put(s, { body: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]) });
    await put(s, { body: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1]) });
    expect([...g.store.values()].map((o) => o.type).sort()).toEqual(["image/jpeg", "image/png"]);
  });
  it("모르는 서류·없는 날짜·빈 이름·너무 큰 파일은 받지 않는다", async () => {
    const { s, g } = make();
    for (const bad of [{ kind: "../worklog" }, { kind: "" }, { date: "" }, { date: "2026-02-30" }, { name: " " }]) expect((await put(s, bad)).status).toBe(400);
    expect((await put(s, { body: Buffer.concat([PDF, Buffer.alloc(DOC_MAX)]) })).status).toBe(413);
    expect(g.store.size).toBe(0);
  });
  it("긴 이름은 200자까지, 그림 글자가 반으로 잘려도 열린다", async () => {
    const { s } = make();
    const { id } = await put(s, { name: `${"가".repeat(199)}📄.pdf` });
    expect(encodeURIComponent((await s.file(id)).name)).toMatch(/%F0%9F%93%84$/);
  });
  it("이름을 읽지 못하면 파일을 반쪽으로 열지 않는다", async () => {
    const { s, g } = make(), { id } = await put(s);
    const s2 = makeDocStore({ bucket: "b", token: async () => "T", fetchFn: async (u, i) => (u.includes("fields=metadata") ? { ok: false, status: 500 } : g.fetchFn(u, i)) });
    expect((await s2.file(id)).status).toBe(502);
  });
  it("서류 칸 밖의 파일은 열 수 없다", async () => {
    const { s, g } = make();
    g.store.set("accounts/accounts.json", { data: Buffer.from("{}") });
    for (const id of ["../accounts/accounts.json", "articles/../../accounts/accounts.json", "accounts.json", "", "articles/없음.pdf"]) expect((await s.file(id)).status).toBe(404);
  });
  it("버킷이 실패하면 502", async () => {
    const s = makeDocStore({ bucket: "b", token: async () => "T", fetchFn: async () => ({ ok: false, status: 503, json: async () => ({}) }) });
    expect((await s.list()).status).toBe(502);
    expect((await put(s)).status).toBe(502);
  });
  it("서류 종류는 아홉 가지, 이름이 겹치지 않는다", () => { expect(new Set(DOC_KINDS).size).toBe(9); });
});

describe("/api/docs", () => {
  let srv, base; const { s, g } = make();
  const check = async (h) => (h["x-test"] === "me" ? { ok: true, email: "me@example.com" } : { ok: false });
  const me = { "x-test": "me" }, save = { ...me, "x-report-save": "1" };
  const q = `?kind=articles&date=2025-01-13&name=${encodeURIComponent("정관 (최종).pdf")}`;
  const open = async (docs) => { const v = createServer(makeHandler({ check, root: "/nope", docs })); await new Promise((r) => v.listen(0, r)); return [v, `http://127.0.0.1:${v.address().port}`]; };
  beforeAll(async () => { [srv, base] = await open(s); });
  afterAll(() => srv.close());
  it("본인만, 올리기는 전용 머리글과 같은 출처만", async () => {
    expect((await fetch(`${base}/api/docs`)).status).toBe(403);
    expect((await fetch(`${base}/api/docs/file?id=x`)).status).toBe(403);
    expect((await fetch(`${base}/api/docs${q}`, { method: "POST", headers: me, body: PDF })).status).toBe(403);
    expect((await fetch(`${base}/api/docs${q}`, { method: "POST", headers: { ...save, origin: "https://evil.example" }, body: PDF })).status).toBe(403);
    expect((await fetch(`${base}/api/docs${q}`, { method: "DELETE", headers: save })).status).toBe(405);
    expect(g.store.size).toBe(0);
  });
  it("올리고, 목록에서 찾아, 한글 이름으로 연다", async () => {
    expect((await fetch(`${base}/api/docs${q}`, { method: "POST", headers: save, body: PDF })).status).toBe(200);
    const { docs } = await (await fetch(`${base}/api/docs`, { headers: me })).json();
    const r = await fetch(`${base}/api/docs/file?id=${encodeURIComponent(docs[0].id)}`, { headers: me });
    expect(r.headers.get("content-type")).toBe("application/pdf");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(r.headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(r.headers.get("content-disposition")).toBe(`inline; filename*=UTF-8''${encodeURIComponent("정관 (최종).pdf").replace(/[()]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`);
    expect(Buffer.from(await r.arrayBuffer()).equals(PDF)).toBe(true);
  });
  it("한도를 넘으면 413", async () => {
    expect((await fetch(`${base}/api/docs${q}`, { method: "POST", headers: save, body: Buffer.alloc(DOC_MAX + 1) })).status).toBe(413);
  });
  it("저장 칸이 없으면 503", async () => {
    const [v, b] = await open(undefined);
    const st = [(await fetch(`${b}/api/docs`, { headers: me })).status, (await fetch(`${b}/api/docs/file?id=x`, { headers: me })).status, (await fetch(`${b}/api/docs${q}`, { method: "POST", headers: save, body: PDF })).status];
    v.close();
    expect(st).toEqual([503, 503, 503]);
  });
});
