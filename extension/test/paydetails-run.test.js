// 0.7.3: 지급 요청 상세 한 건을 못 읽어도 나머지는 저장하고, 못 읽은 건만 표시한다(2026-11-30 실제: 60번째 상세에서 전체 실패).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";

const row = (pro, quo) => ({ 번호: "1", pro_num: String(pro), quo_num: String(quo), 지급요청일: "" });
const q = (pro, quo) => `pro_num=${pro}&quo_num=${quo}&cmd=check`;

function setup(listRows, bad) {
  let nextId = 1;
  const urls = new Map();
  let col;
  globalThis.chrome = {
    storage: { local: { get: async () => ({ captures: { intranet_payments: { parts: { a: { rows: listRows } } } } }) } },
    tabs: {
      create: async () => ({ id: nextId++ }),
      remove: vi.fn(async () => {}),
      get: async (id) => ({ url: urls.get(id) ?? "about:blank" }),
      update: async (id, { url }) => {
        urls.set(id, url);
        const query = url.split("?")[1];
        // bad 는 매번 못 읽음(알림창으로 멈춘 쪽처럼). 나머지는 바로 화면 스크립트가 알림.
        if (!bad.includes(query)) queueMicrotask(() => col.intercept(id, { type: "captured", source: "intranet_payment_details", key: query, rows: [{ 상세: query }] }));
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved };
}

describe("지급 요청 상세 모으기", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("한 건을 못 읽어도 나머지는 저장, 못 읽은 건은 빈 조각+못읽음", async () => {
    const { col, saved } = setup([row(1, 10), row(349, 4306), row(2, 20)], [q(349, 4306)]);
    const s = { note: "" };
    const job = col.paymentDetails(s);
    await vi.advanceTimersByTimeAsync(70000);
    await job;
    const parts = saved[0].intranet_payment_details;
    expect(parts[q(1, 10)]).toEqual([{ 상세: q(1, 10) }]);
    expect(parts[q(2, 20)]).toEqual([{ 상세: q(2, 20) }]);
    expect(parts[q(349, 4306)].rows).toEqual([]);
    expect(parts[q(349, 4306)].info.못읽음).toBe(1);
    expect(s.note).toContain("못 읽은 1건");
  });

  it("하나도 못 읽으면 저장하지 않음(예전 자료 유지)", async () => {
    const { col, saved } = setup([row(1, 10)], [q(1, 10)]);
    const job = col.paymentDetails({ note: "" });
    const done = expect(job).rejects.toThrow(/하나도 읽지 못했습니다/);
    await vi.advanceTimersByTimeAsync(70000);
    await done;
    expect(saved).toHaveLength(0);
  });
});

// 제안서 2차 5-2 5번(2026-12-11): 못 읽은 건에 예전 상세가 있으면 지우지 않고 그대로 두고(못읽음 표시), 단계는 「일부 못 함」.
describe("지급 요청 상세 · 일부 못 읽음", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("못 읽은 건의 예전 상세는 그대로 두고 일부 못 함 수를 남긴다", async () => {
    const { col, saved } = setup([row(1, 10), row(349, 4306)], [q(349, 4306)]);
    const old = { at: "2026-12-01T00:00:00Z", rows: [{ 상세: "예전" }], info: { 받은시각: "2026-12-01T00:00:00Z" } };
    const get = globalThis.chrome.storage.local.get;
    globalThis.chrome.storage.local.get = async () => { const v = await get(); v.captures.intranet_payment_details = { parts: { [q(349, 4306)]: old } }; return v; };
    const s = { note: "" };
    const job = col.paymentDetails(s);
    await vi.advanceTimersByTimeAsync(70000);
    await job;
    const p = saved[0].intranet_payment_details[q(349, 4306)];
    expect(p.rows).toEqual([{ 상세: "예전" }]);
    expect(p.at).toBe(old.at);
    expect(p.info.못읽음).toBe(1);
    expect(s.partial).toBe(1);
    expect(s.note).toContain("예전 상세 그대로");
  });
});
