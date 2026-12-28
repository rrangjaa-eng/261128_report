import { describe, it, expect } from "vitest";
import { howText } from "./how";
import { costRates, budgetOutlook, budgetDueDates, projectVatRates } from "./budget";
import { parseProjects, projectResults } from "./projects";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const L = (d: string, v: string, acct: string, dr: number, cr: number, code: string, trade = ""): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), projectCode: code, tradeName: trade });

describe("budgetDueDates (행사 두 달 뒤 달의 마지막 금요일, 사용자 2026-12-24. 지났으면 남은 금요일에 나눔)", () => {
  it("두 달 뒤 마지막 금요일이 기준일 뒤면 그날 한 번", () => {
    expect(budgetDueDates("20261015", 1_000, "20261130")).toEqual([{ date: "20261224", amount: 1_000 }]);
    expect(budgetDueDates("20261115", 1_000, "20261130")).toEqual([{ date: "20270129", amount: 1_000 }]);   // 해를 넘김
  });
  it("마지막 금요일이 공휴일이면 그 전 영업일", () => {
    expect(budgetDueDates("20260715", 1_000, "20260801")).toEqual([{ date: "20260923", amount: 1_000 }]); // 9/25·9/24 추석 연휴 → 9/23
  });
  it("이미 지났으면 기준일 다음 금요일부터 그달 남은 금요일에 나눔(끝전은 마지막 날)", () => {
    expect(budgetDueDates("20260905", 1_001, "20261130")).toEqual([
      { date: "20261204", amount: 250 }, { date: "20261211", amount: 250 },
      { date: "20261218", amount: 250 }, { date: "20261224", amount: 251 },
    ]);
  });
  it("남은 금요일이 하나뿐이면 다음 달 끝까지 나눔", () => {
    const r = budgetDueDates("20260905", 600, "20261222");
    expect(r.map((x) => x.date)).toEqual(["20261224", "20261231", "20270108", "20270115", "20270122", "20270129"]);
    expect(r.reduce((s, x) => s + x.amount, 0)).toBe(600);
  });
  it("행사일을 모르면 빈 목록", () => {
    expect(budgetDueDates(null, 100, "20261130")).toEqual([]);
  });
});

describe("원가율 어림(costRates): 장부 원가가 0원 이하인 완료 프로젝트는 빼고 셈(사용자 카드 2026-12-23)", () => {
  it("환불로 원가가 마이너스인 프로젝트가 회사 실제 원가율을 낮추지 않음", () => {
    const projects = parseProjects([{ 행사명: "[P1]정상", 행사일: "2026-10-01", 대표이사: "승인" }, { 행사명: "[P2]환불", 행사일: "2026-10-01", 대표이사: "승인" }]).items;
    const lines = [L("20261001", "1", "40100", 0, 1000, "P1"), L("20261001", "2", "45100", 600, 0, "P1"), L("20261001", "3", "40100", 0, 1000, "P2"), L("20261001", "4", "45100", 0, 200, "P2")];
    const res = projectResults(lines, projects, [], "20261130");
    expect(costRates(res, projects)(res.projects[0]!)).toMatchObject({ rate: 0.6, from: "회사 실제" });
  });
});

describe("매출 가운데 원가로 나갈 비율(costShare, 선수금에서 남겨 둘 몫)", () => {
  it("예산 ÷ 견적(1까지). 견적이 없으면 원가율, 팀장 승인·완료된 프로젝트는 0, 인트라넷에 없는 코드는 회사 비율", () => {
    const projects = parseProjects([
      { 행사명: "[P1]견적", 행사일: "2027-01-15", 견적금액: "1,000" }, { 행사명: "[P2]실행가 큼", 행사일: "2027-01-15", 견적금액: "1,000", 실행가: "800" },
      { 행사명: "[P3]실행가 초과", 행사일: "2027-01-15", 견적금액: "1,000", 실행가: "1,500" }, { 행사명: "[P4]견적 없음", 행사일: "2027-01-15" },
      { 행사명: "[P5]완료", 행사일: "2026-10-15", 견적금액: "1,000", 대표이사: "승인" }]).items;
    const lines = [L("20261001", "1", "40100", 0, 1000, "P5"), L("20261001", "2", "45100", 600, 0, "P5"), ...["P1", "P2", "P3", "P4", "P9"].map((c, i) => L("20261002", String(i + 3), "45100", 1, 0, c))];
    const res = projectResults(lines, projects, [], "20261130"), share = budgetOutlook(res, projects, "20261130").costShare;
    res.projects.find((r) => r.code === "P9")!.old = { client: "", eventDate: null, eventStart: null };
    expect(budgetOutlook(res, projects, "20261130").costShare("P9")).toBe(0);   // 예전 인트라넷의 끝난 행사
    expect(["P1", "P2", "P3", "P4", "P5", "P9", null].map(share)).toEqual([0.6, 0.8, 1, 0.6, 0, 0.6, 0.6]);
  });
});

describe("budgetOutlook (남은 예산·지급 예정)", () => {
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
    expect(at("P1")).toMatchObject({ spent: 300, requested: 200, remain: 500, cash: 550, closed: false });
    expect(at("P1").due).toEqual([{ date: "20270129", amount: 550 }]);
  });
  it("지급 예정일 근거: 행사 뒤 2달째 달 마지막 금요일", () => {
    expect(howText(r.events.find((e) => e.id === "budget:P1")!.how)).toContain("날짜 행사일 11/15 행사 뒤 2달째 달 마지막 금요일(지났으면 남은 금요일들)");
  });
  it("해를 넘긴 프로젝트: 작년에 쓴 원가도 쓴 돈에 넣어 남은 예산을 셈(예상 출금이 작년 원가만큼 부풀지 않게)", () => {
    const res2 = projectResults(lines, projects, [], "20261130", [L("20251220", "9", "45100", 400, 0, "P1")]);
    expect(budgetOutlook(res2, projects, "20261130").projects.find((p) => p.code === "P1")).toMatchObject({ spent: 700, remain: 300, cash: 330 });
  });
  it("끝난 프로젝트는 지급 예정 없음, 끝날 때 원가 = 쓴 돈+요청", () => {
    expect(at("P2")).toMatchObject({ remain: 400, cash: null, closed: true });
    expect(at("P2").due).toEqual([]);
  });
  it("예산을 넘으면 남은 예산 음수, 지급 예정 없음, 끝날 때 원가는 쓴 돈", () => {
    expect(at("P3")).toMatchObject({ remain: -50, cash: null });
  });
  it("금액 모르는 요청이 있으면 남은 예산·끝날 때 원가 null(0 으로 채우지 않음)", () => {
    expect(at("P4")).toMatchObject({ remain: null, cash: null });
    expect(at("P4").reason).toMatch(/금액/);
  });
  it("금액 못 읽은 요청이라도 대표 승인·반려 끝난 것은 남은 예산을 「모름」으로 만들지 않는다(앞으로 나갈 것이 아님)", () => {
    const pays = [{ 번호: "2", 행사명: "[P4]금액 모름", 파트너: "나", 금액: "미정", 사장님승인: "수락완료" },
      { 번호: "3", 행사명: "[P4]금액 모름", 파트너: "다", 금액: "미정", 사장님승인: "반려" }];
    const r2 = budgetOutlook(projectResults(lines, projects, pays, "20261130"), projects, "20261130");
    expect(r2.projects.find((p) => p.code === "P4")!.remain).toBe(1_000);
  });
  it("행사명에 [코드]가 없어도 pro_num 으로 정한 프로젝트의 금액 못 읽은 요청은 「모름」", () => {
    const ps = parseProjects([{ 번호: "1", 행사명: "[P9]가을", 행사일: "2026-11-10", 실행가: "1,000", pro_num: "909" }]).items;
    const r2 = budgetOutlook(projectResults([], ps, [{ 번호: "7", 행사명: "가을 행사", pro_num: "909", 파트너: "라", 금액: "미정" }], "20261130"), ps, "20261130");
    expect(r2.projects.find((p) => p.code === "P9")!.remain).toBeNull();
  });
  it("실행가가 없으면 남은 예산 null, 끝날 때 원가는 쓴 돈+요청", () => {
    expect(at("P5")).toMatchObject({ remain: null });
  });
  it("예상 지급은 '예상' 일정으로만(source budget), 합계", () => {
    expect(r.events.filter((e) => e.source === "budget")).toEqual([expect.objectContaining({ id: "budget:P1", date: "20270129", amount: 550, direction: "out", source: "budget" })]);
    expect(r.totals).toEqual({ remain: 850, remainUnknown: 2, cash: 550, requestCash: 220 });
  });
  it("장부에 없는 지급 요청은 남은 예산에서 빠지는 만큼 '요청분 예상 지급'으로 남는다(돈이 사라지지 않음)", () => {
    // 손계산: P1 실행가 1,000 = 쓴 돈 300 + 요청 200(공급가) + 남은 예산 500.
    // 예상 지급 = 요청 220(부가세 포함 그대로) + 남은 예산 550 = 770 = (1,000 − 300) × 1.1.
    expect(at("P1").requestCash).toBe(220);
    const out = r.events.filter((e) => e.label.startsWith("[P1]")).reduce((s, e) => s + e.amount, 0);
    expect(out).toBe(770);
    expect(out).toBe(Math.round((1_000 - 300) * 1.1));
    // 요청서에 예정일이 없으면 기준일 다음 금요일로 잡고 짐작 표시.
    expect(r.events.find((e) => e.id === "req:pay:n1")).toMatchObject({ date: "20261204", amount: 220, source: "payment", dateAssumed: true });
  });
  it("요청서에 지급예정일이 있으면 그 날짜를 쓴다(짐작하지 않음), 지났으면 다음 금요일", () => {
    const pay = (d: string) => [{ 번호: "1", 행사명: "[P1]진행", 파트너: "가", 금액: "220원", 지급예정일: d }];
    const future = budgetOutlook(projectResults(lines, projects, pay("2026-12-10"), "20261130"), projects, "20261130");
    const ev = future.events.find((e) => e.id === "req:pay:n1")!;
    expect(ev.date).toBe("20261210");
    expect(ev.dateAssumed).toBeUndefined();
    const past = budgetOutlook(projectResults(lines, projects, pay("2026-11-20"), "20261130"), projects, "20261130");
    expect(past.events.find((e) => e.id === "req:pay:n1")).toMatchObject({ date: "20261204", dateAssumed: true });
  });
  it("다음 금요일이 공휴일이면 그 전 영업일(대량이체·대표 보고와 같은 날)", () => {
    const pay = [{ 번호: "1", 행사명: "[P1]진행", 파트너: "가", 금액: "220원" }];
    const r = budgetOutlook(projectResults(lines, projects, pay, "20261228"), projects, "20261228");
    expect(r.events.find((e) => e.id === "req:pay:n1")!.date).toBe("20261231"); // 2027-01-01 공휴일 → 12/31
  });
  it("자금계획에 이미 있거나 본인이 체크한 요청(covered)은 예상에 두 번 넣지 않는다", () => {
    const c = budgetOutlook(res, projects, "20261130", { covered: ["pay:n1"] });
    expect(c.events.some((e) => e.id === "req:pay:n1")).toBe(false);
    expect(c.totals.requestCash).toBe(0);
    expect(c.totals.cash).toBe(550); // 남은 예산 쪽은 그대로
  });
  it("끝난 프로젝트라도 장부에 없는 요청은 나갈 돈으로 남는다", () => {
    const pays = [{ 번호: "7", 행사명: "[P2]끝남", 파트너: "다", 금액: "110원" }];
    const c = budgetOutlook(projectResults(lines, projects, pays, "20261130"), projects, "20261130");
    expect(c.projects.find((p) => p.code === "P2")).toMatchObject({ cash: null, requestCash: 110 });
    expect(c.events.find((e) => e.id === "req:pay:n7")!.amount).toBe(110);
  });
});

describe("projectVatRates (남은 예산 부가세 = 그 프로젝트 실제 매입 부가세 비율)", () => {
  const lines = [
    // P1: 과세 매입 1,000 + 부가세 100, 인건비(면세) 1,000 → 5%
    L("20261001", "a", "45100", 1_000, 0, "P1"), L("20261001", "a", "13500", 100, 0, ""), L("20261001", "a", "25100", 0, 1_100, ""),
    L("20261002", "b", "45100", 1_000, 0, "P1"), L("20261002", "b", "10300", 0, 1_000, ""),
    // P2: 한 전표에 P2 300·P3 100, 부가세 40 → P2 10%, P3 10%
    L("20261003", "c", "45100", 300, 0, "P2"), L("20261003", "c", "45100", 100, 0, "P3"), L("20261003", "c", "13500", 40, 0, ""), L("20261003", "c", "25100", 0, 440, ""),
  ];
  const v = projectVatRates(lines);
  it("프로젝트별 비율, 한 전표 여러 프로젝트는 원가 비율로 나눔", () => {
    expect(v.byCode.get("P1")).toBeCloseTo(0.05);
    expect(v.byCode.get("P2")).toBeCloseTo(0.1);
    expect(v.byCode.get("P3")).toBeCloseTo(0.1);
    expect(v.company).toBeCloseTo(140 / 2_400);
  });
  it("budgetOutlook 에 넘기면 1.1 대신 그 비율, 원가 없는 프로젝트는 회사 비율", () => {
    const projects = parseProjects([
      { 행사명: "[P1]하나", 실행가: "3,000", 행사일: "2026-12-10" },
      { 행사명: "[P9]아홉", 실행가: "1,000", 행사일: "2026-12-10" },
    ]).items;
    const res = projectResults(lines, projects, [], "20261130");
    const r = budgetOutlook(res, projects, "20261130", { vat: { byCode: v.byCode, company: 0.08 } });
    expect(r.projects.find((p) => p.code === "P1")).toMatchObject({ remain: 1_000, cash: 1_050, vatBasis: "project" });
    expect(r.projects.find((p) => p.code === "P9")).toMatchObject({ remain: 1_000, cash: 1_080, vatBasis: "company" });
  });
});

describe("예산 = max(실행가, 사전견적 × 원가율) (사용자 2026-12-04, 예전 프로그램 방식)", () => {
  const projects = parseProjects([
    { 행사명: "[A]행사 전", 행사일: "2026-12-20", 사전견적: "1,000", 실행가: "100" },
    { 행사명: "[B]실행가 큼", 행사일: "2026-12-20", 사전견적: "1,000", 실행가: "900" },
    { 행사명: "[C]끝남1", 행사일: "2026-10-01", 사전견적: "100", 관리팀: "승인" },
    { 행사명: "[D]견적금액만", 행사일: "2026-12-20", 견적금액: "1,000" },
  ]).items;
  const lines = [L("20261001", "1", "40100", 0, 100, "C"), L("20261001", "2", "45100", 60, 0, "C")];
  const res = projectResults(lines, projects, [], "20261130");
  it("원가율: 팀 목표 → 끝난 프로젝트 장부 원가율(회사) → 70%", () => {
    const r = budgetOutlook(res, projects, "20261130");
    const at = (c: string) => r.projects.find((p) => p.code === c)!;
    expect(at("A")).toMatchObject({ exec: 100, est: 600, budget: 600, remain: 600, remainExec: 100, estFrom: "사전견적" });   // 회사 실제 60%
    expect(at("A").costRate.from).toBe("회사 실제");
    expect(at("B")).toMatchObject({ budget: 900 });   // 실행가가 크면 실행가
    expect(at("D")).toMatchObject({ est: 600, estFrom: "견적금액", budget: 600 });
    const none = budgetOutlook(projectResults([], projects, [], "20261130"), projects, "20261130");
    expect(none.projects.find((p) => p.code === "A")).toMatchObject({ est: 700, budget: 700 });   // 자료 없으면 70%
    expect(howText(r.events.find((e) => e.id === "budget:A")!.how)).toContain("사전견적 1,000원 × 원가율 60%");
  });
  it("팀 목표 수익률이 있으면 1 − 목표", () => {
    const res2 = projectResults([...lines, { ...L("20261101", "3", "45100", 1, 0, "A"), deptCode: "D1", deptName: "1팀" }], projects, [], "20261130");
    expect(res2.projects.find((p) => p.code === "A")!.teamCode).toBe("D1");
    const r = budgetOutlook(res2, projects, "20261130", { goalRate: (c) => (c === "D1" ? 25 : null) });
    expect(r.projects.find((p) => p.code === "A")).toMatchObject({ est: 750 });
    expect(r.projects.find((p) => p.code === "A")!.costRate.from).toBe("팀 목표");
  });
});

describe("지난 행사도 사전견적 × 원가율, 팀장 승인(정산 끝)이면 남은 예산을 예상 출금에서 뺌(사용자 2026-12-04)", () => {
  it("행사가 지나도 사전견적 × 원가율", () => {
    const projects = parseProjects([{ 행사명: "[E]지난 행사", 행사일: "2026-11-01", 사전견적: "1,000", 실행가: "500" }]).items;
    const r = budgetOutlook(projectResults([], projects, [], "20261130"), projects, "20261130");
    expect(r.projects[0]).toMatchObject({ est: 700, estUsed: true, budget: 700, remain: 700, leadDone: false });
    expect(r.events.some((e) => e.id.startsWith("budget:E"))).toBe(true);
  });
  it("팀장 승인이면 남은 예산은 예상 출금에 없고, 장부에 없는 지급 요청만 한 번", () => {
    const projects = parseProjects([{ 행사명: "[F]정산 끝", 행사일: "2026-11-01", 사전견적: "1,000", 실행가: "500", 팀장: "승인완료" }]).items;
    const pays = [{ 번호: "9", 행사명: "[F]정산 끝", 파트너: "가", 금액: "110원" }];
    const r = budgetOutlook(projectResults([], projects, pays, "20261130"), projects, "20261130");
    expect(r.projects[0]).toMatchObject({ leadDone: true, cash: null, requested: 100, remain: 600, requestCash: 110 });
    expect(r.events.filter((e) => e.id.startsWith("budget:"))).toEqual([]);
    expect(r.events.filter((e) => e.id.startsWith("req:")).map((e) => e.amount)).toEqual([110]);
  });
});

describe("budgetOutlook — 남은 예산은 오늘까지 장부로(기준일 뒤 날짜로 미리 넣은 전표 빼고, 사용자 카드 2026-12-17)", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    it(`${y}년: plTo 로 손익만 늘고 쓴 돈·남은 예산은 그대로`, () => {
      const projects = parseProjects([{ 행사명: "[P1]진행", 행사일: `${y}-11-15`, 실행가: "1,000" }]).items;
      const lines = [L(`${y}1101`, "1", "45100", 300, 0, "P1"), L(`${y}1218`, "2", "45100", 100, 0, "P1")];
      const res = projectResults(lines, projects, [], `${y}1217`, null, {}, `${y}1218`);
      expect(res.projects[0]!.cost).toBe(400);
      expect(budgetOutlook(res, projects, `${y}1217`).projects[0]).toMatchObject({ spent: 300, remain: 700 });
    });
  }
});

// 중복 계산 묶음 3(금요일 출금일 한 곳): 남은 금요일 나누기도 bizday payDayFrom 을 쓴다. 옛 날짜 고르기(아래 손으로 옮긴 옛 규칙)와 2025~2030 모든 날 같은 날짜.
describe("budgetDueDates 남은 금요일 = 출금일 한 곳(payDayFrom)", () => {
  it("2025~2030 모든 기준일에서 옛 규칙과 같은 날짜, 모두 기준일 뒤 영업일", async () => {
    const { addDays, addMonths, endOfMonth, monthOf, weekdayOf } = await import("./util");
    const { payFriday, isOffDay } = await import("./bizday");
    const lastFri = (m: string) => { const e = endOfMonth(m); return addDays(e, -((weekdayOf(e) - 5 + 7) % 7)); };
    const old = (asOf: string) => {
      const first = addDays(asOf, ((5 - weekdayOf(asOf) + 7) % 7) || 7);
      let end = lastFri(monthOf(first));
      if (end <= first) end = lastFri(addMonths(monthOf(first), 1));
      const days: string[] = [];
      for (let d = first; d <= end; d = addDays(d, 7)) { const p = payFriday(d); if (p > asOf) days.push(p); }
      return days.length ? days : [first];
    };
    for (let d = "20250101"; d <= "20301231"; d = addDays(d, 1)) {
      const got = budgetDueDates("20240101", 1_000_000, d).map((x) => x.date);
      expect(got, d).toEqual(old(d));
      for (const g of got) { expect(g > d).toBe(true); expect(isOffDay(`${g.slice(0, 4)}-${g.slice(4, 6)}-${g.slice(6)}`), g).toBe(false); }
    }
  });
});

describe("판관비로 넣은 비용은 이미 쓴 것(사용자 카드 2026-12-29 「결산과 자금 함께 고치기」)", () => {
  const projects = parseProjects([{ 행사명: "[P1]진행", 행사일: "2026-11-15", 실행가: "1,000" }]).items;
  const row = (ls: JournalLine[], pays: Record<string, string>[] = [], prev: JournalLine[] | null = null, asOf = "20261130") => budgetOutlook(projectResults(ls, projects, pays, asOf, prev), projects, asOf);
  it("프로젝트 코드가 붙은 판관비는 올해·작년 모두 쓴 금액에 넣고, 코드 없는 판관비와 기준일 뒤 전표는 넣지 않는다", () => {
    const ls = [L("20261101", "1", "45100", 300, 0, "P1"), L("20261102", "2", "81200", 150, 0, "P1"), L("20261103", "3", "81200", 999, 0, ""), L("20261205", "4", "81200", 70, 0, "P1")];
    const r = row(ls, [], [L("20251220", "9", "82400", 50, 0, "P1")]);
    expect(r.projects[0]).toMatchObject({ spent: 500, remain: 500, remainExec: 500 });
    expect(howText(r.events.find((e) => e.id === "budget:P1")!.how)).toContain("판관비로 넣은 비용");
  });
  it("판관비로 이미 장부에 있는 요청은 남은 예산에서 한 번만 빼고, 아직 안 나간 지급은 예상 출금에 그대로 둔다", () => {
    const pay = [{ 번호: "1", 행사명: "[P1]진행", 파트너: "을", 금액: "330", 등록일: "2026-11-20" }];
    const booked = [L("20261118", "1", "81100", 330, 0, "P1", "을"), L("20261118", "1", "25300", 0, 330, "P1", "을")].map((l) => ({ ...l, tradeCode: "00010" }));
    const r = row(booked, pay);
    expect(r.projects[0]).toMatchObject({ spent: 330, requested: 0, remain: 670, requestCash: 330 });
    expect(r.events.some((e) => e.id.startsWith("req:") && e.amount === 330)).toBe(true);
  });
  it("미지급금 없이 판관비로만 적은 요청도 이미 쓴 것이라 또 빼지 않고, 아직 안 나간 지급은 예상 출금에 그대로 둔다", () => {
    const pay = [{ 번호: "1", 행사명: "[P1]진행", 파트너: "을", 금액: "330", 등록일: "2026-11-20" }];
    const r = row([{ ...L("20261118", "1", "81100", 300, 0, "P1", "을"), tradeCode: "00010" }], pay);
    expect(r.projects[0]).toMatchObject({ spent: 300, requested: 0, remain: 700, remainExec: 700, requestCash: 330 });
  });
  it("금액을 못 읽은 요청이 있으면 자금의 남은 예산은 모름, 결산의 남은 실행가는 읽은 것만 뺀 값", () => {
    const r = row([L("20261101", "1", "45100", 300, 0, "P1")], [{ 번호: "1", 행사명: "[P1]진행", 파트너: "을", 금액: "?", 등록일: "2026-11-20" }]);
    expect(r.projects[0]).toMatchObject({ requestUnknown: 1, remain: null, cash: null, remainExec: 700 });
  });
  it("기준일 뒤 날짜로 미리 넣은 요청은 쓴 금액에 아직 없으므로 요청으로 뺀다", () => {
    const pay = [{ 번호: "1", 행사명: "[P1]진행", 파트너: "을", 금액: "330", 등록일: "2026-11-20" }];
    const ls = [L("20261210", "1", "45100", 300, 0, "P1", "을")];
    const r = budgetOutlook(projectResults(ls, projects, pay, "20261130", null, {}, "20261231"), projects, "20261130");
    expect(r.projects[0]).toMatchObject({ spent: 0, requested: 300, remain: 700 });
  });
});
