// 대표 월간·연간 항목 검토(2026-12-01 승인)에서 정한 것을 지킨다.
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoMonth, renderCeoYear } from "./docs";
import { expectedCarry, ledgerProfit, topBottomProfit, withExpected } from "./derive";
import type { ReportModel } from "./model";

const st = () => ({ added: new Set<string>() });
const text = (h: string) => h.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const R = (code: string, name: string, section: string, amount: number) => ({ code, name, section, amount });
function withClosing(): ReportModel {
  const m = makeSample();
  m.statement = { asOf: m.asOf, prevEnd: { assets: 1_000_000_000, liabilities: 700_000_000 }, rows: [
    R("10300", "보통예금", "유동자산", 900_000_000), R("20800", "차량운반구", "비유동자산", 300_000_000),
    R("25300", "미지급금", "유동부채", 200_000_000), R("29300", "장기차입금", "비유동부채", 480_000_000),
    R("33100", "자본금", "자본", 300_000_000),
    R("40100", "매출", "매출", 1_000_000_000), R("45100", "행사외주비", "원가", 600_000_000), R("80200", "직원급여", "판관비", 200_000_000),
    R("90100", "이자수익", "영업외수익", 30_000_000), R("93100", "이자비용", "영업외비용", 10_000_000),
  ] } as ReportModel["statement"];
  m.prevYear = { year: +m.asOf.slice(0, 4) - 1, full: { revenue: 900_000_000, cost: 800_000_000, sga: 0, nonOpIncome: 0, nonOpExpense: 0 }, same: { until: "2025-11-30", revenue: 700_000_000, cost: 650_000_000, sga: 0, nonOpIncome: 0, nonOpExpense: 0 },
    now: { revenue: m.profit.ytd.revenue, cost: m.profit.ytd.cost, sga: 0, nonOpIncome: m.profit.ytd.nonOpIncome ?? 0, nonOpExpense: m.profit.ytd.nonOpExpense ?? 0 }, months: [] };
  m.loans = [{ name: "가은행", balance: 200_000_000, due: "2026-04-17", expired: true, kind: "일시" }, { name: "나캐피탈", balance: 300_000_000, due: "2030-09-21", expired: false, kind: "분할(원리금)" }];
  m.arTotal = 500_000_000;
  return m;
}

describe("예상까지 넣은 잔액", () => {
  const six = [{ month: "2026-12", end: 100, expIn: 0, expOut: 30 }, { month: "2027-01", end: 200, expIn: 10, expOut: 0 }, { month: "2027-02", end: 150, expIn: 0, expOut: 5 }];
  it("내년 달만 잘라 봐도 올해 남은 달의 예상을 이어 받는다(월간 보고와 같은 값)", () => {
    const carry = expectedCarry(six, "2027-01");
    expect(carry).toBe(-30);
    expect(withExpected(six.slice(1), carry).map((x) => x.endExp)).toEqual(withExpected(six).slice(1).map((x) => x.endExp));
    expect(expectedCarry(six, undefined)).toBe(0);
  });
});

describe("프로젝트 순위", () => {
  it("수익률이 아니라 이익 금액(장부 매출 − 장부 원가) 순", () => {
    const { top, bottom } = topBottomProfit(makeSample().projects);
    const p = top.map(ledgerProfit);
    expect(p).toEqual([...p].sort((a, b) => b - a));
    const q = bottom.map(ledgerProfit);
    expect(q).toEqual([...q].sort((a, b) => a - b));
    if (top.length && bottom.length) expect(p.at(-1)!).toBeGreaterThanOrEqual(q.at(-1)!);
  });
});

describe("월간 보고", () => {
  it("이익 표는 [그 달 | 누계] 두 칸, 누계 이름은 모델의 것 하나만 쓴다", () => {
    const m = makeSample();
    m.profit.ytd.label = "1~11월 누계";
    const t = text(renderCeoMonth(m, st()));
    expect(t).toContain("1~11월 누계");
    expect(t).not.toContain("올해 누계");
    expect(t).toContain("3. 외상매출금");
  });
});

describe("연간 보고", () => {
  it("결산 요약: 작년 같은 기간·작년 말과 견주고, 자본 총계 = 자산 − 부채", () => {
    const t = text(renderCeoYear(withClosing(), st()));
    expect(t).toContain("결산 요약(결산 전 장부)");
    expect(t).toMatch(/자산 총계 \| ?10억 \| ?12억 \| ?\+2억|자산 총계\s+10억\s+12억\s+\+2억/);
    expect(t).toMatch(/자본 총계\(자산 − 부채\)\s+3억\s+5억 2,000만\s+\+2억 2,000만/);
    expect(t).not.toContain("작년 한 해 전체는");   // 상세 안내 지움(사용자 2026-12-02)
  });
  // 2026-12-24 전수 조사: 작년은 12/24까지, 올해는 12/31 날짜로 미리 넣은 전표까지 세어 견주던 것.
  it("작년 같은 기간과 견줄 때는 올해도 같은 날까지, 올해 칸 누계는 그대로", () => {
    const m = withClosing(), p = m.profit.ytd;
    p.revenue = 1_000_000_000; p.cost = 950_000_000;
    m.prevYear!.same.until = "2025-12-24";
    m.prevYear!.now = { revenue: 1_000_000_000, cost: 850_000_000, sga: 0, nonOpIncome: 0, nonOpExpense: 0 };
    const t = text(renderCeoYear(m, st()));
    expect(t).toMatch(/영업이익\s+5,000만\s+5,000만\s+\+1억/);
    expect(t).toMatch(/매출\s+7억\s+10억\s+\+3억/);
    expect(t).toMatch(/비용[^0-9]*6억 5,000만\s+9억 5,000만\s+\+2억/);   // 증감 = 8억 5,000만 − 6억 5,000만
    expect(t).toMatch(/영업이익률\s+7\.1%\s+5\.0%\s+\+7\.9/);          // 15.0% − 7.1%
    expect(t).toContain("작년 같은 기간(5,000만)보다 200.0% 많음.");
    expect(t).toContain("증감은 올해도 12월 24일까지로 견줌");
    m.prevYear!.now = { revenue: p.revenue, cost: p.cost, sga: 0, nonOpIncome: p.nonOpIncome ?? 0, nonOpExpense: p.nonOpExpense ?? 0 };
    expect(text(renderCeoYear(m, st()))).not.toContain("까지로 견줌");
  });
  it("붙임에 재무상태표·손익계산서(원 단위), 올해 이익 = 세전 이익", () => {
    const h = renderCeoYear(withClosing(), st()), t = text(h);
    expect(h).toContain(`<h2 class="annex-title">재무상태표(결산 전)</h2>`);
    expect(h).toContain(`<h2 class="annex-title">손익계산서(결산 전)</h2>`);
    expect(t).toMatch(/올해 이익\(결산 전\)\s+220,000,000/);
    expect(t).toMatch(/세전 이익\s+220,000,000/);
    expect(t).toMatch(/부채와 자본 총계\s+1,200,000,000/);
  });
  it("차입금: 잔액은 장부가 기준, 차입금현황과 다르면 차이를 적고, 만기 지난 건은 이자 전표로 이어지는지 본다", () => {
    const m = withClosing();
    m.loans = [{ name: "가은행", balance: 200_000_000, ledger: 200_000_000, due: "2026-04-17", expired: true, kind: "일시", interestAfterDue: "2026-11-17" },
      { name: "나캐피탈", balance: 280_000_000, ledger: 280_000_000, listed: 300_000_000, due: "2030-09-21", expired: false, kind: "분할(원리금)", pay: { amount: 1_232_000, day: 21, how: "근거" } }];
    const t = text(renderCeoYear(m, st()));
    expect(t).toContain("만기 지난 1건");
    expect(t).toContain("만기 뒤에도 2026. 11. 17.까지 이자를 내고 있음(이자 납부 중, 만기 확인 필요)");
    expect(t).toMatch(/합계 2건\s+4억 8,000만/);
    // 상세 안내 문구는 지움(사용자 2026-12-02)
    expect(t).not.toContain("장부의 직전 상환액으로 예상 출금에 넣었음");
    expect(t).not.toContain("장부(시산표) 차입금 계정 잔액");
  });
  it("차입금: 연장 만기일을 직접 넣으면 만기 지남 표시가 없어지고 넣은 값임을 적는다", () => {
    const m = withClosing();
    m.loans = [{ name: "가은행", balance: 200_000_000, ledger: 200_000_000, due: "2027-04-17", dueFrom: "입력", expired: false, kind: "일시", interestAfterDue: "2026-11-17" }];
    const t = text(renderCeoYear(m, st()));
    expect(t).not.toContain("만기 확인 필요");
    expect(t).toContain("2027. 4. 17.");
    expect(t).toContain("연장 만기(직접 입력)");
  });
  it("차입금: 연장 예정은 「연장 예정(미확정)」, 만기 상환 예정은 「상환 예정」으로 적는다", () => {
    const m = withClosing();
    m.loans = [{ name: "가은행", balance: 200_000_000, ledger: 200_000_000, due: "2027-04-17", dueFrom: "입력", dueState: "예정", expired: false, kind: "일시" },
      { name: "다은행", balance: 280_000_000, ledger: 280_000_000, due: "2027-04-21", dueFrom: "입력", dueState: "상환", expired: false, kind: "일시" }];
    const t = text(renderCeoYear(m, st()));
    expect(t).toContain("연장 예정(미확정) 1건");
    expect(t).toContain("상환 예정 다은행 2027. 4. 21. 2억 8,000만");
  });
  it("차입금: 차입처별 합계가 시산표와 다르면 차이를 알린다", () => {
    const t = text(renderCeoYear(withClosing(), st()));
    expect(t).toMatch(/합계 2건\s+5억/);
    expect(t).toMatch(/장부\(시산표\) 차입금 계정 잔액\s+4억 8,000만/);
    expect(t).toContain("시산표 차입금 잔액이 차입처별 합계와 20,000,000원 다름");
    expect(t).toContain("만기 뒤 이자 전표가 없어 상환·연장 여부를 알 수 없음");
  });
  it("결산표·작년 장부·차입금 자료가 없으면 그 항목을 지어내지 않는다", () => {
    const t = text(renderCeoYear(makeSample(), st()));
    expect(t).not.toContain("재무상태표");
    expect(t).not.toContain("작년 같은 기간");
    expect(t).not.toContain("자산 총계");
  });
});

describe("연간 결산 요약의 작년 칸 이름(2026-12-07 제안서 24번)", () => {
  it("손익은 「작년 같은 기간」, 재무 상태 줄 앞에는 「작년 말」 소제목 줄", () => {
    const m = withClosing();
    const t = text(renderCeoYear(m, st()));
    const py = m.prevYear!.year;
    expect(t).toContain(`구분 ${py}년 같은 기간 `);
    expect(t).toMatch(new RegExp(`재무 상태 ${py}년 말 .*자산 총계`));
    expect(t.indexOf("영업이익률")).toBeLessThan(t.indexOf(`재무 상태 ${py}년 말`));
  });
});
