import { describe, it, expect } from "vitest";
import { staffPayOf, staffCount } from "./headcount";
import type { JournalLine } from "../calc/journal";

// 손자료: 실제 회사·사원 아님
const w = (date: string, empCode: string | undefined, o: Partial<JournalLine> = {}): JournalLine =>
  ({ date, voucher: date, account: "80200", accountName: "", debit: 3_000_000, credit: 0, tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null, deptCode: "0002", ...(empCode ? { empCode } : {}), ...o }) as unknown as JournalLine;

describe("장부 급여 줄 한 번 묶기(직원 수 세는 곳 모두 이것)", () => {
  it("달·부서·사원(앞 0 뺀 코드)별 급여 합, 사원 코드 없는 줄이 있는 달·부서", () => {
    const s = staffPayOf([w("20260125", "0001"), w("20260125", "1"), w("20260125", "0002", { deptCode: "0003" }), w("20260225", undefined),
      w("20260225", "0003", { account: "80100" })], ["staffPay"]);
    expect(s.byMonth.get("202601")!.get("0002")!.get("1")).toBe(6_000_000);
    expect(s.byMonth.get("202601")!.get("0003")!.get("2")).toBe(3_000_000);
    expect(s.byMonth.get("202602")).toBeUndefined();   // 임원급여 계정은 넣지 않음
    expect([...s.nameless]).toEqual(["202602|0002"]);
  });
  it("세는 규칙: 그 달 급여 합이 0보다 큰 사원만(되돌린 급여는 세지 않음), 부서를 고르면 그 부서만", () => {
    const s = staffPayOf([w("20260125", "0001"), w("20260125", "0002"), w("20260125", "0002", { debit: 0, credit: 3_000_000 }), w("20260125", "0004", { deptCode: "0003" })], ["staffPay"]);
    expect(staffCount(s, "202601")).toBe(2);
    expect(staffCount(s, "202601", { dept: "0002" })).toBe(1);
    expect(staffCount(s, "202601", { exclude: new Set(["1"]) })).toBe(1);
  });
});
