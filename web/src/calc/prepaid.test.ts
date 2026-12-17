import { describe, it, expect } from "vitest";
import { prepayments, prepaidPlanIds } from "./prepaid";
import { parseProjects, projectResults } from "./projects";
import { budgetOutlook } from "./budget";
import { payablesNotInPlan } from "./unplannedpay";
import { linkPlanToJournal } from "./keys";
import { line } from "./testdata";
import type { JournalLine } from "./journal";
import type { PlanItem } from "./cashflow";

// 실제 장부 꼴(2026-12-17 버킷 자료로 확인):
//  선급금 전표 = 선급금(131) 차변(프로젝트 코드) + 부가세대급금(135) 차변 + 미지급금(253·262) 대변 → 미지급금을 자금계획대로 갚음.
//  대체 전표 = 원가(6xx) 차변(프로젝트 코드) + 선급금 대변(프로젝트 코드 없음이 대부분) — 137건 중 134건.
//  가끔(3건) 증빙이 원가·미지급금으로 먼저 들어오고, 뒤에 미지급금 차변 + 선급금 대변으로 대체.
const C = (n: string) => (n === "가" ? "0000000007" : "0000000008");
const L = (d: string, v: string, acct: string, dr: number, cr: number, code: string | null, trade = "가"): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), projectCode: code, tradeName: trade, tradeCode: C(trade) });

const ASOF = "20261130";
const prepay = (d = "20261101", v = "1", amt = 1_000, code: string | null = "P1", trade = "가") =>
  [L(d, v, "13100", amt, 0, code, trade), L(d, v, "13500", amt / 10, 0, null, trade), L(d, v, "25300", 0, amt * 1.1, null, trade)];

describe("prepayments (선급금: 아직 원가로 대체 안 된 것 · 증빙만 먼저 들어온 것)", () => {
  it("선급금 차변만 있으면 열린 선급금(프로젝트 원가에 아직 없음)", () => {
    const r = prepayments(prepay(), ASOF);
    expect(r.open.map((x) => x.line.debit)).toEqual([1_000]);
    expect(r.awaitingAp.size).toBe(0);
  });
  it("원가로 대체되면(선급금 대변, 코드 없어도 거래처·금액으로) 닫힘", () => {
    const r = prepayments([...prepay(), L("20261120", "2", "64300", 1_000, 0, "P1"), L("20261120", "2", "13100", 0, 1_000, null)], ASOF);
    expect(r.open).toEqual([]);
    expect(r.items[0]!.left).toBe(0);
  });
  it("선급금 여러 건을 대체 한 번(합계 금액)에 닫아도 닫힘(실제 장부: 36곳 중 28곳이 이 꼴)", () => {
    const r = prepayments([...prepay("20261101", "1", 1_000), ...prepay("20261102", "3", 2_000), L("20261120", "2", "13100", 0, 3_000, null)], ASOF);
    expect(r.open).toEqual([]);
  });
  it("대체가 선급금보다 적으면 남은 몫만 열림(오래된 선급금부터 닫음)", () => {
    const r = prepayments([...prepay("20261101", "1", 1_000), ...prepay("20261102", "3", 2_000), L("20261120", "2", "13100", 0, 1_500, null)], ASOF);
    expect(r.open.map((x) => [x.line.voucher, x.left])).toEqual([["3", 1_500]]);
  });
  it("대체 전표의 원가 줄에 프로젝트 코드가 있으면 그 프로젝트 선급금부터 닫는다", () => {
    const r = prepayments([...prepay("20261101", "1", 1_000, "P1"), ...prepay("20261102", "3", 1_000, "P2"),
      L("20261120", "2", "64300", 1_000, 0, "P2"), L("20261120", "2", "13100", 0, 1_000, null)], ASOF);
    expect(r.open.map((x) => x.line.projectCode)).toEqual(["P1"]);
  });
  it("다른 거래처의 선급금 대변은 닫지 않는다", () => {
    const r = prepayments([...prepay(), L("20261120", "2", "13100", 0, 1_000, null, "나")], ASOF);
    expect(r.open).toHaveLength(1);
  });
  it("선급금 날보다 앞선 대변(작년 이월분 대체)은 그 뒤 선급금을 닫지 않는다", () => {
    const r = prepayments([L("20261020", "2", "13100", 0, 1_000, null), ...prepay()], ASOF);
    expect(r.open).toHaveLength(1);
  });
  it("기준일 뒤 전표는 보지 않는다", () => {
    expect(prepayments(prepay("20261201"), ASOF).items).toEqual([]);
    expect(prepayments([...prepay(), L("20261201", "2", "13100", 0, 1_000, null)], ASOF).open).toHaveLength(1);
  });
  it("증빙이 원가·미지급금으로 먼저 들어오면(대체 전) 원가가 이미 장부에 있으므로 열린 선급금이 아니고, 그 미지급금은 대체를 기다리는 것", () => {
    const inv = [L("20261115", "5", "64300", 1_000, 0, "P1"), L("20261115", "5", "13500", 100, 0, null), L("20261115", "5", "25300", 0, 1_100, null)];
    const r = prepayments([...prepay(), ...inv], ASOF);
    expect(r.open).toEqual([]);
    expect([...r.awaitingAp].map((l) => [l.voucher, l.credit])).toEqual([["5", 1_100]]);
  });
  it("선급금 전표 자신의 미지급금(선급금을 낼 돈)은 대체를 기다리는 것이 아니다", () => {
    expect(prepayments(prepay(), ASOF).awaitingAp.size).toBe(0);
  });
  it("대체 전표의 원가 줄을 증빙으로 잘못 잡지 않는다(대체로 닫힘)", () => {
    const r = prepayments([...prepay(), L("20261120", "2", "64300", 1_000, 0, "P1"), L("20261120", "2", "13100", 0, 1_000, null)], ASOF);
    expect(r.awaitingAp.size).toBe(0);
  });
});

describe("요청↔장부 맞추기와 남은 예산: 같은 지출은 한 번만", () => {
  const projects = parseProjects([{ 행사명: "[P1]진행", 행사일: "2026-12-15", 실행가: "5,000" }]).items;
  const req = (extra: Record<string, string> = {}) => [{ 번호: "1", 행사명: "[P1]진행", 파트너: "가", 금액: "1,100원", ...extra }];
  const at = (ls: JournalLine[], pays = req()) => {
    const res = projectResults(ls, projects, pays, ASOF);
    return { res, b: budgetOutlook(res, projects, ASOF).projects.find((p) => p.code === "P1")! };
  };
  it("대표 승인 끝난 요청이 선급금으로 나갔으면 장부에 있음(「출금됐는데 장부에 없음」 아님), 남은 예산에서 선급금으로 한 번 뺌", () => {
    const { res, b } = at(prepay(), req({ 사장님승인: "수락완료" }));
    expect(res.stalePayments).toEqual([]);
    expect(res.matched.map((m) => m.payId)).toEqual(["pay:n1"]);
    expect(b).toMatchObject({ spent: 1_000, requested: 0, remain: 4_000 });
  });
  it("승인 전 요청도 선급금 줄과 이어지면 요청으로 또 빼지 않는다", () => {
    const { res, b } = at(prepay());
    expect(res.projects.find((p) => p.code === "P1")!.pending.ids).toEqual([]);
    expect(b).toMatchObject({ spent: 1_000, requested: 0, remain: 4_000 });
  });
  it("원가로 대체된 뒤에는 원가로만 한 번(선급금은 더하지 않음)", () => {
    const { b } = at([...prepay(), L("20261120", "2", "64300", 1_000, 0, "P1"), L("20261120", "2", "13100", 0, 1_000, null)]);
    expect(b).toMatchObject({ spent: 1_000, requested: 0, remain: 4_000 });
  });
  it("증빙이 먼저 들어와 대체 전이어도 한 번", () => {
    const inv = [L("20261115", "5", "64300", 1_000, 0, "P1"), L("20261115", "5", "25300", 0, 1_100, null)];
    const { b } = at([...prepay(), ...inv]);
    expect(b).toMatchObject({ spent: 1_000, requested: 0, remain: 4_000 });
  });
  it("선급금과 다른 지출(다른 금액) 요청은 따로 뺀다(200만 + 300만 = 500만)", () => {
    const { b } = at(prepay(), [{ 번호: "2", 행사명: "[P1]진행", 파트너: "가", 금액: "2,200원" }]);
    expect(b).toMatchObject({ spent: 1_000, requested: 2_000, remain: 2_000 });
  });
  it("일부만 대체된 선급금은 남은 몫만 쓴 금액에 더한다(대체된 몫은 원가로 이미 셈)", () => {
    const { b } = at([...prepay("20261101", "1", 1_000), L("20261120", "2", "64300", 400, 0, "P1"), L("20261120", "2", "13100", 0, 400, null)], []);
    expect(b).toMatchObject({ spent: 1_000, remain: 4_000 });
  });
  it("프로젝트 원가·수익률은 장부 원가 그대로(선급금은 넣지 않음)", () => {
    const p = projectResults(prepay(), projects, [], ASOF).projects.find((x) => x.code === "P1")!;
    expect(p.cost).toBe(0);
    expect(p.prepaid.amount).toBe(1_000);
  });
});

describe("자금계획·미지급 점검: 선급금으로 이미 낸 미지급금은 앞으로 나갈 출금이 아님", () => {
  const inv = [L("20261115", "5", "64300", 1_000, 0, "P1"), L("20261115", "5", "13500", 100, 0, null), L("20261115", "5", "25300", 0, 1_100, null)];
  const ls = [...prepay(), ...inv];
  const plan = (id: string, origin: string, amount: number): PlanItem => ({ id, date: "20261218", direction: "out", amount, source: "plan", label: "가",
    itemCode: "", itemName: "", tradeCode: C("가"), tradeName: "가", remark: `매입 - ${C("가")}-${origin}01-`, ref: null });
  it("증빙 미지급금에서 나온 자금계획 지급은 뺄 목록, 선급금 전표의 미지급금 지급은 그대로", () => {
    const ps = [plan("plan:1", "20261115", 1_100), plan("plan:2", "20261101", 1_100)];
    const links = linkPlanToJournal(ps, ls);
    expect([...prepaidPlanIds(ps, links, prepayments(ls, ASOF))]).toEqual(["plan:1"]);
  });
  it("미지급 점검은 대체를 기다리는 미지급금을 자금계획에 없는 몫으로 세지 않는다", () => {
    const p = prepayments(ls, ASOF);
    const r = payablesNotInPlan([{ tradeCode: "7", tradeName: "가", balance: 2_200 }], [], [], new Set(), new Map([["7", 1_100]]));
    expect(r.items.map((x) => x.gap)).toEqual([1_100]);
    expect(p.awaitingAp.size).toBe(1);
  });
});
