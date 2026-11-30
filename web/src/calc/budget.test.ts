import { describe, it, expect } from "vitest";
import { budgetOutlook, budgetDueDates } from "./budget";
import { parseProjects, projectResults } from "./projects";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const L = (d: string, v: string, acct: string, dr: number, cr: number, code: string, trade = ""): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), projectCode: code, tradeName: trade });

describe("budgetDueDates (행사 다음 달 마지막 금요일, 지났으면 남은 금요일에 나눔)", () => {
  it("다음 달 마지막 금요일이 기준일 뒤면 그날 한 번", () => {
    expect(budgetDueDates("20261115", 1_000, "20261130")).toEqual([{ date: "20261225", amount: 1_000 }]);
  });
  it("이미 지났으면 기준일 다음 금요일부터 그달 남은 금요일에 나눔(끝전은 마지막 날)", () => {
    expect(budgetDueDates("20261005", 1_001, "20261130")).toEqual([
      { date: "20261204", amount: 250 }, { date: "20261211", amount: 250 },
      { date: "20261218", amount: 250 }, { date: "20261225", amount: 251 },
    ]);
  });
  it("남은 금요일이 하나뿐이면 다음 달 끝까지 나눔", () => {
    const r = budgetDueDates("20261005", 600, "20261222");
    expect(r.map((x) => x.date)).toEqual(["20261225", "20270101", "20270108", "20270115", "20270122", "20270129"]);
    expect(r.reduce((s, x) => s + x.amount, 0)).toBe(600);
  });
  it("행사일을 모르면 빈 목록", () => {
    expect(budgetDueDates(null, 100, "20261130")).toEqual([]);
  });
});

describe("budgetOutlook (남은 예산·지급 예정·끝날 때 예상 원가)", () => {
  const projects = parseProjects([
    { 행사명: "[P1]진행", 행사일: "2026-11-15", 실행가: "1,000" },
    { 행사명: "[P2]끝남", 행사일: "2026-10-01", 실행가: "1,000", 대표이사: "승인" },
    { 행사명: "[P3]초과", 행사일: "2026-11-10", 실행가: "100" },
    { 행사명: "[P4]금액 모름", 행사일: "2026-11-10", 실행가: "1,000" },
    { 행사명: "[P5]예산 없음", 행사일: "2026-11-10" },
  ]).items;
  const lines = [
    L("20261101", "1", "45100", 300, 0, "P1"),
    L("20261101", "2", "45100", 600, 0, "P2"),
    L("20261101", "3", "45100", 150, 0, "P3"),
    L("20261101", "4", "45100", 10, 0, "P5"),
  ];
  const payments = [
    { 번호: "1", 행사명: "[P1]진행", 파트너: "가", 금액: "220원" },   // 장부에 없음 → 요청, 공급가 200
    { 번호: "2", 행사명: "[P4]금액 모름", 파트너: "나", 금액: "미정" },
  ];
  const res = projectResults(lines, projects, payments, "20261130");
  const r = budgetOutlook(res, projects, "20261130");
  const at = (c: string) => r.projects.find((p) => p.code === c)!;
  it("남은 예산 = 실행가 − 쓴 돈 − 요청(공급가). 지급 예정 = 남은 예산 + 부가세 10%", () => {
    expect(at("P1")).toMatchObject({ spent: 300, requested: 200, remain: 500, cash: 550, costEnd: 1_000, closed: false });
    expect(at("P1").due).toEqual([{ date: "20261225", amount: 550 }]);
  });
  it("끝난 프로젝트는 지급 예정 없음, 끝날 때 원가 = 쓴 돈+요청", () => {
    expect(at("P2")).toMatchObject({ remain: 400, cash: null, costEnd: 600, closed: true });
    expect(at("P2").due).toEqual([]);
  });
  it("예산을 넘으면 남은 예산 음수, 지급 예정 없음, 끝날 때 원가는 쓴 돈", () => {
    expect(at("P3")).toMatchObject({ remain: -50, cash: null, costEnd: 150 });
  });
  it("금액 모르는 요청이 있으면 남은 예산·끝날 때 원가 null(0 으로 채우지 않음)", () => {
    expect(at("P4")).toMatchObject({ remain: null, cash: null, costEnd: null });
    expect(at("P4").reason).toMatch(/금액/);
  });
  it("실행가가 없으면 남은 예산 null, 끝날 때 원가는 쓴 돈+요청", () => {
    expect(at("P5")).toMatchObject({ remain: null, costEnd: 10 });
  });
  it("예상 지급은 '예상' 일정으로만(source budget), 합계", () => {
    expect(r.events).toEqual([expect.objectContaining({ id: "budget:P1", date: "20261225", amount: 550, direction: "out", source: "budget" })]);
    expect(r.totals).toEqual({ remain: 850, remainUnknown: 2, cash: 550 });
  });
});
