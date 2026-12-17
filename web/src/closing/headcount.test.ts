import { describe, it, expect } from "vitest";
import { headcountOf, hireCredit, perHead, staffPayOf } from "./headcount";
import type { JournalLine } from "../calc/journal";

// 손자료: 실제 회사·사원 아님
const w = (date: string, empCode: string | undefined, account = "80200"): JournalLine =>
  ({ date, voucher: date, seq: null, account, accountName: "", debit: 3_000_000, credit: 0, tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null, ...(empCode ? { empCode } : {}) }) as unknown as JournalLine;

describe("상시근로자 수", () => {
  const lines = [w("20260125", "0001"), w("20260125", "0002"), w("20260125", "0003"), w("20260225", "0001"), w("20260225", "0002"), w("20260225", "0003"), w("20260225", "0004"),
    w("20260225", "0009", "80100")]; // 임원급여 계정은 세지 않음
  it("장부 급여 전표의 사원 코드를 달마다 세고, 주주 코드는 뺀다", () => {
    const h = headcountOf({ year: 2026, lines, payroll: null, uptoMonth: 2, excludeCodes: ["0001"] })!;
    expect(h.months).toEqual([{ ym: "202601", n: 2, from: "장부" }, { ym: "202602", n: 3, from: "장부" }]);
    expect(h.avg).toBe(2.5);
    expect(h.excluded).toBe(1);
  });
  it("전표에 사원 코드가 없는 달은 급여 화면의 달별 인원에서 뺄 인원 수를 뺀다", () => {
    const h = headcountOf({ year: 2025, lines: [w("20250225", undefined)], payroll: [{ 월: "02", 인원: 4 }, { 월: "03", 인원: 6 }], uptoMonth: 3, firstMonth: 2, excludeCodes: ["0001"], other: 1 })!;
    expect(h.months).toEqual([{ ym: "202502", n: 2, from: "급여 화면" }, { ym: "202503", n: 4, from: "급여 화면" }]);
    expect(h.avg).toBe(3);
  });
  it("자료가 없는 달이 있으면 세지 않는다(null)", () => {
    expect(headcountOf({ year: 2026, lines, payroll: null, uptoMonth: 3, excludeCodes: [] })).toBeNull();
    expect(headcountOf({ year: 2025, lines: [], payroll: null, uptoMonth: 12, excludeCodes: [] })).toBeNull();
    // 급여 화면 인원을 못 읽는 달은 0명으로 채우지 않고 빈 달로 본다(금액 읽기 한 규칙).
    expect(headcountOf({ year: 2025, lines: [], payroll: [{ 월: "01", 인원: "4" }, { 월: "02", 인원: "" }], uptoMonth: 2, excludeCodes: [] })).toBeNull();
    expect(headcountOf({ year: 2025, lines: [], payroll: [{ 월: "01", 인원: "4" }, { 월: "02", 인원: "1,2" }], uptoMonth: 2, excludeCodes: [] })).toBeNull();
  });
});

describe("통합고용 세액공제 금액", () => {
  it("2025년까지 늘어난 인원은 3년 같은 금액, 2026년부터는 1·2·3년차가 다르다", () => {
    expect(perHead("수도권", 2025, 2, false)).toBe(8_500_000);
    expect(perHead("수도권", 2025, 1, true)).toBe(14_500_000);
    expect([1, 2, 3].map((n) => perHead("수도권", 2026, n as 1, false))).toEqual([4_000_000, 9_000_000, 10_000_000]);
    expect(perHead("지방", 2026, 3, true)).toBe(20_000_000);
  });
  it("올해 늘어난 몫 + 작년에 늘어난 몫(올해 인원이 줄지 않았을 때만)", () => {
    const c = hireCredit({ year: 2026, zone: "수도권", now: 7.5, prev: 5, prevPrev: 0 });
    expect(c.lines.map((x) => [x.cohort, x.nth, x.amount])).toEqual([[2026, 1, 10_000_000], [2025, 2, 42_500_000]]);
    expect(c.amount).toBe(52_500_000);
    expect(hireCredit({ year: 2026, zone: "수도권", now: 4, prev: 5, prevPrev: 0 })).toMatchObject({ amount: 0, kept: false });
    expect(hireCredit({ year: 2026, zone: "수도권", now: 6, prev: 5, prevPrev: null }).amount).toBe(4_000_000);
  });
});

describe("StaffPay 달 직원 수·1인당(모름은 null)", () => {
  const sp = staffPayOf([w("20260125", "0001"), w("20260125", "0002"), w("20260225", "0001"), w("20260225", undefined)], ["staffPay"]);
  it("heads: 급여 줄이 없는 달·사원 코드 없는 급여가 있는 달은 모름(null), 아니면 직원 수", () => {
    expect([sp.heads("202601"), sp.heads("202602"), sp.heads("202603")]).toEqual([2, null, null]);
  });
  it("perHead: 직원 급여 합 ÷ 직원 수, 모르는 달은 null", () => {
    expect([sp.perHead("202601"), sp.perHead("202602"), sp.perHead("202603")]).toEqual([3_000_000, null, null]);
  });
});
