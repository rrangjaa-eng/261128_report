// 예전 프로그램 대비 빠진 기능(2026-11-30): 팀 수익·중복 전표·자금계획에 없는 갚을 돈·입금 습관. 손자료만.
import { describe, it, expect } from "vitest";
import { line } from "./testdata";
import type { JournalLine } from "./journal";
import type { PlanItem } from "./cashflow";
import { isTeam, sgaKind, teamCosts, teamProfit } from "./teamprofit";
import { duplicateVouchers } from "./dupvouchers";
import { payablesNotInPlan } from "./unplannedpay";
import { receivables } from "./receivables";
import { collectionHabits } from "./collection";

const L = (d: string, v: string, acct: string, dr: number, cr: number, x: Partial<JournalLine> = {}): JournalLine => ({ ...line(d, v, acct, dr, cr), ...x });
const T1 = { deptCode: "0002", deptName: "기획1팀" }, MG = { deptCode: "0009", deptName: "경영관리" };

describe("teamProfit: 부서 코드로 매출 − 원가 − 판관비", () => {
  const ls = [
    L("20261103", "1", "40100", 0, 1_000, T1),
    L("20261104", "2", "45100", 600, 0, T1),
    L("20261105", "3", "80200", 100, 0, T1),      // 팀 급여(판관비)
    L("20261105", "4", "80200", 300, 0, MG),      // 매출 없는 부서
    L("20261106", "5", "81100", 50, 0),           // 부서 없음
    L("20261106", "6", "93100", 70, 0, T1),       // 영업외비용은 안 셈
  ];
  const r = teamProfit(ls, "20261101", "20261130");
  it("팀 이익과 매출 없는 부서·부서 없음이 따로", () => {
    expect(r.depts.map((d) => [d.name, d.profit])).toEqual([["기획1팀", 300], ["경영관리", -300], ["부서 없음", -50]]);
  });
  it("합 = 회사 매출 − 원가 − 판관비, 부서 없음이 있으면 확인 못 함", () => {
    expect(r.total.profit).toBe(-50);
    expect(r.check.status).toBe("unknown");
  });
  it("판관비 중 프로젝트 코드가 붙은 줄만 sgaProject(월간 보고 팀 비용)", () => {
    const P = { ...T1, wehagoProject: "26036", projectCode: "26036" };
    const q = teamProfit([...ls, L("20261107", "7", "81200", 40, 0, P), L("20261107", "8", "45100", 200, 0, P)], "20261101", "20261130");
    const t = q.depts.find((d) => d.code === "0002")!;
    expect([t.cost, t.sga, t.sgaProject]).toEqual([800, 140, 40]);
    expect(t.revenue - t.cost - t.sgaProject).toBe(160);
  });
  it("프로젝트 코드 붙은 급여(802)는 sgaProject(총이익에서 뺌)에만, 급여 칸에는 안 셈(두 번 빼지 않게, 전수 조사 묶음 5)", () => {
    const P = { ...T1, wehagoProject: "26036", projectCode: "26036" };
    const t = teamProfit([...ls, L("20261107", "7", "80200", 40, 0, P)], "20261101", "20261130").depts.find((d) => d.code === "0002")!;
    expect([t.salary, t.sgaProject, t.sga]).toEqual([100, 40, 140]);
    // 대표 월간 팀 표: 총이익 − 급여 − 그 밖 판관비(= 판관비 − 급여 − 프로젝트 판관비) = 영업이익
    const gp = t.revenue - t.cost - t.sgaProject, other = t.sga - t.salary - t.sgaProject;
    expect(gp - t.salary - other).toBe(t.revenue - t.cost - t.sga);
  });
  it("급여(802)와 평균 인원: 달마다 급여 전표 사원 코드 수의 평균, 사원 코드 없는 급여 줄이 있으면 모름", () => {
    const E = (c: string) => ({ ...T1, empCode: c });
    const ps = [L("20261005", "a", "80200", 100, 0, E("001")), L("20261005", "b", "80200", 100, 0, E("002")), L("20261005", "c", "80200", 50, 0, E("002")),
      L("20261105", "d", "80200", 100, 0, E("001")), L("20261105", "e", "80200", 100, 0, E("003")), L("20261106", "f", "80200", 0, 100, E("003")),   // 정정으로 0 → 안 셈
      L("20261105", "g", "81100", 30, 0, E("009"))];   // 급여 아닌 판관비는 인원에 안 셈
    const q = teamProfit(ps, "20261001", "20261130"), t = q.depts.find((d) => d.code === "0002")!;
    expect([t.salary, t.sga, t.heads]).toEqual([350, 380, 1.5]);
    expect(teamProfit(ps, "20261101", "20261130").depts[0]!.heads).toBe(1);
    expect(teamProfit(ps, "20260901", "20261130").depts[0]!.heads).toBe(1);   // 급여 없는 9월은 0명
    expect(teamProfit([...ps, L("20261105", "h", "80200", 10, 0, T1)], "20261001", "20261130").depts[0]!.heads).toBeNull();
    // 인원은 802~805 를 받은 사람(사용자 카드 2026-12-23), 급여 금액 칸은 직원급여(802)만 그대로.
    const more = teamProfit([...ps, L("20261105", "i", "80500", 70, 0, E("004")), L("20261105", "j", "80100", 90, 0, E("005"))], "20261101", "20261130").depts[0]!;
    expect([more.heads, more.salary]).toEqual([2, 100]);
  });
  // 경영 살핌 ③ 팀별(사용자 2026-12-17): 판관비를 프로젝트(행사) · 인건비(급여 801~806) · 팀 경비로 한 번만 나눔. 결산 팀 예산과 같은 규칙.
  it("팀 = 매출이 0보다 큰 부서 한 규칙(isTeam): 팀별 비용·결산 팀 예산·대표 월간 부서 표가 함께 씀", () => {
    expect(isTeam({ revenue: 1 })).toBe(true);
    expect(isTeam({ revenue: 0 })).toBe(false);
    expect(isTeam({ revenue: -5 })).toBe(false);
  });
  it("판관비 = 인건비(801~806) + 그 밖(팀이 아닐 때 규칙), 프로젝트 몫은 따로 셈 — 팀이면 teamCosts 가 행사 원가로, 팀이 아니면 급여·경비 그대로(결산 팀 예산과 같음)", () => {
    const P = { ...T1, wehagoProject: "26036", projectCode: "26036" }, MP = { ...MG, projectCode: "26036" };
    const q = teamProfit([...ls, L("20261107", "7", "80200", 40, 0, P), L("20261107", "8", "80600", 25, 0, T1), L("20261107", "9", "81200", 15, 0, T1),
      L("20261107", "10", "80200", 20, 0, MP), L("20261107", "11", "81200", 7, 0, MP)], "20261101", "20261130");
    const t = q.depts.find((d) => d.code === "0002")!;
    expect([t.sgaProject, t.labor, t.expense, t.projectLabor]).toEqual([40, 165, 15, 40]);
    expect(t.labor + t.expense).toBe(t.sga);
    const rows = teamCosts(q), tr = rows.find((r) => r.code === "0002")!, mg = rows.find((r) => r.code === "0009")!;
    expect([tr.labor, tr.event, tr.expense]).toEqual([125, 640, 15]);
    expect([mg.labor, mg.event, mg.expense]).toEqual([320, 0, 7]);   // 매출 없는 부서: 프로젝트 코드가 붙어도 급여·경비
  });
  it("sgaKind: 팀(매출 있는 부서)의 프로젝트 코드 붙은 판관비만 행사 쪽, 그 밖은 급여 계정이면 인건비", () => {
    expect(sgaKind(L("20261107", "7", "80200", 40, 0, { projectCode: "26036" }), true)).toBe("project");
    expect(sgaKind(L("20261107", "7", "80200", 40, 0, { projectCode: "26036" }), false)).toBe("labor");
    expect(sgaKind(L("20261107", "7", "81200", 40, 0, { wehagoProject: "26036" }), false)).toBe("expense");
    expect(sgaKind(L("20261107", "7", "80100", 40, 0), true)).toBe("labor");
  });
  it("teamCosts: 팀 × 인건비·행사 원가(원가 + 프로젝트 판관비)·팀 경비, 매출 대비·1인당(모르면 null)", () => {
    const E = { ...T1, empCode: "001" };
    const q = teamProfit([...ls.slice(0, 2), L("20261105", "3", "80200", 100, 0, E), L("20261105", "4", "80200", 300, 0, MG)], "20261101", "20261130");
    const rows = teamCosts(q);
    const t = rows.find((r) => r.code === "0002")!, mg = rows.find((r) => r.code === "0009")!;
    expect([t.labor, t.event, t.expense, t.total, t.share, t.perHead, t.gp]).toEqual([100, 600, 0, 700, 0.7, 700, 400]);
    expect([mg.total, mg.share, mg.perHead]).toEqual([300, null, null]);   // 매출 없음 → 비율 모름, 사원 코드 없는 급여 → 인원 모름
  });
  it("영업외 수익·비용은 부서별로 따로(이익에는 안 넣음)", () => {
    const q = teamProfit([...ls, L("20261108", "9", "92200", 0, 500, MG)], "20261101", "20261130");
    const mg = q.depts.find((d) => d.code === "0009")!, t1 = q.depts.find((d) => d.code === "0002")!;
    expect([mg.nonOpIn, mg.profit]).toEqual([500, -300]);
    expect(t1.nonOpOut).toBe(70);
  });
  it("nonOpByDept: 기간 안 영업외 수익을 부서 코드·계정으로", async () => {
    const { nonOpFrom, nonOpByDept } = await import("../worklog/ledger");
    const xs = nonOpFrom([L("20261108", "9", "92200", 0, 500, MG), L("20261109", "10", "90100", 0, 20, MG), L("20261201", "11", "90100", 0, 99, MG)]);
    const r = nonOpByDept(xs, "2026-11-01", "2026-11-30");
    expect(r.map((d) => [d.code, d.total, d.accounts.length])).toEqual([["0009", 520, 2]]);
  });
});

describe("duplicateVouchers: 같은 날·같은 줄 묶음, 전표번호만 다름", () => {
  const sale = (v: string, d = "20261110", amt = 1_400) => [
    L(d, v, "10800", amt, 0, { tradeCode: "00001", tradeName: "가" }),
    L(d, v, "40100", 0, amt, { tradeCode: "00001", tradeName: "가" }),
  ];
  it("두 번 들어간 매출 전표를 묶음으로", () => {
    const r = duplicateVouchers([...sale("1"), ...sale("2"), ...sale("3", "20261111"), ...sale("4", "20261110", 999)], "20261101", "20261130");
    expect(r.groups).toHaveLength(1);
    expect(r.groups[0]).toMatchObject({ vouchers: ["1", "2"], amount: 1_400, tradeName: "가" });
    expect(r.check.status).toBe("unknown");
  });
  it("거래처코드 없는 내부 전표·손익 아닌 전표는 안 봄", () => {
    const internal = (v: string) => [L("20261110", v, "80200", 10, 0), L("20261110", v, "10300", 0, 10)];
    const move = (v: string) => [L("20261110", v, "10300", 10, 0, { tradeCode: "9" }), L("20261110", v, "10400", 0, 10, { tradeCode: "9" })];
    expect(duplicateVouchers([...internal("1"), ...internal("2"), ...move("3"), ...move("4")], "20261101", "20261130").groups).toHaveLength(0);
  });
});

describe("payablesNotInPlan: 거래처코드로 장부 잔액 − 자금계획 지급", () => {
  const plan = (id: string, trade: string, amount: number, direction: "in" | "out" = "out"): PlanItem =>
    ({ id, date: "20261204", direction, amount, source: "plan", label: "", itemCode: "", itemName: "", tradeCode: trade, tradeName: "", remark: "" });
  const pays = [
    { tradeCode: "0000000001", tradeName: "가", balance: 500 },  // 자금계획에 300 → 200 빠짐
    { tradeCode: "2", tradeName: "나", balance: 100 },           // 모두 있음
    { tradeCode: "3", tradeName: "다", balance: 80 },            // 매달 나가는 돈으로 이미 셈
    { tradeCode: "가나", tradeName: "가나", balance: 50 },        // 코드 없음(이름) → 안 봄
  ];
  it("모자란 곳만, 이미 낸 계획 줄은 빼고", () => {
    const r = payablesNotInPlan(pays, [plan("p1", "1", 300), plan("p2", "2", 100), plan("p3", "1", 999), plan("p4", "1", 50, "in")], new Set(["p3"]), new Set(["3"]));
    expect(r.items.map((x) => [x.tradeName, x.gap])).toEqual([["가", 200]]);
    expect(r.total).toBe(200);
  });
});

describe("collectionHabits: 다 받은 매출만, 금액 가중 평균", () => {
  const ls = [
    L("20260105", "1", "10800", 100, 0, { tradeCode: "1", tradeName: "가" }),
    L("20260304", "2", "10800", 0, 100, { tradeCode: "1", tradeName: "가" }),   // 58일
    L("20260201", "3", "10800", 300, 0, { tradeCode: "1", tradeName: "가" }),
    L("20260502", "4", "10800", 0, 300, { tradeCode: "1", tradeName: "가" }),   // 90일
    L("20261001", "5", "10800", 500, 0, { tradeCode: "2", tradeName: "나" }),   // 아직 못 받음
  ];
  const ar = receivables(ls, [], "20261130");
  it("거래처별 평균·가장 늦음, 60일보다 늦으면 확인", () => {
    const r = collectionHabits(ar.trades, "20260101");
    expect(r.habits).toEqual([{ tradeCode: "1", tradeName: "가", count: 2, amount: 400, avgDays: Math.round((58 * 100 + 90 * 300) / 400), maxDays: 90 }]);
    expect(r.check.status).toBe("unknown");
  });
});
