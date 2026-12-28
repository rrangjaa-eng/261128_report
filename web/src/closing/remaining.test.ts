import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { estimateTax } from "./corptax";
import { remainingForecast, sgaHow, logEstimate, backtestRows, type EstimateLog } from "./remaining";
import { pickAsOf } from "./build";
import type { JournalLine } from "../calc/journal";
import { planOf, type Project, type ProjectResults } from "../calc/projects";
import type { BudgetRow } from "../calc/budget";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님). 11월 말까지 끝난 장부.
const L = (date: string, v: string, account: string, d: number, c: number, accountName = ""): JournalLine => ({ ...line(date, v, account, d, c), accountName });
const lines = [
  L("20260305", "1", "10800", 110_000_000, 0), L("20260305", "1", "40100", 0, 110_000_000, "용역매출"),
  L("20261110", "2", "80100", 4_000_000, 0, "급여"), L("20261110", "2", "10300", 0, 4_000_000),
  L("20261120", "3", "81800", 1_000_000, 0, "감가상각비"), L("20261120", "3", "21300", 0, 1_000_000),
  L("20261015", "4", "80100", 9_000_000, 0, "급여"), L("20261015", "4", "10300", 0, 9_000_000),
];
const P = (code: string, eventDate: string | null, quote: number | null, o: Partial<Project> = {}): Project => ({
  code, name: `행사 ${code}`, client: "", dept: "", team: "", eventDate, eventStart: eventDate, invoicedRaw: "", quote, quoteFrom: quote === null ? null : "견적금액", pre: null, budget: null, planRate: null,
  ceoApproved: false, mgmtApproved: false, leadApproved: true, leadDone: false, proNum: "", warnings: [], ...o });
const R = (code: string, revenue: number, pending = 0) => ({ code, whole: { revenue, cost: 0, profit: revenue, rate: null }, pending: { amount: pending, ids: [], items: pending ? [{ id: `q${code}`, amount: pending, date: null, partner: "" }] : [] }, prepaid: { amount: 0, evidence: [] as string[] } });
const B = (code: string, remain: number | null, closed = false) => ({ code, remain, remainExec: remain, closed }) as BudgetRow;
/** 프로젝트 결과(계획 칸은 projects.ts planOf 와 같게: 인트라넷 견적 → 계산서 안 낸 매출). */
const res = (rs: ReturnType<typeof R>[], ps: Project[]) => ({ projects: rs.map((r) => ({ ...r, plan: planOf(ps.find((p) => p.code === r.code)?.quote ?? null, null, r.whole.revenue) })) }) as unknown as ProjectResults;

describe("남은 달 예상", () => {
  const projects = [P("26001", "20261215", 30_000_000), P("26002", "20261120", 10_000_000), P("26003", "20270110", 50_000_000), P("26004", "20260301", 9_000_000), P("26005", null, 8_000_000), P("26006", "20261210", 7_000_000), P("26007", "20261205", 1_050_000)];
  const r = res([R("26001", 0, 11_000_000), R("26002", 4_000_000), R("26003", 0), R("26004", 0), R("26005", 0), R("26006", 0), R("26007", 1_000_000)], projects);
  const budget = [B("26001", 5_000_000), B("26002", -300_000), B("26006", 1_000_000, true)];
  const f = (costBasis: "요청" | "실행가") => remainingForecast({ year: 2026, basis: "20261130", lines, projects, res: r, budget, costBasis });
  it("매출 = 견적 − 장부 매출. 내년 행사·180일 넘은 행사·끝난 프로젝트·100,000원 이하는 빼고, 행사일 없는 것은 수만 센다", () => {
    const x = f("요청");
    expect(x.method).toBe("예상");
    expect(x.months).toBe(1);
    expect(x.projects.map((p) => p.code)).toEqual(["26001", "26002"]);
    expect(x.revenue).toBe(30_000_000 + 6_000_000);
    expect(x.noDate).toBe(1);
  });
  it("원가: 「요청」은 장부에 없는 지급 요청 ÷ 1.1, 「실행가」는 남은 실행가(0 아래는 0)까지", () => {
    expect(f("요청").cogs).toBe(10_000_000);
    expect(f("실행가").cogs).toBe(10_000_000 + 5_000_000);
  });
  it("판관비 = 끝난 마지막 달 실제(감가상각비 뺌) × 남은 달 수", () => {
    expect(f("요청").sgaMonthly).toBe(4_000_000);
    expect(remainingForecast({ year: 2026, basis: "20261031", lines, projects, res: r, budget, costBasis: "요청" }).sga).toBe(9_000_000 * 2);
  });
  it("대손상각비도 결산 때 한 번 넣는 비용이라 매달 되풀이로 보지 않는다: 근거 달에 전표가 있어도 남은 판관비는 그대로(2026-12-28)", () => {
    const g = (o: Partial<Parameters<typeof remainingForecast>[0]>) => remainingForecast({ year: 2026, basis: "20261031", lines, projects: [], res: null, budget: [], costBasis: "요청", ...o });
    const bad = (d: string) => [L(d, "b", "83500", 5_000_000, 0, "대손상각비"), L(d, "b", "10900", 0, 5_000_000)];
    const plain = g({}), x = g({ lines: [...lines, ...bad("20261031")] });
    expect([x.sga, x.sgaMonthly, x.sgaSoFar]).toEqual([plain.sga, plain.sgaMonthly, plain.sgaSoFar]);
    expect(x.sgaYearEnd.some((a) => a.code.startsWith("835"))).toBe(false);
    for (const [y, basis, open] of [[2027, "20270115", true], [2027, "20270228", false], [2030, "20300115", true]] as const) {
      const pay = [L(`${y - 1}1210`, "p", "80100", 1_000_000, 0, "급여")];
      const f2 = (prevLines: JournalLine[]) => g({ year: y, basis, open, lines: [], prevLines }).sga;
      expect(f2([...pay, ...bad(`${y - 1}1231`)])).toBe(f2(pay));
      expect(f2(pay)).toBeGreaterThan(0);
    }
  });
  it("12월 말 장부면 남은 달이 없고, 인트라넷 자료가 없으면 남은 매출 0(늘리지 않음, 새 일감 넣지 않음 2026-12-17)", () => {
    expect(remainingForecast({ year: 2026, basis: "20261231", lines, projects, res: r, budget, costBasis: "요청" }).method).toBe("없음");
    const x = remainingForecast({ year: 2026, basis: "20261130", lines, projects: [], res: null, budget: [], costBasis: "요청" });
    expect(x.method).toBe("예상");
    expect(x.noIntranet).toBe(true);
    expect(x.revenue).toBe(0);
    expect(x.cogs).toBe(0);
    expect(x.sga).toBe(remainingForecast({ year: 2026, basis: "20261130", lines, projects, res: r, budget, costBasis: "요청" }).sga);
  });
});

describe("남은 원가: 장부에 있는 것은 빼고, 아직 없는 요청은 빠짐없이(사용자 카드 2026-12-29)", () => {
  const item = (id: string, amount: number, o: object = {}) => ({ id, amount, date: null, partner: "을", ...o });
  const run = (items: ReturnType<typeof item>[], b: Partial<BudgetRow> = {}, quote: number | null = 10_000_000) => {
    const ps = [P("26001", "20261120", quote)];
    const r = res([{ ...R("26001", 10_000_000), pending: { amount: items.reduce((n, q) => n + q.amount, 0), ids: [], items } } as unknown as ReturnType<typeof R>], ps);
    return remainingForecast({ year: 2026, basis: "20261130", lines, projects: ps, res: r, budget: [{ ...B("26001", 0), requestUnknown: 0, ...b }], costBasis: "실행가" });
  };
  it("미지급금으로 이미 장부에 있는 요청은 남은 원가에 또 넣지 않는다", () => {
    expect(run([item("1", 715_000, { liab: true }), item("2", 550_000)]).cogs).toBe(500_000);
  });
  it("관리팀 승인이 끝났어도 장부에 없는 요청은 넣고(100,000원 이하도), 남은 실행가는 넣지 않는다", () => {
    const x = run([item("1", 99_000)], { closed: true, remainExec: 3_000_000 });
    expect(x.projects.map((p) => [p.revenue, p.requested, p.budgetLeft, p.cost])).toEqual([[0, 90_000, 0, 90_000]]);
  });
  it("관리팀 승인이 끝난 프로젝트의 남은 매출은 지금처럼 넣지 않는다", () => {
    const x = run([item("1", 99_000)], { closed: true }, 30_000_000);
    expect([x.revenue, x.cogs]).toEqual([0, 90_000]);
  });
  const pre = (event: string, o: Partial<BudgetRow> = {}, asYear = 2026) => {
    const ps = [P("26001", event, 10_000_000)];
    const r = res([{ ...R("26001", 10_000_000), prepaid: { amount: 3_000_000, evidence: [] } }], ps);
    return remainingForecast({ year: asYear, basis: `${asYear}1130`, lines, projects: ps, res: r, budget: [{ ...B("26001", 0), requestUnknown: 0, ...o }], costBasis: "요청" });
  };
  it("올해 행사에 먼저 낸 선급금은 아직 원가로 바뀌지 않았어도 연말 예상 원가에 넣는다(남은 달 원가 「요청」이어도, 승인이 끝났어도)", () => {
    for (const y of [2026, 2027, 2030]) expect(pre(`${y}1104`, {}, y).projects.map((p) => [p.prepaid, p.cost])).toEqual([[3_000_000, 3_000_000]]);
    expect(pre("20261104", { closed: true }).cogs).toBe(3_000_000);
  });
  it("내년 행사의 선급금은 올해 원가가 아니다", () => expect(pre("20270110").cogs).toBe(0));
  it("작년 행사의 남은 선급금은 새해 원가로 본다(사용자 카드 2026-12-29 「새해 원가로 보기」)", () => {
    for (const y of [2027, 2028, 2031]) expect(pre(`${y - 1}1220`, { closed: true }, y).cogs).toBe(3_000_000);
  });
  it("견적이 없어도 확실한 지급 요청은 넣고, 매출은 넣지 않는다", () => {
    const x = run([item("1", 550_000)], { remainExec: 9_000_000 }, null);
    expect([x.revenue, x.cogs]).toEqual([0, 500_000]);
  });
  it("금액을 못 읽은 요청이 있는 프로젝트는 0원으로 넘기지 않고 따로 알리며, 남은 실행가는 그대로 넣는다", () => {
    const x = run([], { remainExec: 3_000_000, requestUnknown: 2 });
    expect(x.unknownRequests).toEqual([{ code: "26001", name: "행사 26001", n: 2 }]);
    expect(x.projects.map((p) => [p.budgetLeft, p.cost, p.requestUnknown])).toEqual([[3_000_000, 3_000_000, 2]]);
    expect(run([]).unknownRequests).toEqual([]);
  });
  it("180일이 지난 행사라도 확실한 지급 요청과 선급금은 넣고, 어림(남은 매출·남은 실행가)만 뺀다", () => {
    const ps = [P("26001", "20260301", 30_000_000)];
    const r = res([{ ...R("26001", 10_000_000, 1_100_000), prepaid: { amount: 3_000_000, evidence: [] } }], ps);
    const x = remainingForecast({ year: 2026, basis: "20261130", lines, projects: ps, res: r, budget: [{ ...B("26001", 5_000_000), requestUnknown: 0 }], costBasis: "실행가" });
    expect(x.projects.map((p) => [p.revenue, p.requested, p.prepaid, p.budgetLeft, p.cost])).toEqual([[0, 1_000_000, 3_000_000, 0, 4_000_000]]);
    expect(x.settled).toEqual([]);
  });
  it("행사일이 없는 프로젝트는 못 읽은 요청만 있어도 넣지 못한 수에 센다", () => {
    const ps = [P("26001", null, 10_000_000)];
    const f = (requestUnknown: number) => remainingForecast({ year: 2026, basis: "20261130", lines, projects: ps, res: res([R("26001", 10_000_000)], ps), budget: [{ ...B("26001", 0), requestUnknown }], costBasis: "실행가" }).noDate;
    expect([f(1), f(0)]).toEqual([1, 0]);
  });
});

describe("매출이 끝난 프로젝트는 남은 매출에서 뺀다(사용자 카드 2026-12-28 「답한 대로 빼기」)", () => {
  const M = 1_000_000, at = "2026-11-30T03:00:00Z";
  const run = (o: { lead?: boolean; answer?: "more" | "done"; sig?: string; pending?: number; event?: string | null } = {}) => {
    const ps = [P("26001", o.event === undefined ? "20261120" : o.event, 10 * M)];
    return remainingForecast({ year: 2026, basis: "20261130", lines, projects: ps, res: res([R("26001", 4 * M, o.pending ?? 0)], ps), budget: [{ ...B("26001", 0), leadDone: !!o.lead }], costBasis: "실행가",
      invoices: o.answer ? { "26001": { answer: o.answer, sig: o.sig ?? `${10 * M}|${4 * M}`, at } } : {} });
  };
  it("답이 없거나 「더 끊을 것」이면 견적 − 장부 매출을 그대로 넣는다", () => {
    for (const x of [run(), run({ answer: "more" })]) { expect(x.revenue).toBe(6 * M); expect(x.settled).toEqual([]); }
  });
  it("「이 금액으로 끝났음」이면 빼고, 뺀 금액과 까닭을 남긴다", () => {
    const x = run({ answer: "done" });
    expect(x.revenue).toBe(0); expect(x.projects).toEqual([]);
    expect(x.settled).toEqual([{ code: "26001", name: "행사 26001", amount: 6 * M, why: "답" }]);
  });
  it("답한 뒤 견적이나 장부 매출이 바뀌었으면 그 답을 쓰지 않는다(첫 화면이 다시 묻는 때와 같음)", () => {
    const x = run({ answer: "done", sig: `${10 * M}|${3 * M}` });
    expect(x.revenue).toBe(6 * M); expect(x.settled).toEqual([]);
  });
  it("팀장 승인(정산 끝)이면 답이 없어도 뺀다", () => {
    const x = run({ lead: true });
    expect(x.revenue).toBe(0); expect(x.settled.map((p) => p.why)).toEqual(["팀장 승인"]);
  });
  it("장부에 없는 지급 요청은 매출이 끝났어도 원가로 남는다", () => {
    for (const x of [run({ answer: "done", pending: 1.1 * M }), run({ lead: true, pending: 1.1 * M })]) {
      expect(x.revenue).toBe(0); expect(x.cogs).toBe(M); expect(x.projects.map((p) => [p.revenue, p.cost])).toEqual([[0, M]]);
    }
  });
  it("작은 원가(10만 원 이하)도 매출을 뺐다고 함께 사라지지 않는다", () => {
    expect(run({ pending: 99_000 }).cogs).toBe(90_000);
    for (const x of [run({ answer: "done", pending: 99_000 }), run({ lead: true, pending: 99_000 })]) { expect(x.revenue).toBe(0); expect(x.cogs).toBe(90_000); }
  });
  it("뺀 것으로 세는 것은 원래 넣었을 프로젝트만(내년 행사·행사일 없음은 아님)", () => {
    for (const x of [run({ lead: true, event: "20270110" }), run({ lead: true, event: null })]) { expect(x.settled).toEqual([]); expect(x.noDate).toBe(0); }
  });
});

describe("연말 어림 = 끝난 달 장부 + 남은 달 예상", () => {
  const st = statementsFrom([], lines, "20261130");
  const rm = remainingForecast({ year: 2026, basis: "20261130", lines, projects: [P("26001", "20261215", 30_000_000)], res: res([R("26001", 0, 11_000_000)], [P("26001", "20261215", 30_000_000)]), budget: [], costBasis: "요청" });
  it("세전이익은 장부 누계에 남은 달 예상만 더한다(12달로 늘리지 않음)", () => {
    const e = estimateTax(st, [], { yearEnd: true, remain: rm });
    const book = 110_000_000 - 4_000_000 - 9_000_000 - 1_000_000;
    expect(e.pretax).toBe(book + 30_000_000 - 10_000_000 - 4_000_000);
    // 감가상각비 한 해 금액을 모르면 그 줄만 지금 속도(1,000,000 × 12/11)로 채운다.
    const d = estimateTax(st, [], { yearEnd: true, remain: rm, dep: { booked: 1_000_000, annual: null, source: "없음" as never, why: "" } });
    expect(d.pretax).toBe(e.pretax - (Math.round(1_000_000 * 12 / 11) - 1_000_000));
    expect(e.steps[0]!.amount).toBe(140_000_000);
    expect(e.steps[0]!.note).toMatch(/1~11월 장부 110,000,000원\s\+ 남은 몫 예상 30,000,000원/);
  });
  it("남은 달 예상이 없으면 장부 그대로(12달로 늘리지 않음, 새 일감 어림 금지 2026-12-17)", () => {
    expect(estimateTax(st, [], { yearEnd: true }).steps[0]!.amount).toBe(st.revenue);
  });
});

describe("기준일: 안 끝난 해를 골라도 12월 31일로 보지 않는다", () => {
  it("올해를 고르면 오늘까지의 가장 늦은 그해 날짜", () => {
    expect(pickAsOf(["20251230", "20261115", "20261130"], "20261201", 2026)).toBe("20261130");
  });
});

describe("달마다 남기는 연말 어림·작년 대조", () => {
  const e = (month: string, pretax: number): EstimateLog => ({ year: 2026, month, day: `${month}01`, basis: "", method: "예상", revenue: 0, pretax, base: 0, payable: 0, dep: 0 });
  it("같은 달은 마지막 값으로 덮어쓰고 달 순서로 둔다", () => {
    const log = logEstimate(logEstimate(logEstimate([], e("202612", 1)), e("202611", 2)), e("202612", 3));
    expect(log.map((x) => [x.month, x.pretax])).toEqual([["202611", 2], ["202612", 3]]);
  });
  it("총부담세액은 계산하지 않고 보류로 둔다", () => {
    const rows = backtestRows({ pretax: 10, base: 12, computed: 1, local: 0 }, { base: 11, total: 5 }, 2025);
    expect(rows.find((r) => r.label === "지방소득세")?.note).toBe("산출세액의 10%");
    expect(rows.find((r) => r.label === "과세표준")).toMatchObject({ calc: 12, filed: 11 });
    expect(rows.find((r) => r.label === "총부담세액")).toMatchObject({ calc: null, filed: 5 });
  });
});

describe("1월처럼 끝난 달이 없을 때도 남은 달 예상으로(사용자 카드 2026-12-17, 12달로 늘리지 않음)", () => {
  for (const y of [2027, 2028, 2029, 2030]) {
    const prevLines = [L(`${y - 1}1210`, "p1", "80100", 5_000_000, 0, "급여"), L(`${y - 1}1220`, "p2", "81800", 700_000, 0, "감가상각비"), L(`${y - 1}1105`, "p3", "80100", 9_000_000, 0, "급여")];
    const jan = [L(`${y}0110`, "1", "80100", 1_500_000, 0, "급여"), L(`${y}0110`, "1", "10300", 0, 1_500_000)];
    const P1 = P(`${y % 100}001`, `${y}0320`, 20_000_000);
    const x = remainingForecast({ year: y, basis: `${y}0115`, open: true, lines: jan, prevLines, projects: [P1], res: res([R(P1.code, 0, 2_200_000)], [P1]), budget: [], costBasis: "요청" });
    it(`${y}년 1월 15일: 프로젝트 견적·요청으로 남은 달을 센다`, () => {
      expect(x.method).toBe("예상");
      expect(x.revenue).toBe(20_000_000);
      expect(x.cogs).toBe(2_000_000);
    });
    it(`${y}년 1월 15일: 판관비는 작년 12월 실제(감가상각비 뺌) × 12달 − 1월 지금까지`, () => {
      expect(x.sgaMonthly).toBe(5_000_000);
      expect(x.sga).toBe(5_000_000 * 12 - 1_500_000);
      expect(x.sgaFrom).toBe(`${y - 1}12`);
    });
    it(`${y}년: 작년 12월 장부가 없으면 1월 지금까지 속도로 채우고 알린다`, () => {
      const z = remainingForecast({ year: y, basis: `${y}0115`, open: true, lines: jan, prevLines: [], projects: [P1], res: res([R(P1.code, 0)], [P1]), budget: [], costBasis: "요청" });
      expect(z.method).toBe("예상");
      expect(z.sgaFrom).toBe(null);
      const days = y % 4 === 0 ? 366 : 365;
      expect(z.sga).toBe(Math.round(1_500_000 * (days / 15)) - 1_500_000);
    });
  }
});

// 2026-12-24 전수 조사: 지난달 비용은 다음 달 말까지 들어오므로(잠정 달), 월초에 지난달을 기준으로 삼으면 남은 판관비가 작게 잡힌다.
describe("남은 판관비의 근거 달 = 장부가 다 들어온 마지막 달(기준일 달의 두 달 전)", () => {
  const ls = [L("20261010", "1", "80100", 6_000_000, 0, "급여"), L("20261110", "2", "80100", 1_000_000, 0, "급여")];
  const run = (o: Partial<Parameters<typeof remainingForecast>[0]>) =>
    remainingForecast({ year: 2026, basis: "20261130", asOf: "20261202", to: "20261202", lines: ls, projects: [], res: null, budget: [], costBasis: "요청", ...o });
  it("12월 초: 10월 실제로 덜 들어온 11월과 12월을 달마다 채운다", () => {
    const x = run({});
    expect([x.sgaFrom, x.sgaMonth, x.sgaMonthly, x.sgaMonths]).toEqual(["202610", 10, 6_000_000, 2]);
    expect(x.sga).toBe(5_000_000 + 6_000_000);
    expect(sgaHow(x)).toContain("10월 실제 6,000,000원 × 2달");
  });
  it("11월이 10월보다 많으면 11월은 더 채우지 않는다", () => {
    expect(run({ lines: [ls[0]!, L("20261110", "2", "80100", 7_000_000, 0)] }).sga).toBe(6_000_000);
  });
  it("근거 달 장부가 없으면 끝난 마지막 달로", () => {
    const x = run({ lines: [ls[1]!] });
    expect([x.sgaFrom, x.sga]).toEqual(["202611", 1_000_000]);
  });
  it("1월 장부가 1월 31일까지면 근거 달은 작년 12월(하루만 11월로 돌아가지 않음)", () => {
    const x = remainingForecast({ year: 2027, basis: "20270131", asOf: "20270131", to: "20270131", lines: [L("20270110", "1", "80100", 1_000, 0)], prevLines: [L("20261110", "1", "80100", 3_000, 0), L("20261210", "2", "80100", 9_000, 0)], projects: [], res: null, budget: [], costBasis: "요청" });
    expect([x.sgaFrom, x.sgaMonths, x.sga]).toEqual(["202612", 12, 9_000 * 12 - 1_000]);
  });
  it("2월에는 작년 12월이 근거 달, 덜 들어온 1월부터 12월까지 채운다", () => {
    const x = remainingForecast({ year: 2027, basis: "20270131", asOf: "20270205", to: "20270205", lines: [L("20270110", "1", "80100", 1_000, 0)], prevLines: [L("20261210", "1", "80100", 5_000, 0)], projects: [], res: null, budget: [], costBasis: "요청" });
    expect([x.sgaFrom, x.sgaMonths, x.sga]).toEqual(["202612", 12, 5_000 * 12 - 1_000]);
    expect(sgaHow(x)).toContain("2026년 12월 실제");
  });
});

// 경영 살핌 ② 계정별 연말 예상(사용자 2026-12-17): 남은 판관비를 같은 근거 달의 계정(묶음) 비율로 나눈다. 합은 결산의 남은 판관비와 원 단위로 같다.
describe("남은 판관비를 계정별로(sgaByAccount)", () => {
  it("끝난 마지막 달 계정 비율대로, 감가상각비는 빼고, 합 = sga", () => {
    const ls = [L("20261110", "1", "80100", 3_000_000, 0, "급여"), L("20261111", "2", "81101", 1_000_000, 0, "복리후생비_식대"), L("20261120", "3", "81800", 1_000_000, 0, "감가상각비"),
      L("20261015", "4", "80100", 9_000_000, 0, "급여")];
    const x = remainingForecast({ year: 2026, basis: "20261031", lines: ls, projects: [], res: null, budget: [], costBasis: "요청" });
    expect(x.sgaByAccount).toEqual([{ code: "80100", amount: 18_000_000 }]);
    const y = remainingForecast({ year: 2026, basis: "20261130", lines: ls, projects: [], res: null, budget: [], costBasis: "요청" });
    expect(y.sgaByAccount).toEqual([{ code: "80100", amount: 3_000_000 }, { code: "81100", amount: 1_000_000 }]);
    expect(y.sgaByAccount.reduce((n, a) => n + a.amount, 0)).toBe(y.sga);
  });
  it("나눠 떨어지지 않으면 끝수 큰 계정부터 1원씩(합은 sga 그대로)", () => {
    const prevLines = [L("20261210", "1", "80100", 1, 0), L("20261210", "2", "81100", 1, 0), L("20261210", "3", "82100", 1, 0)];
    const jan = [L("20270105", "1", "80100", 1, 0)];
    const x = remainingForecast({ year: 2027, basis: "20270115", open: true, lines: jan, prevLines, projects: [], res: null, budget: [], costBasis: "요청" });
    expect(x.sga).toBe(35);
    expect(x.sgaByAccount.map((a) => a.amount)).toEqual([12, 12, 11]);
  });
  it("근거 달 판관비가 음수(환입이 더 큼)여도 나눈 합 = sga", () => {
    const ls = [L("20261110", "1", "80100", 300, 0), L("20261111", "2", "81100", 0, 500)];
    const x = remainingForecast({ year: 2026, basis: "20261031", lines: [...ls.map((l) => ({ ...l, date: l.date.replace("1110", "1010").replace("1111", "1011") }))], projects: [], res: null, budget: [], costBasis: "요청" });
    expect(x.sga).toBe(-400);
    expect(x.sgaByAccount.reduce((n, a) => n + a.amount, 0)).toBe(-400);
  });
  it("남은 달이 없으면 빈 목록", () => {
    expect(remainingForecast({ year: 2026, basis: "20261231", lines, projects: [], res: null, budget: [], costBasis: "요청" }).sgaByAccount).toEqual([]);
  });
});

describe("계정별 연말 예상(sgaYearEnd) = 기준일까지 장부 + 남은 판관비 나눔, 결산 계산이 한 번 셈", () => {
  const ls = [L("20260310", "1", "80100", 2_000_000, 0, "급여"), L("20260312", "1", "81100", 500_000, 0, "복리후생비"),
    L("20261110", "2", "80100", 3_000_000, 0, "급여"), L("20261111", "3", "81101", 1_000_000, 0, "복리후생비_식대"), L("20261120", "4", "81800", 1_000_000, 0, "감가상각비")];
  const sum = (a: { amount: number }[]) => a.reduce((n, x) => n + x.amount, 0);
  it("판관비 계정(감가상각비 뺌)만, 합 = 기준일까지 판관비(감가상각비 뺌) + 남은 판관비", () => {
    const r = remainingForecast({ year: 2026, basis: "20261130", lines: ls, projects: [], res: null, budget: [], costBasis: "요청" });
    expect(r.sgaYearEnd).toEqual([{ code: "80100", amount: 5_000_000 + 3_000_000 }, { code: "81100", amount: 1_500_000 + 1_000_000 }]);
    expect(sum(r.sgaYearEnd)).toBe(6_500_000 + r.sga);
  });
  it("1월(끝난 달 없음)에도 합 = 1월 지금까지 + 남은 판관비 = 작년 12월 × 12", () => {
    const prevLines = [L("20261210", "1", "80100", 1_000, 0), L("20261210", "2", "81100", 500, 0)];
    const jan = [L("20270105", "1", "80100", 300, 0)];
    const r = remainingForecast({ year: 2027, basis: "20270115", open: true, lines: jan, prevLines, projects: [], res: null, budget: [], costBasis: "요청" });
    expect(sum(r.sgaYearEnd)).toBe(1_500 * 12);
  });
  it("남은 달이 없으면(12월 말 기준) 연말 예상 = 올해 장부 그대로", () => {
    const r = remainingForecast({ year: 2026, basis: "20261231", lines: ls, projects: [], res: null, budget: [], costBasis: "요청" });
    expect(r.sgaYearEnd).toEqual([{ code: "80100", amount: 5_000_000 }, { code: "81100", amount: 1_500_000 }]);
  });
  it("근거 달에 환입(음수 계정)이 섞이면 남은 판관비는 같은 부호 계정끼리만 나눔(합 = sga)", () => {
    const mixed = [L("20261010", "1", "80100", 1_000, 0), L("20261011", "2", "81100", 0, 999)];
    const r = remainingForecast({ year: 2026, basis: "20261031", lines: mixed, projects: [], res: null, budget: [], costBasis: "요청" });
    expect(r.sga).toBe(2);
    expect(r.sgaByAccount).toEqual([{ code: "80100", amount: 2 }]);
  });
});

// 사용자 카드 2026-12-24 「12월 장부까지 반영」: 확정 = 넣은 그해 전표 전부(to), 남은 몫 = 거기에 아직 없는 것만.
describe("진행 중인 달 장부까지 반영(to)", () => {
  const nov = L("20261110", "1", "80100", 4_000_000, 0, "급여");
  const run = (o: Partial<Parameters<typeof remainingForecast>[0]>) =>
    remainingForecast({ year: 2026, basis: "20261130", to: "20261224", lines: [nov], projects: [], res: null, budget: [], costBasis: "실행가", ...o });
  const sum = (a: { amount: number }[]) => a.reduce((n, x) => n + x.amount, 0);
  it("남은 판관비 = 직전 달 실제 − 이번 달에 이미 넣은 것(감가상각비 뺌)", () => {
    const x = run({ lines: [nov, L("20261210", "2", "80100", 1_500_000, 0, "급여"), L("20261211", "3", "81800", 700_000, 0, "감가상각비")] });
    expect(x.sga).toBe(2_500_000);
    expect(x.sgaSoFar).toBe(1_500_000);
    expect(x.to).toBe("20261224");
  });
  it("이번 달에 이미 직전 달보다 많이 넣었으면 남은 판관비 0, 계정별 연말 예상은 장부 그대로", () => {
    const x = run({ lines: [nov, L("20261210", "2", "80100", 5_000_000, 0, "급여")] });
    expect(x.sga).toBe(0);
    expect(x.sgaYearEnd).toEqual([{ code: "80100", amount: 9_000_000 }]);
  });
  it("남은 달이 여럿이면 달마다 뺀다: 이번 달에 더 쓴 몫이 다음 달 몫을 줄이지 않는다", () => {
    const x = run({ basis: "20261031", to: "20261120", lines: [L("20261010", "1", "80100", 4_000_000, 0), L("20261110", "2", "80100", 6_000_000, 0)] });
    expect(x.sga).toBe(4_000_000);
    expect(sum(x.sgaYearEnd)).toBe(4_000_000 + 6_000_000 + 4_000_000);
  });
  it("직전 달 판관비가 음수(환입)여도 부호가 뒤집히지 않는다", () => {
    expect(run({ lines: [L("20261110", "1", "80100", 0, 400), L("20261210", "2", "80100", 0, 500)] }).sga).toBe(0);
  });
  it("1월(끝난 달 없음)에 미리 넣은 뒤 날짜 전표도 지금까지에 넣고 남은 몫에서 뺀다", () => {
    const x = run({ year: 2027, basis: "20270115", to: "20270125", open: true, prevLines: [L("20261210", "p", "80100", 5_000_000, 0)], lines: [L("20270110", "1", "80100", 1_000_000, 0), L("20270125", "2", "80100", 2_000_000, 0)] });
    expect(x.sga).toBe(5_000_000 * 12 - 3_000_000);
    expect(sum(x.sgaYearEnd)).toBe(5_000_000 * 12);
  });
  it("계산서를 다 냈어도 원가가 남은 프로젝트는 원가를 넣는다(이익이 부풀지 않게). 팀장 승인(정산 끝)이면 남은 실행가는 넣지 않는다", () => {
    const ps = [P("26001", "20261215", 30_000_000), P("26002", "20261215", 10_000_000), P("26003", "20261215", 10_000_000), P("26004", "20261215", 10_000_000)];
    const x = run({ projects: ps, res: res([R("26001", 30_000_000, 2_200_000), R("26002", 12_000_000), R("26003", 10_000_000), R("26004", 10_000_000)], ps),
      budget: [B("26001", 5_000_000), { ...B("26002", 3_000_000), leadDone: true }, B("26003", 4_000_000, true), B("26004", 90_000)] });
    expect(x.projects.map((p) => [p.code, p.revenue, p.cost])).toEqual([["26001", 0, 7_000_000]]);
    expect(x.revenue).toBe(0);
    expect(x.cogs).toBe(7_000_000);
  });
  it("팀장 승인(정산 끝) 프로젝트는 남은 매출(사용자 카드 2026-12-28)도 남은 실행가도 넣지 않는다(장부에 없는 요청만)", () => {
    const ps = [P("26001", "20261215", 30_000_000)];
    const x = run({ projects: ps, res: res([R("26001", 10_000_000, 1_100_000)], ps), budget: [{ ...B("26001", 5_000_000), leadDone: true }] });
    expect(x.projects.map((p) => [p.revenue, p.budgetLeft, p.cost])).toEqual([[0, 0, 1_000_000]]);
  });
});
