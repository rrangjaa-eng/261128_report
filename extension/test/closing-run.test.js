// 0.10.1: 결산 화면 모으기. 올해 것도 그해 기수로 열고, 다른 해 화면이면 저장하지 않으며, 작년 것만 못 받으면 예전 작년 조각을 남긴다. 값은 가짜.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";

const FROM = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=5&yminsa=2026&searchData=2026010120261231";   // 탭은 작년 기수로 열려 있음

function setup({ old = {}, reply, asked = (y) => y, first = 2022 }) {
  let nextId = 1;
  const urls = new Map();
  const opened = [];
  let col;
  globalThis.chrome = {
    storage: { local: { get: async () => ({ captures: { wehago_surplus: { parts: old } } }) } },
    windows: { create: async () => ({ id: 99 }), get: async () => ({ id: 99 }) },
    tabs: {
      create: async () => ({ id: nextId++ }),
      remove: vi.fn(async () => {}),
      update: async (id, { url }) => { urls.set(id, url); if (url !== "about:blank") opened.push(url); },
      onUpdated: { addListener: (f) => queueMicrotask(() => f(nextId - 1, { status: "complete" })), removeListener: () => {} },
      sendMessage: async (id) => {
        const year = +urls.get(id).match(/yminsa=(\d{4})/)[1];
        const rows = reply(year);
        if (rows) queueMicrotask(() => col.intercept(id, { type: "captured", source: "wehago_surplus", auto: true, key: `gisu=${asked(year) - first + 1}`, rows }));
        return { ok: true };
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved, opened };
}

// 실제 응답 줄(2026-12-28 버킷): da_tdatey 는 전기 연도(화면 해 − 1).
const line = (y) => ({ nm_sq: "x", mn_calc: 1, da_tdatey: String(y - 1) });

describe("결산 화면 모으기", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 1, 10)); });
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("올해 것도 그해 기수·연도로 연다(탭이 작년 기수여도)", async () => {
    const { col, saved, opened } = setup({ reply: (y) => [line(y)] });
    const s = { note: "" };
    const job = col.closing(s, { url: FROM }, "surplus");
    await vi.advanceTimersByTimeAsync(5000);
    await job;
    expect(opened[0]).toContain("SACL0108?gisu=6&yminsa=2027");
    expect(opened[1]).toContain("SACL0108?gisu=5&yminsa=2026");
    expect(Object.keys(saved[0].wehago_surplus).sort()).toEqual(["year=2026", "year=2027"]);
  });

  it("작년 것만 못 받으면 예전 작년 조각은 그대로", async () => {
    const keep = { at: "2027-01-20T00:00:00Z", rows: [{ ...line(2026), nm_sq: "옛것" }], info: { 기준연도: "2026", 받은시각: "2027-01-20T00:00:00Z", 요청: "gisu=5" } };
    const { col, saved } = setup({ old: { "year=2026": keep }, reply: (y) => (y === 2027 ? [line(y)] : null) });
    const s = { note: "" };
    const job = col.closing(s, { url: FROM }, "surplus");
    await vi.advanceTimersByTimeAsync(130000);
    await job;
    expect(saved[0].wehago_surplus["year=2026"]).toEqual(keep);   // 받은 때(at)도 예전 그대로(수집 추천이 새로 받은 것으로 보지 않게)
    expect(s.note).toContain("예전 것 그대로");
  });

  it("예전 작년 조각이 그해 안에 받은 것이거나 다른 해 것이면 남기지 않음", async () => {
    for (const bad of [
      { rows: [{ ...line(2026), nm_sq: "결산 전" }], info: { 받은시각: "2026-12-20T00:00:00Z", 요청: "gisu=5" } },
      { rows: [{ ...line(2025), nm_sq: "다른 해" }], info: { 받은시각: "2027-01-20T00:00:00Z", 요청: "gisu=4" } },
    ]) {
      const { col, saved } = setup({ old: { "year=2026": bad }, reply: (y) => (y === 2027 ? [line(y)] : null) });
      const s = { note: "" };
      const job = col.closing(s, { url: FROM }, "surplus");
      await vi.advanceTimersByTimeAsync(130000);
      await job;
      expect(Object.keys(saved[0].wehago_surplus)).toEqual(["year=2027"]);
      expect(s.note).not.toContain("예전 것 그대로");
    }
  });

  it("작년 처분계산서가 다른 해 것이면 그 해는 저장하지 않음", async () => {
    const { col, saved } = setup({ reply: (y) => [line(y)], asked: (y) => (y === 2027 ? y : 2025) });   // 작년 자리에 재작년 계산서
    const s = { note: "" };
    const job = col.closing(s, { url: FROM }, "surplus");
    await vi.advanceTimersByTimeAsync(5000);
    await job;
    expect(Object.keys(saved[0].wehago_surplus)).toEqual(["year=2027"]);
    expect(s.note).toMatch(/2026년 못 받음\(다른 해 화면의 응답/);
  });

  it("설립 첫해(1기)도 받는다 — 전기 연도가 설립 전 해여도", async () => {
    vi.setSystemTime(new Date(2026, 11, 28));
    const { col, saved } = setup({ first: 2025, reply: (y) => [line(y)] });
    const s = { note: "" };
    const job = col.closing(s, { url: FROM.replace("gisu=5", "gisu=2") }, "surplus");
    await vi.advanceTimersByTimeAsync(5000);
    await job;
    expect(Object.keys(saved[0].wehago_surplus).sort()).toEqual(["year=2025", "year=2026"]);
    expect(s.partial).toBeUndefined();
  });
});
