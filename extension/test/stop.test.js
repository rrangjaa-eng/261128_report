// 수집 중단(0.11.5, 사용자 2026-12-08): 멈추면 받던 단계는 쓰지 않고(예전 자료 그대로), 남은 단계는 「멈춤」, 끝난 단계 자료는 남는다.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";

const q = (pro, quo) => `pro_num=${pro}&quo_num=${quo}&cmd=check`;

function setup({ silent = [] } = {}) {
  let nextId = 1, col;
  const urls = new Map(), created = [], removed = [];
  globalThis.chrome = {
    runtime: { getPlatformInfo: () => {}, getManifest: () => ({ version: "0.11.5" }) },
    storage: { local: { get: async () => ({ captures: { intranet_payments: { parts: { a: { rows: [{ 번호: "1", pro_num: "1", quo_num: "10", 지급요청일: "" }, { 번호: "2", pro_num: "2", quo_num: "20", 지급요청일: "" }] } } } } }), set: async () => {} } },
    windows: { remove: vi.fn(async () => {}) },
    tabs: {
      query: async () => [],
      create: async () => { const id = nextId++; created.push(id); return { id }; },
      remove: vi.fn(async (id) => { removed.push(id); }),
      get: async (id) => ({ url: urls.get(id) ?? "about:blank" }),
      update: async (id, { url }) => {
        urls.set(id, url);
        const query = url.split("?")[1] ?? "";
        if (!silent.includes(query)) queueMicrotask(() => col.intercept(id, { type: "captured", source: "intranet_payment_details", key: query, rows: [{ 상세: query }] }));
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved, created, removed };
}

describe("수집 중단", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("받던 단계는 쓰지 않고 「멈춤」, 연 탭은 닫고, 더 열지 않는다", async () => {
    const { col, saved, created, removed } = setup({ silent: [q(2, 20)] });
    expect(col.stop()).toBe(false);                     // 모으는 중이 아니면 할 일 없음
    expect(col.start(["intranet_payment_details"])).toBe(true);
    await vi.advanceTimersByTimeAsync(2000);            // 첫 건은 읽고, 둘째 건(응답 없음)을 기다리는 중
    expect(col.status().running).toBe(true);
    expect(col.stop()).toBe(true);
    expect(col.status().stopping).toBe(true);
    await vi.advanceTimersByTimeAsync(10);               // 30초 기다리지 않고 바로 끝남
    const st = col.status();
    expect(st.running).toBe(false);
    expect(st.steps[0]).toMatchObject({ state: "멈춤" });
    expect(st.steps[0].note).toContain("예전 자료 그대로");
    expect(saved).toHaveLength(0);                       // 첫 건을 읽었어도 반쯤 받은 단계는 쓰지 않음
    const n = created.length;
    for (const id of created) expect(removed).toContain(id);
    await vi.advanceTimersByTimeAsync(60000);
    expect(created.length).toBe(n);                      // 멈춘 뒤 새 탭 없음
  });

  it("끝난 단계 자료는 남고, 남은 단계는 「멈춰서 안 받음」", async () => {
    const { col, saved } = setup({ silent: [q(2, 20)] });
    // 지급 요청 목록(인트라넷) 단계는 바로 끝나게: 1쪽만 주고 2쪽은 1쪽과 같게
    col.start(["intranet_payment_details"]);
    await vi.advanceTimersByTimeAsync(31000);            // 둘째 건 30초 기다림이 끝나 단계 끝(못 읽은 1건 표시)
    await vi.advanceTimersByTimeAsync(31000);
    expect(col.status().running).toBe(false);
    expect(col.status().steps[0].state).toBe("일부 못 함");   // 못 읽은 1건(제안서 2차 5-2 5번, 2026-12-11: 예전엔 「끝」)
    expect(saved).toHaveLength(1);                       // 멈추지 않으면 단계 끝에 한꺼번에 씀
  });

  it("다음 단계는 멈춘 뒤 시작하지 않는다", async () => {
    const { col } = setup({ silent: [q(1, 10), q(2, 20)] });
    col.start(["intranet_payments", "intranet_payment_details"]);
    await vi.advanceTimersByTimeAsync(1000);             // 목록(1쪽 응답 없음)을 기다리는 중
    col.stop();
    await vi.advanceTimersByTimeAsync(10);
    const st = col.status();
    expect(st.running).toBe(false);
    expect(st.steps.map((x) => x.state)).toEqual(["멈춤", "멈춤"]);
    expect(st.steps[1].note).toContain("멈춰서 안 받음");
  });

  it("멈춘 탭에서 늦게 온 응답은 받아 두기만 하고(intercept true) 저장하지 않으며, 다음 수집은 새로 시작", async () => {
    const { col, saved, created } = setup({ silent: [q(1, 10), q(2, 20)] });
    col.start(["intranet_payment_details"]);
    await vi.advanceTimersByTimeAsync(1000);
    col.stop();
    await vi.advanceTimersByTimeAsync(10);
    expect(col.intercept(created[0], { type: "captured", source: "intranet_payment_details", key: q(1, 10), rows: [{ 상세: 1 }] })).toBe(true);
    expect(saved).toHaveLength(0);
    expect(col.start(["intranet_payment_details"])).toBe(true);
    expect(col.status()).toMatchObject({ running: true, stopping: false });
  });
});
