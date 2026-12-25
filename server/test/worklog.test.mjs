import { describe, it, expect } from "vitest";
import { INBOX, makeInboxRead, makeWorklogStore, WORKLOG, WORKLOG_MAX } from "../worklog.mjs";
import { IMPORT_MAX } from "../../web/src/worklog/importFile.ts";

// 가짜 버킷: 판 번호(generation)가 맞을 때만 쓴다.
function fakeGcs(failName = () => false) {
  const store = new Map(); let gen = 100; const calls = [];
  const fetchFn = async (url, init = {}) => {
    calls.push({ url, method: init.method || "GET" });
    const u = new URL(url);
    if (u.pathname.includes("/upload/")) {
      const name = u.searchParams.get("name"), want = u.searchParams.get("ifGenerationMatch");
      if (failName(name)) return { ok: false, status: 503, json: async () => ({}) };
      const cur = store.get(name);
      if (want !== null && String(cur?.gen ?? 0) !== want) return { ok: false, status: 412, json: async () => ({}) };
      const g = ++gen; store.set(name, { text: init.body, gen: g });
      return { ok: true, status: 200, json: async () => ({ generation: String(g) }) };
    }
    const name = decodeURIComponent(u.pathname.split("/o/")[1]);
    const cur = store.get(name);
    if (!cur) return { ok: false, status: 404, headers: new Map(), text: async () => "" };
    return { ok: true, status: 200, headers: new Map([["x-goog-generation", String(cur.gen)]]), text: async () => cur.text };
  };
  return { store, calls, fetchFn };
}
const body = (n = 0) => JSON.stringify({ version: 1, entries: Array.from({ length: n }, (_, i) => ({ id: `e${i}` })), cases: [], reports: [], todos: [] });

describe("업무일지 저장", () => {
  it("처음엔 비어 있고, 판 번호가 맞으면 쓰고 사본을 남긴다", async () => {
    const g = fakeGcs();
    const s = makeWorklogStore({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-11-30T03:00:00Z") });
    expect(await s.get()).toMatchObject({ status: 200, data: null, generation: "0" });
    const r = await s.put(body(1), "0");
    expect(r.status).toBe(200);
    expect([...g.store.keys()]).toEqual([WORKLOG, "worklog/history/2026-11-30T12-00-00-000.json"]);
    const got = await s.get();
    expect(got.data.entries).toHaveLength(1);
    expect(got.generation).toBe(r.generation);
  });
  it("다른 기기가 먼저 썼으면 덮어쓰지 않고 409 와 지금 판을 준다", async () => {
    const g = fakeGcs();
    const s = makeWorklogStore({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn });
    const a = await s.put(body(1), "0");
    await s.put(body(2), a.generation);
    const late = await s.put(body(3), a.generation);
    expect(late.status).toBe(409);
    expect(late.data.entries).toHaveLength(2);
  });
  it("본 저장은 됐는데 사본만 못 남기면 저장 성공(새 판 번호)으로 알리고, 그 판 번호로 다음 저장이 된다", async () => {
    const g = fakeGcs((n) => n.includes("/history/"));
    const s = makeWorklogStore({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn });
    const a = await s.put(body(1), "0");
    expect(a.status).toBe(200);
    expect(a.generation).toMatch(/^\d+$/);
    expect(a.warn).toMatch(/사본/);
    expect((await s.put(body(2), a.generation)).status).toBe(200);
  });
  it("모양이 틀리거나 판 번호가 없으면 받지 않는다", async () => {
    const s = makeWorklogStore({ bucket: "b", token: async () => "T", fetchFn: fakeGcs().fetchFn });
    expect((await s.put("{}", "0")).status).toBe(400);
    expect((await s.put(body(), undefined)).status).toBe(400);
    expect((await s.put("not json", "0")).status).toBe(400);
  });
});

import { makeAccountStore, ACCOUNTS } from "../accounts.mjs";
describe("거래처 계좌 저장", () => {
  const acc = (n) => JSON.stringify({ version: 1, accounts: Array.from({ length: n }, (_, i) => ({ id: `a${i}`, code: "1001", name: "가", bank: "신한", number: "1234", holder: "가", updatedAt: "2026-12-01T00:00:00Z" })) });
  it("accounts/ 에 쓰고 사본을 남기며, 판 번호가 어긋나면 409", async () => {
    const g = fakeGcs();
    const s = makeAccountStore({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn, now: () => new Date("2026-12-01T03:00:00Z") });
    const a = await s.put(acc(1), "0");
    expect(a.status).toBe(200);
    expect([...g.store.keys()]).toEqual([ACCOUNTS, "accounts/history/2026-12-01T12-00-00-000.json"]);
    expect((await s.put(acc(2), "0")).status).toBe(409);
  });
  it("칸이 빠진 줄·일지 모양은 받지 않는다", async () => {
    const s = makeAccountStore({ bucket: "b", token: async () => "T", fetchFn: fakeGcs().fetchFn });
    expect((await s.put(JSON.stringify({ version: 1, accounts: [{ id: "x" }] }), "0")).status).toBe(400);
    expect((await s.put(body(), "0")).status).toBe(400);
  });
});

describe("업무일지 저장 한도", () => {
  it("사이트 가져오기 한도와 같은 값(연도 넘어갈 때 점검 #31: 30MB)", () => {
    expect(WORKLOG_MAX).toBe(IMPORT_MAX);
    expect(WORKLOG_MAX).toBe(30 * 1024 * 1024);
  });
});

describe("메일·드라이브 초안 칸", () => {
  it("업무일지와 다른 칸을 읽기만 한다", async () => {
    const g = fakeGcs(), s = makeInboxRead({ bucket: "b", token: async () => "T", fetchFn: g.fetchFn });
    expect(INBOX).not.toBe(WORKLOG);
    expect(Object.keys(s)).toEqual(["get"]);
    expect(await s.get()).toMatchObject({ status: 200, data: null });
    g.store.set(INBOX, { text: JSON.stringify({ version: 1, items: [] }), gen: 5 });
    expect(await s.get()).toMatchObject({ status: 200, data: { version: 1, items: [] } });
    g.store.set(INBOX, { text: "{", gen: 6 });
    expect((await s.get()).status).toBe(502);
    expect(g.calls.every((c) => c.method === "GET")).toBe(true);
  });
});
