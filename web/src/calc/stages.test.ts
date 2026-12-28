import { describe, expect, it } from "vitest";
import { howText } from "./how";
import { line } from "./testdata";
import type { JournalLine } from "./journal";
import { projectStages, requestsVsEvent, stageProjectsFromResults, stageRequestsFromRows, STALL_DAYS, type StageProject } from "./stages";
import { stagesView } from "./stagesView";

// 가짜 자료(실제 회사·금액 아님).
const L = (date: string, account: string, debit: number, credit: number, code: string | null): JournalLine =>
  ({ ...line(date, "1", account, debit, credit), projectCode: code, project: code ? `[9][${code}] 가` : "" });
const P = (code: string, o: Partial<StageProject> = {}): StageProject =>
  ({ code, name: `행사${code}`, team: "기획팀", quote: 1000, quoteFrom: "견적금액", revenue: 0, cost: 0, done: false, ...o });

const asOf = "20261130";   // 장부일. 잠정 구간 = 2026-10-01 이후.

describe("projectStages", () => {
  it("금액 못 읽은 지급요청은 0원으로 세지 않고 「모름 N건」(사용자 카드 Q3)", () => {
    const r = projectStages([P("C")], [], [{ id: "pay:n1", code: "C", amount: null, date: "20260701", reg: null },
      { id: "pay:n2", code: "C", amount: 50, date: "20260702", reg: null }], asOf);
    const why = r.rows[0]!.stageWhy;
    expect(why).toContain("지급요청 2건 50원 · 모름 1건");
  });
  it("단계는 자료로 확인되는 것만: 매출 > 원가 > 지급요청 > 견적", () => {
    const lines = [L("20260810", "45100", 300, 0, "A"), L("20260910", "40100", 0, 500, "B"), L("20260905", "45100", 200, 0, "B")];
    const r = projectStages([P("A", { cost: 300 }), P("B", { revenue: 500, cost: 200 }), P("C"), P("D"), P("E", { quote: null })], lines,
      [{ id: "pay:n1", code: "C", amount: 50, date: "20260701", reg: null }], asOf);
    const by = new Map(r.rows.map((x) => [x.code, x]));
    expect(by.get("A")!.stage).toBe("원가 발생");
    expect(by.get("A")!.stageWhy).toContain("2026-08-10");
    expect(by.get("B")!.stage).toBe("매출 발행");
    expect(by.get("B")!.lastRevenue).toBe("20260910");
    expect(by.get("C")!.stage).toBe("지급요청만 있음");
    expect(by.get("D")!.stage).toBe("견적만 있음");
    expect(by.get("E")!.stage).toBe("자료 없음");
    // 입금 단계는 없다.
    expect(r.rows.every((x) => !String(x.stage).includes("입금"))).toBe(true);
    expect(howText(r.how)).toContain("입금 완료");
  });

  it("멈춘 날 = 장부일 − 마지막 움직임(장부·지급요청 중 늦은 날), 유형", () => {
    const lines = [L("20260801", "45100", 300, 0, "A"), L("20260701", "40100", 0, 100, "L"), L("20260702", "45100", 400, 0, "L"),
      L("20260601", "40100", 0, 900, "S"), L("20260601", "45100", 100, 0, "S")];
    const r = projectStages([P("A", { cost: 300 }), P("L", { revenue: 100, cost: 400 }), P("S", { revenue: 900, cost: 100 }), P("R"), P("Q")], lines,
      [{ id: "pay:n1", code: "R", amount: 10, date: "20260815", reg: null }, { id: "pay:n2", code: "A", amount: 10, date: "20260901", reg: null }], asOf);
    const by = new Map(r.rows.map((x) => [x.code, x]));
    expect(by.get("A")!.lastMove).toBe("20260901");     // 지급요청이 장부보다 늦음
    expect(by.get("A")!.lastMoveFrom).toBe("지급요청");
    expect(by.get("A")!.days).toBe(90);
    expect(by.get("A")!.kind).toBe("cost-only");
    expect(by.get("L")!.kind).toBe("loss");
    expect(by.get("S")!.kind).toBe("after-sales");
    expect(by.get("R")!.kind).toBe("request-only");
    expect(by.get("Q")!.kind).toBe("quote-only");
    expect(by.get("Q")!.days).toBeNull();
    expect(by.get("Q")!.stalled).toBeNull();
    // 기본 정렬: 멈춘 지 오래된 순, 날짜 모름은 맨 뒤.
    expect(r.rows.map((x) => x.code)).toEqual(["S", "L", "R", "A", "Q"]);
  });

  it("잠정 구간(전월 1일 이후) 움직임은 날 수와 관계없이 멈춤 아님, 기준일 뒤 줄은 안 봄", () => {
    const lines = [L("20261001", "45100", 300, 0, "A"), L("20261205", "40100", 0, 1, "A")];
    const r = projectStages([P("A", { cost: 300 })], lines, [], asOf, { stallDays: 30 });
    const a = r.rows[0]!;
    expect(r.provisionalFrom).toBe("20261001");
    expect(a.lastMove).toBe("20261001");
    expect(a.days).toBe(60);
    expect(a.provisional).toBe(true);
    expect(a.stalled).toBe(false);
    expect(a.kind).toBeNull();
  });

  it("기준 날 수는 인자로, 기본 60일", () => {
    const lines = [L("20260920", "45100", 300, 0, "A")];
    expect(projectStages([P("A", { cost: 300 })], lines, [], "20261231").rows[0]!.stalled).toBe(true);    // 102일, 잠정 구간(11/1~) 밖
    expect(projectStages([P("A", { cost: 300 })], lines, [], "20261231", { stallDays: 120 }).rows[0]!.stalled).toBe(false);
    expect(STALL_DAYS).toBe(60);
  });

  it("끝난 프로젝트는 빼고 수를 알림, includeDone 이면 넣음", () => {
    const ps = [P("A"), P("B", { done: true })];
    const r = projectStages(ps, [], [], asOf);
    expect(r.included).toBe(1);
    expect(r.excludedDone).toBe(1);
    expect(projectStages(ps, [], [], asOf, { includeDone: true }).included).toBe(2);
  });
});

describe("어댑터", () => {
  it("지급요청: pro_num 코드 먼저, 다르면 뺌, 지급요청일 없으면 등록일", () => {
    const intranet = [{ code: "A", proNum: "11" }, { code: "B", proNum: "22" }];
    const r = stageRequestsFromRows([
      { 번호: 1, pro_num: "11", 행사명: "[A] 가", 금액: "1,000", 지급요청일: "2026-08-01" },
      { 번호: 2, pro_num: "22", 행사명: "[A] 가", 금액: "10" },
      { 번호: 3, 행사명: "[B] 나", 금액: "20", 등록일: "2026-09-02 10:00" },
    ], intranet);
    expect(r.skipped).toBe(1);
    expect(r.requests).toEqual([
      { id: "pay:n1", code: "A", amount: 1000, date: "20260801", reg: null },
      { id: "pay:n3", code: "B", amount: 20, date: "20260902", reg: "20260902" },
    ]);
  });

  it("행사 뒤 등록: 등록일·행사일 둘 다 아는 요청만, 날수 = 행사 끝난 날 → 등록일(앞이면 음수)", () => {
    const reqs = [
      { id: "pay:n1", code: "A", amount: 1000, date: "20260801", reg: "20260810" },
      { id: "pay:n2", code: "A", amount: 10, date: null, reg: null },
      { id: "pay:n3", code: "B", amount: 20, date: "20260902", reg: "20260720" },
      { id: "pay:n4", code: "C", amount: 30, date: null, reg: "20260905" },
    ];
    expect(requestsVsEvent(reqs, new Map([["A", "20260801"], ["B", "20260725"]]))).toEqual([
      { id: "pay:n1", code: "A", amount: 1000, reg: "20260810", event: "20260801", days: 9 },
      { id: "pay:n3", code: "B", amount: 20, reg: "20260720", event: "20260725", days: -5 },
    ]);
  });

  it("ProjectResults → StageProject: whole(작년 포함)·끝남", () => {
    const base = { inIntranet: true, teamCode: "1", team: "기획팀", revenue: 0, cost: 0, profit: 0, rate: null, prior: null, plan: { quote: 500, budget: 1, profit: null, rate: null, unbilled: 430 },
      wholeToday: { revenue: 0, cost: 0 }, budgetUse: null, pending: { amount: 0, ids: [], items: [] }, ambiguous: [], prepaid: { amount: 0, evidence: [] }, sgaToday: 0, evidence: { revenue: [], cost: [] } };
    const res = { projects: [
      { ...base, code: "A", name: "가", whole: { revenue: 70, cost: 30, profit: 40, rate: null } },
      { ...base, code: "Z", name: "", inIntranet: false, whole: { revenue: 0, cost: 0, profit: 0, rate: null } },
    ] };
    const out = stageProjectsFromResults(res, [{ code: "A", name: "가", quoteFrom: "사전견적" }], (c) => c === "A", (c) => (c === "A" ? "답" : null));
    expect(out).toEqual([{ code: "A", name: "가", team: "기획팀", quote: 500, quoteFrom: "사전견적", unbilled: 430, end: "답", revenue: 70, cost: 30, done: true }]);
  });
});

describe("매출이 끝난 프로젝트의 「견적과 차이」", () => {
  it("덜 끊긴 금액 옆에 더 낼 계산서가 없다는 까닭을 적는다", () => {
    const of = (end: StageProject["end"]) => howText(projectStages([P("A", { revenue: 400, unbilled: 600, end })], [L("20261110", "40100", 0, 400, "A")], [], asOf).rows[0]!.how);
    expect(of(null)).toContain("견적보다 장부 매출이 600원 적음"); expect(of(null)).not.toContain("더 낼 계산서 없음");
    expect(of("팀장 승인")).toContain("더 낼 계산서 없음"); expect(of("팀장 승인")).toContain("팀장 승인으로 정산이 끝남");
  });
});

describe("매출이 끝났는데 장부 매출이 0원인 프로젝트", () => {
  const of = (end: StageProject["end"]) => projectStages([P("A", { cost: 300, unbilled: 1000, end })], [L("20260801", "45100", 300, 0, "A")], [], asOf);
  it("까닭을 적고, 계산서를 내라고 하지 않는다", () => {
    const r = of("다른 곳"), h = stagesView(r);
    expect(r.rows[0]!.kind).toBe("cost-ended");
    expect(howText(r.rows[0]!.how)).toContain("더 낼 계산서 없음");
    expect(h).not.toContain("매출 계산서 발행 여부 확인");
  });
  it("끝나지 않았으면 전과 같다", () => {
    const r = of(null);
    expect(r.rows[0]!.kind).toBe("cost-only");
    expect(howText(r.rows[0]!.how)).not.toContain("견적과 차이");
  });
});

describe("stagesView", () => {
  it("표: 번호 독립 칸, 숫자 칸 class n, 계산 방법, 끝난 수 알림", () => {
    const r = projectStages([P("A", { cost: 300 }), P("B", { done: true })], [L("20260801", "45100", 300, 0, "A")], [], asOf);
    const h = stagesView(r);
    expect(h).toContain(`<td class="c-code">A</td>`);
    expect(h).toContain(`<td class="n" data-l="장부 원가">300</td>`);
    expect(h).toContain(`<details class="how"><summary>계산 방법</summary>`);
    expect(h).toContain("완료된 1개는 제외");
    expect(h).toContain("매출 계산서 발행 여부 확인");
    expect(h).not.toContain("돈");
  });
  it("유형 설명 표는 접힌 칸 안, 줄에는 유형 이름만(설명은 말풍선) — 줄이 3~4줄로 높아지지 않게", () => {
    const r = projectStages([P("A", { cost: 300 })], [L("20260801", "45100", 300, 0, "A")], [], asOf);
    const h = stagesView(r);
    expect(h).toContain(`<details class="how stage-kinds"><summary>정체 유형 설명·권장 행동</summary>`);
    const row = h.slice(h.indexOf(`<tr id="r-stage-A"`));
    expect(row.slice(0, row.indexOf("</tr>"))).not.toContain(`<span class="sub">권장:`);
    expect(row.slice(0, row.indexOf("</tr>"))).toMatch(/<span title="[^"]*권장: [^"]*">/);
  });
});
