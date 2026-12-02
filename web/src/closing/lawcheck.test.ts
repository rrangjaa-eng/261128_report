import { describe, it, expect } from "vitest";
import { fetchArticle, fetchDelegated, compareArticle, articleLabel } from "./lawcheck";

const OK = { status: 200, law: "조세특례제한법", jo: 29, sub: 8, title: "제29조의8", mst: "1", effective: "20260101",
  text: "가짜 조문", hash: "abc", fetchedAt: "2026-11-30T00:00:00.000Z" };
const res = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body }) as Response;

describe("조문 확인(브라우저)", () => {
  it("이름표", () => {
    expect(articleLabel({ law: "조세특례제한법", jo: 29, sub: 8 })).toBe("조세특례제한법 제29조의8");
    expect(articleLabel({ law: "법인세법", jo: 55, sub: 0 })).toBe("법인세법 제55조");
    expect(articleLabel({ law: "법인세법", jo: 55 })).toBe("법인세법 제55조");
  });
  it("먼저 사이트 서버(/api/law)에 이름·번호만 물어 받는다", async () => {
    const urls: string[] = [];
    const r = await fetchArticle({ law: "조세특례제한법", jo: 29, sub: 8 }, {
      fetchImpl: async (u) => { urls.push(String(u)); return res(200, OK); },
      ask: async () => { throw new Error("부르면 안 됨"); } });
    expect(r).toEqual({ ok: true, ...OK });
    expect(urls).toEqual(["/api/law?" + new URLSearchParams({ law: "조세특례제한법", jo: "29", sub: "8" })]);
  });
  it("서버가 못 받으면 확장(이 PC)에 이름·번호·OC 만 보내 받는다", async () => {
    const sent: unknown[] = [];
    const fetchImpl = async (u: RequestInfo | URL) => String(u).startsWith("/api/law-oc") ? res(200, { oc: "o1" }) : res(403, { status: 403, error: "서버 거절" });
    const r = await fetchArticle({ law: "조세특례제한법", jo: 29, sub: 8 }, { fetchImpl, ask: async (m) => { sent.push(m); return { ok: true, value: OK }; } });
    expect(r).toEqual({ ok: true, ...OK });
    expect(sent).toEqual([{ type: "law", law: "조세특례제한법", jo: 29, sub: 8, oc: "o1" }]);
  });
  it("둘 다 못 받으면 서버 이유를 보여 준다", async () => {
    const fetchImpl = async (u: RequestInfo | URL) => String(u).startsWith("/api/law-oc") ? res(200, { oc: "o" }) : res(403, { status: 403, error: "서버 거절" });
    expect(await fetchArticle({ law: "법인세법", jo: 55 }, { fetchImpl, ask: async () => ({ ok: false, error: "없음" }) }))
      .toEqual({ ok: false, reason: "서버 거절" });
    expect(await fetchArticle({ law: "법인세법", jo: 55 }, { fetchImpl, ask: async () => ({ ok: true, value: { status: 403, error: "PC 거절" } }) }))
      .toEqual({ ok: false, reason: "서버 거절" });
    expect((await fetchArticle({ law: "법인세법", jo: 55 }, { fetchImpl: async () => { throw new Error("x"); }, ask: async () => ({ ok: false, error: "없음" }) })).ok).toBe(false);
  });
  it("지난번과 비교", () => {
    expect(compareArticle(undefined, OK)).toBe("처음 받음");
    expect(compareArticle({ hash: "abc", effective: "20260101" }, OK)).toBe("그대로");
    expect(compareArticle({ hash: "old", effective: "20250101" }, OK)).toBe("바뀜");
  });
});

describe("시행령·시행규칙 받기(브라우저)", () => {
  const D = { status: 200, items: [{ law: "조세특례제한법 시행령", jo: 26, sub: 8, title: "제26조의8", effective: "20260918", text: "400만원" }], none: [], cut: false, hash: "h" };
  it("먼저 서버(/api/law-delegated)에 이름·번호만", async () => {
    const urls: string[] = [];
    const r = await fetchDelegated({ law: "조세특례제한법", jo: 29, sub: 8 }, { fetchImpl: async (u) => { urls.push(String(u)); return res(200, D); }, ask: async () => { throw new Error("x"); } });
    expect(r).toEqual({ ok: true, items: D.items, none: [], cut: false, hash: "h" });
    expect(urls).toEqual(["/api/law-delegated?" + new URLSearchParams({ law: "조세특례제한법", jo: "29", sub: "8" })]);
  });
  it("서버가 못 받으면 확장으로, 둘 다 못 받으면 서버 이유", async () => {
    const sent: unknown[] = [];
    const fetchImpl = async (u: RequestInfo | URL) => String(u).startsWith("/api/law-oc") ? res(200, { oc: "o" }) : res(502, { status: 502, error: "서버 못 받음" });
    expect(await fetchDelegated({ law: "상법", jo: 458 }, { fetchImpl, ask: async (m) => { sent.push(m); return { ok: true, value: D }; } })).toMatchObject({ ok: true });
    expect(sent).toEqual([{ type: "law-delegated", law: "상법", jo: 458, sub: 0, oc: "o" }]);
    expect(await fetchDelegated({ law: "상법", jo: 458 }, { fetchImpl, ask: async () => ({ ok: false, error: "없음" }) })).toEqual({ ok: false, reason: "서버 못 받음" });
  });
});
