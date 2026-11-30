import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeHandler } from "../app.mjs";

let dir, server, base, lawCalls = [];
const law = async (q) => { lawCalls.push(q); return { status: 200, law: q.law, jo: q.jo, sub: q.sub, text: "가짜 조문" }; };
const check = async (h) => (h["x-test"] === "me" ? { ok: true, email: "me@example.com" } : { ok: false });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "dist-"));
  await writeFile(join(dir, "index.html"), "<h1>hi</h1>");
  server = createServer(makeHandler({ check, root: dir, law }));
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
afterAll(async () => { server.close(); await rm(dir, { recursive: true }); });

const get = (path, me = true) => fetch(base + path, { headers: me ? { "x-test": "me" } : {} });

describe("서버", () => {
  it("허용 안 된 요청은 화면도 403", async () => { expect((await get("/", false)).status).toBe(403); });
  it("허용된 요청은 화면을 받는다", async () => {
    const r = await get("/");
    expect(r.status).toBe(200);
    expect(await r.text()).toContain("hi");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
  });
  it("/api/me 는 로그인 계정을 준다", async () => { expect(await (await get("/api/me")).json()).toEqual({ email: "me@example.com" }); });
  it("폴더 밖 파일은 못 읽는다", async () => { expect((await get("/..%2f..%2fetc%2fpasswd")).status).toBe(404); });
  it("POST 는 받지 않는다", async () => {
    expect((await fetch(base + "/", { method: "POST", headers: { "x-test": "me" } })).status).toBe(405);
  });
});

describe("/api/law", () => {
  it("인증 없으면 403, law 부르지 않음", async () => {
    lawCalls = [];
    expect((await get("/api/law?law=법인세법&jo=55", false)).status).toBe(403);
    expect(lawCalls).toEqual([]);
  });
  it("인증 있으면 law 결과를 JSON 으로 전달", async () => {
    const r = await get("/api/law?law=" + encodeURIComponent("조세특례제한법") + "&jo=29&sub=8");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(r.headers.get("x-frame-options")).toBe("DENY");
    expect(await r.json()).toEqual({ status: 200, law: "조세특례제한법", jo: 29, sub: 8, text: "가짜 조문" });
    expect(lawCalls.at(-1)).toEqual({ law: "조세특례제한법", jo: 29, sub: 8 });
  });
  it("law 결과의 status 를 응답 코드로", async () => {
    const h = makeHandler({ check, root: dir, law: async () => ({ status: 400, error: "x" }) });
    const s = createServer(h);
    await new Promise((r) => s.listen(0, r));
    const r = await fetch(`http://127.0.0.1:${s.address().port}/api/law?law=a&jo=1`, { headers: { "x-test": "me" } });
    s.close();
    expect(r.status).toBe(400);
  });
  it("law 가 없으면 503", async () => {
    const s = createServer(makeHandler({ check, root: dir }));
    await new Promise((r) => s.listen(0, r));
    const r = await fetch(`http://127.0.0.1:${s.address().port}/api/law?law=a&jo=1`, { headers: { "x-test": "me" } });
    s.close();
    expect(r.status).toBe(503);
  });
});
