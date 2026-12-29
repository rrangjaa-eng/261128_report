// 수집 결과를 남기고(8-1), 이어 실패하면 멈추고(8-2), 전부터 안 열리는 요청서는 짧게 한 번(8-6), 0줄로 덮지 않고(8-9), 이미 읽은 상세는 남긴다(8-13).
// 문제 분석 2026-12-29 묶음 8.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";
import { COLLECT_LOG } from "../src/runlog.js";

const q = (pro, quo) => `pro_num=${pro}&quo_num=${quo}&cmd=check`;
const row = (pro, quo, x = {}) => ({ 번호: String(quo), pro_num: String(pro), quo_num: String(quo), 지급요청일: "", ...x });

/** 가짜 크롬. dead: 답하지 않는 요청서, listDead: 인트라넷 목록이 답하지 않음. */
function setup({ list = [], details = {}, dead = [], listDead = false, state = {}, setFails = false } = {}) {
  let nextId = 1, col;
  const opened = [], store = { captures: { intranet_payments: { parts: { a: { rows: list } } }, intranet_payment_details: { parts: details } }, ...state };
  globalThis.chrome = {
    runtime: { getPlatformInfo: () => {}, getManifest: () => ({ version: "0" }) },
    storage: { local: { get: async (k) => (k ? { [k]: structuredClone(store[k]) } : structuredClone(store)), set: async (v) => { if (setFails) throw new Error("QUOTA"); Object.assign(store, structuredClone(v)); } } },
    windows: { remove: async () => {} },
    tabs: {
      query: async () => [], create: async () => ({ id: nextId++ }), remove: vi.fn(async () => {}), get: async () => ({ url: "about:blank" }),
      sendMessage: async () => ({ ok: true }),
      update: async (id, { url }) => {
        opened.push(url);
        const query = url.split("?")[1] ?? "";
        if (url.includes("paymentwrite") && !dead.includes(query)) queueMicrotask(() => col.intercept(id, { type: "captured", source: "intranet_payment_details", key: query, rows: [{ 상세: query }] }));
        if (/\/(project|payment)\/index/.test(url) && !listDead) queueMicrotask(() => col.intercept(id, { type: "captured", source: url.includes("/project/") ? "intranet_projects" : "intranet_payments", key: "page=1", rows: [], selects: [] }));
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved, opened, store };
}
const settle = async (job, ms = 600000) => { const r = job.then(() => null, (e) => e); await vi.advanceTimersByTimeAsync(ms); return r; };

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-29T03:00:00Z") }));
afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

describe("지급 요청 상세: 이어서 못 읽으면 멈춘다", () => {
  const many = Array.from({ length: 12 }, (_, i) => row(1, 100 + i)), keys = many.map((r) => q(1, r.quo_num));

  it("하나도 못 읽고 3건이 이어 실패하면 남은 건은 열지 않고 로그인을 확인하라고 알린다", async () => {
    const { col, saved, opened } = setup({ list: many, dead: keys });
    const e = await settle(col.paymentDetails({ note: "" }));
    expect(String(e.message)).toContain("이어서 3건");
    expect(String(e.message)).toContain("로그인");
    expect(new Set(opened).size).toBe(3);
    expect(saved).toEqual([]);
  });
  it("읽다가 끊기면 읽은 것은 저장하고, 열지 않은 건은 예전 상세를 그대로 둔다", async () => {
    const old = { at: "2026-12-20T00:00:00Z", rows: [{ 상세: "예전" }] };
    const { col, saved, opened } = setup({ list: many, dead: keys.slice(2), details: { [keys[9]]: old } });
    const s = { note: "" };
    expect(await settle(col.paymentDetails(s))).toBeNull();
    const parts = saved[0].intranet_payment_details;
    expect(parts[keys[0]]).toEqual([{ 상세: keys[0] }]);
    expect(parts[keys[9]]).toEqual(old);
    expect(parts[keys[8]].info.못읽음).toBe(1);   // 예전 상세가 없는 건은 못 읽은 것으로 알린다
    expect(new Set(opened).size).toBe(5);
    expect(s.partial).toBe(9);                     // 못 읽은 3건 + 열지 않은 7건 중 예전 상세가 없는 6건
    expect(s.note).toContain("이어서 3건");
  });
  it("띄엄띄엄 못 읽은 것은 멈추지 않는다", async () => {
    const { col, saved } = setup({ list: many, dead: [keys[0], keys[2], keys[4], keys[6]] });
    await settle(col.paymentDetails({ note: "" }));
    expect(Object.values(saved[0].intranet_payment_details).filter((p) => Array.isArray(p))).toHaveLength(8);
  });
});

describe("지급 요청 상세: 전부터 안 열리는 요청서", () => {
  const bad = (n) => ({ at: "2026-12-20T00:00:00Z", rows: [], info: { 못읽음: n } });
  it("이어서 못 읽은 횟수를 센다", async () => {
    const { col, saved } = setup({ list: [row(1, 1), row(1, 2)], dead: [q(1, 2)], details: { [q(1, 2)]: bad(1) } });
    await settle(col.paymentDetails({ note: "" }));
    expect(saved[0].intranet_payment_details[q(1, 2)].info.못읽음).toBe(2);
  });
  it("세 번 넘게 못 읽은 것은 한 번만 짧게 열고, 이번에 새로 못 읽은 것과 나눠 적으며 「일부 못 함」으로 치지 않는다", async () => {
    const { col, opened } = setup({ list: [row(1, 1), row(1, 2)], dead: [q(1, 2)], details: { [q(1, 2)]: bad(3) } });
    const s = { note: "" }, t0 = Date.now();
    let end = 0;
    const job = col.paymentDetails(s).then(() => { end = Date.now(); });
    await vi.advanceTimersByTimeAsync(100000); await job;
    expect(opened.filter((u) => u.endsWith(q(1, 2)))).toHaveLength(1);
    expect(end - t0).toBeLessThan(10000);
    expect(s.partial).toBeUndefined();
    expect(s.note).toContain("전부터 안 열리는 1건");
  });
  it("다시 열리면 못 읽음 표시가 사라진다", async () => {
    const { col, saved } = setup({ list: [row(1, 2)], details: { [q(1, 2)]: bad(5) } });
    await settle(col.paymentDetails({ note: "" }));
    expect(saved[0].intranet_payment_details[q(1, 2)]).toEqual([{ 상세: q(1, 2) }]);
  });
});

it("지급일이 90일 지난 요청은 다시 열지 않되, 이미 읽은 상세는 지우지 않는다. 목록에 없는 요청 것은 뺀다", async () => {
  const old = { at: "2026-08-01T00:00:00Z", rows: [{ 상세: "여름" }] };
  const { col, saved, opened } = setup({ list: [row(1, 1), row(1, 2, { 지급요청일: "2026-07-10" })], details: { [q(1, 2)]: old, [q(9, 9)]: old } });
  await settle(col.paymentDetails({ note: "" }));
  expect(Object.keys(saved[0].intranet_payment_details).sort()).toEqual([q(1, 1), q(1, 2)]);
  expect(saved[0].intranet_payment_details[q(1, 2)]).toEqual(old);
  expect(opened).toHaveLength(1);
});

describe("한 사이트가 이어서 답하지 않으면 남은 단계를 열지 않는다", () => {
  it("인트라넷 세 단계가 이어 실패하면 그 뒤는 열지 않고 까닭을 적는다", async () => {
    const { col, opened } = setup({ listDead: true });
    col.start(["intranet_projects", "intranet_projects_next", "intranet_projects_prev", "intranet_payments", "intranet_payments_next"]);
    await vi.advanceTimersByTimeAsync(600000);
    const st = col.status();
    expect(st.running).toBe(false);
    expect(st.steps.map((s) => s.state)).toEqual(["못 함", "못 함", "끝", "못 함", "못 함"]);   // 작년 목록은 받을 해가 없어(새 인트라넷 첫 해 전) 열지 않는 단계라 세지 않는다
    expect(st.steps[4].note).toContain("인트라넷이 세 번 이어서 답하지 않아");
    expect(st.steps[4].note).toContain("로그인");
    expect(opened.filter((u) => u.includes("/payment/"))).toHaveLength(1);
  });
});

describe("수집 결과를 이 브라우저에 남긴다", () => {
  it("끝난 단계마다 때·상태·까닭을 남기고, 다시 시작한 확장도 마지막 결과를 답한다", async () => {
    const w = setup({ list: [row(1, 1)], dead: [q(1, 1)] });
    w.col.start(["intranet_payment_details"]);
    await vi.advanceTimersByTimeAsync(100000);
    const log = w.store[COLLECT_LOG];
    expect(log.run.finishedAt).toBeTruthy();
    expect(log.last.intranet_payment_details).toMatchObject({ state: "못 함" });
    expect(log.last.intranet_payment_details.at).toBeTruthy();
    const again = await makeCollector({ replaceSources: async () => {} }).report();
    expect(again).toMatchObject({ running: false, finishedAt: log.run.finishedAt });
    expect(again.steps[0]).toMatchObject({ id: "intranet_payment_details", state: "못 함" });
    expect(again.last.intranet_payment_details.note).toContain("읽지 못했습니다");
  });
  it("받는 중에 확장이 꺼졌으면 다음에 물을 때 끊긴 것으로 알린다", async () => {
    const run = { startedAt: "2026-12-29T02:00:00Z", finishedAt: "", steps: [{ id: "journal", label: "분개장", state: "끝", note: "3줄" }, { id: "plan", label: "자금계획", state: "받는 중", note: "" }, { id: "card", label: "카드", state: "기다림", note: "" }] };
    const w = setup({ state: { [COLLECT_LOG]: { run, last: {} } } });
    const r = await w.col.report();
    expect(r.running).toBe(false);
    expect(r.steps.map((s) => s.state)).toEqual(["끝", "못 함", "못 함"]);
    expect(r.steps[1].note).toContain("끊겼습니다");
    expect(r.last.plan.state).toBe("못 함");
    expect(w.store[COLLECT_LOG].run.finishedAt).toBeTruthy();
  });
  it("멈춘 단계는 마지막 결과를 바꾸지 않는다", async () => {
    const before = { at: "2026-12-28T00:00:00Z", state: "끝", note: "5건" };
    const w = setup({ list: [row(1, 1)], dead: [q(1, 1)], state: { [COLLECT_LOG]: { run: null, last: { intranet_payment_details: before } } } });
    w.col.start(["intranet_payment_details"]);
    await vi.advanceTimersByTimeAsync(1000);
    w.col.stop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(w.store[COLLECT_LOG].last.intranet_payment_details).toEqual(before);
    expect(w.store[COLLECT_LOG].run.steps[0].state).toBe("멈춤");
  });
  it("기록을 못 남겨도 수집은 끝까지 한다", async () => {
    const w = setup({ list: [row(1, 1)], setFails: true });
    w.col.start(["intranet_payment_details"]);
    await vi.advanceTimersByTimeAsync(100000);
    expect(w.col.status().steps[0].state).toBe("끝");
    expect(w.saved).toHaveLength(1);
  });
});
