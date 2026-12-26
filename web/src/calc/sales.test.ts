import { describe, it, expect } from "vitest";
import { salesTotal, byTrade, teamSales, salesConcentration } from "./sales";
import { teamProfit } from "./teamprofit";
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
  it("거래처마다 프로젝트별 금액의 합이 그 거래처 금액과 같다(프로젝트 없는 줄은 빈 코드)", () => {
    const r = byTrade(lines, "20261101", "20261130", "sales");
    expect(r.find((x) => x.tradeCode === "A")!.byProject).toEqual([{ code: "P1", amount: 900 }]);
    expect(r.find((x) => x.tradeCode === "C")!.byProject).toEqual([{ code: "", amount: 70 }]);
    for (const x of r) expect(x.byProject.reduce((a, p) => a + p.amount, 0)).toBe(x.amount);
  });
  it("매출은 거래처별 대변−차변, 큰 것부터", () => {
    const r = byTrade(lines, "20261101", "20261130", "sales");
    expect(r.map((x) => [x.tradeName, x.amount])).toEqual([["가", 900], ["나", 500], ["다", 70], ["라", 30]]);
  });
  it("매입은 비용 계정 차변−대변, 거래처 코드 없으면 '거래처 코드 없음'", () => {
    const r = byTrade(lines, "20261101", "20261130", "purchase");
    expect(r.map((x) => [x.tradeName, x.amount])).toEqual([["마", 400], ["거래처 코드 없음", 60]]);
  });
});

describe("teamSales: 팀 = 분개장 부서 코드 (점검 5: 팀 합 + 모름 = 전사 매출)", () => {
  const d1 = { deptCode: "0002", deptName: "기획1팀" }, d2 = { deptCode: "0003", deptName: "기획2팀" };
  const ls = [
    L("20261103", "1", "40100", 0, 1_000, d1),
    L("20261104", "2", "40100", 0, 500, d2),
    L("20261105", "3", "40100", 100, 0, d1),          // 매출 취소
    L("20261106", "4", "40100", 0, 70),               // 부서 없음
    L("20261107", "5", "40100", 0, 30, { deptCode: "0002", deptName: "이름이 달라도" }),  // 코드로만 묶음
    L("20261201", "6", "40100", 0, 999, d1),          // 기간 밖
    L("20261108", "7", "45100", 400, 0, d1),          // 매출 아님
  ];
  // 팀 매출은 팀 손익(teamProfit)의 부서 매출 한 셈에서 읽는다(전수 조사 묶음 5: 부서별 매출을 두 번 묶지 않음).
  const TS = (xs: typeof ls) => teamSales(teamProfit(xs, "20261101", "20261130"), salesTotal(xs, "20261101", "20261130").amount, "20261101", "20261130");
  const r = TS(ls);
  it("부서 코드로 묶고, 이름은 처음 본 것", () => {
    expect(r.teams.map((t) => [t.code, t.team, t.amount])).toEqual([["0002", "기획1팀", 930], ["0003", "기획2팀", 500]]);
  });
  it("부서 코드 없는 매출은 팀 모름, 점검은 '모름'", () => {
    expect(r.unknown.amount).toBe(70);
    expect(r.total).toBe(1_500);
    expect(r.check.status).toBe("unknown");
    expect(r.check.detail).toMatch(/부서 코드가 없는 매출 1행 70원/);
  });
  it("모두 부서 코드가 있으면 ok", () => {
    expect(TS(ls.filter((l) => l.deptCode)).check.status).toBe("ok");
  });
  it("매출 행 근거는 부서 손익이 모은 매출 줄", () => {
    expect(r.teams[0]!.evidence.length).toBe(3);
    expect(r.unknown.evidence.length).toBe(1);
  });
});

describe("거래처 묶기는 코드로만(땜빵 조사 묶음 2)", () => {
  it("코드 없는 줄은 이름이 달라도 「거래처 코드 없음」 한 줄로 묶는다(이름으로 거래처를 가르지 않음)", () => {
    const ls = [L("20261103", "1", "40100", 0, 100, { tradeCode: "", tradeName: "가" }), L("20261104", "2", "40100", 0, 50, { tradeCode: "", tradeName: "나" })];
    expect(byTrade(ls, "20261101", "20261130", "sales").map((r) => [r.tradeName, r.amount])).toEqual([["거래처 코드 없음", 150]]);
  });
});

describe("salesConcentration: 매출 거래처 쏠림 한 곳(신용평가 집중도·경영 살핌이 함께 씀)", () => {
  const xs = [
    L("20260105", "v1", "40100", 0, 600, { tradeCode: "1", tradeName: "가" }),
    L("20260106", "v2", "40100", 0, 300, { tradeCode: "2", tradeName: "나" }),
    L("20260107", "v3", "40100", 0, 100, { tradeCode: "3", tradeName: "다" }),
    L("20260108", "v4", "40100", 0, 500, { tradeCode: "", tradeName: "" }),
    L("20260109", "v5", "40100", 50, 0, { tradeCode: "4", tradeName: "라" }),
  ];
  it("거래처 코드 있고 매출이 0보다 큰 곳만, 큰 순, 몫은 비율", () => {
    const c = salesConcentration(xs, "20260101", "20261231")!;
    expect(c.rows.map((r) => r.tradeName)).toEqual(["가", "나", "다"]);
    expect([c.n, c.sum, c.top1, c.top3, c.top5]).toEqual([3, 1000, 0.6, 1, 1]);
  });
  it("그런 매출이 없으면 null", () => {
    expect(salesConcentration(xs, "20250101", "20251231")).toBeNull();
  });
});
