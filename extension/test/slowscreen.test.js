// 화면 본문이 늦게 뜨거나 안 뜰 때(2026-12-28 거래처별초기이월: 위쪽 메뉴 단추만 보이고 [조회]가 15초 안에 없어 포기). 값은 가짜.
// - 화면 쪽: 기다리는 시간 내내 [조회]를 찾고, 나타나면 누른다. 끝내 없으면 「화면이 안 떴음」(noScreen)을 알린다.
// - 배경 쪽: 「화면이 안 떴음」이면 작업 탭을 새로 한 번 더 연다(다른 까닭의 실패는 다시 열지 않음).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { makeCollector } from "../src/collect.js";

const FROM = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=6&yminsa=2027&searchData=2027010120271231";

describe("화면 스크립트: [조회]가 늦게 나타나는 화면", () => {
  let ask, say, buttons, sent, canvases;
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    sent = []; buttons = []; canvases = [];
    let onMsg;
    vi.stubGlobal("window", { addEventListener: (t, f) => { if (t === "message") say = (d) => f({ source: globalThis.window, data: { __r261128: 1, ...d } }); } });
    vi.stubGlobal("location", { href: "https://smarta.wehago.com/" });
    vi.stubGlobal("document", { querySelectorAll: (q) => (q === "canvas" ? canvases : buttons), querySelector: () => null, hasFocus: () => true, hidden: false });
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

  it("거래처별초기이월: 먼저 온 계정 목록으로 계정별 거래처 값 단계까지 간다", async () => {
    listed();
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(60000);
    const r = await job;
    expect(r.ok).toBe(true);
    expect(r.noList).toBeUndefined();
    expect(r.detail.trail[0]).toMatchObject({ step: "표", 계정수: 1 });
  });

  // 2026-12-28 0.11.43 실제 실패: 계정 목록은 받았는데 계정 줄을 눌러도 거래처 값이 오지 않음.
  // 이미 골라진 줄을 다시 누르면 위하고는 요청을 보내지 않는다(2026-12-01 실제 수집 기록: 같은 줄 두 번째 누르기는 응답 없음).
  const ACCTS = [["10300", 11], ["10500", 12], ["10800", 13]];
  const listAll = () => say({ url: "https://smarta.wehago.com/smarta/sabm0109/bsflist_01/?gisu=6", body: "", text: JSON.stringify(ACCTS.map(([c, k]) => ({ cd_acctit: c, nm_acctit: "가", key_forw: k, mn_amt: 1 }))) });
  const detail = (i) => say({ url: `https://smarta.wehago.com/smarta/sabm0109/bsfdetail_01/?gisu=6&bsforw_key=${ACCTS[i][1]}`, body: "", text: JSON.stringify([{ cd_trade: "1", mn_tr: 1, key_forw: ACCTS[i][1] }]) });
  function table(selected, view = 20) {   // 줄 높이 28px, 머리글 한 줄, view 줄까지 보이고 더 내려가면 밀린다. 골라진 줄이 바뀔 때만 거래처 값을 부른다.
    let top = 0;
    class Ev { constructor(type, init) { Object.assign(this, init, { type }); } }
    for (const k of ["PointerEvent", "MouseEvent", "KeyboardEvent"]) vi.stubGlobal(k, Ev);
    const pick = (i) => { if (i < 0 || i >= ACCTS.length || i === selected) return; selected = i; top = Math.min(i, Math.max(top, i - view + 1)); setTimeout(() => detail(i), 300); };
    canvases = [{ getBoundingClientRect: () => ({ x: 21, y: 114, width: 379, height: Math.min(584, 28 * (view + 1) + 10) }), dispatchEvent: (e) => { if (e.type === "click") pick(top + Math.floor((e.clientY - 114) / 28) - 1); if (e.type === "keydown") pick(selected + 1); } }];
  }
  const accounts = () => [...new Set(sent.filter((m) => m.source === "wehago_opening_trade").map((m) => m.acct))].sort();

  it("거래처별초기이월: 첫 줄이 이미 골라져 있어도 모든 계정의 거래처 값을 받는다", async () => {
    table(0);
    listAll();
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    const r = await job;
    expect(r.detail).toMatchObject({ ok: true, missing: [] });
    expect(accounts()).toEqual(["10300", "10500", "10800"]);
  });

  // 자동 검토 지적(2026-12-28): 이미 받은 계정을 건너뛰면 골라진 줄이 하나씩 밀려, 표 아래로 가려진 마지막 계정을 놓쳤다.
  it.each([["셋째 줄이 골라져 있고 그 값이 먼저 옴", 2, 3], ["첫 줄이 골라져 있고 값은 안 옴", 0, 2]])("거래처별초기이월: 계정이 표보다 많아도 모두 받는다(%s)", async (_, selected, view) => {
    const more = [["10900", 14], ["11000", 15], ["11100", 16], ["11200", 17], ["11300", 18]];
    ACCTS.push(...more);
    try {
      table(selected, view);
      listAll();
      if (selected) detail(selected);
      const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
      await vi.advanceTimersByTimeAsync(180000);
      expect((await job).detail).toMatchObject({ ok: true, missing: [] });
      expect(accounts()).toEqual(ACCTS.map(([c]) => c));
    } finally { ACCTS.splice(-more.length); }
  });

  it("거래처별초기이월: 골라진 줄이 없으면 첫 줄부터 차례로 받는다", async () => {
    table(-1);
    buttons = [button("조회", () => listAll())];
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect((await job).detail).toMatchObject({ ok: true, missing: [], got: ["10300", "10500", "10800"] });
  });

  it("거래처별초기이월: 계정이 하나뿐이고 이미 골라져 있으면 열릴 때 온 거래처 값을 쓴다", async () => {
    const rest = ACCTS.splice(1);
    try {
      table(0);
      listAll(); detail(0);
      expect(accounts()).toEqual([]);
      const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
      await vi.advanceTimersByTimeAsync(120000);
      expect((await job).detail).toMatchObject({ ok: true, missing: [] });
      expect(accounts()).toEqual(["10300"]);
    } finally { ACCTS.push(...rest); }
  });

  it("거래처별초기이월: [조회]를 누르기 전에 온 거래처 값은 쓰지 않는다", async () => {
    detail(0);
    buttons = [button("조회", () => listAll())];
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect((await job).detail.ok).toBe(false);
    expect(accounts()).toEqual([]);
  });

  it("거래처별초기이월: [조회]를 누른 뒤 새 목록보다 먼저 도착한 옛 거래처 값도 쓰지 않는다", async () => {
    buttons = [button("조회", () => { setTimeout(() => detail(0), 100); setTimeout(listAll, 1000); })];
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect((await job).detail.ok).toBe(false);
    expect(accounts()).toEqual([]);
  });

  it("거래처별초기이월: 먼저 온 것이 거래처 값 응답이 아니거나 다른 기수·모르는 계정 것이면 쓰지 않고 눌러서 받는다", async () => {
    const stray = (path) => say({ url: `https://smarta.wehago.com/smarta/sabm0109/${path}`, body: "", text: JSON.stringify([{ cd_trade: "9", stray: 1 }]) });
    table(0);
    listAll();
    stray("other_01/?gisu=6&cd_acctit=10300");
    stray("bsfdetail_01/?gisu=5&bsforw_key=12");
    stray("bsfdetail_01/?gisu=6&bsforw_key=999&cd_acctit=10800");
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    const r = await job;
    expect(r.detail).toMatchObject({ ok: true, missing: [] });
    expect(r.detail.trail[0]).toMatchObject({ 먼저온것: 3 });
    expect(accounts()).toEqual(["10300", "10500", "10800"]);
    expect(sent.filter((m) => m.rows?.some((x) => x.stray))).toEqual([]);
  });

  it("거래처별초기이월: 못 받으면 창이 숨었는지·[조회]를 눌렀는지·온 응답을 기록에 남긴다", async () => {
    listAll();
    document.hidden = true;
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    expect((await job).detail.trail[0]).toMatchObject({ step: "표", 창숨음: true, 조회누름: false, 온응답: ["sabm0109/bsflist_01"] });
  });

  // 검토 지적(2026-12-28): 딸린 목록(bsflist_02)이 계정 목록을 가리거나 [조회] 찾기를 멈추게 하면 안 된다.
  it("거래처별초기이월: 계정 목록은 먼저 오고 딸린 목록은 나중에 와도 계정 목록을 쓴다", async () => {
    listed();
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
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
      const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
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
    const job = ask({ type: "queryOpening", source: "wehago_opening", ms: 60000 });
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
    say({ url: "https://smarta.wehago.com/smarta/sabm0109/init/?gisu=6", body: "", text: "{}" });
    say({ url: "https://smarta.wehago.com/smarta/sabm0109/bsflist_01/?gisu=6&wehago_s=비밀", body: "", text: "", status: 500 });
    const job = ask({ type: "queryScreen", source: "wehago_opening", ms: 60000 });
    await vi.advanceTimersByTimeAsync(120000);
    const { error } = await job;
    expect(error).toContain("온 응답: sabm0109/init, sabm0109/bsflist_01(오류 500)");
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
      expect(opened, name).toHaveLength(2);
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
