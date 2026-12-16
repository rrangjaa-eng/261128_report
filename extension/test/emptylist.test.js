// 코덱스 검토 확장 H06: 표를 찾지 못한 첫 쪽을 정상적인 빈 목록으로 보고 지급요청·프로젝트 목록을 통째로 지우던 것.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";

function setup(listed) {
  let nextId = 1, col;
  globalThis.chrome = {
    runtime: { getPlatformInfo: () => {}, getManifest: () => ({ version: "0.11.17" }) },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    windows: { remove: vi.fn(async () => {}) },
    tabs: {
      query: async () => [],
      create: async () => ({ id: nextId++ }),
      remove: vi.fn(async () => {}),
      get: async () => ({ url: "about:blank" }),
      update: async (id, { url }) => {
        queueMicrotask(() => col.intercept(id, { type: "captured", source: "intranet_payments", key: url, rows: [], ...(listed === undefined ? {} : { listed }) }));
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved };
}

describe("인트라넷 목록 첫 쪽이 비었을 때", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("목록 표를 찾지 못했으면 저장하지 않고 「못 함」(예전 목록 그대로)", async () => {
    const { col, saved } = setup(false);
    col.start(["intranet_payments"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(col.status().running).toBe(false);
    expect(saved).toHaveLength(0);
    expect(col.status().steps[0].note).toContain("목록 표");
  });

  it("목록 표는 있는데 줄이 없으면 정상적인 빈 목록으로 저장한다", async () => {
    const { col, saved } = setup(true);
    col.start(["intranet_payments"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(saved).toHaveLength(1);
  });
});
