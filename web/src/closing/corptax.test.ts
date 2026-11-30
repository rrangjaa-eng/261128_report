import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { taxAdjustments, estimateTax } from "./corptax";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님). 6월 말 기준 = 반년.
const L = (date: string, v: string, account: string, d: number, c: number, accountName = "", remark = ""): JournalLine =>
  ({ ...line(date, v, account, d, c), accountName, remark });
const lines = [
  L("20260105", "1", "10800", 1_000_000_000, 0), L("20260105", "1", "40100", 0, 1_000_000_000, "용역매출"),
  L("20260110", "2", "81300", 30_000_000, 0, "접대비"), L("20260110", "2", "10300", 0, 30_000_000),
  L("20260111", "3", "81700", 200_000, 0, "세금과공과", "주정차 과태료"), L("20260111", "3", "10300", 0, 200_000),
  L("20260112", "4", "95300", 1_000_000, 0, "기부금"), L("20260112", "4", "10300", 0, 1_000_000),
  L("20260113", "5", "13400", 10_000_000, 0, "가지급금"), L("20260113", "5", "10300", 0, 10_000_000),
];
const st = statementsFrom([], lines, "20260630");

describe("세무조정 어림", () => {
  const adj = taxAdjustments(st, lines, {});
  const by = (id: string) => adj.find((a) => a.id === id)!;
  it("기업업무추진비: 반년 한도(기본 1,800만 + 매출의 0.3%)를 넘는 몫을 더한다", () => {
    expect(by("entertain").amount).toBe(30_000_000 - (18_000_000 + 3_000_000));
    expect(by("entertain").include).toBe(true);
    expect(by("entertain").lines[0]!.voucher).toBe("2");
    expect(by("entertain").ref.law).toBe("법인세법");
  });
  it("벌금·과태료는 적요로 찾아 더한다", () => {
    expect(by("penalty").amount).toBe(200_000);
    expect(by("penalty").lines).toHaveLength(1);
  });
  it("기부금은 한도 계산을 세무사에게 — 확인 필요, 합계에 안 넣음", () => {
    expect(by("donation").status).toBe("확인 필요");
    expect(by("donation").include).toBe(false);
  });
  it("가지급금 인정이자: 답이 없으면 확인 필요, '예'면 넣음", () => {
    expect(by("officer-loan").include).toBe(false);
    const yes = taxAdjustments(st, lines, { officerLoan: "예" }).find((a) => a.id === "officer-loan")!;
    expect(yes.include).toBe(true);
    expect(yes.amount).toBe(Math.round(10_000_000 * 0.046 * 6 / 12));
  });
  it("중소기업이 아니라고 답하면 기본 한도가 1,200만(연)", () => {
    const a = taxAdjustments(st, lines, { sme: false }).find((x) => x.id === "entertain")!;
    expect(a.amount).toBe(30_000_000 - (6_000_000 + 3_000_000));
  });
});

describe("법인세 예상", () => {
  const adj = taxAdjustments(st, lines, {});
  it("과세표준 = 세전이익 + 넣은 세무조정 − 이월결손금", () => {
    const e = estimateTax(st, adj, { carryLoss: 100_000_000 });
    const added = 9_000_000 + 200_000;
    expect(e.base).toBe(st.pretax + added - 100_000_000);
    expect(e.computed).toBeGreaterThan(0);
    expect(e.local).toBe(Math.round(e.afterCredits * 0.1));
  });
  it("감면·공제 뒤에도 최저한세(7%)보다 적게 내지 않는다", () => {
    const e = estimateTax(st, adj, { credits: [{ id: "x", amount: 10e9, minTax: true }] });
    expect(e.afterCredits).toBe(Math.round(e.base * 0.07));
  });
  it("최저한세 대상이 아닌 공제는 그 아래로도 뺀다", () => {
    const e = estimateTax(st, adj, { credits: [{ id: "r", amount: 10e9, minTax: false }] });
    expect(e.afterCredits).toBe(0);
  });
  it("선납세금을 빼고 낼 돈을 보인다", () => {
    const withPrepaid = statementsFrom([], [...lines, L("20260831", "9", "13600", 1_000_000, 0, "선납세금"), L("20260831", "9", "10300", 0, 1_000_000)], "20260930");
    const e = estimateTax(withPrepaid, taxAdjustments(withPrepaid, lines, {}), {});
    expect(e.prepaid).toBe(1_000_000);
    expect(e.payable).toBe(e.afterCredits + e.local - 1_000_000);
  });
  it("연말 어림은 손익을 12달로 늘리고 한도는 1년치", () => {
    const y = taxAdjustments(st, lines, {}, { yearEnd: true }).find((a) => a.id === "entertain")!;
    expect(y.amount).toBe(60_000_000 - (36_000_000 + 6_000_000));
    const e = estimateTax(st, taxAdjustments(st, lines, {}, { yearEnd: true }), { yearEnd: true });
    expect(e.pretax).toBe(st.pretax * 2);
  });
  it("일반 기업 최저한세는 과세표준 100억까지 10%", () => {
    const e = estimateTax(st, adj, { sme: false, credits: [{ id: "x", amount: 10e9, minTax: true }] });
    expect(e.afterCredits).toBe(Math.round(e.base * 0.1));
  });
});
