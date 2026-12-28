import { describe, expect, it } from "vitest";
import type { Loan } from "../report/model";
import { deadlineHints, deadlines } from "./deadlines";

const loan = (due: string | null, x: Partial<Loan> = {}): Loan => ({ name: "가나은행", balance: 100, due, expired: false, kind: "", ...x });
const F = [{ date: "20270125", what: "부가세 신고·납부", plain: "", who: "세무사" as const }, { date: "20261220", what: "지난 것", plain: "", who: "회사" as const }, { date: "20270430", what: "먼 것", plain: "", who: "회사" as const }];

describe("deadlines (앞으로 석 달 회사 기한)", () => {
  it("신고 일정·차입금 만기·직접 넣은 기한을 날짜순으로, 지난 것과 석 달 밖은 뺀다", () => {
    const d = deadlines({ asOf: "2026-12-24", filings: F, loans: [loan("2027-02-10"), loan(null), loan("2027-02-11", { balance: 0 })], dates: [{ id: "1", date: "2027-01-02", what: "사무실 임대차 만료", todo: "연장 협의" }, { id: "2", date: "2026-12-24", what: "오늘", todo: "" }] });
    expect(d.map((x) => [x.date, x.what, x.from])).toEqual([["2026-12-24", "오늘", "직접"], ["2027-01-02", "사무실 임대차 만료", "직접"], ["2027-01-25", "부가세 신고·납부", "신고"], ["2027-02-10", "가나은행 차입금 만기", "차입금"]]);
  });
  it("석 달 뒤 같은 날까지. 그달에 없는 날이면 그달 말일까지", () => {
    const at = (date: string) => deadlines({ asOf: "2026-11-30", filings: [], loans: [], dates: [{ id: "1", date, what: "x", todo: "" }] }).length;
    expect([at("2027-02-28"), at("2027-03-01")]).toEqual([1, 0]);
  });
  it("차입금 할 일은 만기에 갚는지(차입금 표의 만기 상환 예정이나 자금계획의 상환)를 따른다", () => {
    const todo = (repay?: boolean) => deadlines({ asOf: "2026-12-24", filings: [], loans: [loan("2027-02-10", { repay })], dates: [] })[0]!.todo;
    expect([todo(true), todo(false), todo()]).toEqual(["만기 상환", "연장 진행", "연장 진행"]);
  });
  it("자금계획이 갚는 차입금은 만기일이 아니라 갚는 날이 기한이다(만기가 석 달 밖이거나 없어도)", () => {
    const d = (due: string | null) => deadlines({ asOf: "2026-12-24", filings: [], loans: [loan(due, { repay: true, payoff: "2027-01-15" })], dates: [] }).map((x) => [x.date, x.what, x.todo]);
    for (const due of ["2027-02-10", "2029-01-01", null]) expect(d(due)).toEqual([["2027-01-15", "가나은행 차입금 상환", "자금계획의 상환"]]);
  });
});

describe("deadlineHints (업무일지에서 기한이 있을 만한 일)", () => {
  const E = (id: string, date: string, text: string) => ({ id, date, text });
  it("종류마다 가장 최근 기록 하나, 이미 날짜를 넣은 종류는 빼기", () => {
    const es = [E("a", "2026-03-01", "사무실 임대차 계약 갱신"), E("b", "2026-05-01", "임대차 보증금 확인"), E("c", "2026-04-01", "화재보험 가입"), E("d", "2026-04-02", "점심")];
    expect(deadlineHints(es, []).map((h) => [h.kind, h.id])).toEqual([["임대차 계약 만료", "b"], ["보험 만기", "c"]]);
    expect(deadlineHints(es, [{ id: "1", date: "2027-01-01", what: "보험 만기", todo: "" }]).map((h) => h.kind)).toEqual(["임대차 계약 만료"]);
  });
  it("4대 보험 신고는 보험 만기가 아니다. 지운 기록은 보지 않는다", () => {
    expect(deadlineHints([E("a", "2026-03-01", "4대보험 취득 신고"), E("a2", "2026-03-01", "고용보험 상실"), { ...E("b", "2026-03-01", "임대차"), deleted: true }], [])).toEqual([]);
  });
});
