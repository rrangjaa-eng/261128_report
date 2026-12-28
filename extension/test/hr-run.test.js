// 제안서 2차 5-2 5번(2026-12-11): 인사 화면에서 작년 것만 못 받으면 예전 작년 조각을 남기고 단계는 「일부 못 함」. 값은 가짜.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";

const FROM = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=6&yminsa=2027&searchData=2027010120271231";

function setup({ old = {}, reply, source = "wehago_payroll" }) {
  let nextId = 1;
  const urls = new Map();
  let col;
  globalThis.chrome = {
    storage: { local: { get: async () => ({ captures: { [source]: { parts: old } } }) } },
    windows: { create: async () => ({ id: 99 }), get: async () => ({ id: 99 }) },
    tabs: {
      create: async () => ({ id: nextId++ }),
      remove: vi.fn(async () => {}),
      update: async (id, { url }) => { urls.set(id, url); },
      onUpdated: { addListener: (f) => queueMicrotask(() => f(nextId - 1, { status: "complete" })), removeListener: () => {} },
      sendMessage: async (id) => {
        const year = +urls.get(id).match(/yminsa=(\d{4})/)[1];
        const rows = reply(year);
        if (rows) queueMicrotask(() => col.intercept(id, { type: "captured", source, auto: true, key: `k${year}`, rows }));
        return { ok: true, year: String(year) };
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved };
}

describe("인사 화면 모으기 · 작년만 못 받음", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 1, 10)); });
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("예전 작년 조각은 그대로, 단계는 일부 못 함", async () => {
    const keep = { at: "2027-01-20T00:00:00Z", rows: [{ 달: "202612", 금액: 1 }], info: { 기준연도: "2026" } };
    const { col, saved } = setup({ old: { "year=2026": keep }, reply: (y) => (y === 2027 ? [{ 달: "202701", 금액: 2 }] : null) });
    const s = { note: "" };
    const job = col.hr(s, { url: FROM }, "payroll");
    await vi.advanceTimersByTimeAsync(130000);
    await job;
    expect(saved[0].wehago_payroll["year=2026"]).toEqual(keep);
    expect(Object.keys(saved[0].wehago_payroll).sort()).toEqual(["year=2026", "year=2027"]);
    expect(s.partial).toBe(1);
    expect(s.note).toContain("예전 것 그대로");
  });

  it("사원 명단이 비어서 오면 실패로 알리고 예전 명단을 지우지 않는다", async () => {
    const { col, saved } = setup({ source: "wehago_staff", old: { "year=2027": { at: "2027-01-20T00:00:00Z", rows: [{ 사원코드: "1" }] } }, reply: () => [] });
    const job = col.hr({ note: "" }, { url: FROM }, "staff").catch((e) => e);
    await vi.advanceTimersByTimeAsync(130000);
    expect(String((await job).message)).toContain("사원 목록이 비어 있어");
    expect(saved).toEqual([]);
  });
});
