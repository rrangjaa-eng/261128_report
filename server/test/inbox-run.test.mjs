// 업무일지 「지금 읽기」: 메일·드라이브 예약 작업 하나를 시작하는 길(inbox-run.mjs).
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect } from "vitest";
import { makeHandler } from "../app.mjs";
import { INBOX } from "../worklog.mjs";
import { FIRE_TEXT, ASK, makeInboxRun, RUN_WAIT } from "../inbox-run.mjs";

const T0 = Date.parse("2031-01-15T05:00:00.000Z"), iso = (ms) => new Date(ms).toISOString(), MIN = 60_000;
const SESSION = "https://claude.ai/code/session_abc";
/** 가짜 버킷(판 번호가 맞을 때만 씀)과 가짜 Claude. fire = 시작 요청의 답. */
function world({ fire = () => ({ ok: true, status: 200, json: async () => ({ claude_code_session_url: SESSION }) }), readAt = iso(T0 - 300 * MIN), key = "K", routine = "trig_x" } = {}) {
  const store = new Map([[INBOX, { text: JSON.stringify({ version: 1, readAt, items: [] }), gen: 1 }]]), fires = [];
  const w = { now: T0, store, fires, down: false };
  let gen = 100;
  const fetchFn = async (url, init = {}) => {
    const u = new URL(url);
    if (u.host === "api.anthropic.com") { fires.push({ url, ...init }); return fire(fires.length); }
    if (w.down) return { ok: false, status: 503, json: async () => ({}), text: async () => "" };
    if (u.pathname.includes("/upload/")) {
      const name = u.searchParams.get("name"), cur = store.get(name);
      if (String(cur?.gen ?? 0) !== u.searchParams.get("ifGenerationMatch")) return { ok: false, status: 412, json: async () => ({}) };
      if (w.failPuts) { w.failPuts--; return { ok: false, status: 503, json: async () => ({}) }; }
      store.set(name, { text: init.body, gen: ++gen });
      if (w.lostReply) { w.lostReply--; throw new Error("끊김"); }
      return { ok: true, status: 200, json: async () => ({ generation: String(gen) }) };
    }
    const name = decodeURIComponent(u.pathname.split("/o/")[1]), cur = store.get(name);
    if (w.noInbox && name === INBOX) return { ok: false, status: 503, text: async () => "" };
    return cur ? { ok: true, status: 200, headers: new Map([["x-goog-generation", String(cur.gen)]]), text: async () => cur.text } : { ok: false, status: 404, headers: new Map(), text: async () => "" };
  };
  w.run = makeInboxRun({ bucket: "b", token: async () => "T", key, routine, fetchFn, now: () => new Date(w.now) });
  w.read = (at) => store.set(INBOX, { text: JSON.stringify({ version: 1, readAt: iso(at), items: [] }), gen: ++gen });
  return w;
}

describe("지금 읽기", () => {
  it("예약 작업 하나를 시작하고 누른 때와 진행 주소를 적는다", async () => {
    const w = world();
    expect(await w.run.start()).toEqual({ status: 200, run: { on: true, state: "reading", askedAt: iso(T0), url: SESSION } });
    expect(w.fires).toHaveLength(1);
    expect(w.fires[0].url).toBe("https://api.anthropic.com/v1/claude_code/routines/trig_x/fire");
    expect(w.fires[0].method).toBe("POST");
    expect(w.fires[0].headers).toMatchObject({ authorization: "Bearer K", "anthropic-version": "2023-06-01" });
    expect(JSON.parse(w.fires[0].body)).toEqual({ text: FIRE_TEXT });   // 단추로 시작했다는 말만 보낸다(메일·개인 정보 없음)
    expect(FIRE_TEXT).toMatch(/「지금 읽기」 단추로 시작.*정기 실행이 아/);
    expect(await w.run.state(iso(T0 - MIN))).toEqual({ on: true, state: "reading", askedAt: iso(T0), url: SESSION });
    expect((await w.run.state(iso(T0 + MIN))).state).toBe("idle");
    w.now += RUN_WAIT; expect((await w.run.state(iso(T0 - MIN))).state).toBe("late");
    expect([...w.store.keys()]).toEqual([INBOX, ASK]);   // 누를 때마다 사본을 쌓지 않는다
  });
  it("두 번 누르거나 두 기기에서 동시에 눌러도 한 번만 시작한다", async () => {
    const w = world();
    const rs = await Promise.all([w.run.start(), w.run.start()]);
    expect(rs.map((r) => r.status)).toEqual([200, 200]);
    expect(rs.filter((r) => r.already)).toHaveLength(1);
    w.now += 5 * MIN;
    expect(await w.run.start()).toMatchObject({ status: 200, already: true, run: { askedAt: iso(T0) } });
    expect(w.fires).toHaveLength(1);
  });
  it("다 읽었거나 기다리는 시간이 지났으면 다시 시작한다", async () => {
    const w = world();
    await w.run.start(); w.now += 3 * MIN; w.read(T0 + MIN);
    expect(await w.run.start()).not.toHaveProperty("already");
    w.now += RUN_WAIT;
    expect(await w.run.start()).not.toHaveProperty("already");
    expect(w.fires).toHaveLength(3);
  });
  it.each([[400, "멈춰"], [401, "열쇠"], [403, "권한"], [404, "찾지 못"], [429, "잠시 뒤"], [500, "Claude"]])("시작하지 못하면(%i) 까닭을 말하고 바로 다시 누를 수 있다", async (status, word) => {
    const w = world({ fire: (n) => (n === 1 ? { ok: false, status, json: async () => ({ error: { message: "secret detail" } }) } : { ok: true, status: 200, json: async () => ({}) }) });
    const r = await w.run.start();
    expect(r.status).toBe(502); expect(r.error).toContain(word); expect(r.error).not.toContain("secret");
    expect(await w.run.state()).toEqual({ on: true, state: "idle" });
    expect(await w.run.start()).toEqual({ status: 200, run: { on: true, state: "reading", askedAt: iso(T0) } });
  });
  it("답을 못 받으면 시작됐을 수 있으므로 다시 시작하지 않고 기다린다", async () => {
    const w = world({ fire: () => { throw new Error("timeout"); } });
    expect(await w.run.start()).toMatchObject({ status: 200, unsure: true, run: { askedAt: iso(T0) } });
    expect(await w.run.start()).toMatchObject({ already: true });
    expect(w.fires).toHaveLength(1);
  });
  it.each([502, 504])("중간에서 끊긴 답(%i)도 시작됐을 수 있으므로 기다린다", async (status) => {
    const w = world({ fire: () => ({ ok: false, status, json: async () => ({}) }) });
    expect(await w.run.start()).toMatchObject({ status: 200, unsure: true });
    expect(await w.run.start()).toMatchObject({ already: true });
  });
  it("누른 때는 적혔는데 버킷의 답만 끊겼으면 다시 읽어 보고 이어서 시작한다", async () => {
    const w = world(); w.lostReply = 1;
    expect(await w.run.start()).toMatchObject({ status: 200, run: { state: "reading" } });
    expect(w.fires).toHaveLength(1);
  });
  it("시작 실패 뒤 적은 때를 지우는 것이 한 번 실패하면 다시 지우고, 끝내 못 지우면 언제 누를 수 있는지 말한다", async () => {
    const bad = () => ({ ok: false, status: 401, json: async () => ({}) }), a = world({ fire: () => { a.failPuts = 1; return bad(); } });
    expect((await a.run.start()).status).toBe(502); expect((await a.run.state()).state).toBe("idle");
    const b = world({ fire: () => { b.failPuts = 9; return bad(); } });
    const r = await b.run.start();
    expect(r.error).toContain("20분 뒤"); expect(r.run).toMatchObject({ state: "reading", askedAt: iso(T0) });   // 화면이 까닭을 읽는 중 글로 덮지 않게
  });
  it("초안 칸만 못 읽으면 다 읽었는지 모르므로 「이미 읽는 중」이라 하지 않고 알린다", async () => {
    const w = world();
    await w.run.start(); w.now += 3 * MIN; w.read(T0 + MIN); w.noInbox = true;
    const r = await w.run.start();
    expect(r.status).toBe(502); expect(r).not.toHaveProperty("already"); expect(w.fires).toHaveLength(1);
  });
  it("버킷에 먼저 적지 못하면 시작하지 않는다", async () => {
    const w = world(); w.down = true;
    expect((await w.run.start()).status).toBe(502);
    expect(w.fires).toHaveLength(0);
    expect(await w.run.state()).toBeNull();   // 모른다고 한다(다 읽은 것으로 보이지 않게)
  });
  it("열쇠 앞뒤에 붙은 빈칸·줄바꿈은 떼고 쓴다", async () => {
    const w = world({ key: " K\n" });
    await w.run.start(); expect(w.fires[0].headers.authorization).toBe("Bearer K");
  });
  it("열쇠가 없으면 꺼져 있다", async () => {
    const w = world({ key: "" });
    expect(await w.run.state()).toEqual({ on: false });
    expect((await w.run.start()).status).toBe(503);
    expect(w.fires).toHaveLength(0);
  });
  it("진행 주소는 claude.ai 것만 적는다", async () => {
    const w = world({ fire: () => ({ ok: true, status: 200, json: async () => ({ claude_code_session_url: "https://claude.ai.evil.example/x" }) }) });
    expect((await w.run.start()).run).toEqual({ on: true, state: "reading", askedAt: iso(T0) });
  });
});

describe("/api/worklog-inbox/run", () => {
  const open = async (opts) => { const s = createServer(makeHandler({ check: async (h) => (h["x-test"] === "me" ? { ok: true, email: "me" } : { ok: false, status: 403 }), root: "/nonexistent", ...opts })); await new Promise((r) => s.listen(0, r)); return { s, url: `http://127.0.0.1:${s.address().port}/api/worklog-inbox` }; };
  it("본인이 사이트에서 POST 로 누를 때만 시작한다", async () => {
    let n = 0;
    const { s, url } = await open({ inboxRun: { start: async () => { n++; return { status: 200, run: { on: true } }; } } });
    const h = { "x-test": "me", "x-report-save": "1" }, post = (headers) => fetch(`${url}/run`, { method: "POST", headers, body: "{}" });
    expect((await post({ "x-report-save": "1" })).status).toBe(403);
    expect((await post({ "x-test": "me" })).status).toBe(403);
    expect((await post({ ...h, origin: "https://evil.example" })).status).toBe(403);
    expect((await fetch(`${url}/run`, { headers: h })).status).toBe(405);
    expect(n).toBe(0);
    expect(await (await post(h)).json()).toEqual({ status: 200, run: { on: true } });
    expect(n).toBe(1);
    s.close();
  });
  it("초안을 읽을 때 지금 읽는 중인지도 함께 준다", async () => {
    const { s, url } = await open({ inbox: { get: async () => ({ status: 200, data: { readAt: "R" }, generation: "0" }) }, inboxRun: { state: async (readAt) => ({ on: true, state: "idle", askedAt: readAt }) } });
    expect(await (await fetch(url, { headers: { "x-test": "me" } })).json()).toMatchObject({ status: 200, run: { on: true, askedAt: "R" } });
    s.close();
  });
});

describe("배포 설정", () => {
  const yml = readFileSync(resolve(import.meta.dirname, "../../.github/workflows/deploy.yml"), "utf8"), srv = readFileSync(resolve(import.meta.dirname, "../server.mjs"), "utf8");
  it("열쇠는 저장소 Secret 에서만 오고, 저녁 예약 작업을 시작한다", () => {
    expect(yml).toContain("##INBOX_RUN_KEY=${{ secrets.INBOX_RUN_KEY }}##INBOX_ROUTINE=trig_");
    expect(srv).toContain("process.env.INBOX_RUN_KEY"); expect(srv).toContain("process.env.INBOX_ROUTINE");
  });
});
