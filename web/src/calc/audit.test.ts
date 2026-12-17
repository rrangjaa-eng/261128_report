// 과대·과소 점검(2026-11-30): 손으로 계산한 작은 회사 장부 하나를 모든 계산에 넣어, 숫자가 시산표(합계잔액)와 서로 맞는지 본다.
// 실제 회사 금액이 아닌 손자료. 손계산은 줄마다 주석에 적었다.
import { describe, it, expect } from "vitest";
import type { JournalLine, RawRow } from "./journal";
import { line } from "./testdata";
import { normalizeOpening, accountBalances } from "./ledger";
import { trialBalanceMatch, voucherBalanced } from "./checks";
import { startingCash, taxPayments, forecastMonths, forecastWeeks, parsePlan } from "./cashflow";
import { salesTotal, byTrade } from "./sales";
import { receivables, payables } from "./receivables";
import { projectResults, parseProjects } from "./projects";
import { monthlyPL } from "./profit";
import { expectedInflows } from "./inflow";
import { openingKindChecks, plSection, kindOf, groupOf } from "./accounts";
import { statementsFrom } from "../closing/statements";
import { estimateTax, taxAdjustments } from "../closing/corptax";
import { badDebtHint } from "../closing/baddebt";

const L = (d: string, v: string, a: string, dr: number, cr: number, x: Partial<JournalLine> = {}): JournalLine => ({ ...line(d, v, a, dr, cr), ...x });

// ── 초기이월(전기 말). mn_amt 는 정상 방향 금액 ──
// 자산 1,000,000 + 50,000,000 + 11,000,000 − 100,000 + 10,000,000 − 4,000,000 = 67,900,000
// 부채 5,500,000 + 20,000,000 = 25,500,000, 자본 31,000,000 + 11,400,000 = 42,400,000 → 합 67,900,000
const openingRows: RawRow[] = [
  { cd_acctit: "10100", nm_acctit: "현금", mn_amt: "1,000,000" },
  { cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: "50,000,000" },
  { cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: "11,000,000", cd_trade: "7", nm_trade: "가나" }, // 코드 앞 0 없음
  { cd_acctit: "10900", nm_acctit: "대손충당금", mn_amt: "100,000" },
  { cd_acctit: "21200", nm_acctit: "비품", mn_amt: "10,000,000" },
  { cd_acctit: "21300", nm_acctit: "감가상각누계액", mn_amt: "4,000,000" },
  { cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: "5,500,000" },
  { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: "20,000,000" },
  { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: "31,000,000" },
  { cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: "11,400,000" },
];
const opening = normalizeOpening(openingRows).entries;

const T7 = { tradeCode: "0000000007", tradeName: "가나" }; // 분개장은 10자리(앞 0)
const T8 = { tradeCode: "0000000008", tradeName: "다라" };
const T9 = { tradeCode: "0000000009", tradeName: "마바" };
const P1 = { project: "[P1]봄 행사", projectCode: "P1" }, P2 = { project: "[P2]여름 행사", projectCode: "P2" };
const lines: JournalLine[] = [
  // 1/10 매출 3,000만 + 부가세 300만 = 미수 3,300만
  L("20260110", "1", "10800", 33_000_000, 0, T7), L("20260110", "1", "40100", 0, 30_000_000, { ...T7, ...P1 }), L("20260110", "1", "25500", 0, 3_000_000, T7),
  // 1/15 외주비(도급원가 세목 64301) 1,200만 + 부가세 120만 = 미지급 1,320만
  L("20260115", "2", "64301", 12_000_000, 0, { ...T9, ...P1 }), L("20260115", "2", "13500", 1_200_000, 0, T9), L("20260115", "2", "25300", 0, 13_200_000, T9),
  // 1/20 작년 미수 1,100만 입금
  L("20260120", "3", "10300", 11_000_000, 0), L("20260120", "3", "10800", 0, 11_000_000, { tradeCode: "7", tradeName: "가나" }),
  // 1/25 급여 500만(예수금 50만 떼고 450만 지급)
  L("20260125", "4", "80100", 5_000_000, 0), L("20260125", "4", "25400", 0, 500_000), L("20260125", "4", "10300", 0, 4_500_000),
  // 1/31 작년 미지급금 550만 지급
  L("20260131", "5", "25300", 5_500_000, 0), L("20260131", "5", "10300", 0, 5_500_000),
  // 2/10 원천세 50만 납부
  L("20260210", "6", "25400", 500_000, 0), L("20260210", "6", "10300", 0, 500_000),
  // 2/20 이자 10만, 2/28 접대비 30만(현금)
  L("20260220", "7", "93100", 100_000, 0), L("20260220", "7", "10300", 0, 100_000),
  L("20260228", "8", "81300", 300_000, 0), L("20260228", "8", "10100", 0, 300_000),
  // 3/5 매출(세목 40101) 2,000만 + 부가세 200만 = 미수 2,200만
  L("20260305", "9", "10800", 22_000_000, 0, T8), L("20260305", "9", "40101", 0, 20_000_000, { ...T8, ...P2 }), L("20260305", "9", "25500", 0, 2_000_000, T8),
  // 3/10 이자수익 5만, 3/15 1/10 매출분 중 2,000만 입금
  L("20260310", "10", "10300", 50_000, 0), L("20260310", "10", "90100", 0, 50_000),
  L("20260315", "11", "10300", 20_000_000, 0), L("20260315", "11", "10800", 0, 20_000_000, T7),
];
const asOf = "20260331";

// ── 손으로 만든 3/31 합계잔액시산표(묶음 계정, llp = 차변 잔액, rrp = 대변 잔액). 차변 합 = 대변 합 = 134,750,000 ──
const trial: RawRow[] = [
  { cd_acctit: "10100", llp: "700,000", rrp: "" },        // 1,000,000 − 300,000
  { cd_acctit: "10300", llp: "70,450,000", rrp: "" },     // 5,000만 + 1,100만 − 450만 − 550만 − 50만 − 10만 + 5만 + 2,000만
  { cd_acctit: "10800", llp: "35,000,000", rrp: "" },     // 1,100만 + 3,300만 − 1,100만 + 2,200만 − 2,000만
  { cd_acctit: "10900", llp: "", rrp: "100,000" },
  { cd_acctit: "13500", llp: "1,200,000", rrp: "" },
  { cd_acctit: "21200", llp: "10,000,000", rrp: "" },
  { cd_acctit: "21300", llp: "", rrp: "4,000,000" },
  { cd_acctit: "25300", llp: "", rrp: "13,200,000" },     // 550만 + 1,320만 − 550만
  { cd_acctit: "25500", llp: "", rrp: "5,000,000" },
  { cd_acctit: "26000", llp: "", rrp: "20,000,000" },
  { cd_acctit: "33100", llp: "", rrp: "31,000,000" },
  { cd_acctit: "37500", llp: "", rrp: "11,400,000" },
  { cd_acctit: "40100", llp: "", rrp: "50,000,000" },     // 40100 3,000만 + 세목 40101 2,000만
  { cd_acctit: "64300", llp: "12,000,000", rrp: "" },     // 세목 64301
  { cd_acctit: "80100", llp: "5,000,000", rrp: "" },
  { cd_acctit: "81300", llp: "300,000", rrp: "" },
  { cd_acctit: "90100", llp: "", rrp: "50,000" },
  { cd_acctit: "93100", llp: "100,000", rrp: "" },
];
const num = (v: unknown) => Number(String(v ?? "").replace(/,/g, "")) || 0;

describe("손계산 장부 ↔ 시산표(합계잔액)", () => {
  it("손으로 만든 시산표 자체가 차변 합 = 대변 합", () => {
    expect(trial.reduce((s, t) => s + num(t.llp), 0)).toBe(134_750_000);
    expect(trial.reduce((s, t) => s + num(t.rrp), 0)).toBe(134_750_000);
  });
  it("전표마다 차변 = 대변, 초기이월 + 분개장 = 시산표(세목은 상위 계정으로 합산)", () => {
    expect(voucherBalanced(lines).status).toBe("ok");
    expect(trialBalanceMatch(opening, lines, trial, asOf)).toMatchObject({ status: "ok" });
  });
  it("모든 계정 잔액(차변 − 대변)의 합은 0 — 부호·차대 방향이 한 군데라도 틀리면 깨진다", () => {
    const sum = [...accountBalances(opening, lines, asOf).values()].reduce((s, b) => s + b.balance, 0);
    expect(sum).toBe(0);
  });
  it("시작 잔액 = 시산표 현금·예금. 시산표가 2월 말이어도 3월 분개장 증감을 더하면 같은 값", () => {
    expect(startingCash(trial, asOf, lines, asOf).balance).toBe(71_150_000);
    const feb = trial.map((t) => (t.cd_acctit === "10300" ? { ...t, llp: "50,400,000" } : t)); // 3월 +5만 +2,000만 전
    const s = startingCash(feb, "20260228", lines, asOf);
    expect(s).toMatchObject({ trialCash: 51_100_000, journalDelta: 20_050_000, balance: 71_150_000 });
  });
  it("매출은 부가세를 뺀 공급가(시산표 401 묶음과 같음), 세목도 들어감", () => {
    expect(salesTotal(lines, "20260101", asOf).amount).toBe(50_000_000);
  });
  it("미수: 거래처 합 = 시산표 108. 코드 앞 0 개수가 달라도(초기이월 '7', 분개장 '0000000007') 같은 거래처", () => {
    const r = receivables(lines, openingRows, asOf);
    expect(r.check.status).toBe("ok");
    expect(r.accountBalance).toBe(35_000_000);
    expect(r.trades).toHaveLength(2);
    const t7 = r.trades.find((t) => t.tradeName === "가나")!;
    // 작년 1,100만은 1/20 입금으로 지워지고, 1/10 매출 3,300만 중 2,000만이 3/15 에 들어와 1,300만 남음.
    expect(t7.balance).toBe(13_000_000);
    expect(t7.open).toEqual([expect.objectContaining({ date: "20260110", amount: 13_000_000, ageDays: 80 })]);
    expect(t7.lastYearCollected).toBe(0);
    expect(r.lastYearUnknown).toBe(0);
    expect(r.trades.reduce((s, t) => s + t.balance, 0)).toBe(35_000_000);
  });
  it("줄 돈: 거래처 합 + 거래처 모르는 작년 잔액 = 시산표 253", () => {
    const p = payables(lines, openingRows, asOf);
    expect(p.total).toBe(13_200_000);
  });
  it("매입(거래처별) = 원가 + 판관비 = 1,730만. 이자비용 같은 영업외비용은 매입이 아님", () => {
    const rows = byTrade(lines, "20260101", asOf, "purchase");
    expect(rows.reduce((s, r) => s + r.amount, 0)).toBe(17_300_000);
    expect(rows.find((r) => r.tradeName === "마바")!.amount).toBe(12_000_000);
  });
  it("프로젝트 매출·원가 합 = 전사 매출·원가(공급가)", () => {
    const projects = parseProjects([{ 행사명: "[P1]봄 행사", 실행가: "15,000,000" }, { 행사명: "[P2]여름 행사" }]).items;
    const r = projectResults(lines, projects, [], asOf);
    expect(r.check.status).toBe("ok");
    expect(r.totals).toEqual({ revenue: 50_000_000, cost: 12_000_000 });
    expect(r.projects.find((p) => p.code === "P1")).toMatchObject({ revenue: 30_000_000, cost: 12_000_000, profit: 18_000_000, rate: 0.6, budgetUse: 0.8 });
    expect(r.unassigned).toMatchObject({ revenue: 0, cost: 0 });
  });
  it("달별 손익 합(감가상각 추정 빼면) = 결산 세전이익 = 시산표 손익 계정 합", () => {
    const pl = monthlyPL(lines, ["202601", "202602", "202603"], { annualDepreciation: 1_200_000, asOf });
    // 1월: 3,000만 − 1,200만 − (500만 + 감가 10만) = 1,290만. 2월: −(30만 + 10만) − 이자 10만 = −50만. 3월: 2,000만 − 10만 + 5만 = 1,995만.
    expect(pl.map((m) => m.ordinary)).toEqual([12_900_000, -500_000, 19_950_000]);
    const st = statementsFrom(opening, lines, asOf);
    expect(st.pretax).toBe(32_650_000);
    expect(pl.reduce((s, m) => s + m.ordinary!, 0)).toBe(st.pretax - 300_000); // 감가상각 추정 3달
    // 시산표 손익 계정으로 따로 센 값.
    const tb = (c: string) => { const t = trial.find((x) => x.cd_acctit === c)!; return num(t.rrp) - num(t.llp); };
    expect(tb("40100") + tb("64300") + tb("80100") + tb("81300") + tb("90100") + tb("93100")).toBe(st.pretax);
  });
  it("결산 재무상태: 자산 = 부채 + 자본, 자본 = 초기 자본 + 올해 세전이익", () => {
    const st = statementsFrom(opening, lines, asOf);
    expect(st.unknownAccounts).toEqual([]);
    expect(st.totalAssets).toBe(113_250_000);
    expect(st.totalLiab).toBe(38_200_000);
    expect(st.equity).toBe(75_050_000);
    expect(st.equity).toBe(31_000_000 + 11_400_000 + st.pretax - st.taxBooked);
    expect(st.receivables).toBe(35_000_000);
    expect(st.allowance).toBe(100_000);
    expect(st.borrowings).toBe(20_000_000);
    expect(st.revenue).toBe(50_000_000);
    expect(st.cogs).toBe(12_000_000);
    expect(st.sga).toBe(5_300_000);
  });
  it("대손충당금 예상: 받을 돈 3,500만 × 1% − 이미 쌓은 10만 = 25만", () => {
    const st = statementsFrom(opening, lines, asOf);
    const before = st.pretax;
    const h = badDebtHint(st, 100_000_000);
    expect(h.amount).toBe(250_000);
    // 과세표준 1억(2억 이하 구간 10%) → 세금 25,000 + 지방소득세 2,500.
    expect(h.saving).toBe(27_500);
    expect(st.pretax).toBe(before);
  });
  it("법인세 연말 어림: 남은 달 예상이 없으면 3달 세전이익 그대로(12달로 늘리지 않음), 접대비는 한도 안(조정 0)", () => {
    const st = statementsFrom(opening, lines, asOf);
    const adj = taxAdjustments(st, lines, {}, { yearEnd: true });
    expect(adj.find((a) => a.id === "entertain")!.amount).toBe(0);
    const e = estimateTax(st, adj, { yearEnd: true });
    expect(e.pretax).toBe(32_650_000);
    // 3,265만 × 10%(2억 이하, 2026년 세율) = 3,265,000. 지방소득세 10% = 326,500.
    expect(e.computed).toBe(3_265_000);
    expect(e.local).toBe(326_500);
    expect(e.payable).toBe(3_591_500);
  });
  it("부가세 1분기 = 예수금 500만 − 대급금 120만 = 380만(4/25). 3월 말 예수금 잔액 0 이라 원천세 없음", () => {
    const r = taxPayments(lines, [], asOf, "20260430", opening);
    expect(r.events).toEqual([expect.objectContaining({ id: "tax:vat:2026Q1", date: "20260427", amount: 3_800_000 })]);   // 4/25 토요일 → 4/27
    expect(r.items.find((i) => i.id === "tax:wht:202603")).toMatchObject({ amount: 0, status: "none" });
    // 부가세는 시산표 255 − 135 와 같다.
    expect(3_800_000).toBe(5_000_000 - 1_200_000);
  });
});

describe("규칙끼리 이중으로 세거나 빠뜨리지 않는지", () => {
  const start = startingCash(trial, asOf, lines, asOf);
  // 자금계획: 1/10 매출분 남은 1,300만 입금(4/20, 원전표 있음), 외주비 1,320만 지급(4/10, 원전표 있음).
  const plan = parsePlan([
    { date: "20260420", yn_inout: "입금", cd_trade: "7", nm_trade: "가나", mn_fplan: "13,000,000", rmk_fplan: "매출 - 0000000007-2026011001-[입금예정일:2026.04.20]-" },
    { date: "20260410", yn_inout: "지급", cd_trade: "9", nm_trade: "마바", mn_fplan: "13,200,000", rmk_fplan: "매입 - 0000000009-2026011501-[지급예정일:2026.04.10]-" },
  ]).items;
  const ar = receivables(lines, openingRows, asOf);
  const inflow = expectedInflows({ plan, receivables: ar, asOf });

  it("자금계획에 있는 미수는 확정 일정에만, 자금계획에 없는 미수만 매출일 + 60일 예상 입금(한 번씩만)", () => {
    expect(inflow.inPlan).toHaveLength(1);       // 가나 1,300만 = 자금계획
    expect(inflow.events).toEqual([expect.objectContaining({ source: "receivable", amount: 22_000_000, date: "20260504", dateAssumed: true })]); // 3/5 + 60일
    expect(inflow.assumedTotal).toBe(22_000_000);
    // 미수 합 3,500만 = 자금계획 1,300만 + 예상 2,200만. 겹치거나 빠진 돈 없음.
    const planIn = plan.filter((p) => p.direction === "in").reduce((s, p) => s + p.amount, 0);
    expect(planIn + inflow.assumedTotal).toBe(ar.accountBalance);
  });
  it("확정 잔액에는 자금계획·세금만, 예상 입금은 따로(expectedIn)", () => {
    const m = forecastMonths({ start, plan, extra: [], loans: [], lines, opening, expected: inflow.events });
    // 4월: 7,115만 + 1,300만 − 1,320만 − 부가세 380만 = 6,715만. 예상 입금 2,200만(5월)은 잔액에 없음.
    expect(m.months[0]).toMatchObject({ month: "202604", inflow: 13_000_000, outflow: 17_000_000, endBalance: 67_150_000, expectedIn: 0 });
    expect(m.months[1]).toMatchObject({ month: "202605", endBalance: 67_150_000, expectedIn: 22_000_000 });
    const w = forecastWeeks({ start, plan, extra: [], expected: inflow.events });
    expect(w.days.at(-1)!.balance).toBe(71_150_000 + 13_000_000 - 13_200_000); // 4주(4/28까지), 세금은 6개월 전망에서만 더함
  });
  it("지난 미수(매출일 + 60일이 지남)는 이번 주 금요일 예상으로, 금액은 그대로 한 번", () => {
    const late = expectedInflows({ plan: [], receivables: receivables(lines, openingRows, "20260520"), asOf: "20260520" });
    // 5/20(수) 기준: 1/10 + 60 = 3/11 지남 → 5/22(금), 3/5 + 60 = 5/4 지남 → 5/22(금).
    expect(late.events.map((e) => [e.date, e.amount, e.lateFrom]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([["20260522", 13_000_000, "20260311"], ["20260522", 22_000_000, "20260504"]]);
    expect(late.events.reduce((s, e) => s + e.amount, 0)).toBe(35_000_000);
  });
  it("원천세를 10일 전에 미리 냈으면 두 번 세지 않는다", () => {
    const ls = [L("20260425", "1", "25400", 0, 400_000), L("20260425", "1", "10300", 0, 0)];
    // 5/6 에 미리 납부하지 않은 경우: 5/10 에 40만.
    expect(taxPayments(ls, [], "20260507", "20260531").events).toEqual([expect.objectContaining({ id: "tax:wht:202604", amount: 400_000 })]);
    // 5/6 에 미리 냄(예수금 차변) → 현금은 이미 줄었으니 더 나갈 것 없음.
    const paid = [...ls, L("20260506", "2", "25400", 400_000, 0), L("20260506", "2", "10300", 0, 400_000)];
    const r = taxPayments(paid, [], "20260507", "20260531");
    expect(r.events).toEqual([]);
    expect(r.items.find((i) => i.id === "tax:wht:202604")).toMatchObject({ amount: 0, status: "none" });
  });
  it("기간이 안 끝난 세금은 확정 잔액에 넣지 않되, 장부일까지 쌓인 금액은 예상 출금으로 보인다(6개월 전망에서 빠지지 않게)", () => {
    // 5/20 기준 2분기(4~6월) 부가세: 4·5월에 예수금 90만 − 대급금 20만 = 70만 쌓임. 5월 예수금(원천세) 30만 쌓임.
    const ls = [
      L("20260410", "1", "25500", 0, 900_000), L("20260415", "2", "13500", 200_000, 0),
      L("20260425", "3", "25400", 0, 250_000), L("20260508", "4", "25400", 250_000, 0), // 4월 몫은 5/8 납부
      L("20260515", "5", "25400", 0, 300_000),
    ];
    const r = taxPayments(ls, [], "20260520", "20260731");
    expect(r.events).toEqual([]);
    expect(r.items.find((i) => i.id === "tax:vat:2026Q2")).toMatchObject({ amount: null, status: "unknown", accrued: 700_000 });
    expect(r.items.find((i) => i.id === "tax:wht:202605")).toMatchObject({ amount: null, status: "unknown", accrued: 300_000 });
    expect(r.expected.map((e) => [e.id, e.date, e.amount])).toEqual([["tax:wht:202605:accrued", "20260610", 300_000], ["tax:wht:202606:accrued", "20260710", 250_000], ["tax:vat:2026Q2:accrued", "20260727", 700_000]]);   // 6월 몫은 끝난 마지막 달(4월) 실제 25만으로 어림. 7/25 토요일 → 7/27
    const m = forecastMonths({ start: { asOf: "20260520", trialAsOf: null, trialCash: null, journalDelta: null, balance: 1_000_000, evidence: [] }, plan: [], extra: [], loans: [], lines: ls });
    expect(m.months.map((x) => x.expectedOut).slice(0, 3)).toEqual([0, 300_000, 950_000]);
    expect(m.months.every((x) => x.endBalance === 1_000_000)).toBe(true); // 확정 잔액은 그대로
  });
});

describe("계정 종류(앞 세 자리)와 세목 합산", () => {
  it("세목(xxx01~)은 상위 묶음과 같은 종류·구분", () => {
    for (const [a, b] of [["40100", "40101"], ["64300", "64399"], ["81300", "81301"], ["93100", "93105"], ["10800", "10801"]] as const) {
      expect(kindOf(b)).toBe(kindOf(a));
      expect(plSection(b)).toBe(plSection(a));
      expect(groupOf(b)).toBe(groupOf(a));
    }
  });
  it("경계: 250 자산·251 부채, 330 부채·331 자본, 400 자본·401 매출, 450 매출·451 원가, 799 원가·801 판관비, 900 판관비·901 영업외수익, 930 수익·931 영업외비용, 998 법인세", () => {
    expect([kindOf("25000"), kindOf("25100"), kindOf("33000"), kindOf("33100"), kindOf("40000"), kindOf("40100")]).toEqual(["자산", "부채", "부채", "자본", "자본", "매출"]);
    expect([plSection("45000"), plSection("45100"), plSection("79900"), plSection("80100"), plSection("90000"), plSection("90100"), plSection("93000"), plSection("93100"), plSection("99700"), plSection("99800")])
      .toEqual(["매출", "원가", "원가", "판관비", "판관비", "영업외수익", "영업외수익", "영업외비용", "영업외비용", "법인세"]);
    expect(kindOf("96200")).toBe("자산"); // 임차보증금
  });
  it("초기이월에 잔액이 있는데 코드로는 손익인 계정을 띄운다(9로 시작하는 자산이 비용으로 세어지는 것 방지)", () => {
    const r = openingKindChecks([{ account: "96400", name: "기타보증금", amount: 5_000_000 }, { account: "96200", name: "임차보증금", amount: 1 }, { account: "10300", name: "보통예금", amount: 1 }]);
    expect(r.map((x) => x.code)).toEqual(["96400"]);
  });
});
