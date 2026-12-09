import { describe, it, expect } from "vitest";
import { inputsFromCaptures } from "./fromCaptures";
import type { Captures } from "../localstore";
import { emptyFixes } from "./fixes";
import { withPlanDirection } from "./plandir";
import { runIntegrity } from "./integrity";

const j = (sq: string) => ({ da_date: "20260105", no_acct: "1", sq_acttax2: sq, cd_acctit: "11100", mn_bungae1: "100", mn_bungae2: "0" });

const caps: Captures = {
  wehago_journal: { label: "위하고 분개장", parts: {
    "start_date=20260101&end_date=20261231": { at: "2026-11-30T01:00:00Z", rows: [j("1"), j("2")] },
    "start_date=20250101&end_date=20251231": { at: "2026-11-29T01:00:00Z", rows: [j("3")] },
  } },
  wehago_opening: { label: "위하고 거래처별초기이월", parts: {
    bsflist: { at: "2026-11-30T01:00:00Z", rows: [{ cd_acctit: "11100", mn_amt: 999 }], info: { 받은줄수: 1 } },
    "bsflist_01&gisu=4": { at: "2026-11-29T01:00:00Z", rows: [{ cd_acctit: "11100", mn_amt: 1 }], info: { 받은줄수: 1 } },
    "bsflist_01&gisu=5": { at: "2026-11-30T01:00:00Z", rows: [{ cd_acctit: "11100", mn_amt: 2 }, { cd_acctit: "25100", mn_amt: 3 }], info: { 받은줄수: 2, 전체건수: 2 } },
  } },
  wehago_trial_balance: { label: "위하고 합계잔액시산표", parts: {
    "end_date=20261031": { at: "2026-11-30T02:00:00Z", rows: [{ cd_acctit: "11100", llp: 1, rrp: 0 }], info: { 기준일: "2026-10-31", 기준일근거: "조회 조건(end_date)", 받은줄수: 1, 전체건수: 1 } },
    "end_date=20261127": { at: "2026-11-30T01:00:00Z", rows: [{ cd_acctit: "11100", llp: 2, rrp: 0 }, { cd_acctit: "1", llp: 2, rrp: 0 }], info: { 기준일: "2026-11-27", 기준일근거: "조회 조건(end_date)", 받은줄수: 2, 전체건수: 3 } },
  } },
  intranet_projects: { label: "인트라넷 프로젝트 목록", parts: { all: { at: "x", rows: [{ a: 1 }] } } },
};

describe("inputsFromCaptures", () => {
  const inp = inputsFromCaptures(caps);
  it("분개장은 모든 조각의 줄을 모은다", () => {
    expect(inp.journalRows.map((r) => r.sq_acttax2)).toEqual(["1", "2", "3"]);
  });
  it("초기이월은 bsflist_01 조각만, 여럿이면 가장 늦게 받은 것", () => {
    expect(inp.opening).toEqual({ part: "bsflist_01&gisu=5", rows: [{ cd_acctit: "11100", mn_amt: 2 }, { cd_acctit: "25100", mn_amt: 3 }] });
  });
  it("시산표는 기준일이 가장 늦은 조각, 기준일은 YYYYMMDD 로", () => {
    expect(inp.trial).toEqual({
      part: "end_date=20261127", asOf: "20261127", asOfFrom: "조회 조건(end_date)",
      rows: [{ cd_acctit: "11100", llp: 2, rrp: 0 }, { cd_acctit: "1", llp: 2, rrp: 0 }],
    });
  });
  it("받은 줄 수와 화면 전체 건수(조각마다 다 있을 때만 더함)", () => {
    expect(inp.counts).toEqual([
      { source: "wehago_journal", label: "위하고 분개장", received: 3, reported: null },
      { source: "wehago_trial_balance", label: "위하고 합계잔액시산표", received: 3, reported: 4 },
      { source: "wehago_opening", label: "위하고 거래처별초기이월", received: 4, reported: null },
    ]);
  });
  it("자료가 없으면 비우고 null", () => {
    const e = inputsFromCaptures({});
    expect(e).toEqual({ journalRows: [], opening: null, trial: null, counts: [], prevJournalRows: null, prevTrial: null, cardRows: null, fixedAssets: null, planRows: [], loanRows: [], openingAllRows: [], openingTrades: null, projectRows: [], paymentRows: [], payDateFixes: [], listGaps: [], overlap: [], oldProjectRows: null });
  });
  it("고정자산관리대장은 가장 늦게 받은 조각과 받은 해", () => {
    const e = inputsFromCaptures({ wehago_fixed_assets: { label: "f", parts: { 전체: { at: "2026-12-01T01:00:00Z", rows: [{ cd_fixast: "1" }], info: { 기준연도: "2026" } } } } });
    expect(e.fixedAssets).toEqual({ rows: [{ cd_fixast: "1" }], year: 2026 });
  });
  it("bsflist_01 이 없으면 초기이월 null, 기준일이 없거나 이상하면 asOf null", () => {
    const e = inputsFromCaptures({
      wehago_opening: { label: "o", parts: { bsflist: { at: "a", rows: [] } } },
      wehago_trial_balance: { label: "t", parts: { 전체: { at: "a", rows: [], info: { 기준일: "모름" } } } },
    });
    expect(e.opening).toBeNull();
    expect(e.trial).toMatchObject({ part: "전체", asOf: null, asOfFrom: "" });
  });
  it("내년 프로젝트 목록도 함께 읽는다(같은 pro_num 은 한 번만, 번호 빠짐 점검은 목록마다 따로)", () => {
    const part = (rows: Record<string, string>[]) => ({ label: "p", parts: { "page=1": { at: "a", rows } } });
    const e = inputsFromCaptures({
      intranet_projects: part([{ 번호: "2", 행사명: "[26002]나", pro_num: "12" }, { 번호: "1", 행사명: "[26001]가", pro_num: "11" }]),
      intranet_projects_next: part([{ 번호: "1", 행사명: "[27001]내년", pro_num: "21" }, { 번호: "2", 행사명: "[26002]나", pro_num: "12" }]),
    });
    expect(e.projectRows!.map((r) => r.pro_num)).toEqual(["12", "11", "21"]);
    expect(e.listGaps!.map((g) => [g.label, g.max, g.missing])).toEqual([["p", 2, []], ["p", 1, []]]);
    expect(e.nextListSame).toBeUndefined();
    // 내년 목록이 올해 목록과 같으면(2026-12-01 실제) 못 받은 것으로 알린다.
    const same = inputsFromCaptures({
      intranet_projects: part([{ 번호: "2", 행사명: "[26002]나", pro_num: "12" }, { 번호: "1", 행사명: "[26001]가", pro_num: "11" }]),
      intranet_projects_next: part([{ 번호: "2", 행사명: "[26002]나", pro_num: "12" }, { 번호: "1", 행사명: "[26001]가", pro_num: "11" }]),
    });
    expect(same.nextListSame).toBe(2);
    expect(same.projectRows!.map((r) => r.pro_num)).toEqual(["12", "11"]);
  });
});

describe("거래처별초기이월 계정별 거래처 값(확장 0.9.7)", () => {
  it("계정코드 → 줄, 진단 조각은 빼고, 같은 계정은 늦게 받은 것", () => {
    const e = inputsFromCaptures({ wehago_opening_trade: { label: "t", parts: {
      "10800": { at: "2026-12-01T01:00:00Z", rows: [{ cd_trade: "1" }], info: { 계정코드: "10800" } },
      진단: { at: "2026-12-01T01:00:00Z", rows: [], info: { 까닭: "x" } },
    } } });
    expect([...(e.openingTrades ?? new Map())]).toEqual([["10800", [{ cd_trade: "1" }]]]);
  });
});

describe("모은 자료 읽기 한 번만(2026-12-04 되풀이 계산 고침)", () => {
  const at = "2026-11-30T00:00:00Z";
  const raw = (): Captures => ({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [{ da_date: "20261110", no_acct: "1", cd_acctit: "10300", mn_bungae1: 1, mn_bungae2: 0 }] } } } } as Captures);
  it("같은 자료·같은 내용의 직접 정한 값이면 앞서 읽은 것을 그대로 쓴다(자금계획 방향을 붙인 자료로 불러도)", () => {
    const c = raw();
    const a = inputsFromCaptures(c, emptyFixes());
    expect(inputsFromCaptures(c, emptyFixes())).toBe(a);
    expect(inputsFromCaptures(withPlanDirection(c), emptyFixes())).toBe(a);
    expect(a).toEqual(inputsFromCaptures(raw(), emptyFixes()));
  });
  it("직접 정한 값이 다르면 다시 읽는다", () => {
    const c = raw();
    const a = inputsFromCaptures(c, emptyFixes());
    const f = emptyFixes(); f.payDates["pay:1"] = { date: "20261201", at };
    expect(inputsFromCaptures(c, f)).not.toBe(a);
    expect(inputsFromCaptures(c, null)).not.toBe(a);
  });
  it("정합성 점검도 같은 읽은 자료·같은 날이면 한 번만", () => {
    const inp = inputsFromCaptures(raw(), null);
    const r = runIntegrity(inp, "20261130");
    expect(runIntegrity(inp, "20261130")).toBe(r);
    expect(runIntegrity(inp, "20261201")).not.toBe(r);
  });
});

describe("신용카드 목록은 카드사 목록(ty_trade 15)일 때만 쓴다(2026-12-08)", () => {
  const row = (sq: string, trade: unknown) => ({ da_sbook: "20261102", sq_sbook: sq, cd_ctrade: "0000000139", ty_jungstat: 1, mn_total: 1000, ...(trade === undefined ? {} : { ty_trade: trade }) });
  const of = (rows: Record<string, unknown>[]): Captures => ({ wehago_card: { label: "위하고 신용카드(카드사 매입)", parts: { "dt_from=20260101&dt_to=20261231": { at: "2026-12-08T01:00:00Z", rows } } } });
  it("카드사 목록이면 그대로", () => {
    const e = inputsFromCaptures(of([row("1", 15), row("2", "15")]));
    expect(e.cardRows).toHaveLength(2);
    expect(e.cardNotCompany).toBeFalsy();
  });
  it("조회 조건 값이 없는 옛 자료도 그대로", () => {
    expect(inputsFromCaptures(of([row("1", undefined)])).cardRows).toHaveLength(1);
  });
  it("다른 조건 목록이 섞여 있으면 쓰지 않고 표시를 남긴다", () => {
    const e = inputsFromCaptures(of([row("1", 6), row("2", 15)]));
    expect(e.cardRows).toBeNull();
    expect(e.cardNotCompany).toBe(true);
  });
  it("못 받은 까닭만 남은 「진단」 조각뿐이면 카드 자료가 없는 것으로 본다(확장 0.11.9)", () => {
    const c: Captures = { wehago_card: { label: "위하고 신용카드(카드사 매입)", parts: { 진단: { at: "2026-12-09T01:00:00Z", rows: [], info: { 오류: "x" } } } } };
    expect(inputsFromCaptures(c).cardRows).toBeNull();
  });
  it("「진단」 조각이 함께 있어도 받은 목록은 그대로", () => {
    const c = of([row("1", 15)]);
    c.wehago_card!.parts.진단 = { at: "2026-12-09T01:00:00Z", rows: [], info: { 오류: "x" } };
    expect(inputsFromCaptures(c).cardRows).toHaveLength(1);
  });
});

describe("엑셀로 올린 카드 자료(확장 0.11.2)는 카드사 목록과 함께 쓴다", () => {
  const row = (sq: string, trade: unknown, amt = 1000, day = "20261102") => ({ da_sbook: day, sq_sbook: sq, cd_ctrade: "0000000963", nm_trade: "가맹점", ty_jungstat: 1, mn_total: amt, ty_trade: trade });
  const of = (main: Record<string, unknown>[], excel: Record<string, unknown>[], info: Record<string, string | number> = { 자료: "엑셀" }): Captures => ({ wehago_card: { label: "위하고 신용카드(카드사 매입)", parts: {
    "dt_from=20260101&dt_to=20261231": { at: "2026-12-08T01:00:00Z", rows: main, info: { 자료: "카드사" } },
    "dt_from=20260101&dt_to=20261231&자료=엑셀": { at: "2026-12-08T01:00:10Z", rows: excel, info },
  } } });
  it("엑셀 조각의 줄은 조회 조건 값이 달라도 쓴다", () => {
    const e = inputsFromCaptures(of([row("1", 15)], [row("9", 7, 2000)]));
    expect(e.cardRows).toHaveLength(2);
    expect(e.cardNotCompany).toBeFalsy();
  });
  it("카드사 목록에 이미 있는 사용(카드·사용일·가맹점·금액이 같음)은 엑셀 쪽을 뺀다. 같은 것이 엑셀에 더 많으면 남는 만큼만", () => {
    const e = inputsFromCaptures(of([row("1", 15)], [row("9", 7), row("10", 7), row("11", 7, 3000)]));
    expect(e.cardRows!.map((r) => r.sq_sbook)).toEqual(["1", "10", "11"]);
  });
  it("엑셀 표시가 없는 조각에 다른 조건 줄이 있으면 통째로 쓰지 않는다", () => {
    const e = inputsFromCaptures(of([row("1", 15)], [row("9", 6)], {}));
    expect(e.cardRows).toBeNull();
    expect(e.cardNotCompany).toBe(true);
  });
  it("엑셀 조각에 카드사 값(15)이나 잘못 받았던 값(6)의 줄이 있으면 통째로 쓰지 않는다", () => {
    expect(inputsFromCaptures(of([row("1", 15)], [row("9", 6)])).cardNotCompany).toBe(true);
    expect(inputsFromCaptures(of([row("1", 15)], [row("9", 15)])).cardRows).toBeNull();
  });
});
