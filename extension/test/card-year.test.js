// 카드 목록 해 넘김(문제 분석 1-1, 2026-12-29): 1월 첫 받기가 작년 12월 사용분을 지우지 않고, 결산 전까지는 작년 목록도 다시 받는다. 값은 가짜.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";
import { yearSave } from "../src/auto-lib.js";

const FROM = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=5&yminsa=2026&searchData=2026010120261231";
const ck = (y) => `dt_from=${y}0101&dt_to=${y}1231`;
const row = (y, state = "2") => ({ ty_jungstat: state, cd_ctrade: "101", da_sbook: `${y}1220`, ty_trade: "15", mn_total: 1000 });
const old = (y, at = "2026-12-28T00:00:00Z") => ({ at, rows: [row(y, "1")], info: { 자료: "카드사" } });

describe("yearSave: 카드 목록", () => {
  it("새해 것을 받아도 앞 세 해 것은 같은 자리에 남기고, 네 해 앞 것과 진단은 버린다", () => {
    const all = { wehago_card: { parts: { [ck(2023)]: old(2023), [ck(2024)]: old(2024), [ck(2026)]: old(2026), [`${ck(2026)}&자료=엑셀`]: old(2026), 진단: { at: "x", rows: [], info: {} } } } };
    const { save } = yearSave(all, "wehago_card", { [ck(2027)]: { rows: [] } });
    expect(Object.keys(save.wehago_card).sort()).toEqual([ck(2024), ck(2026), `${ck(2026)}&자료=엑셀`, ck(2027)].sort());
    expect(save.wehago_card[ck(2026)].at).toBe("2026-12-28T00:00:00Z");
  });
  it("같은 해를 다시 받으면 그해 조각은 새것으로만(엑셀 조각 포함), 작년만 다시 받아도 올해 것은 남긴다", () => {
    const all = { wehago_card: { parts: { [ck(2027)]: old(2027), [`${ck(2027)}&자료=엑셀`]: old(2027), [ck(2026)]: old(2026) } } };
    expect(Object.keys(yearSave(all, "wehago_card", { [ck(2027)]: { rows: [] } }).save.wehago_card).sort()).toEqual([ck(2026), ck(2027)]);
    const prev = yearSave(all, "wehago_card", { [ck(2026)]: { rows: [1] } }).save.wehago_card;
    expect(Object.keys(prev).sort()).toEqual([ck(2026), ck(2027), `${ck(2027)}&자료=엑셀`].sort());
    expect(prev[ck(2026)].rows).toEqual([1]);
  });
});

function setup({ parts, reply }) {
  let nextId = 1, captures = { wehago_card: { parts } };
  const urls = new Map(), opened = [], saved = [];
  let col;
  globalThis.chrome = {
    storage: { local: { get: async () => ({ captures }) } },
    runtime: { getManifest: () => ({ version: "0" }) },
    windows: { create: async () => ({ id: 99 }), get: async () => ({ id: 99 }) },
    tabs: {
      create: async () => ({ id: nextId++ }), remove: async () => {},
      update: async (id, { url }) => { urls.set(id, url); if (url !== "about:blank") opened.push(+url.match(/yminsa=(\d{4})/)[1]); },
      onUpdated: { addListener: (f) => queueMicrotask(() => f(nextId - 1, { status: "complete" })), removeListener: () => {} },
      sendMessage: async (id) => {
        const y = +urls.get(id).match(/yminsa=(\d{4})/)[1], rows = reply(y);
        if (!rows) return { ok: false, error: "목록이 열리지 않음" };
        col.intercept(id, { type: "captured", source: "wehago_card", auto: true, key: ck(y), rows, at: "2027-01-10T00:00:00Z", shape: "/saac0105/15/" });
        return { ok: true, status: "전체", excel: { found: false } };
      },
    },
  };
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); captures = { ...captures, ...Object.fromEntries(Object.entries(x).map(([k, p]) => [k, { parts: p }])) }; } });
  return { col, opened, now: () => captures.wehago_card.parts };
}
const run = async (p) => { const j = p.then(() => null, (e) => e); await vi.advanceTimersByTimeAsync(400000); return j; };

describe("카드 단계: 해가 바뀐 뒤", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("1~3월에는 올해와 작년 목록을 함께 받아 작년 전표상태도 새로워진다", async () => {
    vi.setSystemTime(new Date("2027-01-10T03:00:00Z"));
    const { col, opened, now } = setup({ parts: { [ck(2026)]: old(2026) }, reply: (y) => (y === 2027 ? [] : [row(2026, "2")]) });
    const s = { note: "" };
    expect(await run(col.card(s, { url: FROM }))).toBe(null);
    expect(opened).toEqual([2027, 2026]);
    expect(Object.keys(now()).sort()).toEqual([ck(2026), ck(2027)]);
    expect(now()[ck(2026)].rows[0].ty_jungstat).toBe("2");
    expect(s.partial).toBeUndefined();
  });
  it("작년 목록만 못 받으면 예전 작년 것을 그대로 두고 「일부 못 함」", async () => {
    vi.setSystemTime(new Date("2027-01-10T03:00:00Z"));
    const { col, now } = setup({ parts: { [ck(2026)]: old(2026) }, reply: (y) => (y === 2027 ? [row(2027, "1"), row(2027, "2")] : null) });
    const s = { note: "" };
    expect(await run(col.card(s, { url: FROM }))).toBe(null);
    expect(now()[ck(2026)]).toEqual(old(2026));
    expect(now()[ck(2027)].rows).toHaveLength(2);
    expect(s.partial).toBe(1);
    expect(s.note).toContain("2026년 못 받음");
  });
  it("올해 목록을 못 받아도 작년 것은 새로 받고, 단계는 「일부 못 함」", async () => {
    vi.setSystemTime(new Date("2027-01-10T03:00:00Z"));
    const { col, now } = setup({ parts: { [ck(2026)]: old(2026) }, reply: (y) => (y === 2026 ? [row(2026, "2")] : null) });
    const s = { note: "" };
    expect(await run(col.card(s, { url: FROM }))).toBe(null);
    expect(now()[ck(2026)].rows[0].ty_jungstat).toBe("2");
    expect(s.partial).toBe(1);
  });
  it("모두 못 받으면 단계 실패, 예전 것은 그대로이고 진단만 더한다", async () => {
    vi.setSystemTime(new Date("2027-01-10T03:00:00Z"));
    const { col, now } = setup({ parts: { [ck(2026)]: old(2026) }, reply: () => null });
    expect(await run(col.card({ note: "" }, { url: FROM }))).toBeInstanceOf(Error);
    expect(Object.keys(now()).sort()).toEqual([ck(2026), "진단"].sort());
  });
  it("4월부터는 올해 것만 열고 작년 것은 그대로 둔다", async () => {
    vi.setSystemTime(new Date("2027-04-01T03:00:00Z"));
    const { col, opened, now } = setup({ parts: { [ck(2026)]: old(2026) }, reply: (y) => [row(y, "1"), row(y, "2")] });
    expect(await run(col.card({ note: "" }, { url: FROM }))).toBe(null);
    expect(opened).toEqual([2027]);
    expect(Object.keys(now()).sort()).toEqual([ck(2026), ck(2027)]);
  });
});
