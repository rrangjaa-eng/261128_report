// 땜빵 조사 묶음 6-2(2026-12-17): 사업·기타소득은 소득자를 고른 채 조회됐는지 요청으로 확인한다(화면 누름을 믿지 않음). 값은 가짜.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";
import { reqListCount } from "../src/lib.js";
import { HR_SCREENS } from "../src/auto-lib.js";

const FROM = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=6&yminsa=2026&searchData=2026010120261231";

function setup({ old = {}, earners, source = "wehago_biz_income", late = false }) {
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
        queueMicrotask(() => {
          col.intercept(id, { type: "captured", source, auto: true, key: `k${year}`, rows: [{ ym: `${year}01`, am_pay: 1 }], earners });
          if (late) col.intercept(id, { type: "captured", source, auto: true, key: `k${year}b`, rows: [{ ym: `${year}01`, am_pay: 2 }], earners: 0 });
        });
        return { ok: true, year: String(year) };
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved };
}

describe("소득자 고른 수 확인", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 11, 17)); });
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("사업·기타소득 화면은 요청에 실릴 소득자 칸 이름을 안다(2026-12-17 실제 요청)", () => {
    expect(HR_SCREENS.biz_income.earnerKey).toBe("cd_buemp");
    expect(HR_SCREENS.other_income.earnerKey).toBe("cd_etemps");
    expect(HR_SCREENS.payroll.earnerKey).toBeUndefined();
  });

  it("요청에 소득자가 0명이면 그해는 못 받음(예전 조각 그대로)", async () => {
    const keep = { at: "2026-12-01T00:00:00Z", rows: [{ ym: "202611", am_pay: 9 }], info: { 기준연도: "2026" } };
    const { col, saved } = setup({ old: { "year=2026": keep }, earners: 0 });
    const s = { note: "" };
    const job = col.hr(s, { url: FROM }, "biz_income").catch((e) => e);
    await vi.advanceTimersByTimeAsync(130000);
    const err = await job;
    expect(String(err?.message || err)).toContain("소득자");
    expect(saved.every((x) => !x.wehago_biz_income || x.wehago_biz_income["year=2026"] === keep)).toBe(true);
  });

  it("소득자를 고른 요청이면 저장하고 고른 수를 남긴다", async () => {
    const { col, saved } = setup({ earners: 35 });
    const s = { note: "" };
    const job = col.hr(s, { url: FROM }, "biz_income");
    await vi.advanceTimersByTimeAsync(130000);
    await job;
    expect(saved[0].wehago_biz_income["year=2026"].info.고른소득자수).toBe(35);
  });

  it("기타소득도 같고, 뒤늦게 온 소득자 없는 응답 하나로 그해를 버리지 않는다", async () => {
    const { col, saved } = setup({ earners: 154, source: "wehago_other_income", late: true });
    const s = { note: "" };
    const job = col.hr(s, { url: FROM }, "other_income");
    await vi.advanceTimersByTimeAsync(130000);
    await job;
    const p = saved[0].wehago_other_income["year=2026"];
    expect(p.info.고른소득자수).toBe(154);
    expect(p.rows[0].am_pay).toBe(1);
  });
});

describe("reqListCount", () => {
  it("JSON 본문의 배열·쉼표 값, 주소 값, 없으면 0", () => {
    expect(reqListCount("/x", JSON.stringify({ cd_buemp: ["a", "b", "c"] }), "cd_buemp")).toBe(3);
    expect(reqListCount("/x", JSON.stringify({ cd_buemp: "a,b" }), "cd_buemp")).toBe(2);
    expect(reqListCount("/x", JSON.stringify({ cd_buemp: "a" }), "cd_buemp")).toBe(1);
    expect(reqListCount("/x?cd_etemps=a|b|c|d", "", "cd_etemps")).toBe(4);
    expect(reqListCount("/x", "cd_buemp=&y=1", "cd_buemp")).toBe(0);
    expect(reqListCount("/x", "", "cd_buemp")).toBe(0);
    expect(reqListCount("/x", JSON.stringify({ cd_buemp: ["", null] }), "cd_buemp")).toBe(0);
  });
});
