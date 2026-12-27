// 연도 넘어갈 때 점검 「마」(2026-12-17): 확장 수집을 해마다 따로 받고 따로 실패, 응답이 그해 것인지 확인, 빈 목록도 정상. 값은 가짜.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { makeCollector } from "../src/collect.js";
import { settleYears, responseYearProblem, journalEmptyProblem, splitCardCaptures, cardListProblem, hasCompanyList, onlyEmptyCompanyList } from "../src/auto-lib.js";

describe("해마다 따로 받기 결과(settleYears)", () => {
  const part = (n) => ({ at: "t", rows: Array.from({ length: n }, (_, i) => ({ i })), info: { 받은줄수: n } });
  it("올해만 못 받아도 작년 것은 저장하고 실패 수를 센다", () => {
    const r = settleYears([{ year: 2027, error: "응답 없음" }, { year: 2026, part: part(2) }], {}, () => true);
    expect(Object.keys(r.parts)).toEqual(["year=2026"]);
    expect(r.failed).toBe(1);
    expect(r.bits.join(" · ")).toBe("2027년 못 받음(응답 없음) · 2026년 2줄");
  });
  it("못 받은 해는 keep 이 허락한 예전 조각만 남긴다", () => {
    const old = { "year=2027": part(1), "year=2026": part(3) };
    const r = settleYears([{ year: 2027, error: "x" }, { year: 2026, error: "y" }, { year: 2025, part: part(1) }], old, (y) => y === 2027);
    expect(Object.keys(r.parts).sort()).toEqual(["year=2025", "year=2027"]);
    expect(r.bits[0]).toContain("예전 것 그대로");
    expect(r.bits[1]).not.toContain("예전 것 그대로");
  });
  it("모든 해를 못 받으면 오류(아무것도 저장하지 않음)", () => {
    const r = settleYears([{ year: 2027, error: "a" }, { year: 2026, error: "b" }], { "year=2026": part(1) }, () => true);
    expect(r.error).toBe("2027년 못 받음(a) · 2026년 못 받음(b)");
    expect(r.parts).toBeUndefined();
  });
  it("이번에 받지 않은 예전 해도 앞 세 해까지 남긴다(새해 첫 받기에 2025년 것이 사라지지 않게)", () => {
    const old = { "year=2023": part(1), "year=2024": part(2), "year=2025": part(3), "year=2026": part(5), 진단: part(1) };
    const r = settleYears([{ year: 2027, part: part(1) }, { year: 2026, part: part(6) }], old, () => true);
    expect(Object.keys(r.parts).sort()).toEqual(["year=2024", "year=2025", "year=2026", "year=2027"]);
    expect(r.parts["year=2025"].rows).toHaveLength(3);
    expect(r.parts["year=2026"].rows).toHaveLength(6);
  });
  it("4월부터 올해만 받는 화면도 앞 세 해 것을 남기고, 새해를 못 받아도 받으려던 해로 센다", () => {
    const old = { "year=2023": part(1), "year=2024": part(2), "year=2025": part(3), "year=2026": part(5) };
    expect(Object.keys(settleYears([{ year: 2027, part: part(1) }], old, () => true).parts).sort()).toEqual(["year=2024", "year=2025", "year=2026", "year=2027"]);
    expect(Object.keys(settleYears([{ year: 2027, error: "x" }, { year: 2026, part: part(6) }], old, () => true).parts).sort()).toEqual(["year=2024", "year=2025", "year=2026"]);
  });
  it("진단 줄만 든 예전 해는 남기지 않는다", () => {
    const old = { "year=2025": { at: "t", rows: [{ 진단: 1, 칸: "x" }] } };
    expect(Object.keys(settleYears([{ year: 2027, part: part(1) }], old, () => true).parts)).toEqual(["year=2027"]);
  });
});

describe("응답이 그해 것인지(responseYearProblem)", () => {
  const url = "https://smarta.wehago.com/#/smarta/account/SAFM0109?gisu=3&yminsa=2027";
  it("요청 기수가 연 화면 기수와 다르면 문제", () => {
    expect(responseYearProblem("gisu=2", 2027, url)).toMatch(/받은 기수 2/);
    expect(responseYearProblem("bsflist_01&gisu=3", 2027, url)).toBe("");
  });
  it("요청의 연도 칸(ym_insa·ac_start_date·start_date·dt_from)이 그해가 아니면 문제", () => {
    expect(responseYearProblem("ac_start_date=20260101&search_date=20261231&ym_insa=2026", 2027, url)).toMatch(/2026년/);
    expect(responseYearProblem("ac_start_date=20270101&search_date=20270105&ym_insa=2027", 2027, url)).toBe("");
    expect(responseYearProblem("dt_from=20260101&dt_to=20261231&gisu=3", 2027, url)).toMatch(/2026년/);
  });
  it("볼 칸이 없으면 통과(기수·연도를 모르는 응답)", () => {
    expect(responseYearProblem("k1", 2027, url)).toBe("");
    expect(responseYearProblem("gisu=2", 2027, "https://x/#/smarta/account/SAFM0109?yminsa=2027")).toBe("");
  });
});

describe("0줄 분개장(journalEmptyProblem)", () => {
  const all = { wehago_journal: { parts: { "start_date=20270101&end_date=20271231&gisu=3": { rows: [{ a: 1 }] } } } };
  it("같은 해에 줄이 있던 분개장을 0줄로 바꾸지 않는다", () => {
    expect(journalEmptyProblem(all, "start_date=20270101&end_date=20271231&gisu=3", 0)).toMatch(/0줄/);
  });
  it("새해 첫 0줄은 저장한다(작년 것은 작년 자리로 옮겨짐)", () => {
    const prev = { wehago_journal: { parts: { "start_date=20260101&end_date=20261231&gisu=2": { rows: [{ a: 1 }] } } } };
    expect(journalEmptyProblem(prev, "start_date=20270101&end_date=20271231&gisu=3", 0)).toBe("");
    expect(journalEmptyProblem(all, "start_date=20270101&end_date=20271231&gisu=3", 5)).toBe("");
  });
});

describe("빈 카드사 목록", () => {
  const empty = { key: "dt_from=20270101&dt_to=20271231&gisu=3", rows: [], shape: "/smarta/saac0105/15/ ? dt_from,dt_to" };
  it("카드사 조건(15)으로 조회한 빈 응답은 카드사 목록(0줄)", () => {
    expect(splitCardCaptures([empty], 1, 2027).company).toBe(empty);
    expect(splitCardCaptures([{ ...empty, shape: "/smarta/saac0105/6/ ? dt_from" }], 1, 2027).company).toBe(null);
    expect(hasCompanyList([empty])).toBe(false);   // 화면 스크립트는 줄 있는 목록을 끝까지 기다린 뒤
    expect(onlyEmptyCompanyList([empty])).toBe(true);   // 0줄 목록으로 받는다
  });
  it("줄 있는 카드사 목록이 0줄 응답보다 먼저(언제 왔든)", () => {
    const full = { key: empty.key, rows: [{ ty_jungstat: "2", cd_ctrade: "1", da_sbook: "20270105", ty_trade: "15" }], shape: empty.shape };
    expect(splitCardCaptures([full, empty], 2, 2027).company).toBe(full);
    expect(onlyEmptyCompanyList([full, empty])).toBe(false);
  });
  it("0줄 목록: 이 해 자료가 없었으면 받고, 있었는데 전표상태를 못 읽었으면 받지 않는다", () => {
    expect(cardListProblem(null, [], false)).toBe("");
    expect(cardListProblem(null, [], true)).toMatch(/0줄/);
    expect(cardListProblem("전체", [], true)).toMatch(/0줄/);   // 전표상태가 「전체」여도 전에 줄이 있었으면 받지 않음
    expect(cardListProblem("전체", [], false)).toBe("");
  });
});

// ── 결산·인사 단계: 올해 것만 못 받아도 작년 것은 저장(1월에 새 기수 화면이 아직 없을 때) ──
const FROM = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=6&yminsa=2027&searchData=2027010120271231";
function setup({ source, old = {}, reply }) {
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
        const u = urls.get(id);
        const year = +u.match(/yminsa=(\d{4})/)[1], gisu = +u.match(/gisu=(\d+)/)[1];
        const got = reply(year, gisu);
        if (got) queueMicrotask(() => col.intercept(id, { type: "captured", source, auto: true, key: got.key ?? `gisu=${gisu}`, rows: got.rows }));
        return { ok: true, year: String(year) };
      },
    },
  };
  const saved = [];
  col = makeCollector({ replaceSources: async (x) => { saved.push(x); } });
  return { col, saved };
}

describe("결산·인사 단계를 해마다 따로", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(2027, 0, 4)); });
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });

  it("결산: 올해(새 기수) 응답이 없어도 작년 확정 재무상태표는 저장, 단계는 일부 못 함", async () => {
    const { col, saved } = setup({ source: "wehago_bs", reply: (y) => (y === 2026 ? { rows: [{ nm_acctit: "x" }] } : null) });
    const s = { note: "" };
    const job = col.closing(s, { url: FROM }, "bs");
    await vi.advanceTimersByTimeAsync(130000);
    await job;
    expect(Object.keys(saved[0].wehago_bs)).toEqual(["year=2026"]);
    expect(s.partial).toBe(1);
    expect(s.note).toMatch(/2027년 못 받음/);
  });

  it("결산: 응답 기수가 연 화면과 다르면(다른 해 화면) 그해는 저장하지 않음", async () => {
    const { col, saved } = setup({ source: "wehago_bs", reply: (y, g) => ({ key: `gisu=${y === 2027 ? g - 1 : g}`, rows: [{ nm_acctit: "x" }] }) });
    const s = { note: "" };
    const job = col.closing(s, { url: FROM }, "bs");
    await vi.advanceTimersByTimeAsync(5000);
    await job;
    expect(Object.keys(saved[0].wehago_bs)).toEqual(["year=2026"]);
    expect(s.note).toMatch(/2027년 못 받음\(다른 해 화면의 응답/);
  });

  it("결산: 두 해 모두 못 받으면 단계 실패(예전 것 그대로)", async () => {
    const { col, saved } = setup({ source: "wehago_bs", reply: () => null });
    const job = col.closing({ note: "" }, { url: FROM }, "bs");
    const done = expect(job).rejects.toThrow(/2027년 못 받음.*2026년 못 받음/);
    await vi.advanceTimersByTimeAsync(260000);
    await done;
    expect(saved).toEqual([]);
  });

  it("인사: 1월에 올해 화면이 안 열려도 작년 급여 합계는 저장", async () => {
    const { col, saved } = setup({ source: "wehago_payroll", reply: (y) => (y === 2026 ? { key: "k", rows: [{ 월: 12, 인원: 1 }] } : null) });
    const s = { note: "" };
    const job = col.hr(s, { url: FROM }, "payroll");
    await vi.advanceTimersByTimeAsync(130000);
    await job;
    expect(Object.keys(saved[0].wehago_payroll)).toEqual(["year=2026"]);
    expect(s.partial).toBe(1);
  });
});
