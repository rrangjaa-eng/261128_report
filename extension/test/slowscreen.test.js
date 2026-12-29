// 화면 본문이 늦게 뜨거나 안 뜰 때(2026-12-28 거래처별초기이월: 위쪽 메뉴 단추만 보이고 [조회]가 15초 안에 없어 포기). 값은 가짜.
// - 화면 쪽: 기다리는 시간 내내 [조회]를 찾고, 나타나면 누른다. 끝내 없으면 「화면이 안 떴음」(noScreen)을 알린다.
// - 배경 쪽: 「화면이 안 떴음」이면 작업 탭을 새로 한 번 더 연다(다른 까닭의 실패는 다시 열지 않음).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { makeCollector } from "../src/collect.js";

const FROM = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=6&yminsa=2027&searchData=2027010120271231";

describe("화면 스크립트: [조회]가 늦게 나타나는 화면", () => {
  let ask, say, buttons, sent;
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    sent = []; buttons = [];
    let onMsg;
    vi.stubGlobal("window", { addEventListener: (t, f) => { if (t === "message") say = (d) => f({ source: globalThis.window, data: { __r261128: 1, ...d } }); } });
    vi.stubGlobal("location", { href: "https://smarta.wehago.com/" });
    vi.stubGlobal("document", { querySelectorAll: () => buttons, querySelector: () => null, hasFocus: () => true, hidden: false });
    vi.stubGlobal("chrome", { runtime: { sendMessage: async (m) => { sent.push(m); }, onMessage: { addListener: (f) => { onMsg = f; } } } });
    await import("../src/wehago-relay.js");
    ask = (m) => new Promise((r) => onMsg(m, null, r));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  const button = (t, click = () => {}) => { const b = { children: [], innerText: t, getBoundingClientRect: () => ({ width: 50 }), closest: () => b, click: vi.fn(click) }; return b; };
  const listed = (n = "01") => say({ url: `https://smarta.wehago.com/smarta/sabm0109/bsflist_${n}/?gisu=6`, body: "", text: JSON.stringify([{ cd_acctit: "10300", nm_acctit: "가", mn_amt: 1 }]) });

  it("40초 뒤에 나타난 [조회]도 누르고 자료를 받는다", async () => {
    buttons = [button("검색")];
    const b = button("조회", () => listed());
    setTimeout(() => { buttons = [button("검색"), b]; }, 40000);
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    const r = await job;
    expect(b.click).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({ ok: true, clicked: true, count: 1 });
  });

  it("끝내 [조회]도 자료도 없으면 화면이 안 떴다고 알린다", async () => {
    buttons = [button("검색")];
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    const r = await job;
    expect(r).toMatchObject({ ok: false, noScreen: true });
    expect(r.error).toContain("[조회] 버튼을 찾지 못했고 자료도 오지 않았습니다");
  });

  it("[조회]를 눌렀는데 자료가 안 온 것은 화면이 안 뜬 것이 아니다", async () => {
    buttons = [button("조회")];
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect((await job).noScreen).toBeFalsy();
  });

  // 2026-12-28 0.11.41 실제 실패: 본문(「불러오기」)은 떴는데 [조회]가 없고, 목록은 화면이 열릴 때 이미 와서 버려졌다.
  it("[조회]가 없는 화면은 부탁하기 전에 온 목록을 쓴다", async () => {
    buttons = [button("불러오기")];
    listed();
    expect(sent.every((m) => !m.auto)).toBe(true);
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(30000);
    expect(await job).toMatchObject({ ok: true, clicked: false, count: 1 });
    expect(sent.filter((m) => m.auto)).toHaveLength(1);
    expect(sent.at(-1)).toMatchObject({ source: "wehago_opening", auto: true, rows: [{ cd_acctit: "10300" }] });
    expect(buttons[0].click).not.toHaveBeenCalled();
  });

  // 2026-12-28 사용자 카드: 거래처별 값은 작년 장부로 만든다. 계정 목록만 받고 계정 줄은 누르지 않는다.
  it("거래처별초기이월: 목록을 받으면 끝이고, 계정별 거래처 값 응답은 넘기지 않는다", async () => {
    buttons = [button("조회", () => { listed(); say({ url: "https://smarta.wehago.com/smarta/sabm0109/bsfdetail_01/?gisu=6&bsforw_key=11", body: "", text: JSON.stringify([{ cd_trade: "1", mn_tr: 1 }]) }); })];
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(30000);
    const r = await job;
    expect(r).toMatchObject({ ok: true, clicked: true, count: 1 });
    expect(r.detail).toBeUndefined();
    expect([...new Set(sent.filter((m) => m.source).map((m) => m.source))]).toEqual(["wehago_opening"]);
  });
  it("거래처별초기이월: [조회]를 눌러도 딸린 목록만 오면 계정 목록이 없다고 알린다", async () => {
    buttons = [button("조회", () => listed("02"))];
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(200000);
    const r = await job;
    expect(r).toMatchObject({ ok: false, noList: true });
    expect(r.error).toContain("bsflist_02");
  });

  // 검토 지적(2026-12-28): 딸린 목록(bsflist_02)이 계정 목록을 가리거나 [조회] 찾기를 멈추게 하면 안 된다.
  it("거래처별초기이월: 계정 목록은 먼저 오고 딸린 목록은 나중에 와도 계정 목록을 쓴다", async () => {
    listed();
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    setTimeout(() => listed("02"), 500);
    await vi.advanceTimersByTimeAsync(60000);
    const r = await job;
    expect(r).toMatchObject({ ok: true, clicked: false });
    expect(r.noList).toBeUndefined();
  });

  it("거래처별초기이월: 딸린 목록만 왔으면 [조회]를 끝까지 찾아 누르고, 늦은 답도 기다린다", async () => {
    for (const early of [true, false]) {
      buttons = [];
      if (early) listed("02");
      const b = button("조회", () => setTimeout(() => listed(), 5000));
      setTimeout(() => { buttons = [b]; }, 20000);
      const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
      if (!early) setTimeout(() => listed("02"), 500);
      await vi.advanceTimersByTimeAsync(120000);
      const r = await job;
      expect(b.click).toHaveBeenCalledTimes(1);
      expect(r.noList).toBeUndefined();
      expect(r.ok).toBe(true);
    }
  });

  it("거래처별초기이월: 끝내 딸린 목록만 오고 [조회]도 없으면 화면을 다시 열게 알린다", async () => {
    listed("02");
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect(await job).toMatchObject({ ok: false, noScreen: true });
  });

  it("[조회]를 눌렀는데 오류 답만 오면 그 번호를 문구에 남긴다", async () => {
    buttons = [button("조회", () => say({ url: "https://smarta.wehago.com/smarta/sabm0109/bsflist_01/", body: "", text: "", status: 500 }))];
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect((await job).error).toContain("bsflist_01(오류 500)");
  });

  it("조건이나 탭을 골라야 하는 인사 화면은 먼저 온 것을 쓰지 않는다", async () => {
    say({ url: "https://smarta.wehago.com/smarta/swbu0103/tab1?gisu=6", body: "", text: JSON.stringify({ data: [{ a: 1 }] }) });
    const job = ask({ type: "queryScreen", source: "wehago_biz_income", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect((await job).ok).toBe(false);
  });

  it("[조회]가 있는 화면은 먼저 온 것을 쓰지 않고 눌러서 새로 받는다", async () => {
    listed();
    const b = button("조회", () => listed());
    setTimeout(() => { buttons = [b]; }, 5000);
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect(await job).toMatchObject({ ok: true, clicked: true, count: 1 });
    expect(sent.filter((m) => m.auto)).toHaveLength(1);
  });

  it("먼저 온 것이 다른 화면 자료면 쓰지 않는다", async () => {
    listed();
    const job = ask({ type: "queryScreen", source: "wehago_loans", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect(await job).toMatchObject({ ok: false, noScreen: true });
    expect(sent.filter((m) => m.auto)).toHaveLength(0);
  });

  it("못 받으면 그 화면에서 온 응답을 문구에 남긴다(값 없이 주소 끝과 오류 번호만)", async () => {
    say({ url: "https://smarta.wehago.com/smarta/sabm0109/bsflist_02/?gisu=6", body: "", text: "{}" });
    say({ url: "https://smarta.wehago.com/smarta/sabm0109/bsflist_01/?gisu=6&wehago_s=비밀", body: "", text: "", status: 500 });
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    const { error } = await job;
    expect(error).toContain("온 응답: sabm0109/bsflist_02, sabm0109/bsflist_01(오류 500)");
    expect(error).not.toContain("비밀");
  });

  it("분개장·자금계획·신용카드·인사 화면도 안 뜨면 같은 표시로 알린다", async () => {
    for (const m of [{ type: "clickQuery" }, { type: "collectMonth", ym: "202702" }, { type: "queryCard" }, { type: "queryHr", source: "wehago_payroll", tab: "신고리스트" }, { type: "queryHr", source: "wehago_payroll", fill: "earners" }]) {
      const job = ask(m);
      await vi.advanceTimersByTimeAsync(120000);
      expect(await job, m.type).toMatchObject({ ok: false, noScreen: true });
    }
  });
});

describe("모으기: 화면이 안 뜨면 새 탭으로 한 번만 다시 연다", () => {
  let opened, saved, col, removed;
  // replies: 연 차례마다 화면이 하는 답. rows 가 있으면 자료도 보낸다.
  function setup(replies, source) {
    let nextId = 1;
    opened = []; saved = []; removed = [];
    globalThis.chrome = {
      storage: { local: { get: async () => ({ captures: {} }) } },
      runtime: { getManifest: () => ({ version: "0" }) },
      windows: { create: async () => ({ id: 99 }), get: async () => ({ id: 99 }) },
      tabs: {
        create: async () => ({ id: nextId++ }),
        remove: async (id) => { removed.push(id); },
        update: async (id, { url }) => { opened.push(url); },
        onUpdated: { addListener: (f) => queueMicrotask(() => f(nextId - 1, { status: "complete" })), removeListener: () => {} },
        sendMessage: async (id) => {
          const { rows, ...r } = replies[Math.min(opened.length, replies.length) - 1];
          if (rows) col.intercept(id, { type: "captured", source, auto: true, key: "gisu=6", rows });
          return r;
        },
      },
    };
    col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  }
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 1, 10)); });
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });
  const run = async (p) => { const job = p.then(() => null, (e) => e); await vi.advanceTimersByTimeAsync(400000); return job; };
  const blank = { ok: false, clicked: false, noScreen: true, error: "[조회] 버튼을 찾지 못했고 자료도 오지 않았습니다" };

  it("처음엔 안 떴다가 다시 열어 받으면 저장한다", async () => {
    setup([blank, { ok: true, rows: [{ cd_acctit: "10300", mn_amt: 1 }] }], "wehago_loans");
    expect(await run(col.screen({ note: "" }, { url: FROM }, "loans", {}))).toBe(null);
    expect(opened).toHaveLength(2);
    expect(opened[1]).toBe(opened[0]);
    expect(removed).toEqual([1, 2]);
    expect(Object.keys(saved[0])).toContain("wehago_loans");
  });
  it("두 번 다 안 뜨면 그 까닭으로 실패하고 더 열지 않는다", async () => {
    setup([blank], "wehago_loans");
    const e = await run(col.screen({ note: "" }, { url: FROM }, "loans", {}));
    expect(String(e.message)).toContain("[조회] 버튼을 찾지 못했고");
    expect(String(e.message)).toContain("다시 열어도");
    expect(opened).toHaveLength(2);
    expect(saved).toEqual([]);
  });
  it("두 번 다 안 떴으면 딸린 자료가 왔어도 저장하지 않는다(예전 자료를 덮지 않게)", async () => {
    setup([{ ...blank, rows: [{ cd_acctit: "10300", mn_amt: 1 }] }], "wehago_opening");
    expect(await run(col.screen({ note: "" }, { url: FROM }, "opening", {}))).toBeInstanceOf(Error);
    expect(saved).toEqual([]);
  });
  it("거래처별초기이월: 목록만 받아 저장하고 같은 해에 보관된 거래처별 값은 건드리지 않는다", async () => {
    setup([{ ok: true, clicked: true, rows: [{ cd_acctit: "10300", mn_amt: 1 }] }], "wehago_opening");
    const s = { note: "" };
    expect(await run(col.screen(s, { url: FROM }, "opening", {}))).toBe(null);
    expect(saved.map((x) => Object.keys(x))).toEqual([["wehago_opening"]]);
    expect(s.partial).toBeUndefined();
    expect(s.note).toBe("1줄");
  });
  it("거래처별초기이월: 계정 목록 없이 딸린 목록만 왔으면 실패로 두고 저장하지 않는다", async () => {
    setup([{ ok: false, clicked: true, noList: true, error: "초기이월 계정 목록 없음", rows: [{ x: 1 }] }], "wehago_opening");
    expect(String(await run(col.screen({ note: "" }, { url: FROM }, "opening", {})))).toContain("계정 목록 없음");
    expect(saved).toEqual([]);
  });
  it("눌렀는데 자료가 안 온 실패는 다시 열지 않는다", async () => {
    setup([{ ok: false, clicked: true }], "wehago_loans");
    expect(await run(col.screen({ note: "" }, { url: FROM }, "loans", {}))).toBeInstanceOf(Error);
    expect(opened).toHaveLength(1);
  });
  it("화면이 열리는 동안 스스로 온 자료는 저장소에 바로 쓰지 않고 가로챈다", async () => {
    setup([{ ok: true, rows: [{ cd_acctit: "10300", mn_amt: 1 }] }], "wehago_loans");
    const early = [];
    chrome.tabs.onUpdated.addListener = (f) => queueMicrotask(() => { early.push(col.intercept(1, { source: "wehago_plan", key: "k", rows: [] })); f(1, { status: "complete" }); });
    expect(await run(col.screen({ note: "" }, { url: FROM }, "loans", {}))).toBe(null);
    expect(early).toEqual([true]);
  });
  it("분개장·자금계획·신용카드·인사도 안 뜨면 다시 연다", async () => {
    for (const [name, call] of [["journal", () => col.journal({ note: "" }, { url: FROM })], ["plan", () => col.plan({ note: "" }, { url: FROM })], ["card", () => col.card({ note: "" }, { url: FROM })]]) {
      setup([blank], "x");
      const e = await run(call());
      expect(String(e?.message), name).toContain("다시 열어도");
      expect(opened, name).toHaveLength(name === "card" ? 4 : 2);   // 신용카드는 1~3월에 올해·작년 두 화면
    }
  });
  it("첫 번째를 기다리다 멈추면 다시 열지 않는다", async () => {
    setup([blank], "wehago_loans");
    const send = chrome.tabs.sendMessage;
    chrome.tabs.sendMessage = async (id) => { col.status().stopping = true; return send(id); };
    await run(col.screen({ note: "" }, { url: FROM }, "loans", {}));
    expect(opened).toHaveLength(1);
  });
  it("위하고 화면은 모두 onScreen 으로 연다(다시 열기가 빠진 길이 생기지 않게)", () => {
    const src = readFileSync(new URL("../src/collect.js", import.meta.url), "utf8");
    expect(src.match(/await workTab\(/g)).toHaveLength(1);
  });
});
