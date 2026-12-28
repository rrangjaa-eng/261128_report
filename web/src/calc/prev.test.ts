import { describe, it, expect } from "vitest";
import { prevYearJournal, carryForwardMatch, coversMonths, joinYears, bookYears } from "./prev";
import { receivables } from "./receivables";
import { expectedInflows } from "./inflow";
import { projectResults, parseProjects } from "./projects";
import { inputsFromCaptures } from "./fromCaptures";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const L = (d: string, v: string, acct: string, dr: number, cr: number, trade = "", proj: string | null = null): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), tradeCode: trade, tradeName: trade, projectCode: proj });
const raw = (d: string, v: string, acct: string, dr: number, cr: number) => ({ da_date: d, no_acct: v, cd_acctit: acct, mn_bungae1: dr, mn_bungae2: cr });

describe("prevYearJournal (작년 분개장 점검)", () => {
  it("없으면 모름, 줄은 null", () => {
    const r = prevYearJournal(null, 2026);
    expect(r.lines).toBeNull(); expect(r.check.status).toBe("unknown");
  });
  it("작년 날짜이고 차대가 같으면 씀", () => {
    const r = prevYearJournal([raw("20250301", "1", "10800", 500, 0), raw("20250301", "1", "40100", 0, 500)], 2026);
    expect(r.check.status).toBe("ok"); expect(r.lines).toHaveLength(2);
  });
  it("올해 줄이 섞였거나 차대가 다르면 쓰지 않음", () => {
    expect(prevYearJournal([raw("20260301", "1", "10800", 500, 0), raw("20260301", "1", "40100", 0, 500)], 2026).lines).toBeNull();
    const r = prevYearJournal([raw("20250301", "1", "10800", 500, 0), raw("20250301", "1", "40100", 0, 400)], 2026);
    expect(r.lines).toBeNull(); expect(r.check.status).toBe("fail");
  });
  it("손익에 쓰는 줄(lines): 점검을 거친 줄에서 12/31 마감 대체 전표를 뺀 것 한 곳(결산·보고·비용이 같이 씀)", () => {
    const r = prevYearJournal([raw("20250301", "1", "83100", 70, 0), raw("20250301", "1", "10300", 0, 70),
      raw("20251231", "9", "40000", 70, 0), raw("20251231", "9", "83100", 0, 70)], 2026);
    expect(r.raw).toHaveLength(4); expect(r.lines!.map((l) => l.voucher)).toEqual(["1", "1"]);
    expect(prevYearJournal([raw("20250301", "1", "10800", 500, 0), raw("20250301", "1", "40100", 0, 400)], 2026).lines).toBeNull();
  });
  it("coversMonths: 그 해 from~to 달마다 줄이 있어야 참(일부 달만 있는 작년 장부로 0원을 만들지 않음)", () => {
    const ls = prevYearJournal([raw("20250105", "1", "10300", 1, 0), raw("20250105", "1", "10100", 0, 1), raw("20250310", "2", "10300", 1, 0), raw("20250310", "2", "10100", 0, 1)], 2026).lines!;
    expect(coversMonths(ls, "2025", 1, 1)).toBe(true);
    expect(coversMonths(ls, "2025", 1, 3)).toBe(false);
    expect(coversMonths(null, "2025", 1, 1)).toBe(false);
  });
  it("coversMonths: 회사를 세우기 전 달은 빠진 달로 보지 않음(그 뒤 빈 달은 그대로 빠진 달, 기간이 모두 세우기 전이면 견줄 것이 없어 거짓)", () => {
    const at = (...ds: string[]) => ds.map((d) => L(d, "1", "10300", 1, 0));
    const ls = at("20250210", "20250310");
    expect(coversMonths(ls, "2025", 1, 3)).toBe(false);
    expect(coversMonths(ls, "2025", 1, 3, "20250201")).toBe(true);
    expect(coversMonths(ls, "2025", 1, 4, "20250201")).toBe(false);
    expect(coversMonths(at("20250310"), "2025", 1, 3, "20250201")).toBe(false);
    expect(coversMonths(ls, "2025", 1, 1, "20250201")).toBe(false);
    expect(coversMonths(ls, "2025", 1, 3, "20260201")).toBe(false);
    expect(coversMonths(ls, "2025", 1, 3, "20190315")).toBe(false);
  });
  it("joinYears: 작년 줄은 올해 1/1 전만, 올해 줄은 올해 날짜만(올해 분개장에 섞인 작년 줄을 두 번 세지 않음)", () => {
    const p = [line("20251210", "1", "81100", 1, 0)];
    const c = [line("20251215", "2", "81100", 7, 0), line("20260105", "3", "81100", 2, 0)];
    expect(joinYears(p, c, 2026).map((l) => l.debit)).toEqual([1, 2]);
    expect(joinYears(null, c, 2026)).toBe(c);
  });
  it("bookYears: 해는 올해 분개장의 가장 늦은 날의 해(엑셀로 합친 분개장 첫 줄이 작년 12월이어도), 작년 분개장이 있으면 올해 쪽에 섞인 작년 줄은 뺌", () => {
    const r = (d: string, no: string, acct: string, dr: number, cr: number) => ({ da_date: d, no_acct: no, sq_acttax2: `${d}${no}${acct}`, cd_acctit: acct, nm_acctit: "", mn_bungae1: dr, mn_bungae2: cr });
    const cur = [r("20251215", "1", "83100", 7, 0), r("20251215", "1", "10300", 0, 7), r("20260105", "1", "83100", 2, 0), r("20260105", "1", "10300", 0, 2)];
    const prev = [r("20251210", "1", "83100", 1, 0), r("20251210", "1", "10300", 0, 1)];
    const b = bookYears(cur, prev);
    expect(b.year).toBe(2026);
    expect(b.prev?.check.status).toBe("ok");
    expect(b.lines.map((l) => l.date)).toEqual(["20260105", "20260105"]);
    // 재작년 분개장은 작년을 쓸 수 있을 때만, 같은 점검을 거쳐서(재작년 날짜·차대).
    const old = [raw("20240301", "1", "83100", 5, 0), raw("20240301", "1", "10300", 0, 5)];
    expect(bookYears(cur, prev, old).prev2?.map((l) => l.date)).toEqual(["20240301", "20240301"]);
    expect([bookYears(cur, null, old).prev2, bookYears(cur, prev, prev).prev2, bookYears(cur, prev).prev2]).toEqual([null, null, null]);
    expect(bookYears(cur, null).lines.length).toBe(4);   // 작년 분개장이 없으면 올해 분개장 그대로
  });
  it("모은 자료에서 올해 분개장과 따로 꺼냄", () => {
    const part = (rows: unknown[]) => ({ label: "", parts: { k: { at: "2026-11-30T00:00:00Z", rows } } });
    const c = { wehago_journal: part([raw("20260105", "1", "10100", 1, 0)]), wehago_journal_prev: part([raw("20250105", "1", "10100", 2, 0)]) } as never;
    const i = inputsFromCaptures(c);
    expect(i.journalRows).toHaveLength(1); expect(i.prevJournalRows).toHaveLength(1);
    expect(inputsFromCaptures({ wehago_journal: part([]) } as never).prevJournalRows).toBeNull();
  });
});

// 손계산. 올해 초기이월 미수: A 1,000 · B 900 · C 500 · D 200(작년 줄 없음).
// A 작년: 3/1 매출 500, 4/1 입금 800, 11/1 매출 700, 12/1 매출 600 → 늘 1,800 − 줄 800 = 1,000 → 작년 초 0.
//   먼저 난 것부터 지우면 3/1 500 지움, 남은 300 은 11/1 에서 → 11/1 400 + 12/1 600 = 1,000.
// B 작년: 6/1 매출 300, 7/1 입금 100 → 순 200 → 작년 초 700(재작년 이전, 날짜 없음). 입금 100 은 그 700 에서 → 600(날짜 없음) + 6/1 300.
// C 작년: 5/1 매출 1,000, 8/1 입금 200 → 순 800 → 작년 초 −300(미리 받은 돈). 5/1 매출 1,000 − 300 − 200 = 500.
describe("receivables + 작년 분개장: 초기이월 미수에 발생일 붙이기", () => {
  const opening = [
    { cd_acctit: "10800", cd_trade: "A", nm_trade: "A", mn_amt: 1000 }, { cd_acctit: "10800", cd_trade: "0007", nm_trade: "B", mn_amt: 900 },
    { cd_acctit: "10800", cd_trade: "C", nm_trade: "C", mn_amt: 500 }, { cd_acctit: "10800", cd_trade: "D", nm_trade: "D", mn_amt: 200 },
  ];
  const prev = [
    L("20250301", "1", "10800", 500, 0, "A"), L("20250401", "2", "10800", 0, 800, "A"), L("20251101", "3", "10800", 700, 0, "A"), L("20251201", "4", "10800", 600, 0, "A"),
    L("20250601", "5", "10800", 300, 0, "7"), L("20250701", "6", "10800", 0, 100, "7"),
    L("20250501", "7", "10800", 1000, 0, "C"), L("20250801", "8", "10800", 0, 200, "C"),
  ];
  const now = [L("20260115", "1", "10800", 0, 500, "A")]; // 올해 A 입금 500 → 11/1 400 과 12/1 100 을 지움
  const open = (r: ReturnType<typeof receivables>, code: string) => r.trades.find((t) => t.tradeCode.replace(/^0+/, "") === code)!.open.map((o) => [o.date, o.amount]);
  const r = receivables(now, opening, "20261130", prev);
  it("날짜가 붙고 금액 합은 초기이월 그대로", () => {
    expect(open(r, "A")).toEqual([["20251201", 500]]);
    expect(open(r, "7")).toEqual([[null, 600], ["20250601", 300]]);
    expect(open(r, "C")).toEqual([["20250501", 500]]);
    expect(open(r, "D")).toEqual([[null, 200]]);
    expect(r.check.status).toBe("ok");
    expect(r.accountBalance).toBe(2100);
  });
  it("작년 분개장이 없을 때와 잔액이 같다(날짜만 다름)", () => {
    const r0 = receivables(now, opening, "20261130");
    expect(r0.trades.map((t) => [t.tradeCode, t.balance]).sort()).toEqual(r.trades.map((t) => [t.tradeCode, t.balance]).sort());
    expect(open(r0, "A")).toEqual([[null, 500]]);
  });
  it("작년에 먼저 받은 돈은 뒤 매출에서 지운다", () => {
    const x = receivables([], [{ cd_acctit: "10800", cd_trade: "E", nm_trade: "E", mn_amt: 100 }], "20261130", [L("20250301", "1", "10800", 0, 50, "E"), L("20250401", "2", "10800", 150, 0, "E")]);
    // 작년 초 = 100 − 150 + 50 = 0. 3/1 에 먼저 받은 50 을 4/1 매출 150 에서 지움 → 4/1 100
    expect(open(x, "E")).toEqual([["20250401", 100]]);
  });
  it("날짜가 붙은 작년 미수는 예상 입금으로(매출일+60일이 지났으니 이번 주 금요일), 날짜 없는 것만 따로", () => {
    const e = expectedInflows({ plan: [], receivables: r, asOf: "20261130" });
    expect(e.events.reduce((s, x) => s + x.amount, 0)).toBe(500 + 300 + 500);
    expect(e.events.every((x) => x.date === "20261204")).toBe(true);
    expect(e.undated.map((u) => u.amount).sort()).toEqual([200, 600]);
  });
});

describe("projectResults + 작년 분개장: 해를 넘긴 프로젝트", () => {
  const projects = parseProjects([{ 행사명: "[P1]가", 견적금액: "2,000", 실행가: "1,000" }]).items;
  const now = [L("20260110", "1", "40100", 0, 1000, "", "P1"), L("20260110", "2", "45100", 400, 0, "", "P1")];
  const prev = [L("20251201", "1", "45100", 300, 0, "", "P1"), L("20251101", "2", "40100", 0, 9000, "", "PX"), L("20251101", "3", "45100", 5000, 0, "", "PX"), L("20251201", "4", "81100", 70, 0, "", "P1")];
  const r = projectResults(now, projects, [], "20261130", prev);
  const p1 = r.projects.find((p) => p.code === "P1")!;
  it("작년 원가를 더한 전체 수익률, 올해 숫자와 전사 합은 그대로", () => {
    expect([p1.revenue, p1.cost]).toEqual([1000, 400]);
    expect(p1.prior).toMatchObject({ revenue: 0, cost: 300 }); // 판관비 70 은 원가 아님
    expect(p1.whole).toEqual({ revenue: 1000, cost: 700, profit: 300, rate: 0.3 });
    expect(p1.budgetUse).toBe(0.7);
    expect(r.totals).toEqual({ revenue: 1000, cost: 400 });
    expect(r.check.status).toBe("ok");
  });
  it("작년에만 있는 프로젝트는 만들지 않음", () => { expect(r.projects.map((p) => p.code)).toEqual(["P1"]); });
  it("작년 분개장이 없으면 prior 는 null, whole 은 올해와 같음", () => {
    const p = projectResults(now, projects, [], "20261130").projects[0]!;
    expect(p.prior).toBeNull(); expect(p.whole).toEqual({ revenue: 1000, cost: 400, profit: 600, rate: 0.6 }); expect(p.budgetUse).toBe(0.4);
  });
  it("작년 장부에 이미 있는 지급 요청은 예정 비용이 아님", () => {
    const x = projectResults(now, projects, [{ 번호: "9", 행사명: "[P1]가", 파트너: "없는이름", 금액: "330" }], "20261130", prev).projects[0]!;
    expect(x.pending.amount).toBe(0);
  });
});

// 손계산. 작년 말 시산표: 10100 차 500 · 10800 차 300 · 25100 대 200 · 25101(세목) 대 50 · 33100 대 100 · 40100 대 900(손익, 안 봄).
// 올해 초기이월: 10100 500 · 10800 300 · 25100 250(세목 합) · 37500 550(자본, 안 봄).
describe("carryForwardMatch (작년 말 시산표 = 올해 초기이월)", () => {
  const tb = [
    { cd_acctit: "10100", llp: "500", rrp: "0" }, { cd_acctit: "10800", llp: "300", rrp: "0" },
    { cd_acctit: "25100", llp: "0", rrp: "200" }, { cd_acctit: "25101", llp: "0", rrp: "50" },
    { cd_acctit: "33100", llp: "0", rrp: "100" }, { cd_acctit: "40100", llp: "0", rrp: "900" }, { cd_acctit: "합계", llp: "800", rrp: "1250" },
  ];
  const op = [{ account: "10100", name: "", amount: 500 }, { account: "10800", name: "", amount: 300 }, { account: "25100", name: "", amount: 250 }, { account: "37500", name: "", amount: 550 }];
  it("자산·부채가 같으면 ok(세목은 묶어서, 자본·손익은 안 봄)", () => {
    expect(carryForwardMatch(tb, "20251231", op, 2026).status).toBe("ok");
  });
  it("다르면 fail 과 계정·차이", () => {
    const r = carryForwardMatch(tb, "20251231", [{ account: "10100", name: "", amount: 500 }, { account: "10800", name: "", amount: 280 }, { account: "25100", name: "", amount: 250 }], 2026);
    expect(r.status).toBe("fail");
    expect(r.rows).toEqual([{ account: "10800", lastYearEnd: 300, opening: 280, diff: -20 }]);
  });
  it("시산표는 같아도 작년 전표로 더한 거래처별 합이 초기이월과 다른 계정이 있으면 알린다(자본은 손익 대체 전이라 뺌)", () => {
    const kept = [{ account: "10800", reason: "", diff: { ledger: 280, opening: 300 } }, { account: "37500", reason: "", diff: { ledger: 0, opening: -550 } }, { account: "20900", reason: "거래처코드 없음" }];
    const r = carryForwardMatch(tb, "20251231", op, 2026, kept);
    expect(r.status).toBe("fail");
    expect(r.detail).toContain("1개 계정은 작년 장부로 더한 거래처별 합이 올해 초기이월과 달라 거래처별로 나누지 않았습니다");
    expect(r.rows).toEqual([{ account: "10800", lastYearEnd: 280, opening: 300, diff: 20 }]);
    expect(carryForwardMatch(tb, "20251231", op, 2026, kept.slice(1)).status).toBe("ok");
    expect(carryForwardMatch(null, null, op, 2026, kept).detail).toContain("거래처별로 나누지 않았습니다");
  });
  it("초기이월에 없는 계정에 작년 말 잔액이 있어도 fail", () => {
    expect(carryForwardMatch(tb, "20251231", op.slice(1), 2026).status).toBe("fail");
  });
  it("기준일이 작년 12/31 이 아니거나 자료가 없으면 모름", () => {
    expect(carryForwardMatch(tb, "20251130", op, 2026).status).toBe("unknown");
    expect(carryForwardMatch(null, null, op, 2026).status).toBe("unknown");
    expect(carryForwardMatch(tb, "20251231", null, 2026).status).toBe("unknown");
  });
  it("모은 자료에서 작년 말 시산표와 기준일을 꺼냄", () => {
    const c = { wehago_trial_balance_prev: { label: "", parts: { k: { at: "a", rows: tb, info: { 기준일: "2025-12-31" } } } } } as never;
    expect(inputsFromCaptures(c).prevTrial).toEqual({ rows: tb, asOf: "20251231" });
  });
});
