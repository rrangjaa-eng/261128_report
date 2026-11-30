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
  it("서버에서 OC 만 받고, 확장에 이름·번호·OC 만 보내 결과를 받는다", async () => {
    const urls: string[] = []; const sent: unknown[] = [];
    const r = await fetchArticle({ law: "조세특례제한법", jo: 29, sub: 8 }, {
      fetchImpl: async (u) => { urls.push(String(u)); return res(200, { oc: "o1" }); },
      ask: async (m) => { sent.push(m); return { ok: true, value: OK }; } });
    expect(r).toEqual({ ok: true, ...OK });
    expect(urls).toEqual(["/api/law-oc"]);
    expect(sent).toEqual([{ type: "law", law: "조세특례제한법", jo: 29, sub: 8, oc: "o1" }]);
  });
  it("OC 없음·확장 없음·옛 확장·확장 오류는 ok:false 와 이유", async () => {
    const okOc = async () => res(200, { oc: "o" });
    const noAsk = async () => { throw new Error("부르면 안 됨"); };
    expect(await fetchArticle({ law: "법인세법", jo: 55 }, { fetchImpl: async () => res(503, {}), ask: noAsk }))
      .toEqual({ ok: false, reason: "서버에 법령정보센터 아이디(LAW_OC)가 없음" });
    expect((await fetchArticle({ law: "법인세법", jo: 55 }, { fetchImpl: async () => { throw new Error("x"); }, ask: noAsk })).ok).toBe(false);
    expect(await fetchArticle({ law: "법인세법", jo: 55 }, { fetchImpl: okOc, ask: async () => ({ ok: false, error: "없음" }) }))
      .toEqual({ ok: false, reason: "조문은 확장 프로그램(0.6.1 이상)이 이 PC 에서 받습니다 — 확장을 켜 주세요" });
    expect(await fetchArticle({ law: "법인세법", jo: 55 }, { fetchImpl: okOc, ask: async () => ({ ok: true, value: undefined }) }))
      .toEqual({ ok: false, reason: "확장 프로그램을 0.6.1 으로 바꿔 주세요(지금 것은 조문 받기를 모름)" });
    expect(await fetchArticle({ law: "법인세법", jo: 55 }, { fetchImpl: okOc, ask: async () => ({ ok: true, value: { status: 403, error: "IP 등록 필요" } }) }))
      .toEqual({ ok: false, reason: "IP 등록 필요" });
  });
  it("지난번과 비교", () => {
    expect(compareArticle(undefined, OK)).toBe("처음 받음");
    expect(compareArticle({ hash: "abc", effective: "20260101" }, OK)).toBe("그대로");
    expect(compareArticle({ hash: "old", effective: "20250101" }, OK)).toBe("바뀜");
  });
});
