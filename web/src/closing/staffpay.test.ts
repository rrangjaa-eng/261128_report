import { describe, it, expect } from "vitest";
import { staffPayOf } from "./headcount";
import type { JournalLine } from "../calc/journal";

// 손자료: 실제 회사·사원 아님
const w = (date: string, empCode: string | undefined, o: Partial<JournalLine> = {}): JournalLine =>
  ({ date, voucher: date, account: "80200", accountName: "", debit: 3_000_000, credit: 0, tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null, deptCode: "0002", ...(empCode ? { empCode, empName: "갑" } : {}), ...o }) as unknown as JournalLine;
const back = (date: string, empCode: string, o: Partial<JournalLine> = {}) => w(date, empCode, { debit: 0, credit: 3_000_000, ...o });

describe("직원 수 세기 한 곳(staffPayOf)", () => {
  it("앞 0 이 달라도 한 사람, 임원급여 계정은 넣지 않음, 사원 코드 없는 급여 줄이 있는 달·부서는 모름", () => {
    const s = staffPayOf([w("20260125", "0001"), w("20260125", "1"), w("20260125", "0002", { deptCode: "0003" }), w("20260225", undefined),
      w("20260325", "0003", { account: "80100" })]);
    expect(s.count("202601")).toBe(2);
    expect(s.wage("202601")).toBe(9_000_000);
    expect(s.count("202603")).toBe(0);
    expect(s.nameless("202602")).toBe(true);
    expect(s.nameless("202602", "0002")).toBe(true);
    expect(s.nameless("202602", "0003")).toBe(false);
    expect(s.nameless("202601")).toBe(false);
  });
  it("직원 수 급여 계정은 한 묶음(802~805, 사용자 카드 2026-12-23): 상여·제수당·잡급만 받은 사람도 세고, 임원급여(801)·퇴직급여(806)는 세지 않음", () => {
    const s = staffPayOf([w("20260125", "0001"), w("20260125", "0002", { account: "80300" }), w("20260125", "0003", { account: "80500" }), w("20260125", "0004", { account: "80100" }), w("20260125", "0005", { account: "80600" })]);
    expect(s.count("202601")).toBe(3);
  });
  it("그 달 급여 합(되돌린 것 뺀 값)이 0보다 큰 사람만, 부서를 고르면 그 부서 몫만, 뺄 사람은 뺌", () => {
    const s = staffPayOf([w("20260125", "0001"), w("20260125", "0002"), back("20260126", "0002"), w("20260125", "0004", { deptCode: "0003" })]);
    expect(s.count("202601")).toBe(2);
    expect(s.count("202601", { dept: "0002" })).toBe(1);
    expect(s.count("202601", { exclude: new Set(["1"]) })).toBe(1);
  });
  it("다른 부서·부서 없음으로 되돌린 급여도 한 사람으로 합쳐 0이면 세지 않고 급여에도 넣지 않음(리뷰 지적)", () => {
    const s = staffPayOf([w("20260125", "0001"), back("20260126", "0001", { deptCode: "" }), w("20260125", "0002")]);
    expect(s.count("202601")).toBe(1);
    expect(s.wage("202601")).toBe(3_000_000);
  });
  it("되돌린 줄만 있는 달은 직원 수를 모르는 달이 아니라 급여 없는 달: 마지막 달은 급여 있는 달", () => {
    const s = staffPayOf([w("20260125", "0001"), back("20260205", "0001"), w("20260206", undefined, { debit: 0, credit: 3_000_000 })]);
    expect(s.lastMonth()).toBe("202601");
    expect(s.nameless("202602")).toBe(false);   // 사원 코드 없는 되돌린 줄은 모르는 달로 만들지 않음
  });
  it("사람별 급여 합(배당 주주 고르기): 보여 주는 코드는 처음 본 것, fromYm 뒤에 급여 줄이 없는 사람은 뺌", () => {
    const s = staffPayOf([w("20251225", "0009"), w("20260125", "0001"), w("20260225", "1"), w("20251225", "0001")]);
    expect(s.people("202601")).toEqual([{ code: "0001", name: "갑", paid: 9_000_000 }]);
  });
});
