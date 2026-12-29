import { describe, it, expect } from "vitest";
import { answersFor, storeAnswers, buildClosing, yearBasisDate } from "./build";
import type { Captures } from "../localstore";
import { compareHtml } from "./remainview";
import { setRuleState } from "./rules";
import { setCreditLaw } from "./creditlaw";

// 손자료(실제 금액 아님)
const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "" });
const caps: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at: "2026-11-30T00:00:00Z", rows: [
    j("20260105", "1", "10800", "외상매출금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
    j("20260110", "2", "81300", "접대비", 10_000_000, 0), j("20260110", "2", "10300", "보통예금", 0, 10_000_000),
  ] } } },
};

describe("결산 칸 모델", () => {
  it("분개장이 없으면 null", () => { expect(buildClosing({}, {}, "20261130")).toBeNull(); });
  it("지금까지·연말 어림 두 가지 법인세 예상, 감면·공제, 대손충당금", () => {
    const m = buildClosing(caps, {}, "20261130")!;
    expect(m.now.base).toBeGreaterThan(0);
    // 인트라넷 자료가 없으면 남은 매출은 넣지 않고(새 일감 어림 금지, 2026-12-17) 남은 달 판관비만 뺀다.
    expect(m.remain.revenue).toBe(0);
    expect(m.yearEnd.pretax).toBe(m.st.pretax - m.remain.sga);
    expect(m.credits.results.length).toBeGreaterThan(10);
    expect(m.badDebt.amount).toBe(5_000_000);
  });
  it("작년 전에 산 자산: 작년 감가상각누계액만큼 올해도 상각비로 넣는다(올해 장부에 아직 없으면)", () => {
    const withPrev: Captures = { ...caps, wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "x", rows: [
      j("20251231", "1", "81800", "감가상각비", 12_000_000, 0), j("20251231", "1", "20900", "감가상각누계액", 0, 12_000_000),
    ] } } } };
    const a = buildClosing(caps, {}, "20261130")!, b = buildClosing(withPrev, {}, "20261130")!;
    expect(a.yearEnd.pretax).toBe(a.st.pretax - a.remain.sga);
    expect(b.yearEnd.pretax).toBe(b.st.pretax - b.remain.sga - 12_000_000);
    expect(b.depChoice.source).toBe("장부로 계산");
    expect(b.depChoice.assets.map((x) => [x.name, x.annual])).toEqual([["작년 전에 산 차량운반구", 12_000_000]]);
    // 지금까지 칸은 지난 달만큼(12월 결산 전이라 장부에 상각비가 없어도 그만큼 뺀다).
    expect(b.now.pretax).toBe(a.now.pretax - Math.round(12_000_000 * b.st.elapsed / 12));
  });
  it("대손충당금은 기본은 빼지 않고(작년처럼), 「쌓음」을 고르면 지금까지와 연말 어림 세전이익에서 같은 금액을 뺀다", () => {
    const m = buildClosing(caps, {}, "20261130")!;
    const base = m.st.pretax - m.remain.sga;
    expect(m.yearEnd.pretax).toBe(base);
    expect(m.badDebt.text).toContain("쌓지 않는 것으로 계산");
    const b = buildClosing(caps, { badDebtBook: "쌓음" }, "20261130")!;
    expect(b.yearEnd.pretax).toBe(base - 5_000_000);
    expect(b.now.pretax).toBe(m.st.pretax - 5_000_000);
    expect(b.nowOps.pretax).toBe(m.nowOps.pretax - 5_000_000);   // 영업외수익 제외 기준도 같은 조건
    expect(b.now.base).toBe(m.now.base - 5_000_000);             // 과세표준·세금까지 이어진다
    expect(b.now.taxTotal).toBeLessThan(m.now.taxTotal);
    expect(b.adjNow.find((x) => x.id === "baddebt")?.amount).toBe(b.adjYear.find((x) => x.id === "baddebt")!.amount);
    expect(b.badDebt.text).not.toContain("연말 예상에서 제외");
    expect(b.annual.todo.join()).not.toContain("대손충당금");
  });
  it("결산 때 대손충당금 전표를 넣으면 장부 비용으로 한 번만 빠지고 이 줄은 0이 된다(지금까지·연말 모두)", () => {
    const booked: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "2026-11-30T00:00:00Z", rows: [
      ...caps.wehago_journal!.parts.a!.rows,
      j("20261130", "99", "83500", "대손상각비", 5_000_000, 0), j("20261130", "99", "10900", "대손충당금", 0, 5_000_000),
    ] } } } };
    const a = buildClosing(caps, { badDebtBook: "쌓음" }, "20261130")!, b = buildClosing(booked, { badDebtBook: "쌓음" }, "20261130")!;
    expect(b.badDebt.amount).toBe(0);
    expect(b.now.steps.find((s) => s.key === "baddebt")!.amount).toBe(0);
    expect(b.now.pretax).toBe(a.now.pretax);
    expect(b.yearEnd.steps.find((s) => s.key === "baddebt")!.amount).toBe(0);
    expect(b.yearEnd.pretax).toBe(b.st.pretax - b.remain.sga);
    expect(b.remain.sga).toBe(0);   // 11월 대손상각비 전표를 12월에도 되풀이로 보지 않는다
  });
  it("대손상각비 0원의 까닭을 나눠 적는다: 쌓지 않음으로 고름 / 이미 한도만큼 쌓음", () => {
    const note = (m: NonNullable<ReturnType<typeof buildClosing>>) => m.now.steps.find((s) => s.key === "baddebt")!.note;
    const full: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "2026-11-30T00:00:00Z", rows: [
      ...caps.wehago_journal!.parts.a!.rows, j("20261130", "99", "83500", "대손상각비", 5_000_000, 0), j("20261130", "99", "10900", "대손충당금", 0, 5_000_000)] } } } };
    expect(note(buildClosing(caps, {}, "20261130")!)).toContain("쌓지 않음");
    expect(note(buildClosing(full, { badDebtBook: "쌓음" }, "20261130")!)).toContain("이미 한도만큼");
  });
  it("결산 확정 값은 결산 전표가 들어온 장부 그대로: 한도보다 적게 쌓아도 남은 한도를 또 빼지 않고, 전표 전에는 확정 줄이 없다", () => {
    const y26 = [...caps.wehago_journal!.parts.a!.rows, j("20261231", "98", "83500", "대손상각비", 3_000_000, 0), j("20261231", "98", "10900", "대손충당금", 0, 3_000_000)];
    const net = 500_000_000 - 10_000_000 - 3_000_000;
    const end = [j("20261231", "99", "40000", "손익", net, 0), j("20261231", "99", "37700", "미처분이익잉여금", 0, net)];
    const at = (rows: unknown[]) => buildClosing({ wehago_journal: { label: "분개장", parts: { a: { at: "2027-02-10T00:00:00Z", rows: [j("20270105", "1", "81300", "접대비", 1_000, 0), j("20270105", "1", "10300", "보통예금", 0, 1_000)] } } },
      wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "2027-02-10T00:00:00Z", rows: rows as never[] } } } }, { closingYear: 2026, byYear: { 2026: { badDebtBook: "쌓음" } } } as never, "20270210")!;
    const open = at(y26), done = at([...y26, ...end]);
    expect(open.st.year).toBe(2026);
    expect(open.booked).toBeNull();
    expect(compareHtml(open, [])).not.toContain("결산 확정(");
    expect(done.booked!.pretax).toBe(done.st.pretax);
    expect(done.booked!.pretax).toBe(net);
    expect(done.booked!.base).toBeLessThan(done.booked!.pretax + 10_000_001);
    expect(compareHtml(done, [])).toContain("결산 확정(2026-12-31 장부)");
    expect(compareHtml(done, [])).toContain("487,000,000");
  });
  it("'해당' 감면은 연말 어림 법인세에서 뺀다", () => {
    const m = buildClosing(caps, { founded: "2025-03-02", industry: "전시·행사 대행업", region: "수도권 밖", youngFounder: "예", independent: "아니오" }, "20261130")!;
    expect(m.yearEnd.credits).toBeGreaterThan(0);
  });
});

describe("결산 칸 — 신용평가·처분·배당·예산·대표 요약", () => {
  it("설립일 답을 날짜 글자(YYYYMMDD)로 모델에 싣는다(경영 살핌이 작년 장부의 설립 전 달을 가리는 데 씀)", () => {
    expect(buildClosing(caps, { founded: "2025-03-02" }, "20261130")!.founded).toBe("20250302");
    expect(buildClosing(caps, {}, "20261130")!.founded).toBeNull();
  });
  it("신용평가 등급 범위와 대표용 요약(등급 범위와 할 일만)", () => {
    const m = buildClosing(caps, { founded: "2025-03-02", cr_delinq: "없음" }, "20261130")!;
    expect(m.credit.grade.hi).toBeTruthy();
    expect(m.annual.gradeRange).toContain("추정");
    expect(Object.keys(m.annual)).toEqual(["gradeRange", "todo"]);
  });
  it("신용평가 매출 규모는 올해 전망 연말 매출(법인세 예상과 같은 한 값)이다", () => {
    const m = buildClosing(caps, {}, "20261130")!;
    const size = m.credit.ratios.find((r) => r.key === "size")!;
    expect(size.value).toBe(m.outlook.end.revenue);
    expect(size.formula).toContain("남은 매출");
  });
  it("주주를 넣으면 배당 권장, 안 넣으면 null", () => {
    expect(buildClosing(caps, {}, "20261130")!.dividend).toBeNull();
    const m = buildClosing(caps, { shareholders: "가 / 100 / 아니오 / 50,000,000 / 0" }, "20261130")!;
    expect(m.dividend!.recommended).toBeGreaterThanOrEqual(0);
  });
  it("예산: 성장률 답을 %로 받아 12달", () => {
    const m = buildClosing(caps, { bg_growth: 10 }, "20261130")!;
    expect(m.plan.months).toHaveLength(12);
    expect(m.plan.year).toBe(2027);
  });
  it("처분계산서: 순이익 = 연말 어림 세전이익 − 법인세·지방세", () => {
    const m = buildClosing(caps, {}, "20261130")!;
    expect(m.netIncome).toBe(m.yearEnd.pretax - m.yearEnd.afterCredits - m.yearEnd.local);
    expect(m.surplus.rows.length).toBeGreaterThan(3);
  });
});
describe("주주 글 읽기", () => {
  it("한 줄에 한 명, 칸은 / 로 나눔(금액의 쉼표와 헷갈리지 않게)", async () => {
    const { parseShareholders } = await import("./build");
    expect(parseShareholders("가 / 60 / 아니오 / 1,000 / \n나 / 40 / 예")).toEqual([
      { name: "가", share: 0.6, minor: false, wage: 1000, otherFinancial: null, otherIncome: null },
      { name: "나", share: 0.4, minor: true, wage: null, otherFinancial: null, otherIncome: null },
    ]);
  });
});

describe("기준일 고르기", async () => {
  const { pickAsOf } = await import("./build");
  it("오늘보다 앞선 가장 늦은 분개장 날짜(빈 달은 세지 않음)", () => {
    expect(pickAsOf(["20261115", "20261130", "20261205"], "20261201")).toBe("20261130");
  });
  it("결산할 해를 고르면 그해 12월 31일", () => {
    expect(pickAsOf(["20261115", "20270210"], "20270215", 2026)).toBe("20261231");
  });
  it("분개장 날짜가 없으면 오늘", () => { expect(pickAsOf([], "20261201")).toBe("20261201"); });
});
describe("중소기업이 아니면", () => {
  it("매출이 중소기업 기준을 넘으면 세무조정·최저한세도 일반 기업으로", () => {
    const big: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
      j("20260105", "1", "10800", "외상매출금", 2000e8, 0), j("20260105", "1", "40100", "용역매출", 0, 2000e8),
      j("20260110", "2", "81300", "접대비", 100_000_000, 0), j("20260110", "2", "10300", "보통예금", 0, 100_000_000),
    ] } } } };
    const m = buildClosing(big, {}, "20261130")!;
    expect(m.sme).toBe(false);
    expect(m.adjNow.find((a) => a.id === "entertain")!.why).not.toContain("중소기업");
  });
});

describe("한 해 속도는 끝난 달까지, 확정은 넣은 장부 전부(사용자 결정 2026-11-30, 카드 2026-12-24)", () => {
  it("끝 날짜: 달 마지막 날이면 그대로, 달 중이면 앞 달 마지막 날, 1월 중이면 그대로(끝난 달 없음)", () => {
    expect(yearBasisDate("20261130", "20281231")).toEqual({ date: "20261130", closedOnly: true });
    expect(yearBasisDate("20261115", "20281231")).toEqual({ date: "20261031", closedOnly: true });
    expect(yearBasisDate("20260310", "20281231")).toEqual({ date: "20260228", closedOnly: true });
    expect(yearBasisDate("20280310", "20281231")).toEqual({ date: "20280229", closedOnly: true });
    // 달 마지막 날 당일은 아직 안 끝난 달
    expect(yearBasisDate("20261231", "20261231")).toEqual({ date: "20261130", closedOnly: true });
    expect(yearBasisDate("20270131", "20270131")).toEqual({ date: "20270131", closedOnly: false });
    expect(yearBasisDate("20270131", "20270201")).toEqual({ date: "20270131", closedOnly: true });
    expect(yearBasisDate("20260120", "20281231")).toEqual({ date: "20260120", closedOnly: false });
  });
  it("진행 중인 달의 매출은 장부 그대로 더하고(늘리지 않음), 비용 속도는 10월 말 기준 그대로", () => {
    const rows = [...caps.wehago_journal!.parts.a!.rows, j("20261031", "3", "80100", "급여", 20_000_000, 0), j("20261031", "3", "10300", "보통예금", 0, 20_000_000)];
    const nov = [j("20261110", "4", "10800", "외상매출금", 300_000_000, 0), j("20261110", "4", "40100", "용역매출", 0, 300_000_000)];
    const mk = (rs: unknown[]): Captures => ({ wehago_journal: { label: "분개장", parts: { a: { at: "2026-11-30T00:00:00Z", rows: rs as never } } } });
    const a = buildClosing(mk([...rows, ...nov]), {}, "20261111")!, b = buildClosing(mk(rows), {}, "20261101")!;
    expect([a.asOf, a.yearBasis.date, b.asOf, b.yearBasis.date]).toEqual(["20261110", "20261031", "20261031", "20261031"]);
    expect(a.yearEnd.pretax).toBe(b.yearEnd.pretax + 300_000_000);
    expect(a.remain.sga).toBe(b.remain.sga);
    expect(a.now.pretax).toBeGreaterThan(b.now.pretax);
  });
  it("해마다 다른 답(작년 신고서·공제 고르기·직접 넣은 상각비)은 해별로 저장해 새 해에 섞이지 않는다", () => {
    // 해별 칸 전에 맨 위에 둔 답은 2026년 것.
    const old = { carKind: "승용차", pr_total: 100, cu_employment: "넣음", depAnnual: 5 } as const;
    expect(answersFor(old, 2026)).toMatchObject({ carKind: "승용차", pr_total: 100, depAnnual: 5 });
    expect(answersFor(old, 2027)).toEqual({ carKind: "승용차" });
    // 2027년에 작년(2026) 신고서를 넣어도 2026년 답은 그대로.
    const saved = storeAnswers(old, { ...answersFor(old, 2027), pr_total: 200 }, 2027);
    expect(answersFor(saved, 2027)).toEqual({ carKind: "승용차", pr_total: 200 });
    expect(answersFor(saved, 2026)).toMatchObject({ pr_total: 100, cu_employment: "넣음", depAnnual: 5 });
    // 공통 답(차 종류)을 바꾸면 모든 해에.
    const again = storeAnswers(saved, { ...answersFor(saved, 2026), carKind: "승용차 아님" }, 2026);
    expect(answersFor(again, 2027).carKind).toBe("승용차 아님");
  });
  // 코덱스 검토 결산 H10: 배당 판단의 예상 순이익·주총일·지급일, 인원, 대손 선택, 작년 등급 등은 그해 답. 이미 2026년 칸(byYear)이 있어도 맨 위 옛 값은 2026년 것.
  it.each([2027, 2028, 2030])("그해 답(dv_netIncome·dv_meet·headcount·badDebtBook·cr_last*)은 %i년에 섞이지 않는다", (y) => {
    const old = { byYear: { "2026": { pr_total: 1 } }, dv_netIncome: 100, dv_meet: "2026-03-20", dv_pay: "2026-04-20", headcountNow: 9, headcountPrev: 8, badDebtBook: "쌓음", cr_lastGrade: "BB", dv_wage: "없음", dv_retire: "없음" } as never;
    expect(answersFor(old, 2026)).toMatchObject({ dv_netIncome: 100, dv_meet: "2026-03-20", headcountNow: 9, badDebtBook: "쌓음", cr_lastGrade: "BB", pr_total: 1 });
    const fresh = answersFor(old, y) as Record<string, unknown>;
    for (const k of ["dv_netIncome", "dv_meet", "dv_pay", "headcountNow", "headcountPrev", "badDebtBook", "cr_lastGrade", "dv_wage"]) expect(fresh[k]).toBeUndefined();
    expect(fresh.dv_retire).toBe("없음");   // 회사 방침은 이어 쓴다. 급여 계획은 해마다 새로(1-6)
    // 새 해에 저장해도 2026년 옛 값은 2026년 칸으로 옮겨 남는다.
    const saved = storeAnswers(old, { ...fresh, dv_netIncome: 7 }, y);
    expect(answersFor(saved, y)).toMatchObject({ dv_netIncome: 7 });
    expect(answersFor(saved, 2026)).toMatchObject({ dv_netIncome: 100, headcountNow: 9, pr_total: 1 });
  });
});

describe("결산 계산 한 번만(2026-12-04 되풀이 계산 고침)", () => {
  const low = { month: "2027-03", balance: -1_000_000 };
  it("6개월 자금 전망의 가장 낮은 잔액만 바뀌면 무거운 계산은 함께 쓰고 배당 판단만 다시 한다", () => {
    const a = buildClosing(caps, {}, "20261130", { minCash: 0 })!;
    const b = buildClosing(caps, {}, "20261130", { minCash: 0, forecast: { low, soon: null } })!;
    expect(b.credits).toBe(a.credits);
    expect(b.yearEnd).toBe(a.yearEnd);
    expect(b.advice).not.toEqual(a.advice);
  });
  it("오늘 잔액·곧 나갈 금액도 배당 판단과 유동성 줄에만 쓰고, 그 해를 보고 있지 않으면 유동성은 그 해 말 그대로", () => {
    const soon = { date: "20261130", balance: 900_000_000, deposit: 0, monthOut: 0, nextEnd: "20261231", out: 200_000_000, loans: [], corpOut: 0, debts: [] };
    const ans = { dv_big: "없음", dv_wage: "없음", dv_gift: "없음", dv_retire: "없음" } as never;
    const open = { wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [{ cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 100_000_000 }] } } } };
    const c = { ...caps, ...open } as Captures;
    const a = buildClosing(c, ans, "20261130", { minCash: 0 })!, b = buildClosing(c, ans, "20261130", { minCash: 0, forecast: { low: null, soon } })!;
    expect(a.advice.verdict).toBe("보류");
    expect(b.advice.facts.find((f) => f.label.startsWith("현금·예금 잔액"))!.amount).toBe(900_000_000);
    expect(b.cash).toBe(a.cash);
    expect(b.soon).toEqual(soon);
    expect(buildClosing(c, ans, "20261130", { minCash: 0, forecast: { low: null, soon: { ...soon, date: "20270115" } } })!.soon).toBeUndefined();
    expect(a.soon).toBeNull();   // 올해인데 전망이 아직 없으면 유동성 보류
  });
  it("함께 써도 처음부터 계산한 것과 같다", () => {
    buildClosing(caps, {}, "20261130", { minCash: 0 });
    const shared = buildClosing(caps, {}, "20261130", { minCash: 0, forecast: { low, soon: null } });
    const fresh = buildClosing(structuredClone(caps), {}, "20261130", { minCash: 0, forecast: { low, soon: null } });
    expect(shared).toEqual(fresh);
  });
  it("다른 값(답·최소 보유현금)이 바뀌면 다시 계산한다", () => {
    const a = buildClosing(caps, {}, "20261130", { minCash: 0 })!;
    expect(buildClosing(caps, {}, "20261130", { minCash: 5 })!.credits).not.toBe(a.credits);
    expect(buildClosing(caps, { badDebtBook: "쌓음" }, "20261130", { minCash: 0 })!.credits).not.toBe(a.credits);
  });
  it("세법 기준 확인·조문 알림·조문 기록이 바뀌면 다시 계산한다(같은 내용을 다시 읽으면 함께 씀)", () => {
    try {
      const a = buildClosing(caps, {}, "20261130", { minCash: 0 })!;
      setRuleState(null, { 법인세율: { year: 2026, since: "20261201", why: "조문 바뀜", cause: "조문 바뀜" } }, null);
      const b = buildClosing(caps, {}, "20261130", { minCash: 0 })!;
      expect(b.credits).not.toBe(a.credits);
      expect(b.lawNeeds).not.toBe(a.lawNeeds);
      setRuleState(null, { 법인세율: { year: 2026, since: "20261201", why: "조문 바뀜", cause: "조문 바뀜" } }, null);
      expect(buildClosing(caps, {}, "20261130", { minCash: 0 })!.credits).toBe(b.credits);
      setCreditLaw({ items: {} });
      expect(buildClosing(caps, {}, "20261130", { minCash: 0 })!.credits).not.toBe(b.credits);
    } finally { setRuleState(null, null, null); setCreditLaw(null); }
  });
});

describe("신용평가 상시 직원 수", () => {
  it("임원급여(801) 줄은 세지 않는다(사용자 카드 2026-12-16). 직원 인건비 802~805 를 받은 사원은 모두 센다(사용자 카드 2026-12-23, 예전엔 802만)", () => {
    const e = (d: string, acct: string, name: string, emp: string, v: number) => ({ ...j(d, "5", acct, name, v, 0), nm_emp: emp });
    const c: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "2026-11-30T00:00:00Z", rows: [
      ...caps.wehago_journal!.parts.a!.rows,
      e("20261125", "80100", "임원급여", "[1]가", 5_000_000), e("20261125", "80200", "직원급여", "[2]나", 3_000_000), e("20261125", "80500", "잡급", "[3]다", 100_000),
      j("20261125", "5", "10300", "보통예금", 0, 8_100_000),
    ] } } } };
    const m = buildClosing(c, {}, "20261130")!;
    expect(JSON.stringify(m.credit)).toContain("2명(2026년 11월 급여 기준)");
  });
});

// 코덱스 검토 H01 뒤 검토 지적: 익금불산입은 감면율 계산의 산출세액에도 들어가고, 영업외수익을 뺀 기준에서는 두 번 빼지 않는다.
describe("익금불산입과 결산 칸", () => {
  it.each([2027, 2029])("%i년: 감면은 익금불산입 뒤 산출세액으로, 영업외 뺀 기준은 배당을 한 번만 뺀다", (Y) => {
    const base = [j(`${Y}0105`, "1", "10800", "외상매출금", 500_000_000, 0), j(`${Y}0105`, "1", "40100", "용역매출", 0, 500_000_000),
      j(`${Y}1120`, "3", "81300", "접대비", 1_000_000, 0), j(`${Y}1120`, "3", "10300", "보통예금", 0, 1_000_000)];
    const div = [j(`${Y}0301`, "2", "10300", "보통예금", 20_000_000, 0), j(`${Y}0301`, "2", "90300", "배당금수익", 0, 20_000_000)];
    const cap = (rows: unknown[]): Captures => ({ wehago_journal: { label: "분개장", parts: { a: { at: `${Y}-11-30T00:00:00Z`, rows: rows as never } } } });
    const A = { founded: `${Y - 1}-03-02`, industry: "전시·행사 대행업", region: "수도권 밖", youngFounder: "예", independent: "아니오", "cu_dividend-in": "넣음", "ca_dividend-in": 6_000_000 };
    const st = storeAnswers({} as never, A, Y);
    const m = buildClosing(cap([...base, ...div]), st, `${Y}1130`)!;
    const plain = buildClosing(cap(base), st, `${Y}1130`)!;
    expect(m.credits.chosen.find((c) => c.id === "dividend-in")?.exclusion).toBe(true);
    const startup = m.credits.results.find((r) => r.id === "startup")!;
    expect(startup.amount).toBe(m.yearEnd.computed);   // 청년·수도권 밖 100% = 익금불산입 뒤 산출세액
    expect(m.yearEndOps.base).toBe(plain.yearEndOps.base);   // 배당 20,000,000은 영업외수익으로 이미 빠짐 → 익금불산입을 또 빼지 않음
  });
});

describe("세무조정 나란히: 장부대로라면은 세무조정만 뺀 것", () => {
  it("이월결손금·공제는 두 줄에 똑같이 → 더 내는 세금은 세무조정 몫만", () => {
    const m = buildClosing(caps, { carryLoss: 1_000_000 }, "20261130")!;
    const effects = m.taxBookYear.rows.filter((r) => r.status === "반영").reduce((n, r) => n + (r.effect ?? 0), 0);
    // 이월결손금·세액공제 이월 줄은 두 칸에 똑같이 들어가 「세금에 주는 영향」이 없다(결과 표에서 봄).
    expect(m.taxBookYear.rows.filter((r) => r.key === "carry-loss" || r.key === "carry-credit").every((r) => r.effect === null)).toBe(true);
    expect(m.yearEnd.carryLoss).toBeGreaterThan(0);
    expect(m.taxBookYear.summary.more).toBe(effects);
    expect(m.taxBookYear.summary.never).toBeGreaterThanOrEqual(0);
  });
});

describe("순이익 풀이는 셈에 쓴 세금을 모두 적는다(문제 분석 6-4)", () => {
  it("뺀 금액을 모두 빼면 답이 된다. 농어촌특별세가 있으면 그것도 적는다", async () => {
    const { netParts, netWhy } = await import("./corptax");
    const e = { pretax: 1000, afterCredits: 90, local: 12, nong: 3 };
    expect(netParts(e).reduce((n, [, v]) => n - v, e.pretax)).toBe(895);
    expect(netWhy(e)).toBe("세전이익 1,000원 − 법인세 90원 − 법인지방소득세 12원 − 농어촌특별세 3원");
    expect(netWhy({ ...e, nong: 0 })).not.toContain("농어촌특별세");
    const m = buildClosing(caps, {}, "20261130")!;
    expect(m.surplusBook.cur.netWhy).toContain(netWhy(m.yearEnd));
    expect(netParts(m.yearEnd).reduce((n, [, v]) => n - v, m.yearEnd.pretax)).toBe(m.yearEnd.netIncome);
  });
});
