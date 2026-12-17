// 땜빵 조사 묶음 6(2026-12-17): 화면 조작을 시간·자리 짐작 대신 응답으로 확인한다. 값은 가짜.
// - 화면이 보낸 응답마다 번호(seq)를 붙이고, 답(reply)에 「몇 번까지 보냈나」(sent)를 실어 배경이 그만큼 받을 때까지 기다린다(예전: 300ms 잠깐 기다림).
// - 인트라넷 목록 표는 「칸이 가장 많은 표」가 아니라 줄마다 고유번호(pro_num)가 붙는 표.
// - 사업·기타소득 조회 요청의 모양(값 이름·목록 개수만)을 남긴다(소득자 전체 선택을 다음 고침에서 확인하려고).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";
import { reqCounts, listTableIndex } from "../src/lib.js";

describe("reqCounts: 요청 값 이름과 목록 개수만(값은 남기지 않음)", () => {
  it("쉼표·세로줄로 이은 값은 개수로", () => {
    const s = reqCounts("/swbu0103/tab1?ym_from=202601", "cd_sodukja=A1,A2,A3&ym_to=202612");
    expect(s).toContain("cd_sodukja:3");
    expect(s).not.toContain("A1");
    expect(s).not.toContain("202601");
  });
  it("JSON 본문의 배열은 길이로", () => {
    const s = reqCounts("/swbu0103/tab1", JSON.stringify({ list: [{ cd: "X" }, { cd: "Y" }], ym: "202601" }));
    expect(s).toContain("list:2");
    expect(s).not.toContain("X");
  });
  it("목록이 없으면 빈 글", () => {
    expect(reqCounts("/a?b=1", "c=2")).toBe("");
  });
});

describe("listTableIndex: 인트라넷 목록 표 고르기", () => {
  it("고유번호가 붙는 줄이 가장 많은 표(칸이 더 많은 다른 표가 있어도)", () => {
    expect(listTableIndex([{ cols: 12, idRows: 0 }, { cols: 8, idRows: 20 }])).toBe(1);
  });
  it("고유번호 줄이 어디에도 없으면(빈 목록) 칸이 가장 많은 표", () => {
    expect(listTableIndex([{ cols: 3, idRows: 0 }, { cols: 9, idRows: 0 }])).toBe(1);
  });
  it("표가 없으면 -1", () => {
    expect(listTableIndex([])).toBe(-1);
  });
});

const FROM = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=6&yminsa=2027&searchData=2027010120271231";

describe("화면 답이 응답보다 먼저 와도 보낸 응답을 다 받는다", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 1, 10)); });
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("답에 sent 가 있으면 그 번호의 응답이 올 때까지 기다린다(1.5초 늦게 와도)", async () => {
    let nextId = 1, col;
    const urls = new Map();
    globalThis.chrome = {
      storage: { local: { get: async () => ({ captures: {} }) } },
      windows: { create: async () => ({ id: 99 }), get: async () => ({ id: 99 }) },
      tabs: {
        create: async () => ({ id: nextId++ }),
        remove: vi.fn(async () => {}),
        update: async (id, { url }) => { urls.set(id, url); },
        onUpdated: { addListener: (f) => queueMicrotask(() => f(nextId - 1, { status: "complete" })), removeListener: () => {} },
        sendMessage: async (id) => {
          const year = +urls.get(id).match(/yminsa=(\d{4})/)[1];
          // 다시 읽힌 화면(page B)은 번호가 1부터다. 앞 화면(page A)이 보낸 큰 번호로 「다 왔다」고 보면 안 된다.
          col.heard(id, 9, "A");
          setTimeout(() => col.intercept(id, { type: "captured", source: "wehago_payroll", auto: true, key: `k${year}`, rows: [{ 달: `${year}01`, 금액: 1 }], seq: 1, page: "B" }), 1500);
          return { ok: true, year: String(year), sent: 1, page: "B" };
        },
      },
    };
    const saved = [];
    col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
    const s = { note: "" };
    const job = col.hr(s, { url: FROM }, "payroll").then(() => null, (e) => e);
    await vi.advanceTimersByTimeAsync(20000);
    expect(await job).toBe(null);
    expect(Object.keys(saved[0].wehago_payroll).sort()).toEqual(["year=2026", "year=2027"]);
    expect(s.partial || 0).toBe(0);
  });

  // 검토(2026-12-17): 상한(5초)이 지나도 보낸 응답이 다 안 오면 조용히 넘어가 빠진 자료로 저장하던 것 → 그 단계를 못 함으로.
  it("상한이 지나도 보낸 응답이 다 안 오면 그 해만 받지 않은 것으로 알린다(받은 해는 저장)", async () => {
    let nextId = 1, col;
    const urls = new Map();
    globalThis.chrome = {
      storage: { local: { get: async () => ({ captures: {} }) } },
      windows: { create: async () => ({ id: 99 }), get: async () => ({ id: 99 }) },
      tabs: {
        create: async () => ({ id: nextId++ }),
        remove: vi.fn(async () => {}),
        update: async (id, { url }) => { urls.set(id, url); },
        onUpdated: { addListener: (f) => queueMicrotask(() => f(nextId - 1, { status: "complete" })), removeListener: () => {} },
        sendMessage: async (id) => {
          const year = +urls.get(id).match(/yminsa=(\d{4})/)[1];
          // 2027년 화면은 응답 2개를 보냈다는데 1개만 온다. 2026년은 다 온다.
          col.intercept(id, { type: "captured", source: "wehago_payroll", auto: true, key: `k${year}`, rows: [{ 달: `${year}01`, 금액: 1 }], seq: 1, page: "B" });
          return { ok: true, year: String(year), sent: year === 2027 ? 2 : 1, page: "B" };
        },
      },
    };
    const saved = [];
    col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
    const s = { note: "" };
    const job = col.hr(s, { url: FROM }, "payroll").then(() => null, (e) => e);
    await vi.advanceTimersByTimeAsync(60000);
    // 해마다 따로 실패한다: 다 온 해는 저장하고, 모자란 해만 「일부 못 함」(단계 통째 실패가 아님).
    expect(await job).toBe(null);
    expect(Object.keys(saved[0].wehago_payroll)).toEqual(["year=2026"]);
    expect(s.partial).toBe(1);
    expect(s.note).toContain("응답 2개 중 1개");
  });
});
