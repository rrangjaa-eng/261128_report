import { describe, it, expect } from "vitest";
import { DIV_QUESTIONS, adviseDividend, flowSignals, missingAnswers, type AdviceInput } from "./divadvice";
import type { JournalLine } from "../calc/journal";

// 손숫자: 실제 회사 금액 아님
const full = { big: "없음", wage: "없음", gift: "없음", retire: "없음" };
const base: AdviceInput = {
  year: 2026, unappropriated: 400_000_000, limit: 360_000_000, stateOfIncome: "예상",
  now: { date: "20261130", balance: 300_000_000, deposit: 0, monthOut: 0, nextEnd: "20261231", out: 0, loans: [], corpOut: 0, debts: [] }, minCash: 100_000_000, taxes: [], loans: [], answers: full, health: null, taxBest: null, signals: [],
};

describe("꼭 넣을 값", () => {
  it("네 가지가 비면 모두 보류 까닭으로", () => { expect(missingAnswers({})).toHaveLength(4); });
  it("「있음」이면 금액도 필요", () => {
    expect(missingAnswers({ ...full, big: "있음" })).toEqual(["큰 지출 금액"]);
    expect(missingAnswers({ ...full, retire: "있음", retireAmt: 5 })).toEqual([]);
  });
});

// 사용자 2026-12-28: 대출 연장 판단은 자금 화면 차입금 표 한 곳에서만 정한다. 같은 것을 결산에서 다시 묻지 않는다.
it("차입금 연장 여부를 결산에서 따로 묻지 않는다", () => {
  expect(DIV_QUESTIONS.filter((q) => /차입금|연장/.test(q.label)).map((q) => q.key)).toEqual([]);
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
  it("차입금 만기: 연장으로 보면 차감하지 않고 알림, 상환 예정이면 차감", () => {
    const loans = [{ trade: "9", name: "운전자금", due: "20270630", amount: 120_000_000, repay: false }], paid = loans.map((l) => ({ ...l, repay: true }));
    const keep = adviseDividend({ ...base, loans });
    expect(keep.cashForDividend).toBe(200_000_000);
    expect(keep.reasons.join(" ")).toContain("연장된다고 보고");
    const pay = adviseDividend({ ...base, loans: paid });
    expect(pay.cashForDividend).toBe(80_000_000);
  });
  it("상환 예정일이 지났는데 잔액이 남아 있으면 아직 나갈 금액으로 보고 차감한다", () => {
    const loans = [{ trade: "9", name: "운전자금", due: "20200101", amount: 120_000_000, repay: true }];
    expect(adviseDividend({ ...base, loans }).cashForDividend).toBe(80_000_000);
    expect(adviseDividend({ ...base, loans: loans.map((l) => ({ ...l, repay: false })) }).cashForDividend).toBe(200_000_000);
  });
  it("큰 지출·퇴직금 유보는 현금에서 빼고, 퇴직금 유보는 한도에서도 뺀다", () => {
    const a = adviseDividend({ ...base, limit: 150_000_000, answers: { ...full, big: "있음", bigAmt: 20_000_000, retire: "있음", retireAmt: 60_000_000 } });
    expect(a.cashForDividend).toBe(120_000_000);
    expect(a.amount).toBe(90_000_000); // 한도 150 − 60
  });
  it("큰 지출의 시기가 지났으면 또 빼지 않고, 시기를 확인하라고 알린다(2026-12-29 문제 분석 4-9)", () => {
    const at = (bigDate: string) => adviseDividend({ ...base, answers: { ...full, big: "있음", bigAmt: 20_000_000, bigDate } });
    expect(at("2026-12-01")).toMatchObject({ cashForDividend: 180_000_000, bigPast: null });
    expect(at("2026-11-30")).toMatchObject({ cashForDividend: 200_000_000, bigPast: "2026-11-30" });
    expect(at("2026-11-30").reasons.join(" ")).toContain("큰 지출의 시기 2026-11-30이 지나 차감하지 않았습니다");
  });
  it("현금흐름 유형은 괜찮고 재무 건전성만 주의면 주의가 나온 항목을 까닭으로 적는다", () => {
    const a = adviseDividend({ ...base, health: { name: "안정형", level: "ok", healthLevel: "warn", warns: ["유동성"], basis: "1~11월" } });
    expect(a.verdict).toBe("이월");
    expect(a.reasons[0]).toContain("유동성");
    expect(a.reasons[0]).not.toContain("안정형");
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
    expect(adviseDividend({ ...base, now: { ...base.now!, balance: 100_500_000 } }).verdict).toBe("이월");
  });
  // 2026-12-24 전수 조사 원인 3: 끝난 달 말 잔액이 아니라 오늘 잔액에서 곧 나갈 금액을 뺀 값으로 판단한다.
  it("오늘 잔액에서 다음 달 말까지 나갈 확실한 출금을 뺀다", () => {
    const a = adviseDividend({ ...base, now: { ...base.now!, date: "20261224", nextEnd: "20270131", out: 120_000_000 } });
    expect(a.cashForDividend).toBe(80_000_000);
    expect(a.facts.map((f) => f.label)).toEqual(expect.arrayContaining(["현금·예금 잔액(2026-12-24, 장부)", "− 2027-01-31까지 나갈 확실한 출금(급여·카드·지급 예정·부가세 등)"]));
  });
  it("행사 전에 미리 받은 선수금 가운데 원가로 나갈 몫을 뺀다. 예정 출금에 이미 든 선급금은 두 번 빼지 않는다", () => {
    const now = { ...base.now!, advance: { total: 90_000_000, cost: 90_000_000, prepaid: 20_000_000, pending: 30_000_000, held: 70_000_000, rows: [] } };
    expect(adviseDividend({ ...base, now }).cashForDividend).toBe(130_000_000);
    expect(adviseDividend({ ...base, now: { ...now, out: 50_000_000 } }).cashForDividend).toBe(110_000_000);
    expect(adviseDividend({ ...base, now }).facts.map((f) => f.label)).toContain("− 선수금 중 행사 원가로 나갈 금액(선수금 × 원가 비율 − 그 행사에 지급한 선급금)");
  });
  it("그 기간 출금에 든 차입금 만기와 법인세는 제 줄에서만 센다(두 번 빼지 않음)", () => {
    const now = { ...base.now!, date: "20270315", balance: 500_000_000, nextEnd: "20270430", out: 200_000_000, loans: [{ trade: "9", amount: 70_000_000 }], corpOut: 50_000_000, debts: [] };
    const taxes = [{ label: "법인세", date: "20270331", amount: 50_000_000 }], loans = [{ trade: "9", name: "운전자금", due: "20270420", amount: 70_000_000, repay: true }];
    // 500 − 최소 100 − 출금 80(= 200 − 70 − 50) − 법인세 50 − 차입금 70
    expect(adviseDividend({ ...base, now, taxes, loans }).cashForDividend).toBe(200_000_000);
    // 납부 일정에 없는 법인세는 출금에 남는다. 배당 지급일 뒤 세금은 제 줄에서 빼지 않으므로 출금에 남긴다.
    expect(adviseDividend({ ...base, now, loans }).cashForDividend).toBe(200_000_000);
    expect(adviseDividend({ ...base, now: { ...now, date: "20270410", nextEnd: "20270531" }, loans, taxes: [{ label: "법인지방소득세", date: "20270520", amount: 50_000_000 }] }).cashForDividend).toBe(200_000_000);
  });
  // 검토 지적: 매달 나누어 갚는 원금은 연장돼도 나가고, 전액 상환으로 볼 때는 만기 금액에 이미 들어 있다.
  it("분할 상환: 연장으로 보면 출금에 남기고, 상환 예정이면 그 차입금의 만기 금액에 들어 있어 한 번만 뺀다", () => {
    const now = { ...base.now!, balance: 500_000_000, out: 60_000_000, loans: [{ trade: "9", amount: 20_000_000 }, { trade: "8", amount: 10_000_000 }] };
    const loans = [{ trade: "9", name: "운전자금", due: "20270630", amount: 120_000_000, repay: false }, { trade: "8", name: "시설자금", due: "20290630", amount: 300_000_000, repay: false }];
    expect(adviseDividend({ ...base, now, loans }).cashForDividend).toBe(340_000_000);                                                      // 500 − 100 − 60
    expect(adviseDividend({ ...base, now, loans: loans.map((l) => ({ ...l, repay: true })) }).cashForDividend).toBe(240_000_000);   // 500 − 100 − (60 − 20) − 120
  });
  it("자금 전망이 아직 없으면 옛 잔액으로 판단하지 않고 보류", () => {
    expect(adviseDividend({ ...base, now: null })).toMatchObject({ verdict: "보류", amount: 0, cashForDividend: null });
  });
  it("최소 보유현금을 정하지 않았으면 0원으로 보고 그렇게 알린다", () => {
    const a = adviseDividend({ ...base, minCash: null });
    expect(a.cashForDividend).toBe(300_000_000);
    expect(a.reasons.join(" ")).toContain("최소 보유현금을 정하지 않아");
  });
  it("문장에 일상어(돈·통장·빚)를 쓰지 않는다", () => {
    const a = adviseDividend({ ...base, loans: [{ trade: "7", name: "운전자금", due: "20270630", amount: 1, repay: false }], answers: { ...full, gift: "있음", wage: "올림" }, health: { name: "차입 의존형", level: "warn", healthLevel: "ok", basis: "x" } });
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

// 다시 검토 지적(2026-12-29): 세금은 다음 해 지급으로, 현금은 적은 날로 세어 둘이 달랐다.
describe("결산하는 해보다 앞선 배당 지급일", () => {
  const taxes = [{ label: "법인세", date: "20270331", amount: 50_000_000 }];
  it("쓰지 않고 다음 해 4월 30일로 보며 그렇게 적는다", () => {
    const a = adviseDividend({ ...base, taxes, answers: { ...full, pay: "2025-04-30" } });
    expect(a.cashForDividend).toBe(adviseDividend({ ...base, taxes }).cashForDividend);
    expect(a.timing).toContain("배당 지급 2027-04-30");
    expect(a.reasons.join(" ")).toContain("2025-04-30");
  });
  it("판단을 보류해도 쓰지 않은 까닭을 적는다", () => {
    const answers = { ...full, pay: "2025-04-30" };
    for (const i of [{ answers: { pay: "2025-04-30" } }, { answers, limit: null }, { answers, now: null }]) expect(adviseDividend({ ...base, ...i } as AdviceInput)).toMatchObject({ verdict: "보류", reasons: [expect.any(String), expect.stringContaining("2025-04-30")] });
  });
  it("맞는 날은 그대로 쓴다", () => {
    const a = adviseDividend({ ...base, taxes, answers: { ...full, pay: "2027-03-20" } });
    expect(a.cashForDividend).toBe(200_000_000);
    expect(a.timing).toContain("배당 지급 2027-03-20");
  });
});
