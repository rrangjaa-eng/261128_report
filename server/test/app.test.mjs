import { WORKLOG_FORMAT } from "../worklog-format.mjs";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeHandler } from "../app.mjs";
import { makeTransferMade } from "../transfer-made.mjs";
import { MAX_BYTES } from "../cloudsave.mjs";
import { WORKLOG_MAX } from "../worklog.mjs";
import { gzipSync } from "node:zlib";

let dir, server, base, lawCalls = [];
const law = async (q) => { lawCalls.push(q); return { status: 200, law: q.law, jo: q.jo, sub: q.sub, text: "가짜 조문" }; };
const check = async (h) => (h["x-test"] === "me" ? { ok: true, email: "me@example.com" } : { ok: false });

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "dist-"));
  await writeFile(join(dir, "index.html"), "<h1>hi</h1>");
  await mkdir(join(dir, "download"));
  await writeFile(join(dir, "download", "report-extension-1.2.3.zip"), "PK");
  server = createServer(makeHandler({ check, root: dir, lawOc: "testoc", law }));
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
  it("/api/me 는 로그인 계정을 준다", async () => { expect(await (await get("/api/me")).json()).toEqual({ email: "me@example.com", build: "" }); });
  it("/api/me 는 지금 올라가 있는 화면의 판도 준다(켜 둔 창이 새 판을 알게)", async () => {
    const d = await mkdtemp(join(tmpdir(), "build-"));
    await writeFile(join(d, "index.html"), '<script type="module" crossorigin src="/assets/index-B7scXBJg.js"></script>');
    const s = createServer(makeHandler({ check, root: d })); await new Promise((r) => s.listen(0, r));
    try { expect((await (await fetch(`http://127.0.0.1:${s.address().port}/api/me`, { headers: { "x-test": "me" } })).json()).build).toBe("/assets/index-B7scXBJg.js"); }
    finally { s.close(); await rm(d, { recursive: true }); }
  });
  it("폴더 밖 파일은 못 읽는다", async () => { expect((await get("/..%2f..%2fetc%2fpasswd")).status).toBe(404); });
  it("POST 는 받지 않는다", async () => {
    expect((await fetch(base + "/", { method: "POST", headers: { "x-test": "me" } })).status).toBe(405);
  });
});

describe("확장 zip 내려받기", () => {
  it("본인이 아니면 403", async () => { expect((await get("/download/report-extension-1.2.3.zip", false)).status).toBe(403); });
  it("본인이면 200과 내려받기 머리글", async () => {
    const r = await get("/download/report-extension-1.2.3.zip");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("application/zip");
    expect(r.headers.get("content-disposition")).toBe('attachment; filename="report-extension-1.2.3.zip"');
    expect(await r.text()).toBe("PK");
  });
  it("다른 파일에는 내려받기 머리글이 없다", async () => { expect((await get("/")).headers.get("content-disposition")).toBeNull(); });
});

describe("/api/law-oc (조문은 확장이 이 PC 에서 받는다 — 서버는 OC 만 준다)", () => {
  it("인증 없으면 403", async () => { expect((await get("/api/law-oc", false)).status).toBe(403); });
  it("인증 있으면 OC 를 JSON 으로, 캐시 금지", async () => {
    const r = await get("/api/law-oc");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toContain("application/json");
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toEqual({ oc: "testoc" });
  });
  it("OC 가 없으면 503", async () => {
    const h = makeHandler({ check, root: dir, lawOc: "" });
    const s = createServer(h); await new Promise((r) => s.listen(0, r));
    const r = await fetch(`http://127.0.0.1:${s.address().port}/api/law-oc`, { headers: { "x-test": "me" } });
    s.close();
    expect(r.status).toBe(503);
  });
  it("/api/law: 인증 없으면 403·law 안 부름, 있으면 결과 JSON·status 를 응답 코드로", async () => {
    lawCalls = [];
    expect((await get("/api/law?law=법인세법&jo=55", false)).status).toBe(403);
    expect(lawCalls).toEqual([]);
    const r = await get("/api/law?law=" + encodeURIComponent("조세특례제한법") + "&jo=29&sub=8");
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ status: 200, law: "조세특례제한법", jo: 29, sub: 8, text: "가짜 조문" });
    expect(lawCalls.at(-1)).toEqual({ law: "조세특례제한법", jo: 29, sub: 8 });
    const h = makeHandler({ check, root: dir, lawOc: "o", law: async () => ({ status: 403, error: "등록 필요" }) });
    const s = createServer(h); await new Promise((ok) => s.listen(0, ok));
    const r2 = await fetch(`http://127.0.0.1:${s.address().port}/api/law?law=a&jo=1`, { headers: { "x-test": "me" } });
    s.close();
    expect(r2.status).toBe(403);
  });
});

describe("/api/law-delegated (시행령·시행규칙)", () => {
  it("인증 없으면 403, 있으면 law.delegated 결과", async () => {
    const calls = [];
    const law = Object.assign(async () => ({ status: 200 }), { delegated: async (q) => { calls.push(q); return { status: 200, items: [], none: [] }; } });
    const s = createServer(makeHandler({ check, root: dir, lawOc: "o", law })); await new Promise((ok) => s.listen(0, ok));
    const base = `http://127.0.0.1:${s.address().port}/api/law-delegated?law=${encodeURIComponent("조세특례제한법")}&jo=29&sub=8`;
    expect((await fetch(base)).status).toBe(403);
    const headers = { "x-test": "me" };
    const r = await fetch(base, { headers });
    await fetch(base.replace("&sub=8", "&sub="), { headers });
    s.close();
    expect(r.status).toBe(200);
    expect(calls).toEqual([{ law: "조세특례제한법", jo: 29, sub: 8 }, { law: "조세특례제한법", jo: 29, sub: 0 }]);
  });
});

describe("/api/save (본인 버킷에 두기)", () => {
  const start = async (save) => {
    const s = createServer(makeHandler({ check, root: dir, lawOc: "", save }));
    await new Promise((r) => s.listen(0, r));
    return { s, url: `http://127.0.0.1:${s.address().port}/api/save` };
  };
  it("인증 없으면 403, 저장 안 부름", async () => {
    let n = 0; const { s, url } = await start(async () => { n++; return { status: 200 }; });
    const r = await fetch(url, { method: "POST", headers: { "x-report-save": "1" }, body: "x" });
    s.close();
    expect(r.status).toBe(403); expect(n).toBe(0);
  });
  it("직접 붙이는 머리글이 없거나 다른 출처면 403", async () => {
    let n = 0; const { s, url } = await start(async () => { n++; return { status: 200 }; });
    const a = await fetch(url, { method: "POST", headers: { "x-test": "me" }, body: "x" });
    const b = await fetch(url, { method: "POST", headers: { "x-test": "me", "x-report-save": "1", origin: "https://evil.example" }, body: "x" });
    s.close();
    expect([a.status, b.status]).toEqual([403, 403]); expect(n).toBe(0);
  });
  it("한도를 넘으면 413, 저장 안 부름", async () => {
    let n = 0; const { s, url } = await start(async () => { n++; return { status: 200 }; });
    const r = await fetch(url, { method: "POST", headers: { "x-test": "me", "x-report-save": "1" }, body: Buffer.alloc(MAX_BYTES + 1) });
    s.close();
    expect(r.status).toBe(413); expect(n).toBe(0);
  });
  it("허용되면 본문을 그대로 넘기고 결과를 돌려준다", async () => {
    let got; const { s, url } = await start(async (buf) => { got = buf; return { status: 200, saved: true }; });
    const r = await fetch(url, { method: "POST", headers: { "x-test": "me", "x-report-save": "1" }, body: Buffer.from([1, 2, 3]) });
    s.close();
    expect(r.status).toBe(200); expect(await r.json()).toEqual({ status: 200, saved: true }); expect([...got]).toEqual([1, 2, 3]);
  });
  it("저장 칸이 없으면 503", async () => {
    const { s, url } = await start(undefined);
    const r = await fetch(url, { method: "POST", headers: { "x-test": "me", "x-report-save": "1" }, body: "x" });
    s.close();
    expect(r.status).toBe(503);
  });
});

describe("/api/worklog", () => {
  let srv, url; const puts = [];
  const worklog = { get: async () => ({ status: 200, data: null, generation: "0" }), put: async (b, g) => { puts.push([b, g]); return { status: 200, generation: "1" }; } };
  beforeAll(async () => {
    srv = createServer(makeHandler({ check, root: dir, worklog }));
    await new Promise((r) => srv.listen(0, r));
    url = `http://127.0.0.1:${srv.address().port}/api/worklog`;
  });
  afterAll(() => srv.close());
  it("본인만 읽는다", async () => {
    expect((await fetch(url)).status).toBe(403);
    expect(await (await fetch(url, { headers: { "x-test": "me" } })).json()).toMatchObject({ generation: "0" });
  });
  it("쓰기는 전용 머리글과 같은 출처만", async () => {
    const h = { "x-test": "me", "x-worklog-generation": "0" };
    expect((await fetch(url, { method: "PUT", headers: h, body: "{}" })).status).toBe(403);
    expect((await fetch(url, { method: "PUT", headers: { ...h, "x-report-save": "1", origin: "https://evil.example" }, body: "{}" })).status).toBe(403);
    const ok = await fetch(url, { method: "PUT", headers: { ...h, "x-report-save": "1", "x-worklog-format": String(WORKLOG_FORMAT) }, body: "{\"a\":1}" });
    expect(ok.status).toBe(200);
    expect(puts).toEqual([["{\"a\":1}", "0"]]);
    expect((await fetch(url, { method: "DELETE", headers: h })).status).toBe(405);
  });
  it("압축해 보낸 본문은 풀어서 저장하고, 풀어서 한도를 넘거나 깨진 것은 받지 않는다", async () => {
    const h = { "x-test": "me", "x-worklog-generation": "3", "x-report-save": "1", "x-worklog-format": String(WORKLOG_FORMAT), "x-report-gzip": "1" }, n = puts.length;
    expect((await fetch(url, { method: "PUT", headers: h, body: gzipSync('{"b":"가"}') })).status).toBe(200);
    expect(puts.at(-1)).toEqual(['{"b":"가"}', "3"]);
    expect((await fetch(url, { method: "PUT", headers: h, body: gzipSync(Buffer.alloc(WORKLOG_MAX + 1, 32)) })).status).toBe(413);
    expect((await fetch(url, { method: "PUT", headers: h, body: "깨진 글" })).status).toBe(400);
    expect(puts).toHaveLength(n + 1);
  });
  it("일지는 압축해 준다(받을 수 있다고 한 때만)", async () => {
    expect((await fetch(url, { headers: { "x-test": "me", "accept-encoding": "gzip" } })).headers.get("content-encoding")).toBe("gzip");
    expect((await fetch(url, { headers: { "x-test": "me", "accept-encoding": "identity" } })).headers.get("content-encoding")).toBeNull();
  });
  it("배포 전에 열어 둔 창은 읽기만 한다: 저장 꼴이 옛것이면 받지 않고 새로 고침을 알린다", async () => {
    const n = puts.length, h = { "x-test": "me", "x-worklog-generation": "0", "x-report-save": "1" };
    for (const f of [{}, { "x-worklog-format": String(WORKLOG_FORMAT - 1) }, { "x-worklog-format": "x" }]) {
      const r = await fetch(url, { method: "PUT", headers: { ...h, ...f }, body: "{}" });
      expect(r.status).toBe(426); expect((await r.json()).error).toContain("새로 고");
    }
    expect(puts).toHaveLength(n);
    expect((await fetch(url, { headers: { "x-test": "me" } })).status).toBe(200);
  });
});

describe("/api/worklog-inbox", () => {
  const open = async (opts) => { const s = createServer(makeHandler({ check, root: dir, ...opts })); await new Promise((r) => s.listen(0, r)); return { s, url: `http://127.0.0.1:${s.address().port}/api/worklog-inbox` }; };
  it("본인만, 읽기만 된다(쓰는 길은 없음)", async () => {
    let puts = 0;
    const { s, url } = await open({ inbox: { get: async () => ({ status: 200, data: { version: 1, items: [] }, generation: "3" }), put: async () => { puts++; return { status: 200 }; } } });
    const h = { "x-test": "me", "x-report-save": "1", "x-store-generation": "3" };
    expect((await fetch(url)).status).toBe(403);
    expect(await (await fetch(url, { headers: h })).json()).toMatchObject({ data: { version: 1, items: [] } });
    for (const method of ["PUT", "POST", "DELETE"]) expect((await fetch(url, { method, headers: h, body: "{}" })).status).toBe(405);
    expect(puts).toBe(0);
    s.close();
  });
  it("저장 칸이 없으면 503", async () => {
    const { s, url } = await open({});
    expect((await fetch(url, { headers: { "x-test": "me" } })).status).toBe(503);
    s.close();
  });
});

describe("/api/accounts", () => {
  let srv, url; const puts = [];
  const accounts = { max: 1024, get: async () => ({ status: 200, data: null, generation: "0" }), put: async (b, g) => { puts.push([b, g]); return { status: 200, generation: "1" }; } };
  beforeAll(async () => {
    srv = createServer(makeHandler({ check, root: dir, accounts }));
    await new Promise((r) => srv.listen(0, r));
    url = `http://127.0.0.1:${srv.address().port}/api/accounts`;
  });
  afterAll(() => srv.close());
  it("본인만, 쓰기는 전용 머리글·같은 출처·판 번호, 한도 넘으면 413", async () => {
    expect((await fetch(url)).status).toBe(403);
    const h = { "x-test": "me", "x-store-generation": "7" };
    expect((await fetch(url, { method: "PUT", headers: h, body: "{}" })).status).toBe(403);
    expect((await fetch(url, { method: "PUT", headers: { ...h, "x-report-save": "1" }, body: "{}" })).status).toBe(200);
    expect(puts).toEqual([["{}", "7"]]);
    expect((await fetch(url, { method: "PUT", headers: { ...h, "x-report-save": "1" }, body: "x".repeat(2000) })).status).toBe(413);
  });
  it("저장 칸이 없으면 503", async () => {
    const s2 = createServer(makeHandler({ check, root: dir }));
    await new Promise((r) => s2.listen(0, r));
    const r = await fetch(`http://127.0.0.1:${s2.address().port}/api/accounts`, { headers: { "x-test": "me" } });
    s2.close();
    expect(r.status).toBe(503);
  });
});

describe("/api/transfer-made(만든 이체 파일을 먼저 잡기)", () => {
  it("판 번호가 어긋나면 지금 기록을 돌려주고, 모양이 틀리면 받지 않는다", async () => {
    let text = null, gen = 0;
    const fetchFn = async (u, o = {}) => {
      if (u.includes("history")) return new Response("{}");
      if (o.method !== "POST") return text === null ? new Response("", { status: 404 }) : new Response(text, { headers: { "x-goog-generation": String(gen) } });
      if (new URL(u).searchParams.get("ifGenerationMatch") !== String(gen)) return new Response("", { status: 412 });
      text = o.body; gen++;
      return new Response(JSON.stringify({ generation: String(gen) }));
    };
    const srv = createServer(makeHandler({ check, root: dir, transferMade: makeTransferMade({ bucket: "b", token: async () => "t", fetchFn }) }));
    await new Promise((r) => srv.listen(0, r));
    const url = `http://127.0.0.1:${srv.address().port}/api/transfer-made`;
    const put = (body, g) => fetch(url, { method: "PUT", headers: { "x-test": "me", "x-report-save": "1", "x-store-generation": g }, body: JSON.stringify(body) });
    const e = (file) => ({ madeAt: "2026-12-29T00:00:00.000Z", payDate: "20270101", file, items: [{ sig: "s@1", tradeName: "가상", amount: 1 }] });
    expect((await fetch(url)).status).toBe(403);
    expect((await put({ version: 1, log: [e("a")] }, "0")).status).toBe(200);
    const late = await put({ version: 1, log: [e("b")] }, "0");
    expect(late.status).toBe(409);
    expect((await late.json()).data.log.map((x) => x.file)).toEqual(["a"]);
    expect((await put({ version: 1, log: [{ file: "c" }] }, "1")).status).toBe(400);
    // 모르는 칸(계좌번호 등)이나 읽히지 않는 지급이 섞이면 원문 그대로 남기지 않게 받지 않는다.
    const odd = e("d");
    expect((await put({ version: 1, log: [{ ...odd, items: [{ ...odd.items[0], number: "1" }] }] }, "1")).status).toBe(400);
    expect((await put({ version: 1, log: [{ ...odd, items: [...odd.items, { sig: 1 }] }] }, "1")).status).toBe(400);
    expect((await put({ version: 1, log: [{ ...e("d"), making: true }] }, "1")).status).toBe(200);
    srv.close();
  });
});

describe("올려 둔 최신 자료 읽기(/api/latest)", () => {
  const serve = async (latest, fn) => {
    const d = await mkdtemp(join(tmpdir(), "dist-"));
    const s = createServer(makeHandler({ check, root: d, latest }));
    await new Promise((r) => s.listen(0, r));
    try { await fn(`http://127.0.0.1:${s.address().port}`); } finally { s.close(); await rm(d, { recursive: true }); }
  };
  it("본인만, 압축된 채로 내려 준다", async () => {
    const { gzipSync } = await import("node:zlib");
    await serve(async () => ({ status: 200, gz: gzipSync(Buffer.from('{"kind":"x"}')) }), async (b) => {
      expect((await fetch(`${b}/api/latest`)).status).toBe(403);
      const r = await fetch(`${b}/api/latest`, { headers: { "x-test": "me" } });
      expect(r.status).toBe(200);
      expect(await r.json()).toEqual({ kind: "x" });
    });
  });
  it("저장 칸이 없으면 503, 자료가 없으면 404", async () => {
    await serve(undefined, async (b) => { expect((await fetch(`${b}/api/latest`, { headers: { "x-test": "me" } })).status).toBe(503); });
    await serve(async () => ({ status: 404, error: "없음" }), async (b) => { expect((await fetch(`${b}/api/latest`, { headers: { "x-test": "me" } })).status).toBe(404); });
  });
});

describe("화면 파일 압축·보관(2026-12-04 느림 고침)", () => {
  let d2, s2, b2;
  const js = "console.log('x');".repeat(500);
  beforeAll(async () => {
    d2 = await mkdtemp(join(tmpdir(), "dist2-"));
    await writeFile(join(d2, "index.html"), "<h1>hi</h1>");
    await mkdir(join(d2, "assets"));
    await writeFile(join(d2, "assets", "index-DCLEvqT6.js"), js);
    await writeFile(join(d2, "assets", "PretendardVariable.subset.0-BHUkWNFR.woff2"), "font");
    s2 = createServer(makeHandler({ check, root: d2 }));
    await new Promise((r) => s2.listen(0, r));
    b2 = `http://127.0.0.1:${s2.address().port}`;
  });
  afterAll(async () => { s2.close(); await rm(d2, { recursive: true }); });
  const raw = (path, enc) => new Promise((ok, no) => {
    import("node:http").then(({ get }) => get(b2 + path, { headers: { "x-test": "me", ...(enc ? { "accept-encoding": enc } : {}) } }, (res) => {
      const c = []; res.on("data", (x) => c.push(x)); res.on("end", () => ok({ status: res.statusCode, headers: res.headers, body: Buffer.concat(c) }));
    }).on("error", no));
  });
  it("지문 붙은 JS: gzip 으로, 1년 보관", async () => {
    const { gunzipSync } = await import("node:zlib");
    const r = await raw("/assets/index-DCLEvqT6.js", "gzip, deflate, br");
    expect(r.status).toBe(200);
    expect(r.headers["content-encoding"]).toBe("gzip");
    expect(r.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(r.headers["vary"]).toBe("accept-encoding");
    expect(r.body.length).toBeLessThan(js.length / 10);
    expect(gunzipSync(r.body).toString()).toBe(js);
    const again = await raw("/assets/index-DCLEvqT6.js", "gzip");   // 담아 둔 압축본
    expect(gunzipSync(again.body).toString()).toBe(js);
  });
  it("gzip 을 안 받는 브라우저에는 압축 없이(담아 둔 압축본을 잘못 주지 않음)", async () => {
    const r = await raw("/assets/index-DCLEvqT6.js");
    expect(r.headers["content-encoding"]).toBeUndefined();
    expect(r.body.toString()).toBe(js);
  });
  it("index.html 은 압축해도 저장 금지 그대로", async () => {
    const r = await raw("/", "gzip");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["content-encoding"]).toBe("gzip");
  });
  it("글꼴은 압축하지 않고 1년 보관", async () => {
    const r = await raw("/assets/PretendardVariable.subset.0-BHUkWNFR.woff2", "gzip");
    expect(r.headers["content-encoding"]).toBeUndefined();
    expect(r.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect(r.body.toString()).toBe("font");
  });
});

// 코덱스 검토 서버 M10: 잘못된 주소·처리 중 예외에 서버 프로세스가 죽던 것.
describe("예외에도 서버가 살아 있다", () => {
  it("잘못된 퍼센트 글자는 400, 처리 중 예외는 500으로 답하고 다음 요청도 받는다", async () => {
    const s = createServer(makeHandler({ check, root: dir, latest: async () => { throw new Error("버킷 끊김"); } }));
    await new Promise((r) => s.listen(0, r));
    const b = `http://127.0.0.1:${s.address().port}`;
    const bad = await fetch(b + "/%E0%A4%A", { headers: { "x-test": "me" } });
    const boom = await fetch(b + "/api/latest", { headers: { "x-test": "me" } });
    const ok = await fetch(b + "/", { headers: { "x-test": "me" } });
    s.close();
    expect([bad.status, boom.status, ok.status]).toEqual([400, 500, 200]);
  });
});

describe("저장 칸이 없는 서버", () => {
  it("최신본 지문·직접 정한 값은 「올려 둔 것 없음」(404) — 503은 서버가 바쁠 때와 가를 수 없다", async () => {
    const s = createServer(makeHandler({ check, root: dir }));
    await new Promise((r) => s.listen(0, r));
    for (const p of ["latest-sig", "saved-values", "saved-points"]) expect((await fetch(`http://127.0.0.1:${s.address().port}/api/${p}`, { headers: { "x-test": "me" } })).status, p).toBe(404);
    s.close();
  });
});
