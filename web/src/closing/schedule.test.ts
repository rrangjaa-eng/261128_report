import { describe, it, expect } from "vitest";
import { howText } from "../calc/how";
import { corpTaxNotInPlan, corpTaxSchedule, taxToPay, taxForReport, taxStatus, priorTaxSchedule, settledInterim, settledTax } from "./schedule";
import type { TaxEstimate } from "./corptax";
import type { JournalLine } from "../calc/journal";
import type { PlanItem } from "../calc/cashflow";
import { linkPlanToJournal } from "../calc/keys";

const e = { afterCredits: 20_000_000, nong: 1_000_000, prepaid: 6_000_000, local: 3_000_000, computed: 30_000_000 } as TaxEstimate;

describe("법인세 납부 일정", () => {
  it("중간예납(작년 총부담 − 원천의 절반), 다음 해 3/31 법인세, 4/30 지방소득세, 다음 해 중간예납", () => {
    const s = corpTaxSchedule(2026, e, { total: 11_000_000, paid: 1_000_000 }, null, "20261201");
    expect(s.map((x) => [x.date, x.amount, x.paid])).toEqual([
      // 확정 = 20,000,000 + 1,000,000 − 선납 6,000,000 − 장부에 없는 중간예납 5,000,000. 다음 중간예납 = (20,000,000 − 원천 6,000,000) × 6/12
      ["20260831", 5_000_000, false], ["20270331", 10_000_000, false], ["20270430", 3_000_000, false], ["20270831", 7_000_000, false],
    ]);
  });
  it("낼 금액은 10원 아래 버림(국고금관리법 47조, 법인세·농어촌특별세 따로): 중간예납·확정 신고·다음 해 중간예납", () => {
    const odd = { ...e, afterCredits: 20_000_005, nong: 1_000_007 } as TaxEstimate;
    const s = corpTaxSchedule(2026, odd, { total: 11_000_000, paid: 1_000_000 }, null, "20261201");
    // 확정 = (20,000,005 − 6,000,000 − 5,000,000 → 9,000,000) + (1,000,007 → 1,000,000). 다음 중간예납 = 7,000,002 → 7,000,000
    expect(s.map((x) => [x.date, x.amount])).toEqual([["20260831", 5_000_000], ["20270331", 10_000_000], ["20270430", 3_000_000], ["20270831", 7_000_000]]);
    const back = corpTaxSchedule(2026, { ...odd, prepaid: 30_000_005, nong: 0 } as TaxEstimate, null, null, "20261201");
    expect(back.find((x) => x.id === "tax:corp:final:2026")).toMatchObject({ direction: "in", amount: 10_000_000 });   // 환급도 10원 아래 버림
  });
  // 코덱스 검토 H04: 장부에 없는 예상 중간예납을 확정 신고에서도 빼고, 다음 해 원천징수 추정에는 장부의 중간예납만 뺀다.
  it.each([2027, 2028, 2030])("%i년: 중간예납이 장부에 있으면 선납세금에 들어 있으니 다시 빼지 않는다", (Y) => {
    const booked = [{ date: `${Y}0828`, voucher: "1", seq: 1, account: "13600", accountName: "", debit: 5_000_000, credit: 0, tradeCode: "T1", tradeName: "", remark: "" } as never];
    const ee = { ...e, prepaid: 11_000_000 } as TaxEstimate;   // 원천 6,000,000 + 장부 중간예납 5,000,000
    const s = corpTaxSchedule(Y, ee, { total: 11_000_000, paid: 1_000_000 }, null, `${Y}1201`, booked);
    expect(s.find((x) => x.id === `tax:corp:final:${Y}`)!.amount).toBe(10_000_000);
    expect(s.find((x) => x.id === `tax:corp:interim:${Y + 1}`)!.amount).toBe(7_000_000);
    // 장부에 없으면 같은 답이 나와야 한다(선납 6,000,000 + 예상 5,000,000)
    const t = corpTaxSchedule(Y, e, { total: 11_000_000, paid: 1_000_000 }, null, `${Y}0701`);
    expect(t.find((x) => x.id === `tax:corp:final:${Y}`)!.amount).toBe(10_000_000);
    expect(howText(t.find((x) => x.id === `tax:corp:final:${Y}`)!.how)).toMatch(/중간예납 [\d,]+원 장부에 아직 없는 것/);
    expect(t.find((x) => x.id === `tax:corp:interim:${Y + 1}`)!.amount).toBe(7_000_000);
  });
  // 장부 선납세금의 원천징수에는 법인세와 지방소득세(법인세의 10%) 몫이 함께 들어 있다. 합계는 그대로 두고 세금별로 가른다.
  it.each([2027, 2030])("%i년: 원천징수 선납세금을 법인세와 지방소득세로 갈라 각각 뺀다", (Y) => {
    const s = corpTaxSchedule(Y, { ...e, prepaid: 110_000 } as TaxEstimate, null, null, `${Y}0701`,
      [["B1", 100_000], ["B2", 10_000]].map(([t, n]) => ({ date: `${Y}0620`, voucher: "1", seq: 1, account: "13600", accountName: "", debit: n, credit: 0, tradeCode: t, tradeName: "", remark: "" }) as never));
    const amt = (id: string) => s.find((x) => x.id === `tax:corp:${id}`)!.amount;
    expect([amt(`final:${Y}`), amt(`local:${Y}`)]).toEqual([20_900_000, 2_990_000]);   // 선납 110,000 = 법인세 100,000 + 지방소득세 10,000
    expect(amt(`interim:${Y + 1}`)).toBe(9_950_000);   // (20,000,000 − 100,000) × 6/12
    const loss = corpTaxSchedule(Y, { ...e, afterCredits: 0, nong: 0, computed: 0, local: 0, prepaid: 110_000 } as TaxEstimate, null, null, `${Y}0701`,
      [["B1", 100_000], ["B2", 10_000]].map(([t, n]) => ({ date: `${Y}0620`, voucher: "1", seq: 1, account: "13600", accountName: "", debit: n, credit: 0, tradeCode: t, tradeName: "", remark: "" }) as never));
    expect(loss.map((x) => [x.label, x.direction, x.amount])).toEqual([[`법인세 ${Y} 환급(확정 신고)`, "in", 100_000], [`법인지방소득세 ${Y} 환급(확정 신고)`, "in", 10_000]]);
  });
  it("50만 원 미만 중간예납은 없다", () => {
    expect(corpTaxSchedule(2026, { ...e, afterCredits: 6_500_000 }, null, null, "20261201").map((x) => x.id)).toEqual(["tax:corp:final:2026", "tax:corp:local:2026"]);
  });
});

import { corpTaxPaid } from "./schedule";

// 손숫자: 실제 회사 금액 아님
const jl = (date: string, account: string, debit: number, tradeCode: string): JournalLine =>
  ({ date, voucher: `${date}-1`, seq: 1, account, accountName: "", debit, credit: 0, tradeCode, tradeName: "", remark: "" } as unknown as JournalLine);

describe("장부의 실제 납부로 보는 법인세", () => {
  const lines = [
    jl("20260320", "26100", 9_000_000, "T1"), jl("20260320", "26100", 900_000, "T2"),
    jl("20260825", "13600", 5_000_000, "T1"), jl("20260919", "13600", 9_480, "B1"),
  ];
  it("이자 원천징수 같은 작은 선납세금은 중간예납으로 보지 않는다", () => {
    const only = corpTaxSchedule(2026, e, { total: 11_000_000, paid: 1_000_000 }, null, "20260801", [jl("20260919", "13600", 9_480, "B1")]);
    expect(only[0]).toMatchObject({ date: "20260831", amount: 5_000_000, paid: false });
  });
  it("미래 전표는 실제 납부 전까지 낼 돈에 남긴다", () => {
    const s = corpTaxSchedule(2026, e, { total: 20_000_000, paid: 0 }, null, "20260801", lines);
    expect(s[0]).toMatchObject({ date: "20260831", amount: 5_000_000, paid: false });
    expect(taxToPay(s)).toContain(s[0]);
    expect(howText(s[0]!.how)).toContain("장부 선납세금");
  });
  it("법인세와 지방소득세를 납부처 코드로 가르고 작년 신고서 값과 견준다", () => {
    const p = corpTaxPaid(2026, lines, [], { total: 10_000_000, nong: 0, paid: 1_000_000, local: 1_000_000 }, "20261231");
    expect(p.map((x) => [x.date, x.kind, x.forYear, x.amount, x.expected])).toEqual([
      ["20260320", "법인세", 2025, 9_000_000, 9_000_000], ["20260320", "법인지방소득세", 2025, 900_000, 900_000],
      ["20260825", "법인세 중간예납", 2026, 5_000_000, 4_500_000],
    ]);
  });
  it("지방소득세는 미리 뗀 지방소득세(기납부세액의 10%, 10원 아래 버림)를 빼고 견준다", () => {
    const local = (paid: number | undefined) => corpTaxPaid(2026, lines, [], { total: 10_000_000, paid, local: 1_001_237 }, "20261231").find((x) => x.kind === "법인지방소득세")!;
    expect(local(12_390).expected).toBe(1_000_007);   // 1,001,237 − 1,230(12,390 × 10% = 1,239 → 10원 아래 버림)
    expect(howText(local(12_390).how)).toContain("− 미리 뗀 지방소득세 1,230원");
    expect(local(undefined).expected).toBe(1_001_237);   // 미리 뗀 세금 칸이 비면 신고서 값 그대로
    expect(howText(local(undefined).how)).not.toContain("미리 뗀");
    const prev = [jl("20250620", "13600", 100_000, "B1"), jl("20250620", "13600", 10_000, "B2")];
    expect(corpTaxPaid(2026, lines, prev, { total: 10_000_000, local: 1_001_237 }, "20261231").find((x) => x.kind === "법인지방소득세")!.expected).toBe(1_001_237);
  });
  // 신고서의 기납부세액에는 원천징수와 작년에 낸 중간예납이 함께 들어 있다. 중간예납은 지방소득세를 미리 뗀 것이 아니고, 올해 중간예납 계산에서도 빼지 않는다.
  it.each([2027, 2028, 2029, 2030])("%i년: 기납부세액에 작년 중간예납이 들어 있으면 원천징수만 갈라 지방소득세와 올해 중간예납을 견준다", (y) => {
    // 작년 장부: 원천징수 법인세 3건 1,239씩(3,717)과 건별로 10원 아래를 버린 지방소득세 120씩(360, 합계로 한 번에 세면 370), 8월 중간예납 5,000,000
    const prev = ["0320", "0620", "1220"].flatMap((d) => [jl(`${y - 1}${d}`, "13600", 1_239, "B1"), jl(`${y - 1}${d}`, "13600", 120, "B2")]).concat(jl(`${y - 1}0828`, "13600", 5_000_000, "T1"));
    const now = [jl(`${y}0320`, "26100", 4_996_283, "T1"), jl(`${y}0320`, "26100", 999_640, "T2"), jl(`${y}0828`, "13600", 4_998_141, "T1")];
    const p = corpTaxPaid(y, now, prev, { total: 10_000_000, nong: 0, paid: 5_003_717, local: 1_000_000 }, `${y}1231`);
    expect(p.map((x) => [x.kind, x.amount, x.expected])).toEqual([
      ["법인세", 4_996_283, 4_996_283], ["법인지방소득세", 999_640, 999_640], ["법인세 중간예납", 4_998_141, 4_998_141],
    ]);
  });
  it("작년 장부의 선납세금이 신고서와 이어지지 않으면 미리 뗀 지방소득세를 비율로 센다", () => {
    const p = corpTaxPaid(2027, [jl("20270320", "26100", 1, "T2")], [jl("20260320", "13600", 900_000, "B1")], { total: 10_000_000, paid: 20_000, local: 1_000_000 }, "20271231");
    expect(p.map((x) => x.expected)).toContain(9_980_000);
    const q = corpTaxPaid(2027, [jl("20270430", "26100", 1, "T2")], [jl("20260320", "13600", 900_000, "B1")], { total: 10_000_000, paid: 20_000, local: 1_000_000 }, "20271231");
    expect(q.map((x) => x.expected)).toEqual([998_000]);
  });
  it.each([2027, 2030])("%i년: 작년 분개장이 없으면 기납부세액에 중간예납이 들어 있는지 몰라 틀린 값으로 견주지 않는다", (y) => {
    const now = [jl(`${y}0320`, "26100", 4_996_283, "T1"), jl(`${y}0320`, "26100", 999_640, "T2"), jl(`${y}0828`, "13600", 4_998_141, "T1")];
    const run = (paid: number) => corpTaxPaid(y, now, null, { total: 10_000_000, nong: 0, paid, local: 1_000_000 }, `${y}1231`);
    expect(run(5_003_717).map((x) => [x.kind, x.expected])).toEqual([["법인세", 4_996_283], ["법인지방소득세", null], ["법인세 중간예납", null]]);
    for (const x of run(5_003_717).slice(1)) expect(howText(x.how)).toContain("작년 분개장이 없어");
    // 중간예납 최소 금액보다 적으면 중간예납이 들어 있을 수 없으니 모두 원천징수다.
    expect(run(17_000).map((x) => x.expected)).toEqual([9_983_000, 998_300, 4_991_500]);
  });
  it.each([2027, 2030])("%i년: 8~10월에 크게 뗀 이자 원천징수(같은 날 지방소득세 짝이 있음)는 중간예납으로 보지 않는다", (y) => {
    const prev = [jl(`${y - 1}0828`, "13600", 5_000_000, "T1"), jl(`${y - 1}0920`, "13600", 700_000, "B1"), jl(`${y - 1}0920`, "13600", 70_000, "B2")];
    const now = [jl(`${y}0828`, "13600", 4_650_000, "T1"), jl(`${y}0920`, "13600", 700_000, "B1"), jl(`${y}0920`, "13600", 70_000, "B2")];
    const p = corpTaxPaid(y, now, prev, { total: 10_000_000, paid: 5_700_000, local: 1_000_000 }, `${y}1231`);
    expect(p.map((x) => [x.kind, x.amount, x.expected])).toEqual([["법인세 중간예납", 4_650_000, 4_650_000]]);
  });
  it("작년 신고서가 없으면 견줄 값 없이 실제만", () => {
    expect(corpTaxPaid(2026, lines, [], null, "20261231").every((x) => x.expected === null)).toBe(true);
  });
  // 중복 계산 묶음 4(H7): 1~5월 납부 가르기는 한 곳. 1~5월엔 그해 중간예납이 아직 없으니 작년 중간예납 납부처(세무서)로, 그것도 없으면 날짜로.
  it("1~5월(그해 중간예납 전 ): 작년 중간예납 납부처로 가르고, 결산 일정의 「낸 작년 세금」과 같은 줄·같은 값", () => {
    const prev = [jl("20250828", "13600", 4_000_000, "T1")];
    const p = corpTaxPaid(2026, lines.slice(0, 2), prev, null, "20260531");
    expect(p.map((x) => [x.kind, x.amount])).toEqual([["법인세", 9_000_000], ["법인지방소득세", 900_000]]);
  });
  it("세무서를 모르면 날짜로(법인세 기한까지 낸 것은 법인세, 쉬는 날이면 다음 영업일), 「날짜로 가름」 표시", () => {
    const p = corpTaxPaid(2029, [jl("20290402", "26100", 10, "X"), jl("20290430", "26100", 3, "Y")], [], null, "20290630");
    expect(p.map((x) => [x.kind, x.amount, x.byDate])).toEqual([["법인세", 10, true], ["법인지방소득세", 3, true]]);
  });
  it("세무서를 모르고 법인세를 나눠 냈으면 기한 뒤에 낸 것도 같은 곳이면 법인세(분납)", () => {
    const paid = (xs: ReturnType<typeof jl>[]) => corpTaxPaid(2027, xs, [], null, "20270531").map((x) => [x.kind, x.amount]);
    const corp1 = jl("20270331", "26100", 10, "X"), corp2 = jl("20270430", "26100", 9, "X");
    // 지방소득세를 4월에 / 3월에 법인세와 함께
    expect(paid([corp1, corp2, jl("20270430", "26100", 2, "Y")])).toEqual([["법인세", 10], ["법인세", 9], ["법인지방소득세", 2]]);
    expect(paid([corp1, jl("20270331", "26100", 2, "Y"), corp2])).toEqual([["법인세", 10], ["법인지방소득세", 2], ["법인세", 9]]);
    // 낸 곳이 안 적힌 전표가 있으면 금액으로 견줄 수 없어 날짜로
    expect(paid([jl("20270331", "26100", 10, ""), jl("20270331", "26100", 1, "Y"), jl("20270430", "26100", 1, "Y")])).toEqual([["법인세", 10], ["법인세", 1], ["법인지방소득세", 1]]);
    // 지방소득세까지 나눠 냈어도
    expect(paid([corp1, jl("20270331", "26100", 1, "Y"), corp2, jl("20270430", "26100", 1, "Y")])).toEqual([["법인세", 10], ["법인지방소득세", 1], ["법인세", 9], ["법인지방소득세", 1]]);
  });
  it("오늘 뒤 날짜 전표는 아직 낸 것이 아님", () => {
    expect(corpTaxPaid(2027, [jl("20270320", "26100", 10, "")], [], null, "20270310")).toEqual([]);
    expect(corpTaxPaid(2027, [jl("20270610", "26100", 99, "")], [], null, "20270630")).toEqual([]);   // 6월부터는 작년 세금 납부가 아님
  });
});

describe("중간예납 분납(10월)", () => {
  // 중소기업은 중간예납을 2개월 안(10/31까지) 나눠 낼 수 있다(법인세법 64조②). 10월에 낸 몫도 중간예납이다.
  it.each([2027, 2028, 2029, 2030])("%i년 8월·10월에 나눠 낸 중간예납을 모두 센다", (y) => {
    const ls = [jl(`${y}0828`, "13600", 3_000_000, "T1"), jl(`${y}1030`, "13600", 2_000_000, "T1")];
    const p = corpTaxPaid(y, ls, [], null, `${y}1231`).filter((x) => x.kind === "법인세 중간예납");
    expect(p.map((x) => x.amount)).toEqual([3_000_000, 2_000_000]);
    const s = corpTaxSchedule(y, e, { total: 20_000_000, paid: 0 }, null, `${y}1101`, ls);
    expect(s[0]).toMatchObject({ amount: 5_000_000, paid: true });
  });
});

describe("중간예납 분납의 작은 둘째 몫", () => {
  it.each([2027, 2030])("%i년 10월에 같은 납부처로 낸 작은 몫도 넣고, 다른 곳의 작은 선납세금은 뺀다", (y) => {
    const ls = [jl(`${y}0828`, "13600", 10_000_000, "T1"), jl(`${y}1030`, "13600", 300_000, "T1"), jl(`${y}1015`, "13600", 9_480, "B1")];
    expect(corpTaxPaid(y, ls, [], null, `${y}1231`).filter((x) => x.kind === "법인세 중간예납").map((x) => x.amount)).toEqual([10_000_000, 300_000]);
  });
});

// 땜빵 조사 묶음 5: 확정 신고 법인세가 음수(환급)면 0으로 잘라 지웠다 — 법인세 표는 환급세액을 보이는데 일정은 아무것도 없었다.
describe("법인세 환급", () => {
  it.each([2026, 2027, 2030])("%i년: 선납세금이 더 많으면 확정 신고 줄을 환급(받을 돈)으로 남긴다", (Y) => {
    const ee = { ...e, prepaid: 25_000_000 } as TaxEstimate;
    const s = corpTaxSchedule(Y, ee, null, null, `${Y}1201`);
    const f = s.find((x) => x.id === `tax:corp:final:${Y}`)!;
    expect(f).toMatchObject({ direction: "in", amount: 4_000_000, date: `${Y + 1}0331` });
    expect(f.label).toContain("환급");
    // 지방소득세는 따로 낸다
    expect(s.find((x) => x.id === `tax:corp:local:${Y}`)).toMatchObject({ direction: "out", amount: 3_000_000 });
    // 낼 세금으로 쓰는 곳(배당 판단·30일 안에 낼 세금)은 환급을 빼고 본다
    expect(taxToPay(s).map((x) => x.id)).toEqual([`tax:corp:local:${Y}`]);
  });
});

describe("법인세 기한이 쉬는 날이면 다음 영업일(연도 넘어갈 때 점검 라)", () => {
  it("2028년 법인세(2029-03-31 토) → 04-02, 2030 중간예납(08-31 토) → 09-02", () => {
    const s = corpTaxSchedule(2028, e, null, null, "20281201");
    expect(s.find((x) => x.id === "tax:corp:final:2028")!.date).toBe("20290402");
    const t = corpTaxSchedule(2029, e, null, null, "20291201");
    expect(t.find((x) => x.id === "tax:corp:interim:2030")!.date).toBe("20300902");
  });
});

it("같은 해 중간예납의 과거·미래 전표가 섞이면 남은 금액만 예상하고 전액 납부 뒤에는 제외", () => {
  const rows = [jl("20260820", "13600", 3_000_000, "T1"), jl("20260828", "13600", 2_000_000, "T1")];
  const schedule = (d: string) => corpTaxSchedule(2026, e, null, null, d, rows);
  const on = schedule("20260825");
  expect(taxToPay(on)[0]).toMatchObject({ id: "tax:corp:interim:2026", amount: 2_000_000, paid: false });
  expect(schedule("20260828")[0]).toMatchObject({ amount: 5_000_000, paid: true });
  expect(on.slice(1)).toEqual(schedule("20260828").slice(1));
});

it("보고에는 환급 안내도 남기고, 배당·납부 목록에는 미납 예정 출금만 넣는다", () => {
  const due = corpTaxSchedule(2026, e, null, null, "20270331")[0]!;
  const rows = [due, { ...due, overdue: true }, { ...due, paid: true, overdue: true },
    { ...due, paid: true, overdue: true, manual: true }, { ...due, direction: "in" as const }];
  expect(rows.map((x) => [taxStatus(x).label, taxStatus(x).confirm])).toEqual([
    ["납부 예정", true], ["납부 확인 필요", true], ["납부 완료", null], ["납부 완료(직접 확인)", false], ["환급 예정", null],
  ]);
  expect(taxForReport(rows)).toEqual([due, rows[4]]);
  expect(taxToPay(rows)).toEqual([due]);
  expect(taxToPay([{ paid: false }, { paid: true }])).toEqual([{ paid: false }]);
});

it("작년 세금은 세목별 잔액으로 바꾸고 완납 시 원금 표시, 환급은 유지한다", () => {
  const rows = corpTaxSchedule(2026, e, null, null, "20270501");
  const payments = [
    { kind: "법인세" as const, amount: 4_000_000 }, { kind: "법인세" as const, amount: 1_000_000 },
    { kind: "법인지방소득세" as const, amount: 3_000_000 },
  ];
  const prior = priorTaxSchedule(2026, rows.map((x) => ({ ...x, paid: true, manual: true })), payments);
  expect(prior.map((x) => [x.amount, x.paid, x.manual])).toEqual([[10_000_000, false, false], [3_000_000, true, false]]);
  const refund = { ...rows[0]!, direction: "in" as const };
  expect(priorTaxSchedule(2026, [refund], payments)).toEqual([refund]);
});

it("법인세 납부처를 코드 앞의 0과 무관하게 구별한다", () => {
  const prev = [jl("20250831","13600",2_000_000,"1")];
  expect(corpTaxPaid(2026,[jl("20260310","26100",300_000,"0001")],prev,null,"20260331")[0].kind).toBe("법인세");
});
it("같은 납부처의 소액 분납도 앞의 0과 무관하게 합산한다", () => {
  const rows = [jl("20260831","13600",2_000_000,"1"),jl("20261020","13600",1_000,"0001")];
  expect(corpTaxPaid(2026,rows,[],null,"20261231").map(x=>x.amount)).toEqual([2_000_000,1_000]);
});

// PR 351 검토 지적: 자금계획에 이미 있는 법인세를 결산 일정이 한 번 더 더해 예상 출금이 두 배가 되던 것.
describe("자금계획에 이미 있는 법인세는 결산 일정에서 더하지 않는다", () => {
  const jl = (date: string, voucher: string, account: string, debit: number, credit: number, tradeCode = "") => ({ date, voucher, account, accountName: "", debit, credit, tradeCode, tradeName: "", remark: "" }) as unknown as JournalLine;
  // 납부처 60 = 세무서(작년 8월 중간예납을 낸 곳), 70 = 구청
  const paidInterim = [jl("20260831", "5", "13600", 5_000_000, 0, "60"), jl("20260831", "5", "10300", 0, 5_000_000)];
  const book = [...paidInterim,
    jl("20270320", "31", "99800", 7_000_000, 0), jl("20270320", "31", "26100", 0, 4_000_000, "60"), jl("20270320", "31", "26100", 0, 3_000_000, "60"),
    jl("20270320", "32", "99800", 900_000, 0), jl("20270320", "32", "26100", 0, 900_000, "70")];
  const plan = (id: string, date: string, amount: number, tradeCode: string, origin = "") => ({ id, date, direction: "out", amount, tradeCode, tradeName: "", remark: origin && `매입 - ${tradeCode.padStart(10, "0")}-${origin}01--가상` }) as unknown as PlanItem;
  const ev = (id: string, date: string) => ({ id: `tax:corp:${id}`, date, direction: "out" as const, amount: id.startsWith("local") ? 900_000 : 7_000_000, source: "tax" as const, label: id });
  const fin = ev("final:2026", "20270331"), local = ev("local:2026", "20270430");
  const left = (ps: PlanItem[], lines = book, evs = [fin, local]) => { const r = corpTaxNotInPlan(evs, ps, linkPlanToJournal(ps, lines), lines); return [r.events.map((x) => x.id), [...r.planIds]]; };
  it("같은 달 법인세 지급이 계획에 있으면 그 금액을 쓴다", () => {
    expect(left([plan("a", "20270331", 4_000_000, "60", "20270320")])).toEqual([[local.id], ["a"]]);
    expect(left([])).toEqual([[fin.id, local.id], []]);
  });
  it("4월에 나누어 낼 법인세 둘째 몫은 지방소득세가 아니다", () => {
    expect(left([plan("a", "20270331", 4_000_000, "60", "20270320"), plan("b", "20270430", 3_000_000, "60", "20270320")])).toEqual([[local.id], ["a", "b"]]);
    expect(left([plan("c", "20270430", 900_000, "70", "20270320")])).toEqual([[fin.id], ["c"]]);
  });
  it("세무서를 모를 때도 법인세 지급 하나가 같은 달 지방소득세 일정까지 지우지 않는다", () => {
    // 2028년 귀속: 법인세 기한이 휴일로 4/2, 지방소득세 4/30
    const lines = book.slice(paidInterim.length), evs = [ev("final:2028", "20290402"), ev("local:2028", "20290430")];
    expect(left([plan("a", "20290402", 4_000_000, "60", "20270320")], lines, evs)).toEqual([["tax:corp:local:2028"], ["a"]]);
    expect(left([plan("a", "20290402", 4_000_000, "60", "20270320"), plan("b", "20290430", 3_000_000, "60", "20270320")], lines, evs)[0]).toEqual(["tax:corp:local:2028"]);
    expect(left([plan("a", "20290402", 4_000_000, "60", "20270320"), plan("c", "20290430", 900_000, "70", "20270320")], lines, evs)[0]).toEqual([]);
  });
  it("지방소득세를 법인세 기한 가까이 일찍 내도 법인세 일정은 남긴다(세무서를 장부로 알든 모르든)", () => {
    const early = plan("c", "20270331", 900_000, "70", "20270320"), corp = plan("a", "20270331", 4_000_000, "60", "20270320"), rest = plan("b", "20270430", 3_000_000, "60", "20270320");
    for (const lines of [book, book.slice(paidInterim.length)]) {
      expect(left([early], lines)).toEqual([[fin.id], ["c"]]);
      expect(left([early, corp, rest], lines)[0]).toEqual([]);
      expect(left([corp, rest], lines)[0]).toEqual([local.id]);
    }
  });
  it("원전표를 모르는 줄은 세무서 지급이고 기한과 7일 안일 때만 법인세로 본다", () => {
    expect(left([plan("a", "20270330", 4_000_000, "60")])).toEqual([[local.id], ["a"]]);
    expect(left([plan("a", "20270310", 4_000_000, "60")])[0]).toEqual([fin.id, local.id]);
    expect(left([plan("a", "20270330", 4_000_000, "99")])[0]).toEqual([fin.id, local.id]);
  });
  it("중간예납(선납세금 차변)을 미지급으로 잡아 둔 계획도 알아본다", () => {
    const lines = [jl("20270820", "8", "13600", 5_000_000, 0, "60"), jl("20270820", "8", "25300", 0, 5_000_000, "60")];
    expect(left([plan("a", "20270831", 5_000_000, "60", "20270820")], lines, [ev("interim:2027", "20270831")])).toEqual([[], ["a"]]);
  });
});

// 사용자 카드 2026-12-29 「확정 금액으로, 예상은 옆에」: 결산 전표가 장부에 들어오면 일정의 기준은 장부의 확정 세액.
describe("장부에 확정된 작년 세금", () => {
  const jl = (date: string, voucher: string, account: string, debit: number, credit: number, tradeCode = "") => ({ date, voucher, account, accountName: "", debit, credit, tradeCode, tradeName: "", remark: "" }) as unknown as JournalLine;
  const close = [jl("20261231", "9", "99800", 9_900_000, 0), jl("20261231", "9", "13600", 0, 500_000, "60"), jl("20261231", "9", "26100", 0, 8_500_000, "060"), jl("20261231", "9", "26100", 0, 900_000, "70")];
  const vat = [jl("20260930", "3", "25500", 7_000_000, 0), jl("20260930", "3", "26100", 0, 7_000_000, "60")];   // 부가세 정리는 법인세가 아님
  const interim = [jl("20260831", "5", "13600", 5_000_000, 0, "60")];
  const rows = corpTaxSchedule(2026, e, null, null, "20270320").filter((x) => !x.id.includes("interim"));   // 예상 15,000,000 · 3,000,000
  it("법인세 비용과 같은 전표의 미지급세금만 세고, 중간예납을 낸 곳이 법인세", () => {
    expect(settledTax(2026, [...interim, ...vat, ...close], [], "20270320")).toMatchObject({ final: 8_500_000, local: 900_000 });
    expect(settledTax(2026, close, [], "20270320")).toMatchObject({ final: 8_500_000, local: 900_000 });   // 납부처를 몰라도 큰 쪽이 법인세
    expect(settledTax(2026, vat, [], "20270320")).toBeNull();
    expect(settledTax(2026, [], close.map((l) => ({ ...l, date: "20270320" })), "20270319")).toBeNull();   // 아직 오지 않은 날의 전표
    expect(settledTax(2026, [], close.map((l) => ({ ...l, date: "20270320" })), "20270320")).toMatchObject({ final: 8_500_000, local: 900_000 });
  });
  it("납부 전표에 끝수를 법인세 비용으로 함께 적어도 확정 세액은 그대로다", () => {
    const pay = [jl("20270331", "7", "26100", 4_000_000, 0, "60"), jl("20270331", "7", "99800", 1_000, 0), jl("20270331", "7", "10300", 0, 4_001_000)];
    const local = [jl("20270430", "8", "26100", 900_000, 0, "70"), jl("20270430", "8", "99800", 10, 0), jl("20270430", "8", "10300", 0, 900_010)];
    expect(settledTax(2026, [...interim, ...close], [...pay, ...local], "20270430")).toMatchObject({ final: 8_500_000, local: 900_000, date: "20261231" });
  });
  it("그해 1~5월에 넣은 앞 해 세금은 그해 몫이 아니다", () => {
    const early = [jl("20260320", "2", "99800", 5_000_000, 0), jl("20260320", "2", "26100", 0, 4_500_000, "60"), jl("20260320", "2", "26100", 0, 500_000, "70")];
    expect(settledTax(2026, early, [], "20270115")).toBeNull();
    expect(settledTax(2026, [...early, ...interim, ...close], [], "20270115")).toMatchObject({ final: 8_500_000, local: 900_000 });
  });
  it("다음 해 중간예납은 확정 세액에서 센다: (확정 + 낸 중간예납 − 농어촌특별세)의 절반", () => {
    const row = { ...rows[0]!, id: "tax:corp:interim:2027", amount: 20_000_000 };
    const book = settledTax(2026, [...interim, ...close], [], "20270320");
    expect(settledInterim(2026, row, book, [...interim, ...close], 500_000)).toMatchObject({ amount: 6_500_000, estimate: 20_000_000 });
    expect(settledInterim(2026, row, null, close, 0)).toBe(row);
    // 예상으로는 최소 금액에 못 미쳐 줄이 없던 해도 확정 세액에서 센 금액이 최소를 넘으면 줄이 생긴다
    expect(settledInterim(2026, undefined, book, [...interim, ...close], 500_000)).toMatchObject({ id: "tax:corp:interim:2027", amount: 6_500_000, estimate: 0, paid: false, date: "20270831", basis: "rough" });
    expect(settledInterim(2026, undefined, { final: 300_000, local: 30_000, date: "20261231" }, [], 0)).toBeNull();
    expect(settledInterim(2026, undefined, null, [], 0)).toBeNull();
  });
  it("한 곳으로만 적혀 법인세와 지방소득세를 가를 수 없으면 예상을 그대로 둔다", () => {
    expect(settledTax(2026, [...interim, ...close.slice(0, 3)], [], "20270320")).toBeNull();
  });
  it("일정은 확정 금액, 예상은 옆에. 확정만큼 냈으면 남는 것이 없다", () => {
    const book = settledTax(2026, close, [], "20270320");
    const due = priorTaxSchedule(2026, rows, [], book, "20270320");
    expect(due.map((x) => [x.id, x.amount, x.estimate, x.basis])).toEqual([["tax:corp:final:2026", 8_500_000, 15_000_000, undefined], ["tax:corp:local:2026", 900_000, 3_000_000, undefined]]);
    const paid = priorTaxSchedule(2026, rows, [{ kind: "법인세", amount: 8_500_000 }, { kind: "법인지방소득세", amount: 400_000 }], book, "20270320");
    expect(paid.map((x) => [x.amount, x.paid])).toEqual([[8_500_000, true], [500_000, false]]);
  });
  it("환급이나 0원으로 예상했어도 확정 세액이 있으면 낼 세금으로 보인다", () => {
    const back = [{ ...rows[0]!, direction: "in" as const, amount: 1_000_000 }];
    expect(priorTaxSchedule(2026, back, [], settledTax(2026, close, [], "20270320"), "20270320").map((x) => [x.id, x.direction, x.amount, x.estimate])).toEqual([["tax:corp:final:2026", "out", 8_500_000, -1_000_000], ["tax:corp:local:2026", "out", 900_000, 0]]);
  });
});

describe("중간예납을 낸 곳을 모를 때 낸 세금 가르기", () => {
  const pay = (date: string, debit: number, tradeCode: string) => ({ date, voucher: "1", account: "26100", accountName: "", debit, credit: 0, tradeCode, tradeName: "", remark: "" }) as unknown as JournalLine;
  it("두 곳에 냈으면 큰 쪽이 법인세(확정 세액을 가르는 규칙과 같음)", () => {
    const got = corpTaxPaid(2027, [pay("20270320", 8_500_000, "60"), pay("20270320", 900_000, "70")], null, null, "20270401");
    expect(got.map((x) => [x.kind, x.amount])).toEqual([["법인세", 8_500_000], ["법인지방소득세", 900_000]]);
  });
  it("한 곳에만 냈으면 법인세 기한으로 가른다", () => {
    expect(corpTaxPaid(2027, [pay("20270420", 900_000, "70")], null, null, "20270501")[0]!.kind).toBe("법인지방소득세");
  });
});
