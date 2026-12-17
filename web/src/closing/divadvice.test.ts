import { describe, it, expect } from "vitest";
import { adviseDividend, flowSignals, missingAnswers, type AdviceInput } from "./divadvice";
import type { JournalLine } from "../calc/journal";

// 손숫자: 실제 회사 금액 아님
const full = { big: "없음", wage: "없음", gift: "없음", retire: "없음" };
const base: AdviceInput = {
  year: 2026, basis: "20261130", unappropriated: 400_000_000, limit: 360_000_000, stateOfIncome: "예상",
  cash: 300_000_000, deposit: 0, minCash: 100_000_000, taxes: [], loans: [], answers: full, health: null, taxBest: null, signals: [],
};

describe("꼭 넣을 값", () => {
  it("네 가지가 비면 모두 보류 까닭으로", () => { expect(missingAnswers({})).toHaveLength(4); });
  it("「있음」이면 금액도 필요", () => {
    expect(missingAnswers({ ...full, big: "있음" })).toEqual(["큰 지출 금액"]);
    expect(missingAnswers({ ...full, retire: "있음", retireAmt: 5 })).toEqual([]);
  });
});

describe("배당·이월·보류 판단", () => {
  it("값이 비면 판단하지 않고 보류", () => {
    const a = adviseDividend({ ...base, answers: {} });
    expect(a).toMatchObject({ verdict: "보류", amount: 0, head: "판단 보류", cashForDividend: null });
    expect(a.missing).toHaveLength(4);
  });
  it("미처분이익잉여금을 모르면 보류", () => {
    expect(adviseDividend({ ...base, unappropriated: null, limit: null }).verdict).toBe("보류");
  });
  it("배당에 쓸 현금 = 현금·예금 − 최소 보유현금 − 지급일까지 낼 세금, 백만 원 단위로 내림", () => {
    const a = adviseDividend({ ...base, taxes: [
      { label: "법인세", date: "20270331", amount: 50_500_000 },
      { label: "지난 것", date: "20261031", amount: 9_000_000 },   // 이미 지난 날
      { label: "중간예납", date: "20270831", amount: 9_000_000 },  // 지급일(4/30) 뒤
    ] });
    expect(a.cashForDividend).toBe(149_500_000);
    expect(a).toMatchObject({ verdict: "배당", amount: 149_000_000, head: "현금배당 149,000,000원 권장" });
    expect(a.reasons[0]).toContain("배당에 쓸 수 있는 현금");
    expect(a.timing).toContain("결산 전이라 미리 보기");
  });
  // 중복 계산 묶음 4(M27): 주주총회 기본 날짜는 신고 일정과 같은 rules.ts agmDay(3/31, 쉬는 날이면 그 전 영업일).
  it("정기 주주총회를 비우면 신고 일정과 같은 날(2029-03-31 토 → 04-02)", () => {
    expect(adviseDividend({ ...base, year: 2028, answers: { ...base.answers, meet: "" } }).timing).toContain("2029-04-02");
  });
  it("세율 15.4% 선이 가장 작으면 그 금액", () => {
    const a = adviseDividend({ ...base, taxBest: 126_000_000 });
    expect(a.amount).toBe(126_000_000);
    expect(a.reasons[0]).toContain("15.4%");
  });
  it("차입금 만기: 연장으로 보면 차감하지 않고 알림, 「아니오」면 차감", () => {
    const loans = [{ name: "운전자금", due: "20270630", amount: 120_000_000 }];
    const keep = adviseDividend({ ...base, loans });
    expect(keep.cashForDividend).toBe(200_000_000);
    expect(keep.reasons.join(" ")).toContain("연장된다고 보고");
    const pay = adviseDividend({ ...base, loans, answers: { ...full, loanExtend: "아니오" } });
    expect(pay.cashForDividend).toBe(80_000_000);
  });
  it("큰 지출·퇴직금 유보는 현금에서 빼고, 퇴직금 유보는 한도에서도 뺀다", () => {
    const a = adviseDividend({ ...base, limit: 150_000_000, answers: { ...full, big: "있음", bigAmt: 20_000_000, retire: "있음", retireAmt: 60_000_000 } });
    expect(a.cashForDividend).toBe(120_000_000);
    expect(a.amount).toBe(90_000_000); // 한도 150 − 60
  });
  it("현금흐름 유형이나 재무 건전성이 주의면 이월", () => {
    const a = adviseDividend({ ...base, health: { name: "차입 의존형", level: "warn", healthLevel: "ok", basis: "1~11월" } });
    expect(a).toMatchObject({ verdict: "이월", amount: 0 });
    expect(a.reasons[0]).toContain("차입 의존형");
  });
  it("함께 본 것에 주의가 있으면 이월", () => {
    expect(adviseDividend({ ...base, signals: [{ level: "warn", name: "매출 흐름", text: "" }] }).verdict).toBe("이월");
  });
  it("쓸 현금이 없으면 이월", () => {
    expect(adviseDividend({ ...base, cash: 100_500_000 }).verdict).toBe("이월");
  });
  it("최소 보유현금을 정하지 않았으면 0원으로 보고 그렇게 알린다", () => {
    const a = adviseDividend({ ...base, minCash: null });
    expect(a.cashForDividend).toBe(300_000_000);
    expect(a.reasons.join(" ")).toContain("최소 보유현금을 정하지 않아");
  });
  it("문장에 일상어(돈·통장·빚)를 쓰지 않는다", () => {
    const a = adviseDividend({ ...base, loans: [{ name: "운전자금", due: "20270630", amount: 1 }], answers: { ...full, gift: "있음", wage: "올림" }, health: { name: "차입 의존형", level: "warn", healthLevel: "ok", basis: "x" } });
    expect([a.head, a.timing, ...a.reasons, ...a.facts.map((f) => f.label)].join(" ")).not.toMatch(/돈|통장|빚/);
  });
});

describe("매출 흐름", () => {
  const l = (date: string, account: string, debit: number, credit: number): JournalLine =>
    ({ date, voucher: date, seq: null, account, accountName: "", debit, credit, tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null }) as unknown as JournalLine;
  const months = (rev: number[]) => rev.map((r, i) => l(`2026${String(i + 6).padStart(2, "0")}15`, "40100", 0, r));
  it("최근 3달이 그 앞 3달보다 30% 넘게 줄면 주의", () => {
    const s = flowSignals(months([100, 100, 100, 60, 60, 60]), null, "20261130");
    expect(s[0]).toMatchObject({ name: "매출 흐름", level: "warn" });
    expect(s[0]!.text).toContain("−40%");
  });
  it("늘면 양호", () => { expect(flowSignals(months([100, 100, 100, 120, 120, 120]), null, "20261130")[0]!.level).toBe("ok"); });
  it("끝난 달이 여섯 달이 안 되면 보류", () => { expect(flowSignals(months([1, 1, 1]), null, "20260831")[0]!.level).toBe("hold"); });
});
