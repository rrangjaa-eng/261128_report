// 0.11.12(2026-12-09 실제 진단): 작업 창이 숨으면 위하고가 조건 목록을 열지 않는다(숨음 73초 동안 못 고름). [조회]는 숨어도 응답이 왔다.
// 그래서 카드는 목록을 고르지 않고 [조회] 요청의 자료 조건(주소 끝 숫자: 카드사 15·엑셀 206)만 바꾼다(분개장 기간 바꾸기와 같은 방식).
// 위하고 화면은 열린 탭이 올해가 아니면 올해 기수·연도로 연다(올해면 예전 주소 그대로).
import { describe, it, expect } from "vitest";
import { yearScreenUrl, smartaScreenUrl } from "../src/auto-lib.js";
import { setCardTrade, reqShape } from "../src/lib.js";

const NOW = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&gisu=2&yminsa=2026&searchDate=20261130";
const OLD = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&gisu=1&yminsa=2025&searchDate=20251231";

describe("yearScreenUrl", () => {
  it("열린 탭이 그해면 예전 주소 그대로(searchDate 등 안 건드림)", () => {
    expect(yearScreenUrl(NOW, "SACL0104", 2026)).toBe(smartaScreenUrl(NOW, "SACL0104"));
  });
  it("열린 탭이 다른 해면 그해 기수·연도로", () => {
    const u = yearScreenUrl(OLD, "SACL0104", 2026);
    expect(u).toContain("gisu=2");
    expect(u).toContain("yminsa=2026");
  });
  it("인사 화면 경로(mod)도 그대로 쓴다", () => {
    expect(yearScreenUrl(OLD, "SWSA0105", 2026, "humanresource")).toContain("/smarta/humanresource/SWSA0105?");
  });
  it("연도를 못 읽으면 예전처럼 열린 탭 주소로", () => {
    const u = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=1";
    expect(yearScreenUrl(u, "SACL0104", 2026)).toBe(smartaScreenUrl(u, "SACL0104"));
  });
});

describe("setCardTrade: 카드 조회 주소의 자료 조건 숫자만 바꾼다", () => {
  it("주소 끝 숫자(뒤 / 있든 없든, 물음표 뒤 값은 그대로)", () => {
    expect(setCardTrade("https://smarta.wehago.com/smarta/saac0105/1/?a=1&b=2", "15")).toBe("https://smarta.wehago.com/smarta/saac0105/15/?a=1&b=2");
    expect(setCardTrade("/smarta/saac0105/6", "206")).toBe("/smarta/saac0105/206");
    expect(setCardTrade("/smarta/saac0105/6?x=7", "15")).toBe("/smarta/saac0105/15?x=7");
  });
  it("다른 주소·카드 아래 다른 경로는 건드리지 않는다", () => {
    expect(setCardTrade("/smarta/sabk0113/1/?a=1", "15")).toBe("/smarta/sabk0113/1/?a=1");
    expect(setCardTrade("/smarta/saac0105/init", "15")).toBe("/smarta/saac0105/init");
    expect(setCardTrade("/smarta/saac0105/6/detail", "15")).toBe("/smarta/saac0105/6/detail");
  });
  it("숫자가 아닌 값은 쓰지 않는다", () => {
    expect(setCardTrade("/smarta/saac0105/6/", "x")).toBe("/smarta/saac0105/6/");
  });
});

describe("reqShape: 진단용 요청 모양(경로와 값 이름만, 값은 남기지 않음)", () => {
  it("주소·본문의 값 이름만", () => {
    const s = reqShape("https://smarta.wehago.com/smarta/saac0105/15/?dt_from=20260101&wehago_s=SECRET", "gisu=2&ty_gubun=2&cno=999");
    expect(s).toContain("/smarta/saac0105/15/");
    expect(s).toContain("dt_from");
    expect(s).toContain("ty_gubun");
    expect(s).not.toContain("SECRET");
    expect(s).not.toContain("999");
  });
  it("JSON 본문도 이름만", () => {
    expect(reqShape("/smarta/saac0105/15/", JSON.stringify({ ty_gubun: "2", dt_from: "20260101" }))).toMatch(/ty_gubun.*dt_from|dt_from.*ty_gubun/);
  });
});

import { vi, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";

function setupCollector(srcUrl) {
  let nextId = 10;
  globalThis.chrome = {
    runtime: { getPlatformInfo: () => {}, getManifest: () => ({ version: "0.11.12" }) },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    windows: { get: async (id) => ({ id }), create: async () => ({ id: 7 }), remove: async () => {} },
    tabs: {
      query: async (q) => (q.url ? [{ id: 3, url: srcUrl }] : [{ id: 3 }]),
      create: async () => ({ id: nextId++ }),
      update: vi.fn(async (id, o) => ({ id, ...o })),
      remove: async () => {},
      sendMessage: async () => ({ ok: false }),   // [조회] 못 찾음 → 단계는 바로 끝남
      onUpdated: { addListener: (f) => setTimeout(() => f(nextId - 1, { status: "complete" }), 0), removeListener: () => {} },
    },
  };
  return makeCollector({ replaceSources: async () => {} });
}

describe("위하고 화면을 올해로 연다(0.11.12)", () => {
  afterEach(() => { delete globalThis.chrome; });
  const opened = () => chrome.tabs.update.mock.calls.map(([, o]) => o.url).filter((u) => u && u.includes("smarta"));
  for (const [id, code] of [["journal", "SABK0113"], ["trial_balance", "SACL0104"], ["loans", "SAFM0109"], ["opening", "SABM0109"], ["fixed_assets", "SAAS0107"]]) {
    it(`${id}: 열린 탭이 작년이면 올해 기수로`, async () => {
      const col = setupCollector(OLD);
      col.start([id]);
      await vi.waitFor(() => expect(col.status().running).toBe(false), { timeout: 5000 });
      const y = new Date().getFullYear();
      expect(opened().some((u) => u.includes(code) && u.includes(`yminsa=${y}`) && u.includes(`gisu=${y - 2024}`))).toBe(true);
    });
  }
  it("열린 탭이 올해면 주소 그대로(searchDate 남음)", async () => {
    const y = new Date().getFullYear();
    const col = setupCollector(`https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&gisu=${y - 2024}&yminsa=${y}&searchDate=${y}1130`);
    col.start(["trial_balance"]);
    await vi.waitFor(() => expect(col.status().running).toBe(false), { timeout: 5000 });
    expect(opened().some((u) => u.includes("SACL0104") && u.includes(`searchDate=${y}1130`))).toBe(true);
  });
});

import { cardShrinkNote, CARD_SCREEN } from "../src/auto-lib.js";
describe("cardShrinkNote: 조건 바꾸기로 받은 카드사 목록이 예전보다 크게 줄었으면 받지 않는다(구분 값을 확인 못 했으므로)", () => {
  const rows = (n, d = "20261105") => Array.from({ length: n }, () => ({ da_sbook: d, ty_trade: "15" }));
  it("예전 것이 없으면 통과", () => expect(cardShrinkNote(rows(5), [])).toBe(""));
  it("예전 마지막 날까지의 줄 수가 90% 넘게 남으면 통과(뒤에 새 줄이 더 와도)", () => {
    expect(cardShrinkNote([...rows(95), ...rows(30, "20261208")], rows(100))).toBe("");
  });
  it("크게 줄면 까닭", () => expect(cardShrinkNote(rows(10), rows(100))).toMatch(/10줄.*100줄/));
  it("엑셀 조건 값은 실제 자료(2026-12-08·12-09)의 206", () => expect(CARD_SCREEN.excelTrade).toBe("206"));
});

import { cardRunPlan } from "../src/auto-lib.js";
describe("cardRunPlan: 카드 단계 결과 읽기", () => {
  it("조건 바꾸기로 받으면 줄어듦 검사", () => expect(cardRunPlan({ ok: true, how: "조건 바꾸기", excel: { found: true } })).toEqual({ how: "조건 바꾸기", checkShrink: true, error: "" }));
  it("조건 바꾸기를 해 본 뒤 목록 고르기면 줄어듦 검사도 함", () => {
    const p = cardRunPlan({ ok: true, requestTried: true, excel: { found: false } });
    expect(p.checkShrink).toBe(true);
    expect(p.how).toContain("조건 바꾸기 먼저");
  });
  it("엑셀 조회까지 못 갔으면 받지 않음(전에 받은 엑셀 조각을 지우지 않게)", () => {
    const p = cardRunPlan({ ok: false, requestTried: true, error: "목록이 열리지 않음" });
    expect(p.error).toContain("엑셀 자료 조회까지 가지 못했습니다");
    expect(p.error).toContain("목록이 열리지 않음");
  });
  it("조건 바꾸기를 안 했으면 예전 그대로", () => expect(cardRunPlan({ ok: true, excel: { found: false } })).toEqual({ how: "목록 고르기", checkShrink: false, error: "" }));
});
