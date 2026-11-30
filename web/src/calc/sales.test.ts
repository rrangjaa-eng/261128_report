import { describe, it, expect } from "vitest";
import { salesTotal, byTrade, teamSales } from "./sales";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const L = (d: string, v: string, acct: string, dr: number, cr: number, extra: Partial<JournalLine> = {}): JournalLine => ({ ...line(d, v, acct, dr, cr), ...extra });
// 손자료: 매출 40100, 원가 45100, 판관비 81100.
const lines = [
  L("20261103", "1", "40100", 0, 1_000, { tradeCode: "A", tradeName: "가", projectCode: "P1" }),
  L("20261104", "2", "40100", 0, 500, { tradeCode: "B", tradeName: "나", projectCode: "P2" }),
  L("20261105", "3", "40100", 100, 0, { tradeCode: "A", tradeName: "가", projectCode: "P1" }),   // 매출 취소
  L("20261106", "4", "40100", 0, 70, { tradeCode: "C", tradeName: "다", projectCode: null }),    // 프로젝트 없음
  L("20261107", "5", "40100", 0, 30, { tradeCode: "D", tradeName: "라", projectCode: "P9" }),    // 인트라넷에 없는 코드
  L("20261201", "6", "40100", 0, 999, { projectCode: "P1" }),                                     // 기간 밖
  L("20261108", "7", "45100", 400, 0, { tradeCode: "E", tradeName: "마", projectCode: "P1" }),
  L("20261109", "8", "81100", 60, 0, { tradeCode: "", tradeName: "" }),
  L("20261110", "9", "10800", 1_000, 0, { tradeCode: "A" }),                                     // 매출·비용 아님
];

describe("salesTotal", () => {
  it("매출 계정 대변 − 차변, 기간 안만", () => {
    const s = salesTotal(lines, "20261101", "20261130");
    expect(s.amount).toBe(1_500);
    expect(s.evidence.length).toBe(5);
  });
});

describe("byTrade", () => {
  it("매출은 거래처별 대변−차변, 큰 것부터", () => {
    const r = byTrade(lines, "20261101", "20261130", "sales");
    expect(r.map((x) => [x.tradeName, x.amount])).toEqual([["가", 900], ["나", 500], ["다", 70], ["라", 30]]);
  });
  it("매입은 비용 계정 차변−대변, 거래처 없으면 '거래처 없음'", () => {
    const r = byTrade(lines, "20261101", "20261130", "purchase");
    expect(r.map((x) => [x.tradeName, x.amount])).toEqual([["마", 400], ["거래처 없음", 60]]);
  });
});

describe("teamSales (점검 5: 팀 합 + 미상 = 전사 매출)", () => {
  const projects = [
    { 행사명: "[P1]행사1", 국: "1국", 팀: "가팀" },
    { 행사명: "[P2]행사2", 국: "1국", 팀: "나팀" },
    { 행사명: "[P3]행사3", 국: "2국", 팀: "가팀" },
  ];
  const r = teamSales(lines, projects, "20261101", "20261130");
  it("프로젝트 코드로 팀을 잇는다", () => {
    expect(r.teams.map((t) => [t.team, t.amount])).toEqual([["가팀", 900], ["나팀", 500]]);
  });
  it("코드 없음·인트라넷에 없는 코드는 팀 미상으로 따로", () => {
    expect(r.unknown.amount).toBe(100);
    expect(r.unknown.codes).toEqual(["P9"]);
    expect(r.unknown.noCode).toBe(70);
  });
  it("점검: 팀 합 + 미상 = 전사 매출, 팀 모름이 있으면 '모름'으로 이유를 적는다", () => {
    expect(r.check.status).toBe("unknown");
    expect(r.check.detail).toMatch(/인트라넷 목록에 없는 코드 1개\(P9\)/);
    expect(r.check.detail).toMatch(/\[코드\]가 없는 매출 70원/);
    expect(r.total).toBe(1_500);
    expect(r.unknownShare).toBeCloseTo(100 / 1_500);
  });
  it("팀 칸이 비면 국, 둘 다 비면 미상", () => {
    const r2 = teamSales(lines, [{ 행사명: "[P1]x", 국: "3국", 팀: "" }, { 행사명: "[P2]y", 국: "", 팀: "" }], "20261101", "20261130");
    expect(r2.teams.map((t) => t.team)).toEqual(["3국"]);
    expect(r2.unknown.amount).toBe(600);
  });
  it("같은 코드가 다른 팀으로 두 번 나오면 미상으로 보고 conflicts 에 적는다", () => {
    const r3 = teamSales(lines, [{ 행사명: "[P1]x", 팀: "가팀" }, { 행사명: "[P1]x", 팀: "나팀" }], "20261101", "20261130");
    expect(r3.conflicts).toEqual(["P1"]);
    expect(r3.teams).toEqual([]);
    expect(r3.check.detail).toMatch(/팀이 둘 이상인 코드 1개\(P1\)/);
  });
  it("인트라넷 목록에 팀·국 칸 자체가 없으면 받은 칸 이름을 알린다", () => {
    const r4 = teamSales(lines, [{ 행사명: "[P1]x", "팀 ▼": "가팀" }], "20261101", "20261130");
    expect(r4.teams).toEqual([]);
    expect(r4.check.detail).toMatch(/'팀'·'국' 칸이 없습니다\(받은 칸: 행사명, 팀 ▼\)/);
  });
  it("팀 모름이 없으면 ok", () => {
    const r5 = teamSales(lines.filter((l) => l.projectCode && l.projectCode !== "P9"), projects, "20261101", "20261130");
    expect(r5.check.status).toBe("ok");
  });
});
