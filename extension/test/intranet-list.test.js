// 인트라넷 목록 읽기 하나로(0.11.19, 2026-12-17 사용자 「땜빵 말고 근원부터」).
// 올해 목록과 내년·작년 목록을 한 함수가 읽는다. 연도 칸이 다른 해로 남아 있으면(인트라넷이 고른 해를 기억함)
// 올해 목록도 연도를 골라 읽고, 끝나면 연도 칸을 원래대로 돌려 둔다.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";

const PER = 2;   // 지급요청 한 쪽 줄 수(시험용)

/** 가짜 인트라넷 지급요청 목록. data: {연도: 줄 수}.
 *  linkYear: 쪽 링크(주소)로 넘기면 보이는 해. 실제 인트라넷은 링크 주소에 gyear=2027 이 있어도 무시하고 기본 해를 보인다
 *  (2026-12-23 수집 기록 3번 모두: 2027년 12줄의 2쪽 링크 → 2026년 146~137번). 없으면 고른 해가 로그인에 남는 화면. */
function fakeIntranet({ data, sticky, linkYear }) {
  const st = { year: sticky, linkYear, opened: [] };
  const rowsOf = (y) => Array.from({ length: data[y] || 0 }, (_, i) => ({ 번호: String((data[y] || 0) - i), quo_num: `${y}${String(i).padStart(3, "0")}` }));
  const pageMsg = (n) => {
    const all = rowsOf(st.year), pages = Math.max(1, Math.ceil(all.length / PER));
    return {
      type: "captured", source: "intranet_payments", key: `page=${n}`, listed: true,
      rows: all.slice((n - 1) * PER, n * PER),
      selects: [{ name: "gyear", value: String(st.year), options: Object.keys(data).map((y) => ({ value: y, text: y })) }],
      pager: Array.from({ length: pages }, (_, i) => ({ href: `/payment/index/?page=${i + 1}`, text: String(i + 1) })),
    };
  };
  return { st, pageMsg };
}

function setup(intra) {
  let nextId = 1, col;
  const send = (id, n) => queueMicrotask(() => col.intercept(id, intra.pageMsg(n)));
  globalThis.chrome = {
    runtime: { getPlatformInfo: () => {}, getManifest: () => ({ version: "0.11.19" }) },
    storage: { local: { get: async () => ({}), set: async () => {} } },
    windows: { remove: vi.fn(async () => {}) },
    tabs: {
      query: async () => [],
      create: async () => ({ id: nextId++ }),
      remove: vi.fn(async () => {}),
      get: async () => ({ url: "about:blank" }),
      update: async (id, { url }) => {
        if (url === "about:blank") return;
        intra.st.opened.push(url);
        send(id, Number(new URL(url).searchParams.get("page") || 1));
      },
      sendMessage: async (id, msg) => {
        if (msg.type === "pickYear") { intra.st.year = Number(msg.value); send(id, 1); return { ok: true }; }
        if (msg.type === "goPage") {
          intra.st.year = msg.year ? Number(msg.year.value) : intra.st.linkYear ?? intra.st.year;   // 연도를 함께 보내야 그 해가 유지된다
          send(id, msg.index + 1);
          return { ok: true };
        }
        return { ok: false };
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved };
}

describe("인트라넷 지급요청 목록 한 함수로 읽기", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-17T02:00:00Z")); });
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("연도 칸이 올해면 쪽 주소로 끝까지 읽어 올해 자리에 둔다(쪽 이름 page=N 에 그 해 gyear)", async () => {
    const intra = fakeIntranet({ data: { 2026: 5, 2027: 1 }, sticky: 2026 });
    const { col, saved } = setup(intra);
    col.start(["intranet_payments"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(col.status().steps[0].state).toBe("끝");
    expect(Object.keys(saved[0].intranet_payments)).toEqual(["page=1&gyear=2026", "page=2&gyear=2026", "page=3&gyear=2026"]);
    expect(Object.values(saved[0].intranet_payments).flat().map((r) => r.번호)).toEqual(["5", "4", "3", "2", "1"]);
    expect(intra.st.year).toBe(2026);
  });

  it("연도 칸이 다른 해로 남아 있으면 올해를 골라 읽고, 끝나면 원래 해로 돌려 둔다", async () => {
    const intra = fakeIntranet({ data: { 2026: 3, 2027: 1 }, sticky: 2027 });
    const { col, saved } = setup(intra);
    col.start(["intranet_payments"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(col.status().steps[0].note).not.toContain("올해가 아닌 해");
    expect(col.status().steps[0].state).toBe("끝");
    expect(Object.values(saved[0].intranet_payments).flat().map((r) => r.quo_num)).toEqual(["2026000", "2026001", "2026002"]);
    expect(intra.st.year).toBe(2027);
  });

  it("내년 목록: 내년을 골라 쪽 링크로 읽고 gyear 붙은 쪽 이름으로 내년 자리에 둔다. 연도는 올해로 돌려 둔다", async () => {
    const intra = fakeIntranet({ data: { 2026: 5, 2027: 3 }, sticky: 2026 });
    const { col, saved } = setup(intra);
    col.start(["intranet_payments_next"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(col.status().steps[0].state).toBe("끝");
    expect(Object.keys(saved[0].intranet_payments_next)).toEqual(["page=1&gyear=2027", "page=2&gyear=2027"]);
    expect(intra.st.year).toBe(2026);
  });

  it("쪽 링크가 연도를 무시해도 쪽마다 그 해로 다시 조회해 끝까지 읽는다(2026-12-23 「2027년 조회가 풀렸습니다」)", async () => {
    const intra = fakeIntranet({ data: { 2026: 9, 2027: 5 }, sticky: 2026, linkYear: 2026 });
    const { col, saved } = setup(intra);
    col.start(["intranet_payments_next"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(col.status().steps[0]).toMatchObject({ state: "끝", note: "2027년 5줄" });
    expect(Object.values(saved[0].intranet_payments_next).flat().map((r) => r.번호)).toEqual(["5", "4", "3", "2", "1"]);
  });

  it("새해 1월: 작년(2026) 목록도 같은 길로 끝까지 읽는다", async () => {
    vi.setSystemTime(new Date("2027-01-05T00:00:00Z"));
    const intra = fakeIntranet({ data: { 2026: 9, 2027: 1 }, sticky: 2027, linkYear: 2027 });
    const { col, saved } = setup(intra);
    col.start(["intranet_payments_prev"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(col.status().steps[0].state).toBe("끝");
    expect(Object.values(saved[0].intranet_payments_prev).flat()).toHaveLength(9);
  });

  it("2028년 1월: 작년(2027) 보기가 없으면 작년 자리에 「없음」을 두고 오류로 보지 않는다", async () => {
    vi.setSystemTime(new Date("2028-01-05T00:00:00Z"));
    const intra = fakeIntranet({ data: { 2028: 2, 2029: 1 }, sticky: 2028 });
    const { col, saved } = setup(intra);
    col.start(["intranet_payments_prev"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(col.status().steps[0].state).toBe("끝");
    expect(Object.keys(saved[0].intranet_payments_prev)).toEqual(["없음&gyear=2027"]);
  });

  it("12/31 밤에 시작해 자정을 넘겨 저장해도 「없음」 조각은 그 자리의 해(작년 자리 = 시작할 때 올해 − 1)로 남는다", async () => {
    vi.setSystemTime(new Date("2026-12-31T14:59:59Z"));   // 서울 12/31 23:59:59, 새 인트라넷 첫 해라 작년 자리는 받을 해 없음
    const intra = fakeIntranet({ data: { 2026: 2, 2027: 1 }, sticky: 2026 });
    const { col, saved } = setup(intra);
    col.start(["intranet_payments_prev"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(Object.keys(saved[0].intranet_payments_prev)).toEqual(["없음&gyear=2025"]);
  });

  it("올해 보기가 없으면 올해 자리는 덮어쓰지 않고 「못 함」", async () => {
    vi.setSystemTime(new Date("2030-03-01T00:00:00Z"));
    const intra = fakeIntranet({ data: { 2028: 2, 2029: 1 }, sticky: 2029 });
    const { col, saved } = setup(intra);
    col.start(["intranet_payments"]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(col.status().steps[0].state).toBe("못 함");
    expect(saved).toHaveLength(0);
  });
});
