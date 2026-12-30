// 본인 확인표와 월간 보고가 같은 자료·같은 기준일이면 달(focus)과 상관없는 무거운 계산은 한 번만 한다(2026-12-04 되풀이 계산 고침).
import { describe, it, expect, vi } from "vitest";
import type { Captures } from "../localstore";
import { emptyFixes, type CheckFixes } from "../calc/fixes";

const calls: Record<string, number> = {};
const counted = <T extends (...a: never[]) => unknown>(name: string, fn: T) => ((...a: Parameters<T>) => { calls[name] = (calls[name] ?? 0) + 1; return fn(...a); }) as T;
vi.mock("../calc/projects", async (orig) => { const m = await orig<typeof import("../calc/projects")>(); return { ...m, projectResults: counted("projectResults", m.projectResults) }; });
vi.mock("../calc/cashflow", async (orig) => { const m = await orig<typeof import("../calc/cashflow")>(); return { ...m, forecastMonths: counted("forecastMonths", m.forecastMonths), forecastWeeks: counted("forecastWeeks", m.forecastWeeks) }; });
vi.mock("../calc/inflow", async (orig) => { const m = await orig<typeof import("../calc/inflow")>(); return { ...m, expectedInflows: counted("expectedInflows", m.expectedInflows) }; });
vi.mock("../calc/budget", async (orig) => { const m = await orig<typeof import("../calc/budget")>(); return { ...m, budgetOutlook: counted("budgetOutlook", m.budgetOutlook) }; });
vi.mock("../calc/loans", async (orig) => { const m = await orig<typeof import("../calc/loans")>(); return { ...m, loanBooks: counted("loanBooks", m.loanBooks) }; });
vi.mock("../calc/gapclues", async (orig) => { const m = await orig<typeof import("../calc/gapclues")>(); return { ...m, gapClues: counted("gapClues", m.gapClues) }; });
vi.mock("../calc/minusbalance", async (orig) => { const m = await orig<typeof import("../calc/minusbalance")>(); return { ...m, minusBalances: counted("minusBalances", m.minusBalances) }; });
vi.mock("./fromCalcParts", async (orig) => {
  const parts = await orig<typeof import("./fromCalcParts")>();
  return { ...parts, cashMovesIn: vi.fn(parts.cashMovesIn) };
});
const { cashMovesIn } = await import("./fromCalcParts");
const { buildOwn, buildOwnParts } = await import("./fromCalc");
/** 이름 찾는 함수(fixOptions.look)는 만들 때마다 새 함수라 값만 견준다. */
const vals = (x: ReturnType<typeof buildOwn>) => { const { look: _look, ...fixOptions } = x!.fixOptions; return { ...x, fixOptions }; };

const at = "2026-12-04T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "" });
// 손숫자(실제 금액 아님): 11/10 매출 500(P1), 11/20 외주 200 지급, 12/2 매출 100.
const caps = (): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[W1][P1] 행사"),
    j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[W1][P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
    j("20261202", "3", "5", "10800", "외상매출금", 100, 0, "1", "A", "[W1][P1] 행사"), j("20261202", "3", "6", "40100", "용역매출", 0, 100, "1", "A", "[W1][P1] 행사"),
  ] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [
    { date: "20261211", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
    { date: "20261215", yn_inout: "입금", nm_fitem: "매출", cd_trade: "1", nm_trade: "A", mn_fplan: "500" },
  ] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 견적금액: "500", 실행가: "300" }] } } },
} as Captures);
const opts = { minCash: 100, targets: { d1: 1000 }, loanDue: null, loanState: null, manualOut: null };

// forecastWeeks 가 2인 까닭: 이번 주 4주와 다음 지급 주 4주(2026-12-30)를 한 번씩. 다시 만들어도 더 늘지 않는다.
describe("본인 확인표 → 월간 보고: 달과 상관없는 계산은 함께 씀", () => {
  it("같은 자료로 본인 확인표 뒤 월간 보고를 만들면 프로젝트·예상 입금·예산·차입금·자금 전망은 한 번만 센다", () => {
    const c = caps();
    for (const k of Object.keys(calls)) delete calls[k];
    buildOwn(c, "20261204", opts);
    buildOwn(c, "20261204", { ...opts, focus: "month" });
    expect(calls).toEqual({ gapClues: 1, minusBalances: 1, projectResults: 1, expectedInflows: 1, budgetOutlook: 1, loanBooks: 1, forecastMonths: 1, forecastWeeks: 2 });
  });
  it("함께 써도 월간 보고·본인 확인표 숫자는 따로 만든 것과 같다", () => {
    const c = caps();
    const own = buildOwn(c, "20261204", opts)!, mon = buildOwn(c, "20261204", { ...opts, focus: "month" })!;
    expect(vals(mon)).toEqual(vals(buildOwn(caps(), "20261204", { ...opts, focus: "month" })));
    expect(vals(own)).toEqual(vals(buildOwn(caps(), "20261204", opts)));
    expect(mon.model.monthSales.month).not.toBe(own.model.monthSales.month);   // 달은 다름(11월·12월)
  });
  it("팀 목표가 다르면 예산·자금 전망은 다시 세고, 목표와 상관없는 프로젝트 계산은 함께 쓴다", () => {
    const c = caps();
    for (const k of Object.keys(calls)) delete calls[k];
    buildOwn(c, "20261204", opts);
    buildOwn(c, "20261204", { ...opts, targets: { "d1:rate": 30 } });
    expect(calls.budgetOutlook).toBe(2);
    expect(calls.forecastMonths).toBe(2);
    expect(calls.projectResults).toBe(1);
  });
  // 저장할 때 상관없는 것까지 다시 세던 것(2026-12-28 느림 고침). 확인함·계산서 답은 표시일 뿐이라 장부 계산을 바꾸지 않는다.
  it("확인함·계산서 답을 저장하면 그 표시를 읽는 것만 다시 센다", () => {
    const c = caps(), f = emptyFixes();
    for (const k of Object.keys(calls)) delete calls[k];
    buildOwn(c, "20261204", { ...opts, fixes: f });
    buildOwn(c, "20261204", { ...opts, fixes: { ...f, seen: { "minus:x": { at } }, invoices: { P1: { answer: "done", sig: "x", at } } } });
    expect(calls).toEqual({ gapClues: 2, minusBalances: 2, projectResults: 1, expectedInflows: 1, budgetOutlook: 1, loanBooks: 1, forecastMonths: 1, forecastWeeks: 2 });
  });
  it("최소 보유현금만 바꾸면 장부를 다시 훑지 않는다", () => {
    const c = caps();
    for (const k of Object.keys(calls)) delete calls[k];
    buildOwn(c, "20261204", opts);
    buildOwn(c, "20261204", { ...opts, minCash: 7 });
    expect(calls).toEqual({ gapClues: 1, minusBalances: 1, projectResults: 1, expectedInflows: 1, budgetOutlook: 1, loanBooks: 1, forecastMonths: 1, forecastWeeks: 2 });
  });
  it.each(Object.entries({
    trades: { B: { code: "1", name: "A", at } }, projects: { P1: { proNum: "7", at } }, payDates: { q1: { date: "20261218", at } }, planPairs: { "pay:q1": { key: "k", at } }, vouchers: { "pay:q1": { key: "20261120-2", at } },
    amounts: { "pay:q1": { side: "ledger", request: 200, ledger: 300, at } }, seen: { "stale:pay:q1": { at, sig: "200" } }, invoices: { P1: { answer: "done", sig: "x", at } }, closed: { "gap:P1": { at, sig: "1" } },
  }))("함께 쓴 뒤 직접 정한 것(%s)을 바꿔도 처음부터 센 것과 같다", (kind, v) => {
    const withPay = () => ({ ...caps(), intranet_payments: { label: "지급요청", parts: { p: { at, rows: [{ 번호: "1", quo_num: "q1", 파트너: "B", 행사명: "[P1] 행사", 금액: "200", 등록일: "2026-11-15", 지급요청일: "2026-11-20", 관리팀: "수락완료", 대표: "수락완료" }] } } } }) as Captures;
    const c = withPay(), fixes = { ...emptyFixes(), [kind]: v } as CheckFixes;
    buildOwn(c, "20261204", { ...opts, fixes: emptyFixes() });
    expect(vals(buildOwn(c, "20261204", { ...opts, fixes }))).toEqual(vals(buildOwn(withPay(), "20261204", { ...opts, fixes })));
  });
});

it("한 보고서 안에서 같은 달의 거래처별 입출금을 한 번만 집계한다", () => {
  const moves = vi.mocked(cashMovesIn);
  moves.mockClear();
  const { lastMonth, yearMonths } = buildOwn(caps(), "20261204", opts)!.model;
  const periods = moves.mock.calls.map(([, , from, to]) => [from, to].join("-"));
  expect(periods.filter((p) => p === "20261101-20261130")).toHaveLength(1);
  expect(new Set(periods).size).toBe(periods.length);
  expect(lastMonth.outTotal).toBe(200);
  expect(yearMonths.find((m) => m.month === lastMonth.month)?.out).toBe(lastMonth.outTotal);
});

describe("나눠 돌리는 계산(buildOwnParts)", () => {
  it.each([undefined, "month"] as const)("한 번에 돌린 것과 같고 여러 번 쉰다(%s)", (focus) => {
    const g = buildOwnParts(caps(), "20261204", { ...opts, ...(focus ? { focus } : {}) });
    let n = 0, r = g.next();
    while (!r.done) { n++; r = g.next(); }
    expect(vals(r.value)).toEqual(vals(buildOwn(caps(), "20261204", { ...opts, ...(focus ? { focus } : {}) })));
    expect(n).toBeGreaterThan(8);   // 자료·자금·이익·팀·프로젝트·점검 묶음마다
  });
});
