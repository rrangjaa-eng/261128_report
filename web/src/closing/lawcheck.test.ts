import { describe, it, expect } from "vitest";
import { fetchArticle, compareArticle, articleLabel } from "./lawcheck";

const OK = { status: 200, law: "조세특례제한법", jo: 29, sub: 8, title: "제29조의8", mst: "1", effective: "20260101",
  text: "가짜 조문", hash: "abc", fetchedAt: "2026-11-30T00:00:00.000Z" };
const res = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body }) as Response;

describe("조문 확인(브라우저)", () => {
  it("이름표", () => {
    expect(articleLabel({ law: "조세특례제한법", jo: 29, sub: 8 })).toBe("조세특례제한법 제29조의8");
    expect(articleLabel({ law: "법인세법", jo: 55, sub: 0 })).toBe("법인세법 제55조");
    expect(articleLabel({ law: "법인세법", jo: 55 })).toBe("법인세법 제55조");
  });
  it("서버 /api/law 에 이름·번호만 물어 결과를 받는다", async () => {
    const urls: string[] = [];
    const r = await fetchArticle({ law: "조세특례제한법", jo: 29, sub: 8 }, async (u) => { urls.push(String(u)); return res(200, OK); });
    expect(r).toEqual({ ok: true, ...OK });
    const u = new URL(urls[0], "http://x");
    expect(u.pathname).toBe("/api/law");
    expect(u.search).toBe("?" + new URLSearchParams({ law: "조세특례제한법", jo: "29", sub: "8" }));
  });
  it("서버 오류는 ok:false 와 이유", async () => {
    expect(await fetchArticle({ law: "법인세법", jo: 55 }, async () => res(503, { status: 503, error: "LAW_OC 없음" })))
      .toEqual({ ok: false, reason: "LAW_OC 없음" });
    const r = await fetchArticle({ law: "법인세법", jo: 55 }, async () => { throw new Error("끊김"); });
    expect(r.ok).toBe(false);
    const bad = { ok: true, status: 200, json: async () => { throw new Error("x"); } } as unknown as Response;
    expect((await fetchArticle({ law: "법인세법", jo: 55 }, async () => bad)).ok).toBe(false);
  });
  it("지난번과 비교", () => {
    expect(compareArticle(undefined, OK)).toBe("처음 받음");
    expect(compareArticle({ hash: "abc", effective: "20260101" }, OK)).toBe("그대로");
    expect(compareArticle({ hash: "old", effective: "20250101" }, OK)).toBe("바뀜");
  });
});
