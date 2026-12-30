import { describe, it, expect } from "vitest";
import { howText } from "../calc/how";
import { buildOwn } from "./fromCalc";
import { closingForecast, projectBudget } from "./derive";
import { workload } from "../calc/workload";
import type { Captures } from "../localstore";

const at = "2026-12-04T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "" });
// 손숫자: 보통예금 1,000 시작, 11/10 매출 500(P1, 거래처 A), 11/20 외주 200(P1, 거래처 B) 지급.
const journal = [
  j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[W1][P1] 행사"),
  j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[W1][P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
];
const caps = (extra: Captures = {}): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: journal } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [
    { cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 },
  ], info: { 기준일: "20261130" } } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [
    { date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
    { date: "20261210", yn_inout: "입금", nm_fitem: "매출", cd_trade: "1", nm_trade: "A", mn_fplan: "500" },
  ] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 계산서: "발행", 견적금액: "500", 실행가: "300" }] } } },
  ...extra,
} as Captures);

describe("buildOwn: 모은 자료 → 본인 확인표", () => {
  it("분개장이 없으면 null(가짜 숫자를 만들지 않음)", () => {
    expect(buildOwn({}, "20261130")).toBeNull();
  });

  it("기준일은 시산표 기준일까지, 오늘 잔액은 시산표 현금, 이번 금요일 출금은 자금계획", () => {
    const { model: m, missing } = buildOwn(caps(), "20261130")!;
    expect(m.sample).toBe(false);
    expect(m.asOf).toBe("2026-11-30");
    expect(m.fourWeeks.opening).toBe(800);
    expect(m.accounts).toEqual([{ id: "10300", bank: "", name: "보통예금", balance: 800 }]);
    expect(m.fourWeeks.payDate).toBe("2026-12-04");
    expect(m.payouts.map((p) => [p.client, p.amount])).toEqual([["B", 300]]);
    expect(m.fourWeeks.flows).toEqual([{ date: "2026-12-10", in: 500, out: 0 }]);
    expect(missing.some((t) => t.includes("오늘 잔액"))).toBe(false);
  });

  it("팀은 분개장 부서 코드로(인트라넷 팀 칸 이름은 쓰지 않음)", () => {
    const dj = journal.map((r) => (r.nm_project ? { ...r, nm_dept: "[0002]기획1팀" } : r));
    const { model: m } = buildOwn(caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: dj } } } }), "20261130")!;
    expect(m.teams.map((t) => [t.id, t.name, t.actualYtd])).toEqual([["d0002", "기획1팀", 500]]);
    expect(m.projects.find((x) => x.id === "P1")!.teamId).toBe("d0002");
    const { model: m2 } = buildOwn(caps(), "20261130")!;   // 부서 칸이 없으면 팀 모름
    expect(m2.teams.map((t) => t.name)).toEqual(["팀 모름"]);
  });

  it("매출·이익·프로젝트 숫자와 근거 전표 합이 같다", () => {
    const { model: m } = buildOwn(caps(), "20261130")!;
    expect(m.monthSales.sales).toBe(500);
    expect(m.profit.month.revenue).toBe(500);
    expect(m.profit.month.cost).toBe(200);
    const p = m.projects.find((x) => x.id === "P1")!;
    expect([p.actualRevenue, p.actualCost, p.planRevenue, p.planCost]).toEqual([500, 200, 500, 300]);
    const ev = m.evidence["proj-P1"]!;
    expect(ev.reduce((s, l) => s + l.amount, 0)).toBe(500 - 200);
    expect(m.costAccounts.map((c) => [c.code, c.ytd])).toEqual([["45500", 200]]);
  });

  it("비용 계정별은 이익 표 비용과 같은 기간·같은 합(월간은 보고 달까지, 기준일 뒤 같은 해 전표는 이번 달 칸에 안 섞음)", () => {
    // 12/3 복리후생비 50(보고 달 11월 뒤), 12/15 외주 70(기준일 11/30 뒤, 같은 해)
    const more = [...journal,
      j("20261203", "3", "5", "81100", "복리후생비", 50, 0), j("20261203", "3", "6", "10300", "보통예금", 0, 50),
      j("20261215", "4", "7", "45500", "외주용역비", 70, 0, "2", "B", "[W1][P1] 행사"), j("20261215", "4", "8", "10300", "보통예금", 0, 70)];
    const c = caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: more } } } } as Captures);
    const sum = (m: ReturnType<typeof buildOwn>) => {
      const x = m!.model;
      return { month: x.costAccounts.reduce((s, a) => s + a.month, 0), ytd: x.costAccounts.reduce((s, a) => s + a.ytd, 0),
        plMonth: x.profit.month.cost, plYtd: x.profit.ytd.cost };
    };
    const mm = sum(buildOwn(c, "20261205", { minCash: null, focus: "month" }));
    expect([mm.month, mm.ytd]).toEqual([200, 200]);
    expect([mm.month, mm.ytd]).toEqual([mm.plMonth, mm.plYtd]);
    const own = buildOwn(c, "20261130")!;
    expect(own.model.costAccounts.find((a) => a.code === "45500")!.month).toBe(200);
    const o = sum(own);
    expect([o.month, o.ytd]).toEqual([o.plMonth, o.plYtd]);
  });

  it("지급 요청: 프로젝트는 pro_num 코드, 품목·세부사항은 상세(pro_num·quo_num 으로 이음), 코드가 엇갈리면 null", () => {
    const c = caps({
      intranet_payments: { label: "지급", parts: { p: { at, rows: [
        { 번호: "9", 파트너: "B", 금액: "300", 지급예정일: "2026-12-04", 행사명: "[P1] 행사", pro_num: "77", quo_num: "5" },
        { 번호: "10", 파트너: "C", 금액: "50", 지급예정일: "2026-12-04", 행사명: "[P9] 다른 행사", pro_num: "77", quo_num: "6" },
      ] } } },
      intranet_payment_details: { label: "상세", parts: { "pro_num=77&quo_num=5&cmd=check": { at, rows: [
        { pro_num: "77", quo_num: "5", 품목: [{ 품목: "음향" }, { 품목: "조명" }], 세부사항: "본행사" },
      ] } } },
    } as Captures);
    c.intranet_projects!.parts.p!.rows[0]!.pro_num = "77";
    const { model: m } = buildOwn(c, "20261130")!;
    const q = m.payouts[0]!.request!;
    expect([q.project, q.item, q.detail, q.reason]).toEqual([{ code: "P1", name: "행사" }, "음향, 조명", "본행사", "[P1] 행사"]);
    const q2 = m.unplannedRequests.find((x) => x.client === "C")!;
    expect([q2.project, q2.item, q2.detail]).toEqual([null, "", ""]);
  });

  it("시산표가 없으면 잔액을 모른다고 밝힌다", () => {
    const c = caps(); delete c.wehago_trial_balance;
    const { missing } = buildOwn(c, "20261130")!;
    expect(missing.some((t) => t.startsWith("오늘 잔액을 알 수 없습니다"))).toBe(true);
  });

  it("최소 보유현금을 넘겨 주면 그대로 쓰고 조언에 잔액 경고가 붙는다", () => {
    const { model: m } = buildOwn(caps(), "20261130", { minCash: 600 })!;
    expect(m.minCash).toBe(600);
    expect(m.advice.some((a) => a.ref === "fw-low" && a.figure === 500)).toBe(true);
  });

  it("월간 보고용(focus: month): 기준일이 달 끝이면 그 달, 아니면 지난달 한 달로 매출·이익·들고 남을 맞춘다", () => {
    const a = buildOwn(caps(), "20261130", { minCash: null, focus: "month" })!.model;
    expect([a.lastMonth.month, a.monthSales.month, a.profit.month.label, a.monthSales.complete]).toEqual(["2026-11", "2026-11", "11월", true]);
    expect(a.monthSales.sales).toBe(500);
    const c = caps(); c.wehago_journal!.parts.a!.rows.push(j("20261202", "3", "5", "81100", "복리후생비", 10, 0), j("20261202", "3", "6", "10300", "보통예금", 0, 10));
    const b = buildOwn(c, "20261203", { minCash: null, focus: "month" })!.model;
    expect([b.lastMonth.month, b.monthSales.month, b.monthSales.sales, b.profit.month.cost]).toEqual(["2026-11", "2026-11", 500, 200]);
  });

  it("지난 달 보고(until): 그 달 말일을 기준일로, 그 뒤 전표는 빼고, 잔액은 시산표에서 거꾸로, 앞날 숫자는 비움", () => {
    const c = caps(); c.wehago_journal!.parts.a!.rows = [...journal, j("20261015", "9", "90", "81100", "복리후생비", 50, 0), j("20261015", "9", "91", "10300", "보통예금", 0, 50)];   // 사본(journal 은 다른 테스트와 같이 씀)
    const m = buildOwn(c, "20261130", { minCash: null, focus: "month", until: "20261031" })!.model;
    expect([m.asOf, m.lastMonth.month, m.monthSales.month, m.past?.latest]).toEqual(["2026-10-31", "2026-10", "2026-10", "2026-11-30"]);
    expect([m.monthSales.sales, m.profit.month.cost, m.profit.ytd.revenue]).toEqual([0, 50, 0]);   // 11월 매출 500·외주 200 은 안 셈
    expect(m.fourWeeks.opening).toBe(1000);   // 11/30 시산표 800 − 11월 보통예금 증감(−200)
    expect([m.sixMonths, m.nextYear, m.expectedAll, m.unbooked]).toEqual([[], [], [], []]);
    expect(buildOwn(c, "20261130", { minCash: null, focus: "month" })!.model.past).toBeUndefined();
    expect(buildOwn(c, "20261130", { minCash: null, focus: "month", until: "20261130" })!.model.past).toBeUndefined();   // 지금 장부일과 같으면 지금 보고
  });

  it("지난달 비교는 분개장에서 바로 계산(첫 보고부터 나옴), 그 달 전표가 없으면 null", () => {
    const c = caps(); c.wehago_journal!.parts.a!.rows.push(j("20261202", "3", "5", "81100", "복리후생비", 10, 0), j("20261202", "3", "6", "10300", "보통예금", 0, 10));
    const m = buildOwn(c, "20261203")!.model;
    expect(m.prevMonth).toEqual({ month: "2026-11", in: 0, out: 200, sales: 500, profit: 300, end: 800, overdue: null, provisional: true, sga: 0, nonOpIncome: 0, nonOpExpense: 0 });   // 12/3 기준 11월은 비용 전표가 아직 들어오는 달(잠정)
    expect(buildOwn(caps(), "20261130", { minCash: null, focus: "month" })!.model.prevMonth).toBeNull();   // 10월 전표 없음
  });

  it("해를 넘긴 프로젝트: 작년 원가를 예산·예상에 더하고 작년 포함 수익률을 보임", () => {
    const c = caps({ wehago_journal_prev: { label: "작년 분개장", parts: { a: { at, rows: [
      j("20251201", "1", "1", "45500", "외주용역비", 100, 0, "2", "B", "[W1][P1] 행사"), j("20251201", "1", "2", "10300", "보통예금", 0, 100, "2", "B"),
    ] } } } } as Captures);
    const p = buildOwn(c, "20261130")!.model.projects.find((x) => x.id === "P1")!;
    expect(p.prior).toEqual({ revenue: 0, cost: 100 });
    expect([p.actualRevenue, p.actualCost]).toEqual([500, 200]);   // 올해 숫자는 그대로
    expect(projectBudget({ ...p, requested: 0, done: false, estBudget: null })).toMatchObject({ committed: 300, remain: 0 });   // 실행가 300 = 작년 100 + 올해 200
    // 예산 = max(실행가 300, 사전견적 500 × 원가율 70%(끝난 프로젝트 장부 자료 없음) = 350) = 350 → 남은 50(사용자 2026-12-04, 지난 행사도 같음)
    expect(p.estBudget).toBe(350);
    expect(projectBudget({ ...p, requested: 0, done: false })).toMatchObject({ committed: 300, remain: 50 });
    expect(buildOwn(caps(), "20261130")!.model.projects.find((x) => x.id === "P1")!.prior).toBeNull();
  });

  it("남은 예산 한 길: 보고 프로젝트의 쓴 돈은 계산(budgetOutlook)의 값, 금액 못 읽은 요청이 있으면 모름(전수 조사 묶음 4)", () => {
    const pay = (amt: string) => caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [
      { 번호: "9", 파트너: "B", 금액: amt, 지급예정일: "2026-12-04", 행사명: "[P1] 행사", pro_num: "77", quo_num: "5" }] } } } } as Captures);
    const p1 = (c: Captures) => buildOwn(c, "20261130")!.model.projects.find((x) => x.id === "P1")!;
    expect([p1(caps()).budgetSpent, p1(caps()).requestUnknown]).toEqual([200, undefined]);
    const bad = p1(pay("삼백"));
    expect(bad.requestUnknown).toBe(1);   // 못 읽은 요청 건수
    expect(projectBudget({ ...bad, done: false }).remain).toBeNull();
  });

  it("금액을 못 읽은 승인 전 지급 요청은 사라지지 않고 「금액 모름」 줄로(합계에 안 넣음, 사용자 카드 Q3 2026-12-23)", () => {
    const c = caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [
      { 번호: "9", 파트너: "B", 금액: "삼백", 지급예정일: "2026-12-04", 행사명: "[P1] 행사", pro_num: "77", quo_num: "5" }] } } } } as Captures);
    const m = buildOwn(c, "20261130")!.model;
    expect(m.unplannedRequests).toEqual([]);
    expect(m.unreadRequests.map((q) => [q.client, q.raw])).toEqual([["B", "삼백"]]);
    expect(m.requests?.find((r) => r.client === "B")?.amount).toBeNull();
  });

  it("작년 프로젝트(연도 고르기): 작년 분개장 줄로만 센 그해 매출·원가, 작년에 끝난 프로젝트도 들어감, 근거 전표 붙음", () => {
    const c = caps({ wehago_journal_prev: { label: "작년 분개장", parts: { a: { at, rows: [
      j("20251201", "1", "1", "45500", "외주용역비", 100, 0, "2", "B", "[W1][P1] 행사"), j("20251201", "1", "2", "10300", "보통예금", 0, 100, "2", "B"),
      // 작년에만 있는 예전 코드 093(올해 줄·지금 인트라넷 없음) → 올해 표엔 없고 작년 표에만
      j("20250610", "2", "3", "10800", "외상매출금", 400, 0, "1", "A", "[W9][093] 옛 행사"), j("20250610", "2", "4", "40100", "용역매출", 0, 400, "1", "A", "[W9][093] 옛 행사"),
      j("20250620", "3", "5", "45500", "외주용역비", 300, 0, "2", "B", "[W9][093] 옛 행사"), j("20250620", "3", "6", "10300", "보통예금", 0, 300, "2", "B"),
      // 프로젝트 칸이 빈 원가 줄은 어느 프로젝트에도 넣지 않음
      j("20250701", "4", "7", "45500", "외주용역비", 50, 0, "2", "B"), j("20250701", "4", "8", "10300", "보통예금", 0, 50, "2", "B"),
    ] } } } } as Captures);
    const m = buildOwn(c, "20261130")!.model;
    expect(m.projects.some((x) => x.id === "093")).toBe(false);
    expect(m.projectsPrev?.year).toBe("2025");
    const rows = Object.fromEntries(m.projectsPrev!.rows.map((r) => [r.code, r]));
    expect(Object.keys(rows).sort()).toEqual(["093", "P1"]);
    expect(rows["093"]).toMatchObject({ name: "옛 행사", revenue: 400, cost: 300, carried: false, quote: null });
    expect(rows["P1"]).toMatchObject({ revenue: 0, cost: 100, carried: true, quote: 500, budget: 300 });   // 계획은 지금 인트라넷
    expect(m.evidence[`projp-093`]!.reduce((a, l) => a + l.amount, 0)).toBe(100);   // 매출 +, 원가 − → 이익
    expect(buildOwn(caps(), "20261130")!.model.projectsPrev).toBeNull();   // 작년 분개장이 없으면 표도 없음
  });

  it("예정일 지난 자금계획 지급 중 장부에서 이미 낸 것은 점검에 '이미 낸 것 뺌'으로 밝힘", () => {
    const c = caps();
    c.wehago_journal!.parts.a!.rows.push(
      j("20261015", "7", "9", "45500", "외주용역비", 1100, 0, "9", "구"), j("20261015", "7", "10", "25300", "외상매입금", 0, 1100, "0000000009", "구"),
      j("20261110", "8", "11", "25300", "외상매입금", 1100, 0, "9", "구"), j("20261110", "8", "12", "10300", "보통예금", 0, 1100, "9", "구"));
    c.wehago_plan_detail!.parts["date=202611&cd_fitem=1"] = { at, rows: [
      { date: "20261110", yn_inout: "지급", cd_trade: "9", nm_trade: "구", mn_fplan: "1,100", rmk_fplan: "매입 - 0000000009-2026101507-[지급예정일:2026.11.10]-" },
    ] };
    const ck = buildOwn(c, "20261130")!.model.checks.find((x) => x.title.includes("기납부분"));
    expect(ck?.detail).toMatch(/^1건 1,100원: 11\/10 구/);
    expect(ck?.label).toBe("지난 자금계획 지급 · 이미 지급한 건 제외");   // 화면 이름(확인함 열쇠인 title 은 그대로)
  });

  it("겹쳐 받은 줄은 한 번만: 인트라넷 쪽이 한 줄씩 밀려 같은 프로젝트가 여러 쪽에, 같은 자금계획 줄이 두 조각에 있어도", () => {
    // 2026-11-30 실제: page=1,2,3…(줄 수로 읽힘)로 받아 같은 프로젝트가 계산서 낼 것 표에 10번까지 보였음.
    const prj = (code: string, pro: string, quote: string) => ({ 행사명: `[${code}] 행사`, 클라이언트: "A", 팀: "1팀", 행사일: "2026-10-20", 계산서: "", 견적금액: quote, 실행가: "300", pro_num: pro });
    const P1 = prj("P1", "71", "500"), P2 = prj("P2", "72", ""), P3 = prj("P3", "73", "300000");
    const pay = { 번호: "9", 파트너: "B", 금액: "300", 지급예정일: "2026-12-04", 행사명: "[P1] 행사", pro_num: "71", quo_num: "5" };
    const out = { date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" };
    const c = caps({
      intranet_projects: { label: "프로젝트", parts: { "page=1": { at, rows: [P1, P2] }, "page=2": { at, rows: [P2, P3] }, "page=3": { at, rows: [P3] } } },
      intranet_payments: { label: "지급", parts: { "page=1": { at, rows: [pay] }, "page=2": { at, rows: [pay] } } },
      wehago_plan_detail: { label: "자금계획", parts: { "date=202611&cd_fitem=1": { at, rows: [out] }, "date=202612&cd_fitem=1": { at, rows: [out] } } },
    });
    const { model: m } = buildOwn(c, "20261130")!;
    expect(m.monthSales.invoicesDue.map((v) => [v.client, v.amount])).toEqual([["[P2] 행사", null], ["[P3] 행사", 300000]]);   // 장부 기준: P1 은 장부 매출 500 = 견적 500 이라 빠짐. P2 견적 없음, P3 견적 − 장부 매출 0
    expect(m.projects.map((p) => p.id).sort()).toEqual(["P1", "P2", "P3"]);
    expect(m.payouts.map((p) => [p.client, p.amount])).toEqual([["B", 300]]);
    expect(m.unplannedRequests).toEqual([]);
    expect(m.checks.find((x) => x.title.startsWith("겹쳐 받은 행"))?.detail).toBe("프로젝트 2행, 지급 1행, 위하고 자금계획(상세) 1행");
  });
});

describe("손익·프로젝트는 인트라넷 팀장 승인 프로젝트만(사용자 2026-12-02), 원인별 대상은 따로(2026-12-04)", () => {
  const rows = (lead: string, budget = "300", mgmt = "미승인") => caps({ intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 계산서: "발행", 견적금액: "900", 실행가: budget, 팀장: lead, 관리팀: mgmt }] } } } });
  it("팀장 미승인 프로젝트도 수주 잔고와 진행 단계에는 나오고(앞으로 할 일을 보는 표) 표 줄에는 leadPending, 장부 숫자는 그대로", () => {
    const ok = buildOwn(rows("승인완료"), "20261130")!.model, no = buildOwn(rows("미승인"), "20261130")!.model;
    expect(ok.projects.find((x) => x.id === "P1")!.leadPending).toBeUndefined();
    const p = no.projects.find((x) => x.id === "P1")!;
    expect(p.leadPending).toBe(true);
    expect([p.actualRevenue, p.actualCost]).toEqual([500, 200]);
    for (const m of [ok, no]) { expect(m.extra?.backlog ?? "").toContain("P1"); expect(m.extra?.stages ?? "").toContain("진행 중 1개"); }
  });
  it("이익 차이: 매출 차이 같은 원인은 팀장 승인 전에도 보고, 「장부 원가가 실행가보다 많음」은 팀장 승인 전이면 「팀장 승인 전」 한 줄로", () => {
    const keys = (m: ReturnType<typeof buildOwn>) => m!.model.profitGap!.rows.find((r) => r.code === "P1")!.parts.map((x) => x.key);
    expect(keys(buildOwn(rows("미승인"), "20261130"))).toEqual(["revenue_diff", "cost_less"]);
    expect(keys(buildOwn(rows("미승인", "100"), "20261130"))).toEqual(["revenue_diff", "out_lead"]);
    expect(keys(buildOwn(rows("승인완료", "100"), "20261130"))).toEqual(["revenue_diff", "cost_more"]);
    // 관리팀 승인 끝: 원가 두 원인만 보고, 없으면 줄을 뺀다
    expect(keys(buildOwn(rows("승인완료", "100", "승인완료"), "20261130"))).toEqual(["cost_more", "out_mgmt"]);
    expect(buildOwn(rows("승인완료", "300", "승인완료"), "20261130")!.model.profitGap!.rows).toEqual([]);
  });
});

describe("실제 자료 점검(2026-11-30)에서 고친 것", () => {
  it("지난달 들고 남은 은행이 아니라 상대 거래처로 묶는다", () => {
    const bankJ = journal.map((r) => (r.cd_acctit === "10300" ? { ...r, cd_trade: "99", nm_trade: "신한은행" } : r));
    const { model: m } = buildOwn(caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: bankJ } } } } as Captures), "20261130", { minCash: null, focus: "month" })!;
    const out = m.lastMonth.outItems.map((x) => [x.label, x.amount]);
    expect(out).toContainEqual(["B", 200]);
    expect(out.map((x) => x[0])).not.toContain("신한은행");
  });
  it("시산표 계정 이름은 nm_acctitpr 칸", () => {
    const { model: m } = buildOwn(caps({ wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctitpr: "보통예금", llp: 800, rrp: 0 }], info: { 기준일: "20261130" } } } } } as Captures), "20261130")!;
    expect(m.accounts[0]!.name).toBe("보통예금");
  });
  it("자금계획 줄 id 는 표 안에서 한 번씩(같은 달 다른 자금항목 조각)", () => {
    const { model: m } = buildOwn(caps({ wehago_plan_detail: { label: "자금계획", parts: {
      "date=202612&cd_fitem=1": { at, rows: [{ date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" }] },
      "date=202612&cd_fitem=2": { at, rows: [{ date: "20261204", yn_inout: "지급", nm_fitem: "급여", cd_trade: "3", nm_trade: "C", mn_fplan: "100" }] },
    } } } as Captures), "20261130")!;
    expect(m.payouts).toHaveLength(2);
    expect(new Set(m.payouts.map((p) => p.id)).size).toBe(2);
    expect(m.checks.find((c) => c.title === "같은 건 두 번 · 표마다")!.status).toBe("ok");
  });
});

describe("정기예금 오간 돈(사용자 결정 2026-11-30: 빼고 따로)", () => {
  it("보통예금 → 정기예금 옮김은 출금이 아니고 deposit 으로, 만기 이자는 입금", () => {
    const dj = [
      ...journal,
      j("20261105", "50", "50", "10500", "정기예금", 200, 0, "", ""), j("20261105", "50", "51", "10300", "보통예금", 0, 200, "99", "신한은행"),
      j("20261125", "51", "52", "10300", "보통예금", 105, 0, "99", "신한은행"), j("20261125", "51", "53", "10500", "정기예금", 0, 100, "", ""), j("20261125", "51", "54", "90100", "이자수익", 0, 5, "", ""),
    ];
    const { model: m } = buildOwn(caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: dj } } } } as Captures), "20261130", { minCash: null, focus: "month" })!;
    expect(m.lastMonth.deposit).toBe(100);
    expect(m.lastMonth.outItems.map((x) => x.label)).not.toContain("정기예금");
    expect(m.lastMonth.inItems).toContainEqual(expect.objectContaining({ label: "이자수익", amount: 5 }));
    const nov = m.yearMonths.find((f) => f.month === "2026-11")!;
    expect(nov.deposit).toBe(100);
    // 월초·월말 잔액은 모델에 한 번(보고서 안 다시 빼기 묶음): 월말 = 올해 달마다 자금의 그 달, 월초 = 월말 − 입금 + 출금 + 예치.
    expect(m.lastMonth.end).toBe(nov.end);
    expect(m.lastMonth.start).toBe(nov.end - m.lastMonth.inTotal + m.lastMonth.outTotal + 100);
  });
});

describe("지급 요청 상세 못 읽은 건(확장 0.7.3)", () => {
  it("빈 조각+못읽음 이면 점검에 실패로, 없으면 통과", () => {
    const bad = buildOwn(caps({ intranet_payment_details: { label: "상세", parts: {
      "pro_num=1&quo_num=2&cmd=check": { at, rows: [], info: { 못읽음: 1, 열린주소: "/x" } },
    } } }), "20261130")!.model.checks.find((c) => c.title === "지급 요청 상세 · 못 읽은 건");
    expect(bad?.status).toBe("fail");
    expect(bad?.detail).toContain("pro_num=1&quo_num=2&cmd=check");
    const ok = buildOwn(caps({ intranet_payment_details: { label: "상세", parts: {} } }), "20261130")!.model.checks.find((c) => c.title === "지급 요청 상세 · 못 읽은 건");
    expect(ok?.status).toBe("ok");
  });
});

describe("자금계획에 없는 지급 요청: 이번 금요일에 고를 것만(2026-11-30 실제 659건 오류)", () => {
  const pay = (no: string, date: string, reg = "2026-11-01 10:00:00") => ({ 번호: no, 파트너: "Z", 금액: "70", 지급요청일: date, 등록일: reg, 행사명: "[P1] 행사", pro_num: "77", quo_num: no });
  it("지급요청일 오늘~금요일, 날짜 없으면 등록일 2주 안만. 지난 요청·이상한 날짜는 점검으로", () => {
    const c = caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [
      pay("1", "2026.12.04"), pay("2", "2026.11.13"), pay("3", "", "2026-11-27 09:00:00"), pay("4", "", "2026-10-01 09:00:00"), pay("5", "2060.09.18"), pay("6", "2026.12.11"),
    ] } } } } as Captures);
    const { model: m } = buildOwn(c, "20261130")!;
    expect(m.unplannedRequests.map((q) => [q.id, q.date])).toEqual([["pay_q1", "2026-12-04"], ["pay_q3", "2026-11-27"]]);
    // 할 일 조언 건수도 같은 2건(예전: 지난·승인 끝난 요청까지 6건으로 셈, 2026-12-02 점검 1).
    expect(m.advice.find((a) => a.ref === "req")?.text).toContain("지급 요청 2건");
    // 5번(2060.09.18)은 등록일(2026-11-01) 근거로 2026.09.18 로 바로잡혀 지난 요청이 된다(2번과 함께 2건).
    const past = m.checks.find((x) => x.title === "지난 지급 요청 · 출금 미확인");
    expect(past?.detail).toContain("2건");
    expect(past?.rows?.map((r) => r.번호)).toEqual(["2", "5"]);
    const fixed = m.checks.find((x) => x.title === "지급 요청 · 연도 바로잡음");
    expect(fixed?.detail).toContain("5번 2060.09.18 → 2026.09.18");
    expect(fixed?.rows).toEqual([expect.objectContaining({ 번호: "5", "원래 값": "2060.09.18", "수정값": "2026.09.18", "근거(등록일)": "2026.11.01" })]);
  });
  it("지급 주 고르기: 고른 출금일 전날을 오늘로 세면 그 출금일의 자금계획 출금이 금요일 출금, 잔액은 그 전 장부까지", () => {
    const c = caps({ wehago_plan_detail: { label: "자금계획", parts: { "date=202611&cd_fitem=1": { at, rows: [
      { date: "20261127", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "150" },
      { date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
    ] } } } } as Captures);
    const { model: m } = buildOwn(c, "20261126")!;
    expect(m.fourWeeks.payDate).toBe("2026-11-27");
    expect(m.payouts.map((p) => p.amount)).toEqual([150]);
    expect(m.asOf <= "2026-11-26").toBe(true);
  });
  it("지급요청일이 빈 요청: 등록일이 기준일 뒤여도 이번 금요일까지 등록된 것은 고를 것(지급 주 고르기, 사용자 카드 2026-12-17)", () => {
    const c = caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [
      pay("3", "", "2026-12-03 09:00:00"), pay("4", "", "2026-12-05 09:00:00"),
    ] } } } } as Captures);
    const { model: m } = buildOwn(c, "20261130")!;
    expect(m.fourWeeks.payDate).toBe("2026-12-04");
    expect(m.unplannedRequests.map((q) => q.id)).toEqual(["pay_q3"]);
  });
  it("대조 점검 건별: 지급요청일이 빈 요청은 「없음(등록 MM-DD)」, 구분은 짧은 이름(2026-12-08 사용자 「왜 이렇게 나와」)", () => {
    const c = caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [pay("1", "2026.12.04"), pay("3", "", "2026-11-27 09:00:00")] } } } } as Captures);
    const { model: m } = buildOwn(c, "20261130")!;
    const rows = m.checks.find((x) => x.title === "자금계획·지급 요청·실제 출금 대조")?.rows ?? [];
    expect(rows.map((r) => [r.구분, r.번호, r.지급요청일])).toEqual([["계획에 없는 요청", "1", "2026-12-04"], ["계획에 없는 요청", "3", "없음(등록 11-27)"]]);
  });
  it("대표 승인까지 끝난 요청은 이미 출금: 날짜가 이번 주여도 금요일 출금 후보·지난 요청 점검에 넣지 않음", () => {
    const ok = (x: Record<string, string>) => ({ ...x, 사장님승인: "수락완료" });
    const c = caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [
      ok(pay("1", "2026.12.04")), pay("7", "2026.12.04"), ok(pay("2", "2026.11.13")),
    ] } } } } as Captures);
    const { model: m } = buildOwn(c, "20261130")!;
    expect(m.unplannedRequests.map((q) => q.id)).toEqual(["pay_q7"]);
    expect(m.checks.find((x) => x.title === "지난 지급 요청 · 출금 미확인")?.status).toBe("ok");
  });

  it("원장 우선: 이익은 장부 값 그대로, 영업외·세전 이익, 위하고 시산표 대조표(같으면 통과, 다르면 어긋남)", () => {
    const tb = (rev: number) => ({ wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [
      { cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }, { cd_acctit: "40100", nm_acctit: "용역매출", llp: 0, rrp: rev },
      { cd_acctit: "45500", nm_acctit: "외주용역비", llp: 200, rrp: 0 }, { cd_acctit: "90100", nm_acctit: "이자수익", llp: 0, rrp: 7 },
    ], info: { 기준일: "20261130" } } } } }) as Captures;
    // 다른 시험이 함께 쓰는 분개장 배열을 건드리지 않게 처음 네 줄만 새 배열로
    const jr = () => ({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal.slice(0, 4), j("20261125", "9", "90", "10300", "보통예금", 7, 0), j("20261125", "9", "91", "90100", "이자수익", 0, 7)] } } } }) as Captures;
    const c = caps({ ...tb(500), ...jr() });
    c.wehago_trial_balance!.parts.t!.rows[0]!.llp = 807;
    const m = buildOwn(c, "20261130")!.model;
    expect(m.profit.month).toMatchObject({ revenue: 500, cost: 200, depreciation: 0, nonOpIncome: 7, nonOpExpense: 0, provisional: true });
    expect(m.profit.recon!.rows.map((r) => [r.label, r.trial, r.report])).toEqual([["매출", 500, 500], ["원가", 200, 200], ["판관비", 0, 0], ["영업이익", 300, 300], ["영업외수익", 7, 7], ["영업외비용", 0, 0], ["세전 이익", 307, 307]]);
    expect(m.checks.find((x) => x.title === "위하고 시산표와 매출·비용·이익")!.status).toBe("ok");
    expect(m.plMonths.at(-1)).toMatchObject({ revenue: 500, cost: 200, nonOpIncome: 7, provisional: true });
    // 시산표 매출이 다르면 어긋남으로 드러난다
    const bad = caps({ ...tb(600), ...jr() });
    const ck = buildOwn(bad, "20261130")!.model.checks.find((x) => x.title === "위하고 시산표와 매출·비용·이익")!;
    expect(ck.status).toBe("fail");
    expect(ck.detail).toContain("매출 시산표 600 / 보고서 500");
    // 시산표 기준일이 다르면 맞춰 보지 않는다
    const other = caps({ ...tb(500), ...jr() }); other.wehago_trial_balance!.parts.t!.info = { 기준일: "20261120" };
    expect(buildOwn(other, "20261130")!.model.profit.recon ?? null).toBeNull();
  });

  it("장부에 아직 없는 지급 요청은 이익에 넣지 않고 따로 목록(대표 승인 전·끝남), 예상 금액에는 계산 방법이 붙는다", () => {
    const c = caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [
      { 번호: "1", 파트너: "처음 보는 곳", 금액: "110", 등록일: "2026-11-25 10:00", 행사명: "[P1] 행사" },
      { 번호: "2", 파트너: "다른 곳", 금액: "55", 등록일: "2026-11-20 10:00", 행사명: "[P1] 행사", 사장님승인: "수락완료" },
    ] } } } } as Captures);
    const m = buildOwn(c, "20261130")!.model;
    expect(m.profit.month.cost).toBe(200);   // 요청 금액은 비용에 안 들어감
    expect(m.unbooked!.map((x) => [x.client, x.amount, x.approved])).toEqual([["처음 보는 곳", 110, false], ["다른 곳", 55, true]]);
    const req = m.expectedAll!.find((e) => e.cat === "지급 요청(장부에 없음)")!;
    expect(req.amount).toBe(110);
    expect(howText(req.how)).toContain("인트라넷 지급요청서 금액 그대로");
    expect(m.expectedAll!.every((e) => !!e.cat)).toBe(true);
  });
});

describe("buildOwn: 대표가 반려한 지급 요청은 예상 출금에 넣지 않는다(사용자 2026-12-04)", () => {
  it("반려 요청은 예상 출금·이번 주 금요일 후보에서 빠진다", () => {
    const c = caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [
      { 번호: "1", 파트너: "처음 보는 곳", 금액: "110", 등록일: "2026-11-25 10:00", 행사명: "[P1] 행사", 사장님승인: "반려" },
    ] } } } } as Captures);
    const m = buildOwn(c, "20261130")!.model;
    expect(m.expectedAll!.filter((e) => e.cat === "지급 요청(장부에 없음)")).toEqual([]);
    expect(m.unplannedRequests.map((r) => r.amount)).toEqual([]);
  });
});

describe("buildOwn: 팀 목표는 연 목표 그대로(사용자 2026-12-02)", () => {
  it("11월 기준이어도 목표를 1/12·누계로 나누지 않는다", () => {
    const dj = journal.map((r) => (r.nm_project ? { ...r, nm_dept: "[0002]기획1팀" } : r));
    const { model: m } = buildOwn(caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: dj } } } }), "20261130", { minCash: null, targets: { d0002: 12000 } })!;
    expect(m.teams.find((t) => t.id === "d0002")!.targetYear).toBe(12000);
    expect("targetMonth" in m.teams[0]!).toBe(false);
  });
});

describe("buildOwn: 확인함으로 표시한 승인 끝난 요청은 「장부에 아직 없는 지급 요청」에서도 내린다(2026-12-07 제안서 16번)", () => {
  it("stale 확인함 건은 unbooked 에 없고, 승인 전 요청은 그대로", async () => {
    const { emptyFixes } = await import("../calc/fixes");
    const c = caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [
      { 번호: "1", 파트너: "처음 보는 곳", 금액: "110", 등록일: "2026-11-25 10:00", 행사명: "[P1] 행사" },
      { 번호: "2", 파트너: "다른 곳", 금액: "55", 등록일: "2026-11-20 10:00", 행사명: "[P1] 행사", 사장님승인: "수락완료" },
    ] } } } } as Captures);
    const base = buildOwn(c, "20261130")!.model;
    expect(base.unbooked!.map((x) => x.client)).toEqual(["처음 보는 곳", "다른 곳"]);
    const fixes = { ...emptyFixes(), seen: { "stale:pay:n2": { at } } };
    const m = buildOwn(c, "20261130", { minCash: 0, fixes })!.model;
    expect(m.unbooked!.map((x) => [x.client, x.approved])).toEqual([["처음 보는 곳", false]]);
  });
});

describe("현금 보유 개월 수(2026-12-07 제안서 2번): 결산의 현금흐름표 계산을 함께 쓴다", () => {
  it("본인 확인표의 개월 수 = 결산 현금흐름표의 유동성 값(같은 계산 결과)", async () => {
    const { buildClosing } = await import("../closing/build");
    const { health } = await import("../closing/cashread");
    // 달 끝 날 전표가 있어야 결산이 그 달까지를 끝난 달로 본다(yearBasisDate).
    const c = caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal,
      j("20261130", "99", "98", "81100", "복리후생비", 50, 0), j("20261130", "99", "99", "10300", "보통예금", 0, 50)] } } } } as Captures);
    const own = buildOwn(c, "20261201", { minCash: 0 })!, cl = buildClosing(c, {}, "20261201", { forecast: { low: null, soon: own.model.soon ?? null } })!;
    expect(own.model.soon).toBeTruthy();
    const h = health(cl.cash, cl.soon);
    expect(h.runway).not.toBeNull();
    expect(own.model.runway?.months).toBe(h.runway);
    expect(own.model.runway?.level).toBe(h.rows[2].level);
    expect(own.model.runway?.how).toEqual(h.rows[2].how);
  });
  it("지급 계획만 있고 입금 계획도 들어올 예상도 없는 달은 noIn(입금 0이 아니라 계획 없음), 입금 계획이 있으면 아니다", () => {
    const of = (io: string) => buildOwn(caps({ wehago_plan_detail: { label: "자금계획", parts: { "date=202703&cd_fitem=1": { at, rows: [{ date: "20270318", yn_inout: io, nm_fitem: "외주비", cd_trade: "92", nm_trade: "가", mn_fplan: "200" }] } } } } as unknown as Captures), "20261204", { minCash: 0 })!.model.sixMonths.find((x) => x.month === "2027-03")!;
    expect([of("지급").in, of("지급").noIn, of("지급").noPlan]).toEqual([0, true, undefined]);
    expect(of("입금").noIn).toBeUndefined();
  });
  it("지급 계획만 있고 입금 계획도 들어올 예상도 없는 달은 noIn(입금 0이 아니라 계획 없음), 입금 계획이 있으면 아니다", () => {
    const of = (io: string) => buildOwn(caps({ wehago_plan_detail: { label: "자금계획", parts: { "date=202703&cd_fitem=1": { at, rows: [{ date: "20270318", yn_inout: io, nm_fitem: "외주비", cd_trade: "92", nm_trade: "가", mn_fplan: "200" }] } } } } as unknown as Captures), "20261204", { minCash: 0 })!.model.sixMonths.find((x) => x.month === "2027-03")!;
    expect([of("지급").in, of("지급").noIn, of("지급").noPlan]).toEqual([0, true, undefined]);
    expect(of("수금").noIn).toBeUndefined();
  });
  it("오늘 잔액과 곧 나갈 금액: 이달·다음 달 확실한 출금은 6개월 전망의 출금 그대로, 어림은 넣지 않는다", () => {
    const m = buildOwn(caps(), "20261204", { minCash: 0 })!.model, s = m.soon!;
    expect(s.date).toBe(m.asOf.replace(/-/g, ""));
    expect(s.balance).toBe(m.fourWeeks.opening);
    const of = (k: string) => m.sixMonths.find((x) => x.month === k)?.out ?? 0;
    const cur = m.asOf.slice(0, 7), nextEnd = s.nextEnd.replace(/(\d{4})(\d{2}).*/, "$1-$2");
    expect(s.monthOut).toBe(of(cur));
    expect(s.out).toBe(of(cur) + of(nextEnd));
    expect(s.out).toBeGreaterThan(0);
  });
  // 검토 지적: 본인 확인표 → 자금 전망 → 배당 판단으로 이어지는 길에서 법인세·차입금 상환을 두 번 빼지 않는다.
  it("곧 나갈 금액에 든 법인세(결산 일정·자금계획)와 차입금 상환(만기·분할)을 따로 알려 준다", () => {
    const loan = (d: string, v: string, dr: number, cr: number, t: string) => ({ ...j(d, v, `${v}1`, "26000", "단기차입금", dr, cr), cd_trade: t, nm_trade: `은행${t}` });
    const c = caps({
      wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal,
        ...["20260905", "20261005", "20261105"].flatMap((d, i) => [loan(d, `7${i}`, 10, 0, "91"), j(d, `7${i}`, `7${i}2`, "10300", "보통예금", 0, 10)])] } } },
      wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 500, cd_trade: "91", nm_trade: "은행91" }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 200, cd_trade: "92", nm_trade: "은행92" }] } } },
    } as Captures);
    const corpTax = [{ id: "tax:corp:interim:2026", date: "20261231", direction: "out" as const, amount: 40, source: "tax" as const, label: "법인세", cat: "법인세" }];
    const base = buildOwn(c, "20261130", { minCash: 0, loanDue: { "92": "20261220" }, loanState: { "92": "상환" } })!.model.soon!;
    const s = buildOwn(c, "20261130", { minCash: 0, corpTax, loanDue: { "92": "20261220" }, loanState: { "92": "상환" } })!.model.soon!;
    expect(s.out - base.out).toBe(40);
    expect([base.corpOut, s.corpOut]).toEqual([0, 40]);
    expect(s.loans).toEqual(expect.arrayContaining([{ trade: "92", amount: 200 }, { trade: "91", amount: 10 }]));
    expect(s.loans.every((x) => x.amount <= s.out)).toBe(true);
  });
  it("분할 상환일이 쉬는 날이라 다음 달로 밀리면 곧 나갈 금액의 차입금에도 넣지 않는다(출금 합계와 같은 날짜)", () => {
    const rep = ["20260731", "20260831", "20260930"].flatMap((d, i) => [{ ...j(d, `7${i}`, `7${i}1`, "26000", "단기차입금", 10, 0), cd_trade: "91", nm_trade: "은행91" }, j(d, `7${i}`, `7${i}2`, "10300", "보통예금", 0, 10)]);
    const c = caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal, ...rep] } } },
      wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 500, cd_trade: "91", nm_trade: "은행91" }] } } } } as Captures);
    const s = buildOwn(c, "20260930", { minCash: 0 })!.model.soon!;   // 10-31은 토요일이라 11-02에 나간다
    expect(s.nextEnd).toBe("20261031");
    expect(s.loans).toEqual([]);
  });
  // 사용자 2026-12-28 「이 회사는 기본적으로 전부 연장된다고 봐」: 자금 화면·대표 보고·여유 자금이 모두 이 전망을 쓴다.
  it("만기 대출은 상환 예정으로 정한 것만 전망에서 뺀다(4주·6개월·배당 판단이 같은 값)", () => {
    const c = caps({ wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 200, cd_trade: "92", nm_trade: "은행92" }] } } } } as Captures);
    const at2 = (loanState?: Record<string, "예정" | "상환">) => buildOwn(c, "20261130", { minCash: 0, loanDue: { "92": "20261220" }, loanState })!.model;
    const repay = at2({ "92": "상환" }), dec = (m: typeof repay) => m.sixMonths.find((x) => x.month === "2026-12")!;
    for (const m of [at2(), at2({ "92": "예정" })]) {
      expect(dec(repay).out - dec(m).out).toBe(200);
      expect(closingForecast(m).low!.balance - closingForecast(repay).low!.balance).toBe(200);
      expect(m.fourWeeks.expected.filter((e) => /만기/.test(e.label))).toEqual([]);
      expect(m.soon!.debts.map((d) => d.repay)).toEqual([false]);
      expect(m.soon!.loans).toEqual([]);
    }
    expect(repay.fourWeeks.expected.filter((e) => /만기/.test(e.label)).map((e) => e.amount)).toEqual([200]);
    expect(repay.soon!.debts.map((d) => d.repay)).toEqual([true]);
  });
  it("자금계획에 상환이 잡힌 대출은 만기가 6개월 전망 밖이어도 갚는 것으로 본다(배당 판단이 그 원금을 여유로 세지 않게)", () => {
    const of = (over: Captures) => buildOwn(caps({ wehago_plan_detail: { label: "자금계획", parts: { "date=202706&cd_fitem=1": { at, rows: [{ date: "20270618", yn_inout: "지급", nm_fitem: "차입금 상환", cd_trade: "92", nm_trade: "은행92", mn_fplan: "200" }] } } }, ...over } as Captures), "20261130", { minCash: 0, loanDue: { "92": "20270620" } })!.model;
    const open = (rows: object[]) => ({ wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, ...rows] } } } }) as Captures;
    const m = of(open([{ cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 200, cd_trade: "92", nm_trade: "은행92" }]));
    expect(m.soon!.debts).toEqual([{ trade: "92", name: "은행92", due: "20270618", amount: 200, repay: true }]);
    expect(m.loans!.map((l) => l.repay)).toEqual([true]);
    expect(m.sixMonths.at(-1)!.month).toBe("2027-05");
  });
  it("차입금현황에 줄이 여럿인 차입처도 넣은 상환일로 전망과 배당 판단이 같다. 상환일이 지나면 연장이 아니라 확인하라고 알린다", () => {
    const open = { wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 230, cd_trade: "92", nm_trade: "은행92" }] } } },
      wehago_loans: { label: "차입금현황", parts: { a: { at, rows: [{ cd_trade: "92", nm_trade: "은행92", mn_janac: "100", da_expire: "20261115", ty_refund2: "일시" }, { cd_trade: "92", nm_trade: "은행92", mn_janac: "130", da_expire: "20300101", ty_refund2: "일시" }] } } } } as Captures;
    const own = (d: string) => buildOwn(caps(open), "20261130", { minCash: 0, loanDue: { "92": d }, loanState: { "92": "상환" } })!, of = (d: string) => own(d).model;
    expect(of("20261220").soon!.debts.map((d) => [d.due, d.amount, d.repay])).toEqual([["20261220", 230, true]]);
    expect(of("20261220").loans![0]!.repay).toBe(true);
    const late = own("20261120").missing.join(" ");
    expect(late).toContain("상환 예정일(2026-11-20)이 지났는데");
    expect(late).not.toContain("연장된다고 보고 상환을");
  });
  describe("자금계획이 차입금을 갚을 때: 화면·배당 판단이 모두 갚는 날과 그 원금을 쓴다(2차 코드 검토 2026-12-28)", () => {
    const run = (plan: { date: string; amount: number }[], due: string, state?: "상환", bal = 200, more: Captures = {} as Captures) => buildOwn(caps({
      wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: bal, cd_trade: "92", nm_trade: "은행92" }] } } },
      wehago_plan_detail: { label: "자금계획", parts: Object.fromEntries(plan.map((p, i) => [`date=${p.date.slice(0, 6)}&cd_fitem=${i}`, { at, rows: [{ date: p.date, yn_inout: "지급", nm_fitem: "차입금 상환", cd_trade: "92", nm_trade: "은행92", mn_fplan: String(p.amount) }] }])) }, ...more } as Captures),
      "20261130", { minCash: 0, loanDue: { "92": due }, loanState: state ? { "92": state } : undefined })!;
    it("상환은 갚는 달에 보이고, 배당 판단·회사 기한도 갚는 날을 쓴다", () => {
      const m = run([{ date: "20270115", amount: 200 }], "20270420").model;
      expect(m.sixMonths.flatMap((x) => (x.events ?? []).filter((e) => e.kind === "대출 상환").map((e) => [x.month, e.date, e.amount]))).toEqual([["2027-01", "2027-01-15", 200]]);
      expect(m.soon!.debts.map((d) => [d.due, d.repay])).toEqual([["20270115", true]]);
      expect(m.loans!.map((l) => [l.due, l.payoff])).toEqual([["2027-04-20", "2027-01-15"]]);
    });
    it("만기가 먼 차입금도 갚는 날이 가까우면 배당 판단이 그날 갚는 것으로 본다", () =>
      expect(run([{ date: "20270210", amount: 200 }], "20290101").model.soon!.debts).toEqual([{ trade: "92", name: "은행92", due: "20270210", amount: 200, repay: true }]));
    it("예정일이 지나 이번 주로 옮긴 상환 계획도 상환으로 보고, 만기에 또 빼지 않는다", () => {
      const m = run([{ date: "20261127", amount: 200 }], "20261220", "상환").model, none = run([], "20261220", "상환").model, dec = (x: typeof m) => x.sixMonths.find((q) => q.month === "2026-12")!.out;
      expect(dec(m)).toBe(dec(none));
      expect(m.soon!.loans).toEqual([{ trade: "92", amount: 200 }]);
    });
    it("만기가 지났어도 자금계획이 갚으면 상환을 넣지 못했다고 알리지 않는다", () => {
      const r = run([{ date: "20261215", amount: 200 }], "20261120", "상환");
      expect(r.missing.filter((x) => /차입금 .*(지났는데|알 수 없습니다)/.test(x))).toEqual([]);
      expect(run([], "20261120", "상환").missing.join()).toContain("지났는데");
    });
    it("원전표를 모르는 한 달 상환액 지급도 배당 판단이 차입금 원금으로 센다", () => {
      const rep = ["20260921", "20261021", "20261120"].flatMap((d, i) => [j(d, String(90 + i), `${90 + i * 2}`, "26000", "단기차입금", 10, 0, "92", "은행92"), j(d, String(90 + i), `${91 + i * 2}`, "10300", "보통예금", 0, 10)]);
      const m = run([{ date: "20261205", amount: 10 }], "20270131", "상환", 200, { wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal, ...rep] } } } } as Captures).model;
      expect(m.soon!.loans.filter((x) => x.trade === "92")).toContainEqual({ trade: "92", amount: 10 });
      expect(m.loans![0]!.balance).toBe(170);
    });
  });
  // PR 351 검토 지적: 법인세가 자금계획과 결산 일정에 다 있으면 전망에서 두 번 나갔다.
  it("자금계획에 이미 있는 법인세는 결산 일정이 있어도 전망에서 한 번만 나간다", () => {
    const tax = [{ ...j("20261120", "81", "811", "99800", "법인세등", 40, 0) }, { ...j("20261120", "81", "812", "26100", "미지급세금", 0, 40, "60", "세무서") }];
    const c = caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal, ...tax] } } },
      wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [{ date: "20261230", yn_inout: "지급", nm_fitem: "세금", cd_trade: "60", nm_trade: "세무서", mn_fplan: "40", rmk_fplan: "매입 - 0000000060-2026112001--가상" }] } } } } as Captures);
    const corpTax = [{ id: "tax:corp:interim:2026", date: "20261231", direction: "out" as const, amount: 45, source: "tax" as const, label: "법인세", cat: "법인세" }];
    const base = buildOwn(c, "20261130", { minCash: 0 })!.model, m = buildOwn(c, "20261130", { minCash: 0, corpTax })!.model;
    expect(base.soon!.corpOut).toBe(40);
    expect(m.soon).toEqual(base.soon);
    expect(m.sixMonths).toEqual(base.sixMonths);
  });
  it("예정일이 지나 이번 금요일로 옮겨 센 자금계획도 법인세 몫을 알려 준다. 이미 전표로 잔액에서 뺀 차입금 원금은 따로 나가는 금액이라 차입금 상환으로 싣지 않는다", () => {
    const rows = [{ ...j("20261110", "81", "811", "99800", "법인세등", 40, 0) }, { ...j("20261110", "81", "812", "26100", "미지급세금", 0, 40, "60", "세무서") },
      { ...j("20261110", "82", "821", "26000", "단기차입금", 30, 0), cd_trade: "92", nm_trade: "은행92" }, { ...j("20261110", "82", "822", "25300", "미지급금", 0, 30, "92", "은행92") }];
    const plan = (v: string, amt: string) => ({ date: "20261127", yn_inout: "지급", nm_fitem: "기타", cd_trade: v, nm_trade: v, mn_fplan: amt, rmk_fplan: `매입 - 00000000${v}-2026111001--가상` });
    const open = [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 200, cd_trade: "92", nm_trade: "은행92" }];
    const of = (plans: unknown[]) => buildOwn(caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal, ...rows] } } }, wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: open } } },
      wehago_plan_detail: { label: "자금계획", parts: { "date=202611&cd_fitem=1": { at, rows: plans } } } } as Captures), "20261130", { minCash: 0 })!.model.soon!;
    const none = of([]), s = of([plan("60", "40"), plan("92", "30")]);
    expect(s.out - none.out).toBe(70);   // 전망은 이번 금요일 출금으로 센다
    expect(s.corpOut).toBe(40);
    expect(s.loans).toEqual([]);
    expect(s.debts.every((d) => d.amount === 170)).toBe(true);
  });
  // 코덱스 검토 지적: 상환 전표(차입금 / 미지급금)가 기준일까지 들어갔으면 장부 잔액에서 이미 빠졌다. 그 지급을 만기 상환에서 또 빼면 여유 자금이 부풀려진다.
  it("자금계획의 은행 지급은 아직 장부 잔액에 남은 원금만 차입금 상환으로 본다(이자·이미 전표로 뺀 원금은 아님)", () => {
    const at2 = (acct: string, day: string) => { const c = caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal, j(day, "83", "831", acct, "x", 7, 0, "92", "은행92"), j(day, "83", "832", "25300", "미지급금", 0, 7, "92", "은행92")] } } },
      wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 200, cd_trade: "92", nm_trade: "은행92" }] } } },
      wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [{ date: "20261230", yn_inout: "지급", nm_fitem: "차입금", cd_trade: "92", nm_trade: "은행92", mn_fplan: "7", rmk_fplan: `매입 - 0000000092-${day}01--가상` }] } } } } as Captures);
      const m = buildOwn(c, "20261130", { minCash: 0, loanDue: { "92": "20270120" }, loanState: { "92": "상환" } })!.model;
      return [m.soon!.loans, m.sixMonths.find((x) => x.month === "2027-01")!.out - m.sixMonths.find((x) => x.month === "2027-02")!.out]; };
    expect(at2("93100", "20261120")).toEqual([[], 200]);
    expect(at2("26000", "20261120")).toEqual([[], 193]);   // 장부 200 − 7. 계획 지급 7은 따로 나간다
    expect(at2("26000", "20261210")).toEqual([[{ trade: "92", amount: 7 }], 193]);   // 전표가 기준일 뒤: 장부 200 가운데 7은 계획, 193은 만기
  });
  it("곧 나갈 금액에 오늘 장부의 차입금 잔액과 만기를 함께 싣는다", () => {
    const c = caps({ wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 200, cd_trade: "92", nm_trade: "은행92" }] } } } } as Captures);
    expect(buildOwn(c, "20261130", { minCash: 0, loanDue: { "92": "20270220" } })!.model.soon!.debts).toEqual([{ trade: "92", name: "은행92", due: "20270220", amount: 200, repay: false }]);
  });
  it("1월 중(끝난 달이 없음)에는 며칠 치 지출로 나누게 되므로 칸을 내지 않는다(검토 지적)", async () => {
    const { runwayOf } = await import("../closing/cashshare");
    const { inputsFromCaptures } = await import("../calc/fromCaptures");
    const at = "2027-02-05T00:00:00Z";
    const rows = [j("20270110", "1", "1", "81100", "복리후생비", 50, 0), j("20270110", "1", "2", "10300", "보통예금", 0, 50)];
    const inp = inputsFromCaptures({ wehago_journal: { label: "분개장", parts: { a: { at, rows } } } } as Captures, null);
    expect(runwayOf(inp, "20270115", null)).toBeNull();
    expect(runwayOf(inp, "20270131", null)).toBeNull();           // 달 끝 전표가 없으면 아직 안 끝난 달
    const end = inputsFromCaptures({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [...rows, j("20270131", "2", "3", "81100", "복리후생비", 50, 0), j("20270131", "2", "4", "10300", "보통예금", 0, 50)] } } } } as Captures, null);
    const soon = { date: "20270205", balance: 100, deposit: 0, monthOut: 0, nextEnd: "20270331", out: 0, loans: [], corpOut: 0, debts: [] };
    expect(howText(runwayOf(end, "20270205", soon)?.how)).toContain("2027년 1월까지");
    expect(runwayOf(end, "20270205", null)).toBeNull();           // 오늘 잔액을 모르면 옛 잔액으로 세지 않는다
  });
  it("결산과 본인 확인표가 같은 고침 값을 쓰면 현금흐름표 객체 하나를 함께 쓴다", async () => {
    const { buildClosing } = await import("../closing/build");
    const { cashStatementOf } = await import("../closing/cashshare");
    const { inputsFromCaptures } = await import("../calc/fromCaptures");
    const { emptyFixes } = await import("../calc/fixes");
    const c = caps(), fixes = emptyFixes();
    const cl = buildClosing(c, {}, "20261130", { fixes })!;
    buildOwn(c, "20261130", { minCash: 0, fixes });
    expect(cl.cash).toBe(cashStatementOf(inputsFromCaptures(c, fixes), cl.cash.to));
  });
  it("같은 자료·같은 날이면 현금흐름표를 한 번만 만든다", async () => {
    const { cashStatementOf } = await import("../closing/cashshare");
    const { inputsFromCaptures } = await import("../calc/fromCaptures");
    const inp = inputsFromCaptures(caps(), null);
    expect(cashStatementOf(inp, "20261130")).toBe(cashStatementOf(inp, "20261130"));
    expect(cashStatementOf(inp, "20261031")).not.toBe(cashStatementOf(inp, "20261130"));
  });
});

// 땜빵 조사 묶음 5: 법인세 환급(받을 돈)은 0으로 잘라 지우지 않되, 받는 날을 몰라 자금 전망에 넣지 않고 빠진 것으로 알린다.
describe("법인세 환급은 자금 전망에 넣지 않고 알린다", () => {
  it("환급 줄은 예상 입금에 없고 missing 에 남는다, 납부 줄은 그대로 예상 출금", () => {
    const corpTax = [
      { id: "tax:corp:final:2026", date: "20270331", direction: "in" as const, amount: 400, source: "tax" as const, label: "법인세 2026 환급(확정 신고)", cat: "법인세" },
      { id: "tax:corp:local:2026", date: "20270430", direction: "out" as const, amount: 100, source: "tax" as const, label: "법인지방소득세 2026", cat: "법인세" },
    ];
    const { missing } = buildOwn(caps(), "20261130", { minCash: null, corpTax })!;
    expect(missing.some((t) => t.startsWith("법인세 2026 환급(확정 신고) 400원은 받는 날을 몰라"))).toBe(true);
    const none = buildOwn(caps(), "20261130", { minCash: null, corpTax: corpTax.slice(1) })!;
    expect(none.missing.some((t) => t.includes("환급"))).toBe(false);
  });
});

describe("지난달 월말 잔액은 1월에도 그 달 말 잔액(보고서 안 다시 빼기 묶음, 2027년 날짜)", () => {
  it("1월 기준 보고의 지난달(작년 12월) 월말 = 오늘 잔액 − 1월 움직임", () => {
    const jj = [
      j("20270110", "1", "1", "10300", "보통예금", 500, 0, "1", "A"), j("20270110", "1", "2", "10800", "외상매출금", 0, 500, "1", "A"),
      j("20270112", "2", "3", "25300", "미지급금", 200, 0, "2", "B"), j("20270112", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
    ];
    const at27 = "2027-01-15T00:00:00Z";
    const c = caps({
      wehago_journal: { label: "분개장", parts: { a: { at: at27, rows: jj } } },
      wehago_trial_balance: { label: "시산표", parts: { t: { at: at27, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 1300, rrp: 0 }], info: { 기준일: "20270115" } } } },
    } as Captures);
    const { model: m } = buildOwn(c, "20270115", { minCash: null })!;
    expect(m.lastMonth.month).toBe("2026-12");
    const jan = m.yearMonths.find((f) => f.month === "2027-01")!;
    expect(m.lastMonth.end).toBe(jan.end - (jan.in - jan.out - (jan.deposit ?? 0)));
    expect(m.lastMonth.end).toBe(1000);
  });
});

it("예전 전표 단위 제외를 개별로 바꿀 때 금요일에 이미 나가 본인 표에 없는 지급도 제외로 남긴다", async () => {
  const { payoutsOn } = await import("../transfer/build");
  const { setPayoutCheck } = await import("../payouts/checks");
  const date = "20261204";
  const parts = { a: { at, rows: [100, 200].map(mn_fplan => ({ date, mn_fplan, yn_inout: "지급", cd_trade: "2", rmk_fplan: "매입 - 0000000002-2026112001-[지급예정일:2026.12.04]" })) } };
  const rows = [j("20261120","3","5","25300","미지급금",0,100,"2"), j(date,"4","6","25300","미지급금",100,0,"2")];
  const c = caps({ wehago_journal: {label: "장부", parts: {a: {at, rows}}}, wehago_plan_detail: {label: "계획", parts} });
  const m = buildOwn(c, date)!.model;
  expect(m.payouts.map(p => p.amount)).toEqual([200]);
  const p = m.payouts[0]!, legacy = p.legacyPick!;
  const next = setPayoutCheck({ [date]: {off: [legacy], add: []} }, date, "off", p.pick!, true, {legacy, keys: p.legacyKeys ?? [p.pick!]});
  expect(next[date]?.off).toEqual([payoutsOn(parts, date).picks[0]!.key]);
});

describe("달마다 자금: 이번 달은 기준일까지(전수 조사 R2, 2026-12-23)", () => {
  it("기준일 뒤 날짜로 미리 넣은 통장 전표는 이번 달 입금에 넣지 않아 월초+입금−출금=월말이 맞는다", () => {
    const ahead = [...journal,
      j("20261128", "3", "5", "10300", "보통예금", 100, 0, "1", "A"), j("20261128", "3", "6", "10800", "외상매출금", 0, 100, "1", "A")];
    const c = caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: ahead } } },
      wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }], info: { 기준일: "20261120" } } } } } as Captures);
    const { model: m } = buildOwn(c, "20261120")!;
    expect(m.asOf).toBe("2026-11-20");
    const oct = m.yearMonths.find((f) => f.month === "2026-10")!, nov = m.yearMonths.find((f) => f.month === "2026-11")!;
    expect(oct.end + nov.in - nov.out - (nov.deposit ?? 0)).toBe(nov.end);
    expect(nov.end).toBe(800);
    expect(nov.in).toBe(0);   // 기준일(11/20) 뒤 11/28 미리 넣은 입금은 이번 달 입금에 넣지 않는다
  });
});

describe("대표에게 알릴 새 항목(사용자 2026-12-27): 한 번 계산해 모델에 싣는다", () => {
  const more = [...journal,
    { ...j("20261125", "5", "9", "10300", "보통예금", 100, 0), }, j("20261125", "5", "10", "25900", "선수금", 0, 100, "1", "A", "[W2][P2] 다음 행사"),
    j("20261126", "6", "11", "13100", "선급금", 30, 0, "2", "B", "[W2][P2] 다음 행사"), j("20261126", "6", "12", "10300", "보통예금", 0, 30, "2", "B"),
    { ...j("20261127", "7", "13", "81100", "복리후생비", 40, 0), nm_dept: "[0002]기획1팀" }, j("20261127", "7", "14", "25300", "미지급금", 0, 40, "9", "비씨_1234")];
  const projects = [{ 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 견적금액: "500", 실행가: "300" }, { 행사명: "[P2] 다음 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2027-01-29~2027-02-02", 견적금액: "500", 실행가: "300" }];
  const c = () => caps({ wehago_journal: { label: "분개장", parts: { a: { at, rows: more } } }, intranet_projects: { label: "프로젝트", parts: { p: { at, rows: projects } } } } as Captures);
  it("쓸 수 있는 자금은 자금 화면 잔액에서 남은 선수금을 빼고, 배당 판단과 같은 선수금을 쓴다", () => {
    const m = buildOwn(c(), "20261130", { minCash: 0 })!.model;
    expect(m.usable).toMatchObject({ balance: m.fourWeeks.opening, advance: { total: 100, cost: 70, prepaid: 30, held: 40 } });   // P2 원가 비율 = 예산 350 ÷ 견적 500
    expect(m.soon!.advance).toEqual(m.usable!.advance);
  });
  it("쓸 수 있는 자금이 빼는 예정 출금은 자금 전망의 다음 달 말까지 출금과 같고, 선수금 행사의 지급 요청은 한 번만 뺀다", () => {
    const pay = { 번호: "7", 행사명: "[P2] 다음 행사", pro_num: "78", quo_num: "1", 파트너: "B", 금액: "22", 지급예정일: "2026-12-10" };
    const base = c();
    base.intranet_projects!.parts.p!.rows[1]!.pro_num = "78";
    const m = buildOwn({ ...base, ...({ intranet_payments: { label: "지급요청", parts: { p: { at, rows: [pay] } } },
      wehago_plan_detail: { label: "계획", parts: { a: { at, rows: [{ date: "20261215", mn_fplan: 70, yn_inout: "지급", cd_trade: "3", nm_trade: "C" }, { date: "20270115", mn_fplan: 5, yn_inout: "지급", cd_trade: "3", nm_trade: "C" }] } } } } as unknown as Captures) }, "20261130", { minCash: 0 })!.model;
    const u = m.usable!;
    expect(u.until).toBe(m.soon!.nextEnd);
    expect(u.out + u.tax).toBe(m.soon!.out);
    expect(u.outs.map((x) => x.amount)).toEqual(expect.arrayContaining([70, 22]));
    expect(u.advance).toMatchObject({ held: 40, pending: 20 });
    expect(u.amount).toBe(u.balance - m.soon!.out - 20);
  });
  it("석 달 일감은 등록된 다음 행사, 카드는 보고 달", () => {
    const m = buildOwn(c(), "20261130", { minCash: 0, focus: "month" })!.model;
    expect(m.fixedAvg).toBe(m.breakeven!.sgaAvg);
    expect(workload(m.projects, m.asOf, m.fixedAvg!).months.map((x) => [x.month, x.count, x.profit])).toEqual([["2026-12", 0, 0], ["2027-01", 1, 150], ["2027-02", 0, 0]]);   // 행사 1/29~2/2 은 시작 달. 견적 500 − 예산 350(견적 × 기본 원가율 70%, 실행가 300 보다 큼)
    expect(m.cardTeams).toMatchObject({ month: "2026-11", amount: 40, depts: [{ name: "기획1팀" }] });
    expect([m.clientChange, m.staffCost]).toEqual([null, null]);   // 작년 분개장·급여 줄이 없음
  });
  it("지난 보고에는 오늘 기준 항목(쓸 수 있는 자금·일감)을 비운다", () => {
    const m = buildOwn(c(), "20261215", { minCash: 0, focus: "month", until: "20261031" })?.model;
    expect([m?.usable, m?.fixedAvg]).toEqual([null, null]);
  });
});

describe("요청 안 올라온 지급 · 매입 증빙 없는 요청(사용자 카드 2026-12-27)", () => {
  // 미지급금 전표: 거래처 B(2), 프로젝트 코드 pj 가 있거나 없음
  const ap = (no: string, amount: number, pj: string, acct = "45500") => [j("20261125", no, `${no}1`, acct, "외주용역비", amount, 0, "2", "B", pj), j("20261125", no, `${no}2`, "25300", "미지급금", 0, amount, "2", "B", pj)];
  const plan = (no: string, amount: number, date = "20261211") => ({ date, yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: String(amount), rmk_fplan: `매입 - 0000000002-20261125${no.padStart(2, "0")}-` });
  const PJ = "[W1][P1] 행사";
  const run = (lines: unknown[], plans: unknown[], pays: unknown[] | null) => buildOwn(caps({
    wehago_journal: { label: "분개장", parts: { a: { at, rows: [...journal, ...lines] } } },
    wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: plans } } },
    ...(pays ? { intranet_payments: { label: "지급", parts: { p: { at, rows: pays } } } } : {}),
  } as Captures), "20261130")!.model;
  const other = { 번호: "90", 파트너: "먼 곳", 금액: "7", 등록일: "2026-11-25", 행사명: "[P1] 행사" };
  const pay = (over = {}) => ({ 번호: "1", 파트너: "B", 금액: "300", 등록일: "2026-11-26", 행사명: "[P1] 행사", ...over });
  const kinds = (m: ReturnType<typeof run>) => m.planNoRequest!.map((x) => [x.amount, x.kind]);

  it("프로젝트 코드가 있으면 요청이 안 올라온 것, 없으면 원래 요청서 없이 내는 것. 낼 날 순", () => {
    const m = run([...ap("11", 300, PJ), ...ap("12", 400, "", "83100"), ...ap("13", 500, PJ)], [plan("11", 300, "20261218"), plan("12", 400), plan("13", 500)], [other]);
    expect(kinds(m)).toEqual([[500, "missing"], [400, "none"], [300, "missing"]]);
    expect(m.planNoRequest!.find((x) => x.amount === 300)).toMatchObject({ client: "B", booked: "2026-11-25", due: "2026-12-18", projects: [{ code: expect.any(String) }] });
  });
  it("요청이 올라오면 빠진다", () => {
    expect(kinds(run(ap("11", 300, PJ), [plan("11", 300)], [other, pay()]))).toEqual([]);
  });
  it("원가가 장부에 있어도 자금계획에 지급이 남은 승인 전 요청은 아직 안 낸 것, 자금계획에서 빠졌으면 이미 낸 것", () => {
    const r = (plans: unknown[]) => run(ap("11", 300, PJ), plans, [other, pay()]).requests!.find((x) => x.client === "B")!;
    expect(r([plan("11", 300)])).toMatchObject({ rule: "planned", inPlan: true, due: null, planOn: "2026-12-11" });
    expect(r([plan("12", 500)])).toMatchObject({ rule: "booked", inPlan: false, planOn: null });
  });
  it("같은 금액의 출금 전표가 있어도 자금계획에 지급이 남았으면 두 표 모두 아직 안 낸 것으로 본다", () => {
    const out = [j("20261127", "21", "211", "25300", "미지급금", 300, 0, "2", "B", PJ), j("20261127", "21", "212", "10300", "보통예금", 0, 300, "9", "은행")];
    const m = run([...ap("11", 300, PJ), ...out], [plan("11", 300)], [other, pay()]);
    expect(m.requests!.find((x) => x.client === "B")).toMatchObject({ rule: "planned", planOn: "2026-12-11" });
    expect(kinds(m)).toEqual([]);
  });
  it("같은 금액의 지급이 여럿 남아 어느 것인지 못 정한 요청도 이미 낸 것이 아니다", () => {
    const m = run([...ap("11", 300, PJ), ...ap("12", 300, PJ)], [plan("11", 300), plan("12", 300)], [other, pay(), pay({ 번호: "2" })]);
    expect(m.requests!.filter((x) => x.client === "B").map((x) => x.rule)).toEqual(["plan-many", "plan-many"]);
  });
  it("예정일이 지난 자금계획 줄이 장부에서 이미 나갔으면 남은 지급이 아니다", () => {
    const out = [j("20261127", "21", "211", "25300", "미지급금", 300, 0, "2", "B", PJ), j("20261127", "21", "212", "10300", "보통예금", 0, 300, "9", "은행")];
    expect(run([...ap("11", 300, PJ), ...out], [plan("11", 300, "20261127")], [other, pay()]).requests!.find((x) => x.client === "B")).toMatchObject({ rule: "booked", inPlan: false });
  });
  it("금액이 다른 요청, 이미 낸 요청이나 반려된 요청과만 짝인 지급은 맞는지 볼 것", () => {
    const diff = run(ap("11", 300, PJ), [plan("11", 300)], [other, pay({ 금액: "310" })]);
    expect(kinds(diff)).toEqual([[300, "check"]]);
    expect(diff.planNoRequest![0]!.why).toContain("요청 310원");
    expect(kinds(run(ap("11", 300, PJ), [plan("11", 300)], [other, pay({ 사장님승인: "수락완료" })]))).toEqual([[300, "check"]]);
    expect(kinds(run(ap("11", 300, PJ), [plan("11", 300)], [other, pay({ 사장님승인: "반려" })]))).toEqual([[300, "check"]]);
  });
  it("후보가 여럿이거나, 금액이 같은데 거래처를 모르는 요청이 있거나, 원전표를 못 찾으면 없다고 하지 않는다", () => {
    expect(kinds(run([...ap("11", 300, PJ), ...ap("12", 300, PJ)], [plan("11", 300), plan("12", 300)], [other, pay()]))).toEqual([[300, "check"], [300, "check"]]);
    expect(kinds(run(ap("11", 300, PJ), [plan("11", 300)], [other, pay({ 파트너: "모르는 이름" })]))).toEqual([[300, "check"]]);
    expect(kinds(run([], [plan("11", 300)], [other]))).toEqual([[300, "check"]]);
  });
  it("같은 거래처·프로젝트의 요청이 금액만 다르게(나눠서, 합쳐서, 못 읽게) 올라와 있으면 맞는지 볼 것", () => {
    expect(kinds(run(ap("11", 300, PJ), [plan("11", 300)], [other, pay({ 금액: "120" }), pay({ 번호: "2", 금액: "180" })]))).toEqual([[300, "check"]]);
    expect(kinds(run([...ap("11", 100, PJ), ...ap("12", 200, PJ)], [plan("11", 100), plan("12", 200)], [other, pay()]))).toEqual([[200, "check"], [100, "check"]]);
    expect(kinds(run(ap("11", 300, PJ), [plan("11", 300)], [other, pay({ 금액: "미정" })]))).toEqual([[300, "check"]]);
  });
  it("프로젝트는 그 거래처의 줄에서만 읽고, 전표가 여럿인데 프로젝트가 있는 것과 없는 것이 섞이면 맞는지 볼 것", () => {
    const two = [...ap("11", 300, PJ), ...ap("12", 300, "", "83100")];
    expect(kinds(run(two, [plan("11", 300), plan("12", 300)], [other]))).toEqual([[300, "check"], [300, "check"]]);
    const mixed = [...ap("11", 300, "", "83100"), j("20261125", "11", "113", "45500", "외주용역비", 70, 0, "3", "C", PJ), j("20261125", "11", "114", "25300", "미지급금", 0, 70, "3", "C", PJ)];
    expect(run(mixed, [plan("11", 300)], [other]).planNoRequest).toMatchObject([{ kind: "none", projects: [] }]);
  });
  it("지난 보고는 견주지 않았으므로 목록을 만들지 않는다", () => {
    const past = buildOwn(caps({ intranet_payments: { label: "지급", parts: { p: { at, rows: [other] } } } } as Captures), "20261130", { minCash: null, until: "20261127" })!.model;
    expect(past.past).toBeTruthy(); expect(past.planNoRequest).toBeUndefined();
  });
  it("지급 요청 자료가 없으면 목록을 만들지 않는다(모두 없다고 읽히지 않게)", () => {
    expect(run(ap("11", 300, PJ), [plan("11", 300)], null).planNoRequest).toBeUndefined();
  });
  it("미지급금이 장부에 있는 승인 전 요청은 「장부에 아직 없는 지급 요청」이 아니다", () => {
    expect(run(ap("11", 300, PJ, "81100"), [plan("11", 300)], [other, pay()]).unbooked!.map((x) => x.client)).toEqual(["먼 곳"]);
  });
});
