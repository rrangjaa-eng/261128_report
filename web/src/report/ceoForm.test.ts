// 대표 주간·월간·연간 결재 문서 양식(사용자 카드 2026-12-25): 총괄 현황 괘선 표 → 더하면 맞는 근거 표 → 표 끝 막대 → 붙임, 결재란 유지.
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import type { ReportModel } from "./model";
import { withHistory, weekSnap } from "./reportPage";
import { PAST_NOTE, renderCeoMonth, renderCeoWeek, renderCeoYear } from "./docs";
import { eok, signedEok } from "../calc/money";

const st = () => ({ added: new Set<string>() });
const text = (h: string) => h.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const heads = (h: string) => [...h.matchAll(/<h2>(\d+\. [^<]*)/g)].map((x) => x[1]!);
/** 첫 칸이 name 인 줄의 나머지 칸 글자(그 이름의 줄이 여럿이면 첫 줄). */
const row = (h: string, name: string): string[] => {
  const tr = h.match(new RegExp(`<tr[^>]*><th class="g"[^>]*>${name}</th>([\\s\\S]*?)</tr>`));
  if (!tr) throw new Error(`줄 없음: ${name}`);
  return [...tr[1]!.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => x[1]!.replace(/<[^>]+>/g, "").trim());
};
const won = (s: string) => { const neg = /^[−-]/.test(s) ? -1 : 1; const t = s.replace(/[^\d억만,]/g, "");
  return neg * ((+(t.match(/([\d,]+)억/)?.[1] ?? "0").replace(/,/g, "")) * 1e8 + (+(t.match(/([\d,]+)만/)?.[1] ?? "0").replace(/,/g, "")) * 1e4); };
const all = (m: ReportModel) => [renderCeoWeek(m, st()), renderCeoMonth(m, st()), renderCeoYear(m, st())];

describe("실제 자료로 본 뒤 고친 것(2026-12-25)", () => {
  it("누계 이름을 두 번 쓰지 않는다", () => { for (const h of all(makeSample())) expect(text(h)).not.toContain("누계 누계"); });
  it("연말 전망의 확정은 그해 전표 전부라 「1~11월」 누계와 같은 값이 아니다: 칸 이름은 「확정」", () => {
    const m = makeSample();
    m.outlook = { year: 2026, basis: "20261231", method: "예상", target: 16e8, ytd: { revenue: 15e8, operating: 15e7 }, end: { revenue: 16e8, operating: 2e8 }, toTarget: 0, projects: [], prev: null, teams: [] };
    const h = renderCeoMonth(m, st());
    expect(h).toMatch(/<th[^>]*>확정<\/th><th[^>]*>잔여 확보<\/th>/);
    expect(text(h)).toMatch(/이익률 [\d.]+%\(확정 [\d.]+%\)/);
  });
  it("출금할 것이 없는 주는 승인 요청이라고 적지 않는다", () => {
    const m = makeSample(); m.payouts = [];
    const t = text(renderCeoWeek(m, st()));
    expect(t).toContain("지급 예정 없음");
    expect(t).not.toContain("승인 요청");
  });
});

// 문제 분석 2차(2026-12-29) 묶음 5
describe("보고서 숫자의 기준", () => {
  it("연간 월별 자금: 진행 중인 달은 장부 입출금과 예정을 더해, 앞 달 잔액에서 더하고 빼면 그 달 말 잔액", () => {
    const m = { ...makeSample(), asOf: "2026-12-20" }, six = m.sixMonths.find((f) => f.month === "2026-12")!, nov = m.yearMonths.find((f) => f.month === "2026-11")!;
    m.yearMonths = [...m.yearMonths.filter((f) => f.month < "2026-12"), { ...nov, month: "2026-12", in: 3e8, out: 1e8, deposit: 0, end: nov.end + 2e8, complete: false }];
    m.sixMonths = m.sixMonths.map((f) => (f === six ? { ...f, in: 5e7, out: 2e7, end: nov.end + 2.3e8 } : f));
    const h = renderCeoYear(m, st()), at = h.indexOf("입금(예정 포함)");
    const dec = text(h.slice(at).match(/<tr><td data-l="월">12월[\s\S]*?<\/tr>/)![0]);
    expect(dec).toContain(`${eok(3.5e8)} ${eok(1.2e8)}`);
    expect(dec).toContain(eok(nov.end + 2.3e8));
  });
  it("외상매출금 잔액에는 어느 날 장부인지 적는다(보고하는 달의 말일이 아니라 장부 기준일)", () => {
    const m = makeSample(), d = `${+m.asOf.slice(5, 7)}/${+m.asOf.slice(8)}`;
    for (const h of [renderCeoMonth(m, st()), renderCeoYear(m, st())]) expect(text(h)).toMatch(new RegExp(`외상매출금 잔액 ${d} 장부 기준`));
  });
  it("연간의 최저 잔액은 월말끼리 견준 값이라 이름에 적는다(월간은 날짜별)", () => {
    expect(text(renderCeoYear(makeSample(), st()))).toMatch(/내년 \S+ 월말 최저 잔액/);
  });
});

describe("결재 문서 틀", () => {
  it("결재란은 이름 줄과 서명 칸만(날짜 칸 없음, 사용자 2026-12-28), 인쇄 쪽 아래 문서번호", () => {
    for (const h of all(makeSample())) {
      expect(h).toMatch(/<th rowspan="2" class="approve-side">결<br>재<\/th><th>담당<\/th><th>대표이사<\/th><\/tr><tr><td><\/td><td><\/td><\/tr><\/table>/);
      expect(h).toMatch(/<article [^>]*data-no="재무-261130-(주간|월간|연간)"/);
      expect(h).not.toMatch(/<style|style="/);   // 사이트 보안 규칙(CSP)이 글 속 스타일을 막는다
    }
  });
  it("항목 번호는 「1. 총괄 현황」부터 빠짐없이 이어진다. 없는 자료의 항목은 건너뛴다", () => {
    const m = makeSample();
    for (const h of all(m)) {
      const xs = heads(h);
      expect(xs[0]).toBe("1. 총괄 현황");
      expect(xs.map((x) => parseInt(x))).toEqual(xs.map((_, i) => i + 1));
    }
    expect(heads(renderCeoWeek(m, st())).map((x) => x.replace(/^\d+\. /, ""))).toEqual(["총괄 현황", expect.stringContaining("출금 결재 내역"), "향후 4주 자금수지 계획", "외상매출금 현황"]);
    m.statement = null; m.outlook = null;
    expect(heads(renderCeoYear(m, st())).join()).not.toMatch(/재무 상태|연말 전망/);
  });
  it("문서 말투: 질문형·일상 말이 없다", () => {
    for (const h of all(makeSample())) expect(text(h)).not.toMatch(/부족한가|결재해 주십시오|늘었음|줄었음|수지 차액|보고 요지|견줌|괜찮/);
  });
});

describe("표는 더하고 빼면 맞는다", () => {
  it("주간: 전주 이월 + 입금 − 출금 = 차주 이월, 다음 주 전주 이월로 이어짐, 4주 계", () => {
    const h = renderCeoWeek(makeSample(), st());
    const [a, i, o, d, e] = ["전주 이월", "입금 예정", "출금 예정", "입출금 차액", "차주 이월"].map((x) => row(h, x).map(won));
    expect(a).toHaveLength(5);
    a!.forEach((v, k) => { expect(v + i![k]! - o![k]!).toBe(e![k]); expect(d![k]).toBe(i![k]! - o![k]!); });
    expect(a!.slice(1, 4)).toEqual(e!.slice(0, 3));
    expect(i![4]).toBe(i!.slice(0, 4).reduce((x, y) => x + y, 0));
  });
  it("월간 손익: 「매출 대비」는 매출 줄이 100%", () => {
    expect(row(renderCeoMonth(makeSample(), st()), "매출").filter((x) => x === "100.0%")).toHaveLength(2);
  });
  it("월간: 전월 이월 + 입금 − 출금 = 차월 이월, 달마다 이어짐", () => {
    const h = renderCeoMonth(makeSample(), st());
    const [a, i, o, e] = ["전월 이월", "입금", "출금", "차월 이월"].map((x) => row(h, x).map(won));
    expect(a).toHaveLength(4);
    a!.forEach((v, k) => expect(v + i![k]! - o![k]!).toBe(e![k]));
    expect(a!.slice(1)).toEqual(e!.slice(0, 3));
  });
  it("월간: 장부일이 달 중간이면 월초부터 장부일까지 든 몫을 한 줄로 적어 첫 계획 달도 맞는다", () => {
    const m = makeSample();
    expect(renderCeoMonth(m, st())).not.toContain("까지 장부 반영분");
    const f = m.sixMonths[0]!;
    f.in -= 30_000_000; f.out -= 10_000_000;   // 이미 장부에 든 몫은 계획에서 빠짐, 월말 잔액은 그대로
    const h = renderCeoMonth(m, st()), booked = row(h, "\\d+/\\d+까지 장부 반영분");
    expect(booked).toEqual(["—", signedEok(20_000_000), "—", "—"]);
    expect(won(row(h, "전월 이월")[1]!) + won(booked[1]!) + won(row(h, "입금")[1]!) - won(row(h, "출금")[1]!)).toBe(won(row(h, "차월 이월")[1]!));
  });
  it("월간 손익: 매출 − 매출원가 = 매출총이익, − 판매비와관리비 = 영업이익, + 영업외 = 세전이익", () => {
    const m = makeSample(), x = { revenue: 500_000_000, cost: 420_000_000, sga: 120_000_000, nonOpIncome: 7_000_000, nonOpExpense: 2_000_000 };
    Object.assign(m.profit.month, x); Object.assign(m.profit.ytd, x);
    const h = renderCeoMonth(m, st()), v = (n: string) => won(row(h, n)[0]!);
    expect(v("매출") - v("매출원가")).toBe(v("매출총이익"));
    expect(v("매출총이익") - v("판매비와관리비")).toBe(v("영업이익"));
    expect(v("영업이익") + v("영업외수익") - v("영업외비용")).toBe(v("세전이익"));
    expect(v("세전이익")).toBe(85_000_000);
  });
});

describe("막대 그림", () => {
  it("주간은 자금수지 표 바로 아래 28일, 월간은 자금수지 표 끝 줄, 연말 전망은 목표 대비 줄. 본문에 다른 그림 없음", () => {
    const m = makeSample(), w = renderCeoWeek(m, st()), mo = renderCeoMonth(m, st());
    expect(w).toMatch(/<\/table><\/div><div class="flow-bars"><svg/);
    expect(w.match(/<svg/g)).toHaveLength(1);
    expect(mo).toMatch(/차월 이월<\/th>[\s\S]*?<\/tr><tr class="fl mb">/);
    const body = mo.slice(0, mo.indexOf(`<section class="annex">`)), pics = body.match(/<svg viewBox/g) ?? [];
    expect(pics).toHaveLength(1);
  });
});

describe("자료가 없을 때", () => {
  it("통장 잔액을 모르면 잔액 칸은 모두 「—」, 막대 없음, 총괄은 「통장 잔액 미확인」", () => {
    const m = makeSample(); m.fourWeeks = { ...m.fourWeeks, opening: 0, noBalance: true };
    const w = renderCeoWeek(m, st()), mo = renderCeoMonth(m, st()), y = renderCeoYear(m, st());
    expect(row(w, "차주 이월").every((x) => x === "—")).toBe(true);
    expect(row(mo, "차월 이월").every((x) => x === "—")).toBe(true);
    expect(w).not.toContain("flow-bars"); expect(mo).not.toContain("잔액 흐름");
    for (const h of [w, mo, y]) expect(h).toContain("통장 잔액 미확인");
  });
  it("지난 달 보고: 계획 칸·최저 잔액·막대의 계획 달 없이 실적만, 까닭 한 줄", () => {
    const m = makeSample(); m.past = { latest: m.asOf };
    const h = renderCeoMonth(m, st());
    expect(h).toContain("자금수지 실적</h2>");
    expect(row(h, "차월 이월")).toEqual([eok(m.lastMonth.end)]);
    expect(h).not.toContain("3개월 최저 잔액");
    expect(h).toContain(PAST_NOTE);
  });
  it("자금계획이 없으면 월간은 실적 칸만 있고 최저 잔액은 「자금계획 없음」", () => {
    const m = makeSample(); m.sixMonths = []; m.nextYear = [];
    const h = renderCeoMonth(m, st());
    expect(row(h, "차월 이월")).toHaveLength(1);
    expect(text(h)).toContain("3개월 최저 잔액 — — 자금계획 없음");
  });
});

describe("자료가 비었을 때 틀린 말을 적지 않는다(코드 검토 2026-12-25)", () => {
  const debt = (m: ReportModel, amount: number) => { m.loans = []; m.statement = { asOf: m.asOf, rows: amount ? [{ code: "293", name: "장기차입금", section: "비유동부채", amount }] : [], prevEnd: null } as unknown as ReportModel["statement"]; return m; };
  it("차입처별 내역이 없어도 장부에 차입금이 있으면 없음이라 하지 않는다(작년 연간 보고)", () => {
    const h = renderCeoYear(debt(makeSample(), 3e8), st());
    expect(row(h, "채권·채무").join("|")).toBeTruthy();
    expect(text(h)).toMatch(/차입금 3억 — 장부 기준/);
    expect(h.replace(/<[^>]+>/g, "")).toContain("장부 잔액 3억(차입처별 내역 없음)");
    expect(text(renderCeoYear(debt(makeSample(), 0), st()))).toMatch(/차입금 — — 없음/);
  });
  it("날짜별 잔액이 없거나 달 중간에 끊겨도 월간 보고가 나온다", () => {
    const m = makeSample(); m.cashDays = [];
    expect(renderCeoMonth(m, st())).not.toContain("잔액 흐름");
    const c = makeSample(); c.cashDays = c.cashDays.slice(0, -40);
    expect(renderCeoMonth(c, st())).toContain("잔액 흐름");
  });
  it("잔액을 모르던 지난 보고와는 잔액을 견주지 않는다", () => {
    const old = makeSample(); old.fourWeeks.noBalance = true; old.fourWeeks.opening = 0;
    const snap = weekSnap(old, st());
    expect(snap).toMatchObject({ opening: null, low: null, end4w: null });
    expect(snap.fc).toBeUndefined();   // 0원에서 시작한 예상은 정확도 채점에도 쓰지 않는다
    const h = renderCeoWeek(withHistory(makeSample(), { weeks: { "2026-11-27": { ...snap, payDate: "2026-11-27" } }, months: {} }), st());
    expect(text(h)).toMatch(/현재 잔액 [^+−]*? — /);
    expect(text(h)).toMatch(/4주 최저 잔액 [^+−]*? — /);
  });
  it("연간: 통장 잔액을 모르면 달별 표와 붙임 그림에도 잔액을 찍지 않는다", () => {
    const m = makeSample(); m.fourWeeks.noBalance = true;
    const h = renderCeoYear(m, st());
    expect(h).not.toContain('aria-label="2026년 월말 잔액"');
    const cells = [...h.matchAll(/data-l="월말 잔액">([\s\S]*?)<\/td>/g)].map((x) => x[1]!);
    expect(cells.length).toBeGreaterThan(0);
    expect(new Set(cells)).toEqual(new Set(["—"]));
  });
  it("지난 보고라도 통장 잔액을 모르면 잔액을 찍지 않고, 장부 차입금도 모르면 미확인이라고 적는다", () => {
    const m = makeSample(); m.past = { latest: m.asOf }; m.fourWeeks.noBalance = true; m.loans = []; m.statement = null;
    const y = renderCeoYear(m, st()), mo = renderCeoMonth(m, st());
    expect(text(y)).toMatch(/연말 잔액\(계획\) — — 통장 잔액 미확인/);
    expect(text(mo)).toMatch(/11월 말 잔액\*? — — 통장 잔액 미확인/);
    expect(text(y)).toMatch(/차입금 — — 미확인/);
  });
  it("달의 첫날이나 말일이 빠진 날짜별 잔액으로는 막대를 그리지 않는다", () => {
    const m = makeSample(); m.cashDays = m.cashDays.slice(4);
    expect(renderCeoMonth(m, st())).not.toContain("잔액 흐름");
  });
});
