import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import { yearView } from "../calc/yearview";
import type { Captures } from "../localstore";
import { renderCeoMonth, renderCeoYear } from "./docs";

// 1월에 12월 월간 보고(사용자 2026-12-04): 확장은 1월부터 올해 분개장만 모으고 작년 것은 「작년 분개장」으로 둔다.
// 줄 고유번호(sq_acttax2)는 장부 전체에서 하나뿐이다. 손숫자: 2026년 11/10 매출 500, 12/15 매출 700, 12/20 외주 200. 2027년 1/5 접대비 10.
const at = "2027-01-12T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: `${d}-${no}-${seq}`, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: "", nm_remark: "" });
const y2026 = [
  j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A"),
  j("20261215", "2", "1", "10800", "외상매출금", 700, 0, "1", "A"), j("20261215", "2", "2", "40100", "용역매출", 0, 700, "1", "A"),
  j("20261220", "3", "1", "45500", "외주용역비", 200, 0, "2", "B"), j("20261220", "3", "2", "10300", "보통예금", 0, 200, "2", "B"),
];
const y2027 = [j("20270105", "1", "1", "81300", "접대비", 10, 0, "2", "B"), j("20270105", "1", "2", "10300", "보통예금", 0, 10, "2", "B")];
const trial = (asOf: string, cash: number, ar: number, got = at) => ({ label: "시산표", parts: { t: { at: got, rows: [
  { cd_acctit: "10300", nm_acctit: "보통예금", llp: cash, rrp: 0 }, { cd_acctit: "10800", nm_acctit: "외상매출금", llp: ar, rrp: 0 },
], info: { 기준일: asOf } } } });
const plan = { label: "자금계획", parts: { "date=202701&cd_fitem=1": { at, rows: [
  { date: "20270115", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
] } } };
// 12월 31일에 본 자료(기준)
const dec: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: y2026 } } },
  wehago_trial_balance: trial("20261231", 800, 1200),
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: plan,
} as Captures;
// 1월 12일에 본 자료: 올해 분개장 + 작년 분개장·작년 말 시산표
const jan: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: y2027 } } },
  wehago_journal_prev: { label: "작년 분개장", parts: { a: { at, rows: y2026 } } },
  wehago_trial_balance: trial("20270112", 790, 1200),
  wehago_trial_balance_prev: trial("20261231", 800, 1200),
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 800 }, { cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 1200 }] } } },
  wehago_plan_detail: plan,
} as Captures;

const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("1월에 여는 12월 월간 보고는 작년 분개장으로 센다", () => {
  const ref = buildOwn(dec, "20261231", { minCash: null, focus: "month" })!.model;
  const m = buildOwn(jan, "20270112", { minCash: null, focus: "month" })!.model;
  it("12월 매출·이익·누계가 12월 31일에 본 것과 같다", () => {
    expect(m.monthSales.month).toBe("2026-12");
    expect(m.monthSales.sales).toBe(700);
    expect(m.monthSales.sales).toBe(ref.monthSales.sales);
    expect(m.profit.month).toMatchObject({ revenue: ref.profit.month.revenue, cost: ref.profit.month.cost });
    expect(m.profit.ytd).toMatchObject({ revenue: 1200, cost: ref.profit.ytd.cost });
    expect(m.yearMonths.map((f) => f.month)).toEqual(ref.yearMonths.map((f) => f.month));
  });
  it("계산서 미발행은 첫 화면과 같게 지금 장부로 센다", () => {
    const c = { ...jan, intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 행사명: "[P1] 행사", 클라이언트: "A", 행사일: "2026-12-10", 견적금액: "5000000", 실행가: "300", pro_num: "77" }] } } } } as Captures;
    const own = buildOwn(c, "20270112", { minCash: null })!.model.monthSales, mon = buildOwn(c, "20270112", { minCash: null, focus: "month" })!.model.monthSales;
    expect(own.invoicesDue).toHaveLength(1);
    expect(mon.invoicesDue).toEqual(own.invoicesDue); expect(mon.invoicesOther).toEqual(own.invoicesOther);
    expect(mon.sales).toBe(700);
  });
  it("작년 12월도 아직 잠정이면 작년 달 손익에 표시한다", () => {
    const months = buildOwn(jan, "20270112", { minCash: null })!.model.prevYear!.months;
    expect(months.filter((x) => x.provisional).map((x) => x.month)).toEqual(["2026-12"]);
  });
  it("앞으로의 숫자(이번 금요일 출금·잔액)는 지금 장부로", () => {
    expect(m.past).toBeUndefined();
    expect(m.asOf).toBe("2027-01-12");
    expect(m.fourWeeks.opening).toBe(790);
    expect(m.payouts.map((p) => p.amount)).toEqual([300]);
    const own = buildOwn(jan, "20270112", { minCash: null })!.model;   // 본인 확인표와 같은 앞날 숫자
    expect(m.sixMonths).toEqual(own.sixMonths);
    expect(m.nextYear.map((f) => f.month)).toEqual(own.sixMonths.filter((f) => f.month <= "2027-06").map((f) => f.month));
  });
  it("작년 분개장에 결산 마감 대체 전표(12/31, 손익 → 400 → 잉여금)가 있어도 12월 매출·누계는 그대로", () => {
    const close = [
      j("20261231", "90", "1", "40100", "용역매출", 1200, 0), j("20261231", "90", "2", "40000", "손익", 0, 1200),
      j("20261231", "91", "1", "40000", "손익", 200, 0), j("20261231", "91", "2", "45500", "외주용역비", 0, 200),
      j("20261231", "92", "1", "40000", "손익", 1000, 0), j("20261231", "92", "2", "37700", "미처분이익잉여금", 0, 1000),
    ];
    const closed = { ...jan, wehago_journal_prev: { label: "작년 분개장", parts: { a: { at, rows: [...y2026, ...close] } } } } as Captures;
    const c = buildOwn(closed, "20270112", { minCash: null, focus: "month" })!.model;
    expect(c.monthSales.sales).toBe(700);
    expect(c.profit.month).toMatchObject({ revenue: 700, cost: ref.profit.month.cost });
    expect(c.profit.ytd).toMatchObject({ revenue: 1200, cost: ref.profit.ytd.cost });
    const y = buildOwn(closed, "20270112", { minCash: null, focus: "month", until: "20261231" })!.model;
    expect(y.profit.ytd.revenue).toBe(1200);
  });
  it("재무 상태 표는 마감·원가 대체 전표까지 든 장부 그대로 되돌린다(시산표에도 그 전표가 들어 있음)", () => {
    const moved = [
      j("20261231", "95", "1", "17000", "진행중행사", 200, 0), j("20261231", "95", "2", "63300", "행사외주비", 0, 200),
      j("20261231", "96", "1", "45200", "행사매출원가", 200, 0), j("20261231", "96", "2", "17000", "진행중행사", 0, 200),
    ];
    const buy = [j("20261120", "4", "1", "63300", "행사외주비", 200, 0), j("20261120", "4", "2", "10300", "보통예금", 0, 200)];
    const c = { ...dec, wehago_journal: { label: "분개장", parts: { a: { at, rows: [...y2026.slice(0, 4), ...buy, ...moved] } } },
      wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [
        { cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }, { cd_acctit: "10800", nm_acctit: "외상매출금", llp: 1200, rrp: 0 }, { cd_acctit: "45200", nm_acctit: "행사매출원가", llp: 200, rrp: 0 },
      ], info: { 기준일: "20261231" } } } } } as Captures;
    const rows = buildOwn(c, "20270112", { minCash: null, focus: "month", until: "20261130" })!.model.statement!.rows;
    const cost = rows.filter((r) => /^(63300|633|45200|452)/.test(r.code)).map((r) => [r.code.slice(0, 3), r.amount]);
    expect(cost).toEqual([["633", 200]]);
  });
  // 코덱스 검토 보고 M03: 1월에 연 12월 보고의 제목 해·팀 목표 해는 보고 달의 해(지금 해가 아님). 여러 해로 확인.
  it("제목은 보고 달의 해(2026년 12월), 팀 목표도 그해 것", () => {
    expect(text(renderCeoMonth(m, { added: new Set<string>() }))).toContain("2026년 12월 월간 보고");
    const dept = (rows: Record<string, unknown>[]) => rows.map((r) => ({ ...r, nm_dept: "[0002]기획1팀" }));
    const dj = { ...jan, wehago_journal_prev: { label: "작년 분개장", parts: { a: { at, rows: dept(y2026) } } } } as Captures;
    const t = buildOwn(dj, "20270112", { minCash: null, focus: "month", targets: { d0002: 9 }, targetsByYear: { "2026": { d0002: 5000 }, "2027": { d0002: 9 } } })!.model;
    expect(t.teams.find((x) => x.name === "기획1팀")?.targetYear).toBe(5000);
  });
  // 연도 넘어갈 때 점검 #24: 팀 목표는 오늘의 해가 아니라 보고(장부)의 해 것. 1월에 올해 장부가 아직 없으면 작년 목표.
  for (const y of [2027, 2028, 2030]) it(`팀 목표는 장부의 해 것(${y}년 1월, 장부는 ${y - 1}년)`, () => {
    const shift = (rows: Record<string, unknown>[]) => rows.map((r) => ({ ...r, nm_dept: "[0002]기획1팀", da_date: String(y - 1) + String(r.da_date).slice(4), sq_acttax2: String(y - 1) + String(r.sq_acttax2).slice(4) }));
    const only = { ...dec, wehago_journal: { label: "분개장", parts: { a: { at: `${y}-01-05T00:00:00Z`, rows: shift(y2026) } } }, wehago_trial_balance: trial(`${y - 1}1231`, 800, 1200) } as Captures;
    const goals: Record<string, Record<string, number>> = { [String(y - 1)]: { d0002: 5000, "d0002:rate": 30 }, [String(y)]: { d0002: 9 } };
    const t = buildOwn(only, `${y}0105`, { minCash: null, targetsByYear: goals })!.model;
    expect(t.asOf.slice(0, 4)).toBe(String(y - 1));
    expect(t.teams.find((x) => x.name === "기획1팀")).toMatchObject({ targetYear: 5000, targetRate: 30 });
  });
  it("1월에 지난 달(11월)을 골라도 작년 분개장으로 센다", () => {
    const n = buildOwn(jan, "20270112", { minCash: null, focus: "month", until: "20261130" })!.model;
    expect(n.monthSales).toMatchObject({ month: "2026-11", sales: 500 });
    expect(n.past).toBeDefined();
  });
  it("작년 분개장이 없으면 12월 보고를 0원으로 내지 않고 자료 없음(코덱스 검토 보고 H04)", () => {
    const { wehago_journal_prev: _p, ...noPrev } = jan;
    expect(buildOwn(noPrev as Captures, "20270112", { minCash: null, focus: "month" })).toBeNull();
    expect(buildOwn(noPrev as Captures, "20270112", { minCash: null })).not.toBeNull();   // 본인 확인표·주간은 올해 장부로 그대로
  });
  it("연간 작년 보고: 작년 12월 31일까지 다시 센 지난 보고(앞날 숫자는 비움)", () => {
    const y = buildOwn(jan, "20270112", { minCash: null, focus: "month", until: "20261231" })!.model;
    expect(y.past).toBeDefined();
    expect(y.asOf).toBe("2026-12-31");
    expect(y.profit.ytd.revenue).toBe(1200);
    expect(y.sixMonths).toEqual([]);
  });
  it("문서로 그려진다: 1월의 12월 월간 보고·작년 연간 보고", () => {
    const st = { added: new Set<string>() };
    const mo = renderCeoMonth(buildOwn(jan, "20270112", { minCash: null, focus: "month" })!.model, st);
    expect(mo).toContain("12월");
    const yr = renderCeoYear(buildOwn(jan, "20270112", { minCash: null, focus: "month", until: "20261231" })!.model, st);
    expect(yr).toContain("2026년 연간 경영 보고");
  });
  it("지난 달·작년을 골랐는데 그 해 자료(작년 분개장)가 없으면 0원 보고 대신 자료 없음", () => {
    const { wehago_journal_prev: _p, ...noPrev } = jan;
    expect(buildOwn(noPrev as Captures, "20270112", { minCash: null, focus: "month", until: "20261130" })).toBeNull();
    expect(buildOwn(jan, "20270112", { minCash: null, focus: "month", until: "20251231" })).toBeNull();   // 2년 전 해
  });
});

// 연도 넘어갈 때 점검 4번: 1월 본인 확인표·주간의 「지난달」(작년 12월)은 작년 분개장에 있다. 0원으로 보이면 안 된다.
describe("1월 본인 확인표의 지난달(작년 12월)은 작년 분개장으로 센다", () => {
  const own = buildOwn(jan, "20270112", { minCash: null })!.model;
  it("지난달 들고 남: 12/20 외주 출금 200", () => {
    expect(own.lastMonth.month).toBe("2026-12");
    expect(own.lastMonth.outTotal).toBe(200);
    expect(own.evidence["out-out0"]?.map((e) => e.date)).toContain("2026-12-20");   // 근거 줄도 작년 줄로
  });
  it("지난달보다(12월): 매출 700·이익 500·출금 200", () => {
    expect(own.prevMonth).toMatchObject({ month: "2026-12", sales: 700, profit: 500, out: 200 });
  });
  it("예상 채점용 지난 날 잔액(12월 날들)은 작년 줄로 거꾸로 낸다: 12/19 끝 1000, 12/20 끝 800", () => {
    expect(own.fourWeeks.cashAt).toMatchObject({ "2026-12-19": 1000, "2026-12-20": 800, "2027-01-05": 790 });
  });
});

// 2026-12-24 전수 조사: 기준일 뒤 날짜로 미리 넣은 전표가 있으면 견주는 두 해의 끝 날이 달랐다.
describe("견주는 두 숫자는 같은 날까지", () => {
  const pre = [j("20270131", "7", "1", "81300", "접대비", 40, 0, "2", "B"), j("20270131", "7", "2", "26200", "미지급비용", 0, 40, "2", "B"),
    j("20270131", "8", "1", "10800", "외상매출금", 90, 0, "1", "A"), j("20270131", "8", "2", "40100", "용역매출", 0, 90, "1", "A")];
  const c = { ...jan, wehago_journal: { label: "분개장", parts: { a: { at, rows: [...y2027, ...pre] } } } } as Captures;
  const m = buildOwn(c, "20270112", { minCash: null })!.model;
  it("작년 같은 기간 비교의 올해 값(now)은 기준일까지, 누계는 넣은 전표 전부", () => {
    expect(m.prevYear!.same.until).toBe("2026-01-12");
    expect(m.prevYear!.now).toEqual({ revenue: 0, cost: 10, sga: 10, nonOpIncome: 0, nonOpExpense: 0 });
    expect(m.profit.ytd).toMatchObject({ revenue: 90, cost: 50 });
  });
  it("달마다: 올해도 작년도 비용 가운데 판관비를 따로 두고, 작년 열두 달의 합은 작년 한 해와 같다", () => {
    expect(m.plMonths.map((x) => [x.month, x.cost, x.sga])).toEqual([["2027-01", 50, 50]]);
    const py = m.prevYear!;
    expect(py.months.map((x) => x.month)).toEqual(Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, "0")}`));
    expect(py.months[11]).toMatchObject({ revenue: 700, cost: 200, sga: 0 });
    for (const k of ["revenue", "cost", "sga", "nonOpIncome", "nonOpExpense"] as const) expect(py.months.reduce((a, x) => a + (x[k] ?? 0), 0)).toBe(py.full[k]);
  });
  it("거래처 한눈에: 매출·매입도 미수·미지급과 같이 기준일까지", () => {
    const a = m.clients!.find((x) => x.client === "A")!;
    expect(a).toMatchObject({ sales: 0, ar: 1200 });
    expect(m.clients!.find((x) => x.client === "B")?.purchases).toBe(10);   // 넣은 전표 전부면 50
  });
  it("1월 본인 확인표의 손익분기 이익률은 작년 다 들어온 달로(작년 분개장 전체)", () => {
    const more = ["09", "10"].flatMap((x) => [j(`2026${x}10`, "1", "1", "10800", "외상매출금", 1000, 0, "1", "A"), j(`2026${x}10`, "1", "2", "40100", "용역매출", 0, 1000, "1", "A"),
      j(`2026${x}11`, "2", "1", "45500", "외주용역비", 600, 0, "2", "B"), j(`2026${x}11`, "2", "2", "10300", "보통예금", 0, 600, "2", "B")]);
    const b = buildOwn({ ...c, wehago_journal_prev: { label: "작년 분개장", parts: { a: { at, rows: [...more, ...y2026] } } } } as Captures, "20270112", { minCash: null })!.model.breakeven!;
    expect(b.used.map((u) => u.month)).toEqual(["2026-09", "2026-10", "2026-11"]);
    expect(b).toMatchObject({ rateYear: "2026", ytd: { revenue: 2500, cost: 1200, months: 3 } });
  });
});

// 월간 보고는 보고하는 달까지 자료가 다 들어온 뒤 내므로 그 달·누계를 잠정(*)으로 보지 않는다(사용자 2026-12-17).
// 본인 확인표(기준일 규칙)는 이번 달·지난달이 잠정 그대로.
describe("월간 보고의 잠정 표시는 보고하는 달 기준", () => {
  it("1월에 여는 12월 월간: 12월·누계 모두 확정", () => {
    const m = buildOwn(jan, "20270112", { minCash: null, focus: "month" })!.model;
    expect(m.profit.month.provisional).toBe(false);
    expect(m.profit.ytd).toMatchObject({ complete: true, provisional: false });
    expect(m.plMonths.filter((p) => p.provisional)).toEqual([]);
  });
  it("12월 31일 본인 확인표: 이번 달·누계는 잠정", () => {
    const own = buildOwn(dec, "20261231", { minCash: null })!.model;
    expect(own.profit.month.provisional).toBe(true);
    expect(own.profit.ytd.provisional).toBe(true);
  });
});

// 1·2월 보고의 손익분기 3달은 해를 넘는다: 작년 분개장(결산 대체 뺀 것)의 11·12월도 쓴다(검토 2026-12-17).
describe("손익분기 3달이 해를 넘을 때", () => {
  const feb: Captures = { ...jan, wehago_trial_balance: trial("20270210", 790, 1200, "2027-02-10T00:00:00Z") } as Captures;
  it("2월에 여는 1월 월간: 2026년 11월~2027년 1월", () => {
    const m = buildOwn(feb, "20270210", { minCash: null, focus: "month" })!.model;
    expect(m.breakeven!.used.map((u) => u.month)).toEqual(["2026-11", "2026-12", "2027-01"]);
  });
  it("작년 분개장이 없으면 올해 달만(0원 달을 지어내지 않음)", () => {
    const { wehago_journal_prev: _drop, ...noPrev } = feb as Record<string, unknown>;
    const m = buildOwn(noPrev as Captures, "20270210", { minCash: null, focus: "month" })!.model;
    expect(m.breakeven!.used.map((u) => u.month)).toEqual(["2027-01"]);
  });
});

describe("1월에 여는 12월 보고의 날짜별 잔액", () => {
  it("12월은 작년 장부, 1월부터는 지금 자금계획으로 이어진다", () => {
    const m = buildOwn(jan, "20270112", { minCash: null, focus: "month" })!.model;
    const on = (d: string) => m.cashDays.filter((x) => x.date === d).map((x) => x.bal);
    expect(m.cashDays[0]!.date).toBe("2026-12-01");
    expect([on("2026-12-19"), on("2026-12-20"), on("2026-12-31"), on("2027-01-05"), on("2027-01-15")]).toEqual([[1000], [800], [800], [790], [490]]);
  });
});

// 사용자 2026-12-27(시안 A 「재작년 칸 추가」): 2027년이 되어도 2025년을 볼 수 있어야 한다. 손숫자: 2025년 1/10 매출 300, 3/10 외주 100.
describe("재작년(2025)과의 비교", () => {
  const y2025 = [
    j("20250110", "1", "1", "10800", "외상매출금", 300, 0, "1", "A"), { ...j("20250110", "1", "2", "40100", "용역매출", 0, 300, "1", "A"), nm_project: "[W1][P9] 옛 행사" },
    { ...j("20250310", "2", "1", "45500", "외주용역비", 100, 0, "2", "B"), nm_project: "[W1][P9] 옛 행사" }, j("20250310", "2", "2", "10300", "보통예금", 0, 100, "2", "B"),
  ];
  const c = { ...jan, wehago_journal_prev2: { label: "재작년 분개장", parts: { a: { at, rows: y2025 } } }, wehago_trial_balance_prev2: trial("20251231", 500, 300) } as Captures;
  it("본인 모델: 재작년 한 해·같은 날까지·열두 달·재작년 말 자산·재작년 프로젝트", () => {
    const m = buildOwn(c, "20270112", { minCash: null })!.model;
    expect(m.prevYear2).toMatchObject({ year: 2025, full: { revenue: 300, cost: 100 }, same: { until: "2025-01-12", revenue: 300, cost: 0 } });
    expect(m.prevYear2!.months.map((x) => x.revenue - x.cost)).toEqual([300, 0, -100, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(m.statement!.prevEnd2).toMatchObject({ assets: 800, liabilities: 0 });
    expect(m.projectsPrev2).toMatchObject({ year: "2025", rows: [{ code: "P9", revenue: 300, cost: 100 }] });
    expect(m.evidence["projp2-P9"]!.reduce((a, l) => a + l.amount, 0)).toBe(200);
  });
  it("재작년 자료가 없으면 칸도 없고, 있어도 나머지 숫자는 그대로", () => {
    const a = buildOwn(jan, "20270112", { minCash: null })!.model, b = buildOwn(c, "20270112", { minCash: null })!.model;
    expect([a.prevYear2, a.projectsPrev2, a.statement!.prevEnd2]).toEqual([null, null, null]);
    const { evidence: _e, projectsPrev2: _p, prevYear2: _y, statement: _s, clientChange: cb, ...rest } = b, { evidence: _e2, projectsPrev2: _p2, prevYear2: _y2, statement: _s2, clientChange: ca, ...was } = a;
    expect(rest).toEqual(was);
    expect(cb).toMatchObject({ now: ca!.now, before: ca!.before, before2: 300 });
    expect([cb!.added.n, cb!.kept.n, cb!.gone.n]).toEqual([ca!.added.n, ca!.kept.n, ca!.gone.n]);
  });
  it("작년 장부가 없으면 재작년 칸도 만들지 않는다(화면마다 같게)", () => {
    const { wehago_journal_prev: _p, ...rest } = c as any, m = buildOwn(rest as Captures, "20270112", { minCash: null })!.model;
    expect(m.prevYear).toBeNull(); expect(m.prevYear2).toBeNull(); expect(m.projectsPrev2 ?? null).toBeNull();
  });
  it("1월에 낸 2026년 연간 보고에도 2025년이 작년 칸으로 나온다(12월에 보던 그대로)", () => {
    const m = buildOwn(c, "20270112", { minCash: null, focus: "month", until: "20261231" })!.model;
    expect(m.prevYear).toMatchObject({ year: 2025, full: { revenue: 300, cost: 100 } });
    expect(m.statement!.prevEnd).toMatchObject({ assets: 800, liabilities: 0 });
    expect(m.prevYear2).toBeNull();
  });
});

describe("거래처별 초기이월을 장부로 나눌 때의 점검(2026-12-28 사용자 카드 「작년 장부로 만들기」)", () => {
  const at = "2028-04-20T00:00:00Z", trial2 = (d: string, v: number) => trial(d, 0, v, at);
  const op = (g: number, ar: number, key = `bsflist_01&gisu=${g}`) => ({ label: "초기이월", parts: { [key]: { at, rows: [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: ar, gisu: String(g) }] } } });
  const ar = (y: number, v: number) => [j(`${y}0310`, "1", "1", "10800", "외상매출금", v, 0, "1", "A"), j(`${y}0310`, "1", "2", "40100", "용역매출", 0, v, "1", "A")];
  const jp = (y: number, rows: unknown[]) => ({ [`start_date=${y}0101&end_date=${y}1231&gisu=${y - 2024}`]: { at, rows } });
  const check = (c: unknown, day: string, until?: string) => buildOwn(yearView(c as Captures, day).captures, day, { minCash: null, ...(until ? { focus: "month", until } : {}) })!.model.checks.find((x) => x.title.startsWith("작년 말 잔액과 올해 초기이월"))!;
  it("작년 장부로 더한 합이 올해 초기이월과 다르면 「작년 말 잔액과 올해 초기이월」 점검이 어긋남으로 알린다", () => {
    const caps = (amt: number) => ({
      wehago_journal: { label: "분개장", parts: jp(2026, ar(2026, 700)) }, wehago_journal_prev: { label: "작년", parts: jp(2025, ar(2025, 500)) },
      wehago_trial_balance: trial2("20261231", 1200), wehago_opening: op(2, amt),
    });
    const bad = check(caps(505), "20261231");
    expect(bad.status).toBe("fail");
    expect(bad.detail).toContain("거래처별로 나누지 않았습니다");
    expect(check(caps(500), "20261231").status).not.toBe("fail");
  });
  it("지난 달·작년 보기에서 작년 초 거래처별 잔액을 모르면 맞는 자료를 어긋났다고 하지 않는다", () => {
    const caps = {
      wehago_journal: { label: "분개장", parts: jp(2028, ar(2028, 10)) },
      wehago_journal_prev: { label: "작년", parts: { ...jp(2027, ar(2027, 700)), ...jp(2026, ar(2026, 300)) } },
      wehago_trial_balance: trial2("20280420", 1510), wehago_trial_balance_prev: trial2("20271231", 1500),
      wehago_opening: op(4, 1500), wehago_opening_prev: op(3, 800),
    };
    expect(check(caps, "20280420", "20271231").status).not.toBe("fail");
    expect(check(caps, "20280420").status).not.toBe("fail");
  });
});
