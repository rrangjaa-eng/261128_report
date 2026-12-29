import { howText } from "../calc/how";
import { NO_BALANCE } from "./cashread";
import { describe, it, expect } from "vitest";
import { cashStatement } from "./cashstmt";
import { diagnose, health, improve, insights } from "./cashread";
import { renderCash } from "./cashview";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님).
const L = (date: string, v: string, account: string, d: number, c: number, tradeCode = "", tradeName = ""): JournalLine => ({ ...line(date, v, account, d, c), tradeCode, tradeName });
const opening = [{ account: "10300", name: "보통예금", amount: 50_000_000 }, { account: "10500", name: "정기예금", amount: 30_000_000 }];
const lines: JournalLine[] = [
  // 1월: 매출 세움(통장 없음) → 2월 입금
  L("20260110", "1", "10800", 110_000_000, 0, "00010"), L("20260110", "1", "40100", 0, 100_000_000), L("20260110", "1", "25500", 0, 10_000_000),
  L("20260215", "1", "10300", 110_000_000, 0), L("20260215", "1", "10800", 0, 110_000_000, "00010"),
  // 업체 매입 세움 → 지급
  L("20260120", "2", "61000", 40_000_000, 0), L("20260120", "2", "13500", 4_000_000, 0), L("20260120", "2", "25300", 0, 44_000_000, "00020", "업체"),
  L("20260220", "2", "25300", 44_000_000, 0, "00020", "업체"), L("20260220", "2", "10300", 0, 44_000_000),
  // 급여: 급여 계정 차변, 예수금 떼고 미지급비용 → 지급
  L("20260125", "3", "80200", 5_000_000, 0), L("20260125", "3", "25400", 0, 500_000, "00133", "세무서"), L("20260125", "3", "26200", 0, 4_500_000, "00135", "직원급여"),
  L("20260205", "3", "26200", 4_500_000, 0, "00135", "직원급여"), L("20260205", "3", "10300", 0, 4_500_000),
  L("20260210", "4", "25400", 500_000, 0, "00133", "세무서"), L("20260210", "4", "10300", 0, 500_000),
  // 보수: 원가 차변, 예수금 떼고 미지급비용 → 지급
  L("20260126", "5", "61500", 1_000_000, 0), L("20260126", "5", "25400", 0, 33_000, "00133", "세무서"), L("20260126", "5", "26200", 0, 967_000, "00147", "사업소득"),
  L("20260206", "5", "26200", 967_000, 0, "00147", "사업소득"), L("20260206", "5", "10300", 0, 967_000),
  // 카드: 거래처 이름 모양
  L("20260128", "6", "81300", 300_000, 0), L("20260128", "6", "26200", 0, 300_000, "K9", "가상카드_1111"),
  L("20260214", "6", "26200", 300_000, 0, "K9", "가상카드_1111"), L("20260214", "6", "10300", 0, 300_000),
  // 정기예금 넣음, 대출 받음·갚음, 이자, 가수금, 계좌 이체, 통장 줄만 있는 전표
  L("20260301", "7", "10500", 20_000_000, 0), L("20260301", "7", "10300", 0, 20_000_000),
  L("20260302", "8", "10300", 30_000_000, 0), L("20260302", "8", "29300", 0, 30_000_000),
  L("20260320", "9", "29300", 1_000_000, 0), L("20260320", "9", "93100", 200_000, 0), L("20260320", "9", "10300", 0, 1_200_000),
  L("20260321", "10", "25700", 2_000_000, 0), L("20260321", "10", "10300", 0, 2_000_000),
  L("20260322", "11", "10300", 5_000_000, 0), L("20260322", "11", "10301", 0, 5_000_000),
  L("20260323", "12", "10300", 0, 10_000),
  // 기준일 뒤 줄은 세지 않음
  L("20260410", "13", "10300", 0, 9_000_000), L("20260410", "13", "25300", 9_000_000, 0, "00020", "업체"),
];

describe("cashStatement", () => {
  const cf = cashStatement(opening, lines, "20260331");
  it("처음 잔액 + 오간 돈 = 끝 잔액(정기예금은 잔액에 넣지 않음)", () => {
    expect(cf.start).toBe(50_000_000);
    expect(cf.diff).toBe(0);
    expect(cf.end).toBe(50_000_000 + 110_000_000 - 44_000_000 - 4_500_000 - 500_000 - 967_000 - 300_000 - 20_000_000 + 30_000_000 - 1_200_000 - 2_000_000 - 10_000);
    expect(cf.months.at(-1)!.end).toBe(cf.end);
  });
  it("상대 계정·거래처 코드로 항목을 나눈다", () => {
    const c = cf.Y.cash;
    expect(c["고객"]).toBe(110_000_000);
    expect(c["업체"]).toBe(-44_000_000);
    expect(c["급여"]).toBe(-4_500_000);
    expect(c["보수"]).toBe(-967_000);
    expect(c["카드"]).toBe(-300_000);
    expect(c["원천"]).toBe(-500_000);
    expect(c["정기넣음"]).toBe(-20_000_000);
    expect(c["대출받음"]).toBe(30_000_000);
    expect(c["대출갚음"]).toBe(-1_000_000);
    expect(c["이자낸"]).toBe(-200_000);
    expect(c["대표"]).toBe(-2_000_000);
    expect(c["기타"]).toBe(-10_000);
  });
  it("세 칸 합계와 달별 줄", () => {
    expect(cf.Y.inv).toBe(-20_000_000);
    expect(cf.Y.fin).toBe(27_000_000);
    expect(cf.Y.op + cf.Y.inv + cf.Y.fin).toBe(cf.Y.total);
    expect(cf.months.map((m) => m.month)).toEqual([1, 2, 3]);
    expect(cf.months[0]!.total).toBe(0);
  });
  it("달별 줄도 항목별 금액(cash)을 가진다: 달 합 = 기간 합(경영 살핌 행사 대금 시차가 고객 입금·업체 지급을 달별로 씀)", () => {
    for (const k of ["고객", "업체", "급여"] as const) expect(cf.months.reduce((n, m) => n + m.cash[k], 0)).toBe(cf.Y.cash[k]);
  });
  it("통장 줄만 있는 전표를 따로 알린다(계좌 사이 이체는 0)", () => {
    expect(cf.alone).toEqual([{ date: "20260323", voucher: "12", amount: -10_000 }]);
  });
  it("이익 → 현금 맞추기: 다섯 묶음 + 그 밖 = 본업", () => {
    const r = cf.Y.rec;
    expect(r.profit).toBe(100_000_000 - 40_000_000 - 5_000_000 - 1_000_000 - 300_000 - 200_000);
    expect(r.ar).toBe(0);
    expect(r.profit + r.ar + r.ap + r.pre + r.tax + r.other).toBe(cf.Y.op);
  });
  it("결산 때 손익을 옮기는 전표는 뺀다", () => {
    const closed = [...lines, L("20260331", "99", "40100", 100_000_000, 0), L("20260331", "99", "40000", 0, 100_000_000)];
    expect(cashStatement(opening, closed, "20260331").Y.rec.profit).toBe(cf.Y.rec.profit);
  });
});

describe("현금흐름 풀이", () => {
  const cf = cashStatement(opening, lines, "20260331");
  it("재무 건전성 점검 3항목과 한 줄 결론", () => {
    const h = health(cf);
    expect(h.rows).toHaveLength(3);
    expect(h.rows[0]!.level).toBe("ok");
    expect(h.verdict).toMatch(/양호합니다|현금 회수가|주의가 필요/);
  });
  // 2026-12-24 전수 조사 원인 3: 끝난 달 말 잔액이 아니라 오늘 잔액에서 이달 말까지 나갈 금액을 뺀 값 ÷ 최근 3개월 평균 지출.
  it("현금 보유 개월 수: 오늘 잔액을 주면 이달 남은 확실한 출금을 뺀 값으로", () => {
    const soon = { date: "20260410", balance: cf.spendMonthly * 4, deposit: 0, monthOut: cf.spendMonthly * 3, nextEnd: "20260531", out: cf.spendMonthly * 5, loans: [], corpOut: 0, debts: [] };
    const h = health(cf, soon);
    expect(h.runway).toBe(1);
    expect(h.rows[2]!.level).toBe("warn");
    expect(howText(h.rows[2]!.how)).toContain("2026-04-10");
    expect(health(cf).runway).toBe(cf.end! / cf.spendMonthly);   // 지난 해처럼 오늘 잔액이 없으면 표의 기말 잔액 그대로
    expect(howText(health(cf).rows[2]!.how)).toContain("2026-03-31");
    for (const [k] of h.rows[2]!.how!) expect(renderCash(cf, soon)).toContain(k);   // 셈은 표로 함께 보인다
    expect(renderCash(cf, soon)).toContain(h.rows[2]!.a);
  });
  it("올해인데 오늘 잔액을 모르면(null) 옛 달 말 잔액으로 세지 않고 보류", () => {
    const h = health(cf, null);
    expect(h.runway).toBeNull();
    expect(h.rows[2]).toMatchObject({ level: "info" });
    expect(h.rows[2]!.a).toContain("보류");
    expect(h.verdict).not.toContain("현금 회수가");
    expect(renderCash(cf, null)).toContain("보류");
  });
  it("초기이월이 없어 잔액을 모르면 결론도 유동성은 보류라고 적는다", () => {
    const h = health({ ...cf, end: null });
    expect(h.rows[2]!.a).toContain("보류");
    expect(h.verdict).not.toContain("현금 회수가");
    expect(h.verdict).toContain(NO_BALANCE);
  });
  it("현금 창출이 미흡하면 유동성을 몰라도 경고 신호가 없다고 하지 않는다", () => {
    const low = { ...cf, Y: { ...cf.Y, op: cf.Y.rec.profit / 2 } };
    for (const h of [health(low, null), health({ ...low, end: null })]) {
      expect(h.rows[1]!.a).toContain("미흡");
      expect(h.verdict).toContain("현금 회수가");
      expect(h.verdict).toContain("유동성은");
      expect(h.verdict).not.toContain("경고 신호가 없습니다");
    }
  });
  it("현금 창출이 양호하고 현금 보유만 「참고」면 회수가 늦다고 하지 않는다", () => {
    const good = { ...cf, Y: { ...cf.Y, op: cf.Y.rec.profit * 1.2 } }, soon = { date: "20260410", balance: 0, deposit: 0, monthOut: 0, nextEnd: "20260531", out: 0, loans: [], corpOut: 0, debts: [] };
    for (const h of [health(good, { ...soon, balance: good.spendMonthly * 2, monthOut: 0 }), health({ ...good, spendMonthly: 0 }, soon)]) {
      expect(h.rows.map((r) => r.level)).toEqual(["ok", "ok", "info"]);
      expect(h.verdict).not.toContain("현금 회수가");
      expect(h.verdict).toContain(h.rows[2]!.a);
    }
  });
  it("세 칸 부호로 상태를 판정한다", () => {
    const d = diagnose(cf);
    expect(d.signs).toEqual(["+", "-", "+"]);
    expect(d.name).toBe("확장형");
  });
  it("풀이와 할 일은 숫자가 있을 때만 나온다", () => {
    expect(insights(cf).length).toBeGreaterThan(0);
    expect(improve(cf).some((x) => x.todo.includes("차입금"))).toBe(true);
  });
  it("화면: 결론·근거 표·확인 문장, 자료가 없으면 보류", () => {
    const html = renderCash(cf);
    expect(html).toContain('id="c-cash"');
    expect(html).toContain("원 단위로 같습니다");
    expect(html).toContain("용어 설명 10개");
    expect(renderCash(null)).toContain("보류");
  });
});
