import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { makeLawProxy, lawForOc } from "../lawwatch.mjs";

const NOW = Date.UTC(2026, 10, 30, 3);   // 2026-11-30
const SEARCH = { LawSearch: { law: [
  { 법령명한글: "조세특례제한법 시행령", 법령일련번호: "900", 시행일자: "20260101" },
  { 법령명한글: "조세특례제한법", 법령일련번호: "100", 시행일자: "20250101" },
  { 법령명한글: "조세특례제한법", 법령일련번호: "200", 시행일자: "20260701" },
  { 법령명한글: "조세특례제한법", 법령일련번호: "300", 시행일자: "20270101" },   // 아직 시행 전
] } };
const ARTICLE = { 법령: { 조문: { 조문단위: { 조문내용: "제29조의8(통합고용세액공제)", 항: [{ 항내용: "① 가 항" }, { 항내용: "② 나 항" }] } } } };

// 주소에 따라 가짜 응답. calls 에 보낸 주소를 모은다.
function fake({ search = SEARCH, article = ARTICLE, fail = false } = {}) {
  const calls = [];
  const fetchImpl = async (u) => {
    calls.push(String(u));
    if (fail) throw new Error("연결 안 됨");
    const body = String(u).includes("lawSearch.do") ? search : article;
    return { ok: true, status: 200, json: async () => body };
  };
  return { calls, fetchImpl };
}
const mk = (f, extra = {}) => makeLawProxy({ oc: "testoc", fetchImpl: f.fetchImpl, now: () => NOW, ...extra });

describe("법령 중계", () => {
  it("조문을 받아 글·해시·시행일을 준다", async () => {
    const f = fake();
    const r = await mk(f)({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(r.status).toBe(200);
    expect(r.title).toBe("제29조의8");
    expect(r.mst).toBe("200");
    expect(r.effective).toBe("20260701");
    expect(r.text).toBe("제29조의8(통합고용세액공제)\n① 가 항\n② 나 항");
    expect(r.hash).toBe(createHash("sha256").update(r.text).digest("hex"));
    expect(r.fetchedAt).toBe(new Date(NOW).toISOString());
    expect(f.calls[1]).toContain("MST=200");
    expect(f.calls[1]).toContain("JO=002908");
  });
  it("가지 0 은 제55조, JO=005500", async () => {
    const f = fake({ search: { law: { 법령명한글: "법인세법", 법령일련번호: "7", 시행일자: "20260101" } } });
    const r = await mk(f)({ law: "법인세법", jo: 55, sub: 0 });
    expect(r.title).toBe("제55조");
    expect(f.calls[1]).toContain("JO=005500");
  });
  it("시행본이 모두 미래면 가장 이른 것", async () => {
    const f = fake({ search: { law: [
      { 법령명한글: "상법", 법령일련번호: "2", 시행일자: "20280101" },
      { 법령명한글: "상법", 법령일련번호: "1", 시행일자: "20270101" }] } });
    expect((await mk(f)({ law: "상법", jo: 1 })).mst).toBe("1");
  });
  it("보내는 주소엔 법령 이름·조문 번호(와 OC)뿐", async () => {
    const f = fake();
    await mk(f)({ law: "조세특례제한법", jo: 29, sub: 8 });
    const keys = f.calls.map((u) => [...new URL(u).searchParams.keys()].sort().join(","));
    expect(keys[0]).toBe("OC,display,page,query,target,type");
    expect(keys[1]).toBe("JO,MST,OC,target,type");
    expect(new URL(f.calls[0]).searchParams.get("query")).toBe("조세특례제한법");
    expect(f.calls.every((u) => u.startsWith("https://www.law.go.kr/DRF/"))).toBe(true);
  });
  it("이름이 꼭 같은 법령이 첫 쪽에 없으면 다음 쪽까지 찾는다(상법)", async () => {
    const others = Array.from({ length: 100 }, (_, i) => ({ 법령명한글: `통상법${i}`, 법령일련번호: String(1000 + i), 시행일자: "20260101" }));
    const pages = { 1: { LawSearch: { totalCnt: "130", page: "1", law: others } },
      2: { LawSearch: { totalCnt: "130", page: "2", law: [{ 법령명한글: "상법 시행령", 법령일련번호: "8", 시행일자: "20260101" }, { 법령명한글: "상법", 법령일련번호: "9", 시행일자: "20260101" }] } } };
    const calls = [];
    const fetchImpl = async (u) => {
      calls.push(String(u));
      const q = new URL(u).searchParams;
      const body = String(u).includes("lawSearch.do") ? pages[q.get("page")] : ARTICLE;
      return { ok: true, status: 200, json: async () => body };
    };
    const r = await makeLawProxy({ oc: "x", fetchImpl, now: () => NOW })({ law: "상법", jo: 458 });
    expect(calls.filter((u) => u.includes("lawSearch.do")).length).toBe(2);
    expect(r.mst).toBe("9");
  });
  it("모든 쪽에 없으면 쪽 끝에서 멈추고 404", async () => {
    const calls = [];
    const fetchImpl = async (u) => { calls.push(String(u)); return { ok: true, status: 200, json: async () => ({ LawSearch: { totalCnt: "1", law: { 법령명한글: "통상법", 법령일련번호: "1" } } }) }; };
    const r = await makeLawProxy({ oc: "x", fetchImpl, now: () => NOW })({ law: "상법", jo: 458 });
    expect(r.status).toBe(404);
    expect(calls.length).toBe(1);
  });
  it("허용 목록 밖 이름·잘못된 번호는 400, 아무것도 안 보냄", async () => {
    const f = fake();
    const p = mk(f);
    for (const q of [{ law: "근로기준법", jo: 1 }, { law: "법인세법", jo: 0 }, { law: "법인세법", jo: 10000 },
      { law: "법인세법", jo: 1.5 }, { law: "법인세법", jo: 1, sub: 100 }, { law: "법인세법", jo: 1, sub: -1 },
      { law: "법인세법", jo: "abc" }]) {
      expect((await p(q)).status).toBe(400);
      expect((await p.delegated(q)).status).toBe(400);
    }
    expect(f.calls).toEqual([]);
  });
  it("OC 없으면 503", async () => {
    const f = fake();
    const r = await makeLawProxy({ oc: "", fetchImpl: f.fetchImpl })({ law: "법인세법", jo: 55 });
    expect(r).toEqual({ status: 503, error: "LAW_OC 없음" });
    expect(f.calls).toEqual([]);
  });
  it("조문 글이 비면 404", async () => {
    const r = await mk(fake({ article: { 법령: {} } }))({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(r.status).toBe(404);
    expect(r.error).toContain("조문 받기에서 글을 찾지 못함");
  });
  it("법령을 못 찾아도 404", async () => {
    const r = await mk(fake({ search: { law: [] } }))({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(r.status).toBe(404);
  });
  it("네트워크 오류는 502", async () => {
    expect((await mk(fake({ fail: true }))({ law: "법인세법", jo: 55 })).status).toBe(502);
  });
  it("JSON 오류는 502", async () => {
    const fetchImpl = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("x"); } });
    expect((await makeLawProxy({ oc: "o", fetchImpl })({ law: "법인세법", jo: 55 })).status).toBe(502);
  });
  it("같은 조문은 캐시, 시간이 지나면 다시 받음", async () => {
    const f = fake();
    let t = NOW;
    const p = makeLawProxy({ oc: "o", fetchImpl: f.fetchImpl, now: () => t, ttlMs: 1000 });
    const a = await p({ law: "조세특례제한법", jo: 29, sub: 8 });
    const b = await p({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(b).toEqual(a);
    expect(f.calls.length).toBe(2);
    t += 1001;
    await p({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(f.calls.length).toBe(4);
  });

  it("부칙·개정이유 등 조문 밖 '내용'과 다른 조문은 넣지 않는다", async () => {
    const article = { 법령: { 부칙: { 부칙내용: "부칙 글" }, 개정문: { 개정문내용: "개정 글" }, 조문: { 조문단위: [
      { 조문번호: "29", 조문가지번호: "8", 조문내용: "제29조의8 본문", 항: [{ 항내용: "① 가", 호: [{ 호내용: "1. 호" }] }] },
      { 조문번호: "29", 조문가지번호: "7", 조문내용: "제29조의7 다른 조문" },
    ] } } };
    const r = await mk(fake({ article }))({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(r.text).toBe("제29조의8 본문\n① 가\n1. 호");
  });
  it("시행일은 한국 날짜로 고른다(한국 1월 1일 오전 8시 = 시행일)", async () => {
    const search = { law: [{ 법령명한글: "법인세법", 법령일련번호: "1", 시행일자: "20260101" }, { 법령명한글: "법인세법", 법령일련번호: "2", 시행일자: "20270101" }] };
    const r = await makeLawProxy({ oc: "o", fetchImpl: fake({ search }).fetchImpl, now: () => Date.UTC(2026, 11, 31, 23) })({ law: "법인세법", jo: 55 });
    expect(r.mst).toBe("2");
  });
  it("가지번호 칸이 없어도 조문 글 머리(제7조의4)로 맞춘다", async () => {
    const article = { 법령: { 조문: { 조문단위: [
      { 조문번호: "7", 조문내용: "제7조의2 다른 것" }, { 조문번호: "7", 조문내용: "제7조의4(상생결제) 본문" }] } } };
    const r = await mk(fake({ article }))({ law: "조세특례제한법", jo: 7, sub: 4 });
    expect(r.text).toBe("제7조의4(상생결제) 본문");
  });
  it("못 찾으면 어느 단계인지와 받은 칸 이름·센터 안내를 알린다(값은 안내 글만)", async () => {
    const s1 = await mk(fake({ search: { result: "검색 결과 없음", msg: "OC 확인" } }))({ law: "법인세법", jo: 55 });
    expect(s1.status).toBe(404);
    expect(s1.error).toContain("법령 검색");
    expect(s1.error).toContain("검색 결과 없음");
    const s2 = await mk(fake({ article: { 법령: { 기본정보: { 법령명_한글: "x" } } } }))({ law: "조세특례제한법", jo: 7, sub: 4 });
    expect(s2.error).toContain("조문 받기");
    expect(s2.error).toContain("기본정보");
  });
  it("센터가 사용자 검증에 실패하면 403 과 '등록' 안내", async () => {
    const r = await mk(fake({ search: { result: "사용자 정보 검증에 실패하였습니다.", msg: "정확한 서버장비의 IP주소 및 도메인주소를 등록해 주세요." } }))({ law: "법인세법", jo: 57 });
    expect(r.status).toBe(403);
    expect(r.error).toContain("IP");
    expect(r.error).toContain("open.law.go.kr");
  });
  it("lawForOc: 같은 OC 는 같은 중계(캐시 공유), 빈 OC 는 503", async () => {
    expect(lawForOc("a")).toBe(lawForOc("a"));
    expect(lawForOc("a")).not.toBe(lawForOc("b"));
    expect(await lawForOc("")({ law: "법인세법", jo: 55 })).toEqual({ status: 503, error: "LAW_OC 없음" });
  });
  it("referer 를 주면 등록한 사이트 주소를 Referer 로 실어 보낸다", async () => {
    const inits = [];
    const fetchImpl = async (u, init) => { inits.push(init); return { ok: true, status: 200, json: async () => SEARCH }; };
    await makeLawProxy({ oc: "o", fetchImpl, now: () => NOW, referer: "https://site.example/" })({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(inits[0]).toEqual({ headers: { Referer: "https://site.example/" } });
    const plain = [];
    await makeLawProxy({ oc: "o", fetchImpl: async (u, init) => { plain.push(init); return { ok: true, status: 200, json: async () => SEARCH }; }, now: () => NOW })({ law: "법인세법", jo: 55 });
    expect(plain[0]).toEqual({});
  });
});

// 시행령까지 대조(사용자 2026-12-02): 위 조문을 번호로 부르는 아래 법령 조문을 찾는다.
describe("시행령·시행규칙 조문 찾기", () => {
  const SEARCHES = {
    "조세특례제한법": { law: [{ 법령명한글: "조세특례제한법", 법령일련번호: "100", 시행일자: "20260101" }] },
    "조세특례제한법 시행령": { law: [{ 법령명한글: "조세특례제한법 시행령", 법령일련번호: "200", 시행일자: "20260918" }] },
    "조세특례제한법 시행규칙": { law: [{ 법령명한글: "조세특례제한법 시행규칙", 법령일련번호: "300", 시행일자: "20260301" }] },
    "상법 시행령": { law: [{ 법령명한글: "상법 시행령", 법령일련번호: "400", 시행일자: "20250101" }] },
    "상법 시행규칙": { law: [] },
  };
  const WHOLE = {
    200: { 법령: { 조문: { 조문단위: [
      { 조문번호: "26", 조문가지번호: "8", 조문여부: "전문", 조문내용: "제2절 고용 지원" },
      { 조문번호: "26", 조문가지번호: "8", 조문여부: "조문", 조문내용: "제26조의8(통합고용세액공제) ① 법 제29조의8제1항제1호에서 대통령령으로 정하는 금액이란", 항: [{ 항내용: "1. 400만원 2. 900만원" }] },
      { 조문번호: "26", 조문가지번호: "9", 조문여부: "조문", 조문내용: "제26조의9 같은 법 제29조의8에 따른 다른 것" },
      { 조문번호: "26", 조문가지번호: "7", 조문여부: "조문", 조문내용: "제26조의7 법 제29조의80 아님" },
      { 조문번호: "5", 조문여부: "조문", 조문내용: "제5조 「소득세법」 제29조의8 다른 법" },
    ] } } },
    300: { 법령: { 조문: { 조문단위: [
      { 조문번호: "14", 조문가지번호: "3", 조문여부: "조문", 조문내용: "제14조의3 영 제26조의8제2항에 따른 서류" },
      { 조문번호: "14", 조문가지번호: "4", 조문여부: "조문", 조문내용: "제14조의4 법 제29조의8제3항 신청서" },
      { 조문번호: "15", 조문여부: "조문", 조문내용: "제15조 영 제26조 다른 것" },
    ] } } },
    400: { 법령: { 조문: { 조문단위: [{ 조문번호: "9", 조문여부: "조문", 조문내용: "제9조 법 제458조의 준비금" }] } } },
  };
  function fakeWhole() {
    const calls = [];
    const fetchImpl = async (u) => {
      calls.push(String(u));
      const q = new URL(u).searchParams;
      const body = String(u).includes("lawSearch.do") ? SEARCHES[q.get("query")] : WHOLE[q.get("MST")];
      return { ok: true, status: 200, json: async () => body };
    };
    return { calls, fetchImpl };
  }
  it("법률 조문 → 「법 제29조의8」을 부르는 시행령 조문과, 그 시행령·법률을 부르는 시행규칙 조문", async () => {
    const f = fakeWhole();
    const r = await mk(f).delegated({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(r.status).toBe(200);
    expect(r.items.map((a) => `${a.law} ${a.title}`)).toEqual(["조세특례제한법 시행령 제26조의8", "조세특례제한법 시행규칙 제14조의3", "조세특례제한법 시행규칙 제14조의4"]);
    expect(r.items[0].text).toContain("400만원");
    expect(r.items[0].effective).toBe("20260918");
    expect(r.none).toEqual([]);
    expect(r.hash).toMatch(/^[0-9a-f]{64}$/);
    // 법령 전체는 JO 없이 MST 로만 받는다. 보내는 것은 이름·번호(와 OC)뿐.
    const svc = f.calls.filter((u) => u.includes("lawService.do"));
    expect(svc.every((u) => [...new URL(u).searchParams.keys()].sort().join(",") === "MST,OC,target,type")).toBe(true);
  });
  it("「같은 법 제○조」, 다른 법 이름이 붙은 것, 번호가 더 긴 것(제29조의80), 장·절 제목은 빼고", async () => {
    const r = await mk(fakeWhole()).delegated({ law: "조세특례제한법", jo: 29, sub: 8 });
    expect(r.items.map((a) => a.title)).not.toContain("제26조의9");
    expect(r.items.map((a) => a.title)).not.toContain("제26조의7");
    expect(r.items.map((a) => a.title)).not.toContain("제5조");
    expect(r.items.filter((a) => a.title === "제26조의8").length).toBe(1);
  });
  it("시행령 조문 → 「영 제N조」를 부르는 시행규칙만", async () => {
    const r = await mk(fakeWhole()).delegated({ law: "조세특례제한법 시행령", jo: 26, sub: 8 });
    expect(r.items.map((a) => `${a.law} ${a.title}`)).toEqual(["조세특례제한법 시행규칙 제14조의3"]);
  });
  it("없는 아래 법령(상법 시행규칙)은 none 으로 알리고 실패가 아니다", async () => {
    const r = await mk(fakeWhole()).delegated({ law: "상법", jo: 458 });
    expect(r.status).toBe(200);
    expect(r.items.map((a) => a.title)).toEqual(["제9조"]);
    expect(r.none).toEqual(["상법 시행규칙"]);
  });
  it("법령 전체는 캐시한다(같은 시행령을 여러 조문이 써도 한 번)", async () => {
    const f = fakeWhole(), p = mk(f);
    await p.delegated({ law: "조세특례제한법", jo: 29, sub: 8 });
    const n = f.calls.length;
    await p.delegated({ law: "조세특례제한법", jo: 6 });
    expect(f.calls.length).toBe(n);
  });
  it("허용 목록·OC·연결 오류", async () => {
    expect((await mk(fakeWhole()).delegated({ law: "근로기준법", jo: 1 })).status).toBe(400);
    expect((await makeLawProxy({ oc: "" }).delegated({ law: "상법", jo: 1 })).status).toBe(503);
    expect((await mk(fake({ fail: true })).delegated({ law: "상법", jo: 1 })).status).toBe(502);
  });
  it("허용 목록: 법률마다 시행령·시행규칙", async () => {
    const { LAWS, lowerLaws } = await import("../lawwatch.mjs");
    expect(LAWS).toContain("조세특례제한법 시행규칙");
    expect(LAWS).toContain("지방세법 시행령");
    expect(lowerLaws("법인세법")).toEqual(["법인세법 시행령", "법인세법 시행규칙"]);
    expect(lowerLaws("법인세법 시행령")).toEqual(["법인세법 시행규칙"]);
    expect(lowerLaws("법인세법 시행규칙")).toEqual([]);
  });
});
