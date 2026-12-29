// 1월 연말 추정(연도 넘어갈 때 점검 「바」 #8, 사용자 카드 2026-12-17 「프로젝트 남은 달 예상으로」).
// 끝난 달이 없는 1월에도 며칠 치 장부를 12달로 늘리지 않고, 1월 지금까지 장부 + 프로젝트 남은 달 예상으로 센다.
// 1월 결산 화면은 작년 결산을 먼저 보이고(결산할 해를 고르지 않았을 때), 대표 보고가 쓰는 「올해 전망」은 올해 것을 그대로 둔다.
import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number, pj = "") =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "", nm_project: pj });
const prevRows = (y: number) => [
  j(`${y}0305`, "1", "10800", "외상매출금", 900_000_000, 0), j(`${y}0305`, "1", "40100", "용역매출", 0, 900_000_000),
  j(`${y}1210`, "2", "80100", "급여", 20_000_000, 0), j(`${y}1210`, "2", "10300", "보통예금", 0, 20_000_000),
];
const curRows = (y: number) => [
  j(`${y}0108`, "1", "10800", "외상매출금", 30_000_000, 0, "[W1][P9] 행사"), j(`${y}0108`, "1", "40100", "용역매출", 0, 30_000_000, "[W1][P9] 행사"),
  j(`${y}0110`, "2", "80100", "급여", 10_000_000, 0), j(`${y}0110`, "2", "10300", "보통예금", 0, 10_000_000),
];
const cap = (y: number): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: curRows(y) as never[] } } },
  wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "x", rows: prevRows(y - 1) as never[] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at: "x", rows: [{ 번호: "1", 행사명: "[P9] 행사", 클라이언트: "A", 팀: "1팀", 행사일: `${y}-03-10`, 계산서: "", 견적금액: "130000000", 실행가: "" }] as never[] } } },
});

describe("1월 연말 추정: 며칠 치를 12달로 늘리지 않는다", () => {
  for (const y of [2027, 2028, 2029, 2030]) {
    const m = buildClosing(cap(y), { closingYear: y }, `${y}0115`)!;
    it(`${y}년 1월 15일(올해를 고름): 남은 달 예상으로 센다`, () => {
      expect(m.st.year).toBe(y);
      expect(m.remain.method).toBe("예상");
      expect(m.remain.revenue).toBe(100_000_000);   // 견적 1.3억 − 1월 장부 매출 0.3억
      expect(m.remain.sgaFrom).toBe(`${y - 1}12`);
      expect(m.remain.sga).toBe(20_000_000 * 12 - 10_000_000);
    });
    it(`${y}년 1월 15일: 연 매출 추정 = 1월 장부 + 남은 매출(늘림 배수 없음)`, () => {
      expect(m.outlook.method).toBe("예상");
      expect(m.yearEnd.steps[0]?.amount).toBe(30_000_000 + 100_000_000);
    });
    it(`${y}년 1월: 결산할 해를 안 골랐으면 작년 결산을 먼저 보이고, 올해 전망은 올해 것`, () => {
      const d = buildClosing(cap(y), {}, `${y}0115`)!;
      expect(d.st.year).toBe(y - 1);
      expect(d.closingYear).toBe(y - 1);
      expect(d.yearPicked).toBe(false);
      expect(d.outlook.year).toBe(y - 1);          // 결산 모델 안은 한 해로 맞춘다
      expect(d.outlooks[1]?.method).toBe("예상");     // 올해 전망은 올해 결산 것
      expect(d.thisYearEst).toMatchObject({ year: y, method: "예상", revenue: 130_000_000 });
      // 대표 보고는 보고하는 해의 전망을 골라 쓴다(올해 장부가 있으면 올해 것, 작년 결산을 보이는 동안에도).
      expect(d.outlooks.map((o) => o.year)).toEqual([y - 1, y]);
    });
    it(`${y}년 2월: 고르지 않았으면 올해 결산 그대로`, () => {
      const f = buildClosing(cap(y), {}, `${y}0215`)!;
      expect(f.st.year).toBe(y);
      expect(f.outlooks).toEqual([f.outlook]);
      expect(f.thisYearEst?.year).toBe(y);
      expect(f.outlooks.map((o) => o.year)).toEqual([y]);
    });
    it(`${y}년 1월: 2년 전 해를 골라 둔 값은 고른 것으로 보지 않는다(1월 기본 = 작년)`, () => {
      const d = buildClosing(cap(y), { closingYear: y - 2 }, `${y}0115`)!;
      expect(d.st.year).toBe(y - 1);
      expect(d.yearPicked).toBe(false);
    });
  }
});

import { remainHow, remainHtml } from "./remainview";
describe("1월 연말 추정 설명", () => {
  const m = buildClosing(cap(2027), { closingYear: 2027 }, "20270115")!;
  it("마감 월 대신 1월 지금까지 장부 + 남은 달, 판관비는 작년 12월로 셌다고 쓴다", () => {
    expect(remainHow(m)).toBe("연말 추정 = 지금까지 장부(2027-01-10까지) + 아직 장부에 없는 남은 몫 예상입니다. 끝난 달이 없어 판관비는 2026년 12월 실제로 셉니다.");
    expect(remainHtml(m)).toContain('<th>− 남은 판관비</th><td class="n">230,000,000원</td>');
    expect(remainHtml(m)).toContain("2026년 12월 실제 20,000,000원 × 12달 − 1월 지금까지 10,000,000원");
  });
  it("금액을 못 읽은 지급 요청은 그 프로젝트의 지급 요청 칸 옆에도 건수를 적는다", () => {
    const p = { code: "27001", name: "행사", eventDate: "20270301", quote: 1_000_000, quoteFrom: "견적금액", booked: 0, revenue: 1_000_000, requested: 300_000, prepaid: 0, budgetLeft: 0, requestUnknown: 2, cost: 300_000 };
    expect(remainHtml({ ...m, remain: { ...m.remain, projects: [p] } })).toContain('<td class="n">300,000 · 모름 2건</td>');
  });
});

import { renderClosing } from "./sheet";
describe("결산할 해 고르기 칸", () => {
  it("1월에 고르지 않았으면 작년이 골라진 채로 보인다", () => {
    const h = renderClosing(buildClosing(cap(2027), {}, "20270115")!);
    expect(h).toContain(`<option value="">2026년 결산</option><option value="2027">2027년 결산</option></select>`);
  });
  it("작년을 직접 고르면 그 해가 골라진 채로", () => {
    const h = renderClosing(buildClosing(cap(2027), { closingYear: 2026 }, "20270215")!);
    expect(h).toContain(`<option value="">자동으로 고르기</option><option value="2026" selected>2026년 결산</option><option value="2027">2027년 결산</option>`);
  });
  it("2월 이후 한 해만 고를 수 있으면 「올해 지금까지」", () => {
    const h = renderClosing(buildClosing(cap(2027), {}, "20270615")!);
    expect(h).toContain(`<option value="">2027년 결산</option></select>`);
  });
});

// 1월 연말 추정의 세무조정·감가상각 속도·주주 급여(사용자 카드 2026-12-17 「최근 1년 장부로」):
// 며칠 치를 12달로 늘리지 않고, 기준일까지 최근 12달(작년 분개장 + 올해) 장부로 센다.
describe("1월 연말 추정: 세무조정은 최근 1년 장부로", () => {
  const capE = (y: number): Captures => {
    const c = cap(y);
    const prev = [...prevRows(y - 1),
      j(`${y - 1}0110`, "5", "81300", "접대비", 50_000_000, 0), j(`${y - 1}0110`, "5", "10300", "보통예금", 0, 50_000_000),   // 최근 1년 밖(기준일 1년 전 앞)
      j(`${y - 1}0610`, "3", "81300", "접대비", 12_000_000, 0), j(`${y - 1}0610`, "3", "10300", "보통예금", 0, 12_000_000),
      j(`${y - 1}0630`, "4", "81800", "감가상각비", 6_000_000, 0), j(`${y - 1}0630`, "4", "10300", "보통예금", 0, 6_000_000)];
    const cur = [...curRows(y), j(`${y}0110`, "3", "81300", "접대비", 1_000_000, 0), j(`${y}0110`, "3", "10300", "보통예금", 0, 1_000_000),
      j(`${y}0112`, "4", "81800", "감가상각비", 500_000, 0), j(`${y}0112`, "4", "10300", "보통예금", 0, 500_000)];
    return { ...c, wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: cur as never[] } } }, wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "x", rows: prev as never[] } } } };
  };
  for (const y of [2027, 2028, 2029, 2030]) {
    const m = buildClosing(capE(y), { closingYear: y }, `${y}0115`)!;
    it(`${y}년 1월 15일: 접대비는 최근 1년(${y - 1}-01-16 ~ ${y}-01-15) 합 13,000,000원 그대로(12달로 늘리지 않음)`, () => {
      const ent = m.adjYear.find((a) => a.id === "entertain")!;
      expect(ent.why).toContain("13,000,000원");
      expect(ent.why).toContain("최근 1년");
    });
    it(`${y}년 1월 15일: 감가상각비 속도는 최근 1년 장부(작년 6,000,000 + 1월 500,000, 늘리면 1천만 원대)`, () => {
      expect(m.yearEnd.dep.year).toBe(6_500_000);
    });
  }
  it("2월 이후(끝난 달이 있으면)는 예전처럼 올해 장부 속도로", () => {
    const c = capE(2027), rows = c.wehago_journal!.parts.a!.rows as unknown[];
    const feb = { ...c, wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [...rows, j("20270210", "9", "81300", "접대비", 100_000, 0), j("20270210", "9", "10300", "보통예금", 0, 100_000)] as never[] } } } };
    const m = buildClosing(feb, { closingYear: 2027 }, "20270215")!;
    expect(m.yearBasis.closedOnly).toBe(true);
    expect(m.adjYear.find((a) => a.id === "entertain")!.why).not.toContain("최근 1년");
  });
});

describe("최근 1년 장부: 올해 분개장에 작년 줄이 섞여 있어도 두 번 세지 않는다(검토 2026-12-17)", () => {
  it("2027년 1월: 올해 분개장에도 작년 접대비 줄이 있으면 한 번만", () => {
    const prevE = [...prevRows(2026), j("20260610", "3", "81300", "접대비", 12_000_000, 0), j("20260610", "3", "10300", "보통예금", 0, 12_000_000)];
    const cur = [...prevE, ...curRows(2027)];   // 엑셀로 합친 분개장처럼 작년 줄이 함께 든 경우
    const c: Captures = { ...cap(2027), wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: cur as never[] } } }, wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "x", rows: prevE as never[] } } } };
    const m = buildClosing(c, { closingYear: 2027 }, "20270115")!;
    expect(m.adjYear.find((a) => a.id === "entertain")!.why).toContain("접대비 12,000,000원");
  });
});

import { employeesFrom } from "./shareholders";
describe("주주 급여(최근 1년): 올해 급여가 없는 사람(작년에 그만둔 사람)은 넣지 않는다", () => {
  const pay = (d: string, code: string, amt: number) => ({ date: d, voucher: "1", account: "80200", accountName: "직원급여", debit: amt, credit: 0, remark: "", projectCode: null, tradeCode: null, empCode: code, empName: code }) as never;
  it("2027-01-15 기준 최근 1년", () => {
    const e = employeesFrom([pay("20260625", "A", 3_000_000), pay("20260625", "B", 3_000_000), pay("20270110", "A", 3_000_000)], 2027, "20270115", 1, "20260116");
    expect(e.map((x) => [x.code, x.paid])).toEqual([["A", 6_000_000]]);
  });
});

describe("직접 고른 해가 그대로 남아 있으면 머리글에 알리고 한 번에 되돌린다", () => {
  const head = (day: string, answers: Record<string, number>) => { const h = renderClosing(buildClosing(cap(2027), answers, day)!); return h.slice(0, h.indexOf("data-docs")); };
  it("자동과 다른 해를 골라 두었으면 표시와 되돌리는 단추", () => {
    expect(head("20270115", { closingYear: 2027 })).toMatch(/직접 고른 2027년[\s\S]*data-year-auto[^>]*>2026년으로 되돌리기/);
    expect(head("20270320", { closingYear: 2026 })).toMatch(/직접 고른 2026년[\s\S]*data-year-auto[^>]*>2027년으로 되돌리기/);
  });
  it("고르지 않았거나 자동과 같은 해면 없다", () => {
    expect(head("20270115", {})).not.toContain("data-year-auto");
    expect(head("20270115", { closingYear: 2026 })).not.toContain("data-year-auto");
    expect(head("20270320", { closingYear: 2027 })).not.toContain("data-year-auto");
  });
});
