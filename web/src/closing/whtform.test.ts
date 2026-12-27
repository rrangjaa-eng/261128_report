import { describe, it, expect } from "vitest";
import { buildWhtForm, renderWhtForm } from "./whtform";
import { normalizeJournal } from "../calc/journal";
import type { Captures } from "../localstore";

// 손자료(실제 금액 아님). 정답은 주석의 손계산.
const j = (da_date: string, no_acct: string, dr: number, cr: number, cd_trade: string) =>
  ({ da_date, no_acct, cd_acctit: "25400", nm_acctit: "", mn_bungae1: dr, mn_bungae2: cr, nm_remark: "", cd_trade, nm_trade: cd_trade === "T1" ? "가세무서" : "나구청" });
// 7월: 소득세 1,000 / 지방 100, 8월: 2,000 / 200 (지방소득세 = 소득세의 10%). 상반기 6월: 500 / 50.
const lines = normalizeJournal([
  j("20260625", "1", 0, 500, "T1"), j("20260625", "1", 0, 50, "T2"),
  j("20260725", "2", 0, 1_000, "T1"), j("20260725", "2", 0, 100, "T2"),
  j("20260825", "3", 0, 2_000, "T1"), j("20260825", "3", 0, 200, "T2"),
  j("20260710", "4", 500, 0, "T1"),   // 납부(차변)는 세지 않는다
] as never).lines;
const payees = [{ code: "T1", name: "가세무서" }, { code: "T2", name: "나구청" }];
const part = (rows: unknown[], info?: Record<string, string>) => ({ a: { at: "2026-08-31T00:00:00Z", rows: rows as never, ...(info ? { info } : {}) } });
const caps: Captures = {
  wehago_payroll: { label: "", parts: part([{ 월: "07", 인원: 5, jigub: 15_000, gong: 1_500 }, { 월: "08", 인원: 6, jigub: 18_000, gong: 1_800 }], { 기준연도: "2026" }) },
  wehago_biz_income: { label: "", parts: part([{ ym: "202607", 건수: 3, 인원: 2, 인원기준: "소득자", am_pay: 10_000, am_income: 300, am_inhabit: 30 }]) },
  wehago_other_income: { label: "", parts: part([{ ym: "202608", 건수: 1, 인원: 1, 인원기준: "소득자", am_pay: 1_000, am_income: 200, am_inhabit: 20 }]) },
  wehago_wht_filings: { label: "", parts: part([{ ym_payfrom: "202601", ym_payto: "202606", am_incomrtntax: 500, mon_gu: "반기" }, { ym_payfrom: "202507", ym_payto: "202512", am_incomrtntax: 900 }]) },
};

describe("원천세 신고서에 적을 숫자", () => {
  const f = buildWhtForm(caps, lines, "20260831", payees);
  it("금액 비율(10%)로 소득세·지방소득세 납부처를 나눈다(이름으로 나누지 않음)", () => {
    expect(f.split).toEqual({ tax: "T1", local: "T2" });
  });
  it("이번 반기: 사업·기타는 화면 그대로, 근로 소득세 = 장부 예수금 − 사업 − 기타", () => {
    const h = f.halves[0]!;
    expect(h).toMatchObject({ label: "2026년 하반기(7~12월)", due: "20270111", partial: true });
    expect(h.months.map((m) => m.ym)).toEqual(["202607", "202608"]);
    expect(h.biz).toEqual({ people: 2, pay: 10_000, tax: 300, local: 30 });
    expect(h.other).toEqual({ people: 1, pay: 1_000, tax: 200, local: 20 });
    // 근로: 인원 5+6, 총지급액 15,000+18,000, 소득세 (1,000−300) + (2,000−200) = 2,500, 지방 (100−30) + (200−20) = 250
    expect(h.wage).toEqual({ people: 11, pay: 33_000, tax: 2_500, local: 250, estimate: true });
  });
  it("앞 반기와 지난 신고 대조", () => {
    expect(f.halves[1]).toMatchObject({ label: "2026년 상반기(1~6월)", due: "20260710", partial: false });
    expect(f.halves[1]!.wage.tax).toBe(500);
    expect(f.filings).toEqual([
      { period: "2026-01~2026-06", kind: "반기", filed: 500, book: 500, state: "같음" },
      { period: "2025-07~2025-12", kind: "", filed: 900, book: 0, state: "장부 줄 없음" },
    ]);
  });
  it("화면: 한 줄 결론 → 표, 어림 표시", () => {
    const html = renderWhtForm(f);
    expect(html).toContain("원천세 신고서에 적을 숫자");
    expect(html).toContain("<b>3,000원</b>");   // 소득세 합 2,500 + 300 + 200
    expect(html).toContain("<b>300원</b>");
    expect(html).toContain("2027-01-11");   // 1/10 일요일 → 1/11
    expect(html).toContain("추정");
  });
  it("인사 화면 자료가 없으면 채우지 않고 받는 방법을 알린다", () => {
    const e = buildWhtForm({}, lines, "20260831", payees);
    expect(e.halves[0]!.wage).toEqual({ people: null, pay: null, tax: null, local: null, estimate: true });
    expect(e.halves[0]!.biz.tax).toBeNull();
    const html = renderWhtForm(e);
    expect(html).toContain("아직 받지 않아");
    expect(html).toContain("지금 모으기");
  });
  it("총지급액 칸을 못 찾으면 비워 두고 받은 칸 이름을 알린다. 비율이 10%가 아니면 나누지 않는다", () => {
    const c2: Captures = { ...caps, wehago_biz_income: { label: "", parts: part([{ ym: "202607", 건수: 1, 인원: 1, am_xyz: 10, am_income: 300, am_inhabit: 30 }]) } };
    const g = buildWhtForm(c2, lines, "20260831", payees);
    expect(g.halves[0]!.biz.pay).toBeNull();
    expect(g.unknown[0]).toContain("am_xyz");
    const n = buildWhtForm(caps, lines.filter((l) => l.tradeCode !== "T2" || l.date < "20260801"), "20260831", payees);
    expect(n.split).toBeNull();
    expect(n.halves[0]!.wage.tax).toBeNull();
  });
  // 코덱스 검토 M07: 사업·기타소득 조각이 「있기만」 하면 받은 것으로 보던 것. 진단 조각·다른 해 조각만 있으면 받지 않은 것이다.
  it.each([2027, 2029])("%i년: 진단 조각이나 작년 조각만 있으면 그해 사업·기타소득은 「받지 않음」", (Y) => {
    const ln = normalizeJournal([
      j(`${Y}0725`, "2", 0, 1_000, "T1"), j(`${Y}0725`, "2", 0, 100, "T2"),
    ] as never).lines;
    const ok = (ym: string) => ({ ym, 건수: 1, 인원: 1, am_pay: 1_000, am_income: 300, am_inhabit: 30 });
    const c: Captures = {
      // 사업: 작년 조각만(올해는 못 받음)
      wehago_biz_income: { label: "", parts: { [`year=${Y - 1}`]: { at: `${Y}-07-31T00:00:00Z`, rows: [ok(`${Y - 1}07`)] as never, info: { 기준연도: String(Y - 1) } } } },
      // 기타: 진단 조각만
      wehago_other_income: { label: "", parts: { 진단: { at: `${Y}-07-31T00:00:00Z`, rows: [] as never, info: {} }, [`year=${Y}`]: { at: `${Y}-07-31T00:00:00Z`, rows: [{ 진단: "칸 다름", 칸: "x" }] as never } } },
    };
    const g = buildWhtForm(c, ln, `${Y}0731`, payees);
    const jul = g.halves[0]!.months.find((m) => m.ym === `${Y}07`)!;
    expect(jul.biz.tax).toBeNull();
    expect(jul.other.tax).toBeNull();
    expect(jul.wage.tax).toBeNull();   // 사업·기타를 모르면 근로 몫도 모른다
    // 그해 조각을 받았으면(그달 줄이 없어도) 0으로 본다
    const c2: Captures = {
      wehago_biz_income: { label: "", parts: { [`year=${Y}`]: { at: `${Y + 1}-01-02T00:00:00Z`, rows: [] as never, info: { 기준연도: String(Y) } } } },
      wehago_other_income: { label: "", parts: { [`year=${Y}`]: { at: `${Y}-12-31T16:00:00Z`, rows: [ok(`${Y}07`)] as never } } },   // 기준연도 없음: 열쇠의 해
    };
    const h = buildWhtForm(c2, ln, `${Y}0731`, payees);
    const m2 = h.halves[0]!.months.find((m) => m.ym === `${Y}07`)!;
    expect(m2.biz.tax).toBe(0);
    expect(m2.other.tax).toBe(300);
    expect(m2.wage.tax).toBe(1_000 - 300);
    // 기준연도·year= 키가 없는 조각을 다음 해 1월에 받았으면 받은 날이 아니라 행의 달로 해를 본다
    const c3: Captures = {
      wehago_biz_income: { label: "", parts: { a: { at: `${Y + 1}-01-05T00:00:00Z`, rows: [ok(`${Y}06`)] as never } } },
      wehago_other_income: { label: "", parts: { a: { at: `${Y + 1}-01-05T00:00:00Z`, rows: [ok(`${Y}06`)] as never } } },
    };
    const m3 = buildWhtForm(c3, ln, `${Y}0731`, payees).halves[0]!.months.find((m) => m.ym === `${Y}07`)!;
    expect(m3.biz.tax).toBe(0);
    expect(m3.other.tax).toBe(0);
  });
});

it("월별로 총지급액 열이 달라도 각 달의 열을 사용하고 미확인 인원은 반기 내내 모름", () => {
  const f = buildWhtForm({ wehago_biz_income: { label: "", parts: part([
    { ym: "202607", 건수: 1, 인원: 1, am_pay: 100 }, { ym: "202608", 건수: 1, 인원: null, 인원기준: "미확인", am_jigub: 200 },
  ]) } }, lines, "20260831", payees);
  expect(f.halves[0]!.biz).toMatchObject({ people: null, pay: 300 });
  expect(f.unknown.join(" ")).toContain("202608");
  expect(renderWhtForm(f)).toContain("인원");
});

it("누락된 열·기존 확장의 0명 자료를 합계에서 0으로 채우지 않는다", () => {
  const f = buildWhtForm({ wehago_other_income: { label: "", parts: part([
    { ym: "202607", 건수: 1, 인원: 1, am_pay: 100 }, { ym: "202608", 건수: 1, 인원: 0, 인원기준: "소득자", am_unknown: 200 },
  ]) } }, lines, "20260831", payees);
  expect(f.halves[0]!.other).toMatchObject({ people: null, pay: null });
  expect(f.unknown.join(" ")).toContain("am_unknown");
});

it.each(["2024", "2027"])("장부일의 해·그 앞 해가 아닌 %s년 인사 자료는 신고서 숫자·지난 신고 대조·확인할 것에 섞지 않는다", (y) => {
  const add = (s: string, rows: unknown[]) => ({ label: "", parts: { ...(caps[s] as { parts: object }).parts, [`year=${y}`]: { at: "2026-08-31T00:00:00Z", rows: rows as never, info: { 기준연도: y } } } });
  const other = {
    wehago_payroll: add("wehago_payroll", [{ 월: "07", 인원: 5, 모르는칸: 1 }]),
    wehago_biz_income: add("wehago_biz_income", [{ ym: `${y}07`, 건수: 1, 인원: 0, am_income: 1 }]),
    wehago_other_income: add("wehago_other_income", [{ ym: `${y}07`, 건수: 1, 인원: 0, am_income: 1 }]),
    wehago_wht_filings: add("wehago_wht_filings", [{ ym_payfrom: `${y}01`, ym_payto: `${y}06`, am_incomrtntax: 700 }]),
  } as unknown as Captures;
  expect(buildWhtForm(other, lines, "20260831", payees)).toEqual(buildWhtForm(caps, lines, "20260831", payees));
});
