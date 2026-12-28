import { describe, it, expect } from "vitest";
import { concLevel, creditPreview, unknownNote, type NonfinKey } from "./creditrating";
import { scoreText } from "./creditview";
import type { Statements } from "./statements";
import type { Group } from "./classify";

// 손자료: 실제 회사 금액 아님
function makeSt(p: Partial<Statements> = {}, bal: [string, string, number, Group][] = []): Statements {
  return {
    year: 2026, asOf: "20260630", to: "20260630", months: 6, elapsed: 6,
    revenue: 1200, cogs: 600, sga: 480, operating: 120, nonOpIn: 0, nonOpOut: 10, interest: 10, pretax: 110, taxBooked: 0,
    currentAssets: 1000, nonCurrentAssets: 1000, totalAssets: 2000,
    currentLiab: 500, nonCurrentLiab: 300, totalLiab: 800, equity: 1200,
    receivables: 400, allowance: 0, borrowings: 500, prepaidTax: 0, officerLoan: 0,
    balances: new Map(bal.map(([c, name, balance, group]) => [c, { name, balance, group }])), pl: new Map(), unknownAccounts: [],
    ...p,
  };
}
const good: Partial<Record<NonfinKey, string>> = {
  age: "12", ceo: "900 이상", delinq: "없음", tax: "없음", suit: "없음", exp: "15", cert: "벤처", audit: "세무사 결산", site: "임차",
};
// 올해 매출(끝난 달 장부 + 남은 달 예상): 결산 build.ts 가 법인세 예상과 같은 한 값을 넘긴다.
const YR = { amount: 2400, detail: "1~6월 매출 1,200원 + 남은 달 예상 1,200원 = 연 2,400원(추정)" };
const ratio = (r: ReturnType<typeof creditPreview>, key: string) => r.ratios.find((x) => x.key === key)!;

describe("재무 비율", () => {
  const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good });
  it("부채비율·자기자본비율·차입금의존도·유동비율", () => {
    expect(ratio(r, "debt").value).toBeCloseTo(66.67, 1);
    expect(ratio(r, "debt").level).toBe("좋음");
    expect(ratio(r, "equity").value).toBeCloseTo(60);
    expect(ratio(r, "borrow").value).toBeCloseTo(25);
    expect(ratio(r, "borrow").level).toBe("보통");
    expect(ratio(r, "current").value).toBeCloseTo(200);
  });
  it("영업이익률은 누계 그대로, 이자보상배율", () => {
    expect(ratio(r, "opm").value).toBeCloseTo(10);
    expect(ratio(r, "icr").value).toBeCloseTo(12);
  });
  it("총자산회전율은 매출을 1년으로 늘려서", () => {
    expect(ratio(r, "turn").value).toBeCloseTo(1.2);
    expect(ratio(r, "turn").level).toBe("보통");
  });
  it("매출액증가율은 작년 같은 기간 매출이 있을 때만", () => {
    expect(ratio(r, "growth").value).toBeNull();
    expect(ratio(r, "growth").level).toBe("모름");
    const g = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, prevYearRevenueSameRange: 1000 });
    expect(ratio(g, "growth").value).toBeCloseTo(20);
    expect(ratio(g, "growth").level).toBe("좋음");
  });
  it("이자가 0이면 이자보상배율은 좋음", () => {
    const z = creditPreview(makeSt({ interest: 0 }), { revenueYear: YR, revenueToDate: 1200, nonfin: good });
    expect(ratio(z, "icr").level).toBe("좋음");
  });
  it("자본이 0 이하(자본잠식)면 부채비율은 나쁨", () => {
    const z = creditPreview(makeSt({ equity: -10, totalLiab: 2010 }), { revenueYear: YR, revenueToDate: 1200, nonfin: good });
    expect(ratio(z, "debt").level).toBe("나쁨");
  });
  it("비율마다 계산식과 쉬운 설명", () => {
    expect(ratio(r, "debt").formula).toContain("÷");
    expect(ratio(r, "debt").plain.length).toBeGreaterThan(5);
  });
});

describe("점수와 등급 범위", () => {
  it("모르는 값은 범위의 아래·가운데·위로 넣어 점수 범위를 만든다", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good });
    // 재무 = 56.5 + 0.325 × 모름 점수(현금흐름·회수 날수·증가율 모름, 매출 규모 나쁨), 비재무 = (820 + 2 × 모름 점수) ÷ 11(거래처 집중도·직원 수 모름)
    expect(r.score.lo).toBeCloseTo(70.375, 2);
    expect(r.score.mid).toBeCloseTo(78.84, 1);
    expect(r.score.hi).toBeCloseTo(84.48, 1);
    expect(r.grade).toEqual({ lo: "BBB0", mid: "BBB+", hi: "A-" });
    expect(r.range).toBe("A- ~ BBB0");
  });
  it("비재무를 모르면 범위가 넓어지고 물어볼 목록이 나온다(장부에서 세는 두 항목은 묻지 않음)", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: {} });
    expect(r.grade).toEqual({ lo: "BB0", mid: "BBB0", hi: "A-" });
    expect(r.questions.length).toBe(9);
    expect(r.questions.join(" ")).toContain("대표");
    expect(r.questions.join(" ")).not.toContain("직원 수");
  });
  it("연체·체납이 있으면 B+ 위로 못 본다", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: { ...good, tax: "있음" } });
    expect(r.capped).toBe(true);
    expect(r.grade.hi).toBe("B+");
    expect(r.grade.lo).toBe("B+");
    expect(r.todo.join(" ")).toContain("체납");
  });
  it("업력 3년 미만이면 아래쪽을 한 칸 더 낮춘다", () => {
    expect(creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: { ...good, age: "2" } }).grade.lo).not.toBe(creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: { ...good, age: "4" } }).grade.lo);
  });
  it("설립일이 있으면 업력을 날짜로 센다", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, founded: "2025-02-01" });
    expect(r.age).toBeCloseTo(1.41, 1);
    expect(r.nonfin.find((x) => x.key === "age")).toMatchObject({ value: "2025년 설립 · 1.4년", level: "나쁨" });
  });
  it("평가사 모형은 공개되지 않아 추정 범위라는 문구", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good });
    expect(r.notes.join(" ")).toContain("평가사 모형은 공개되지 않아");
    expect(r.notes.join(" ")).toContain("세무사 확인");
  });
});

describe("현금흐름·활동성·비재무(장부에서 세는 값)", () => {
  it("영업활동 현금흐름이 0보다 크면 좋음, 아니면 나쁨과 회수 할 일", () => {
    expect(ratio(creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, ocf: 50 }), "ocf").level).toBe("좋음");
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, ocf: -300 });
    expect(ratio(creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, ocf: 50, ocfBasis: "2026-01-01 ~ 2026-11-30" }), "ocf").formula).toBe("현금흐름표의 영업활동 합계(2026-01-01 ~ 2026-11-30)");
    expect(ratio(r, "ocf")).toMatchObject({ level: "나쁨", area: "현금흐름", text: "−300원" });
    expect(r.todos[0]).toMatchObject({ title: "매출채권 회수를 결산일 전으로 당기기", effect: "예: 300원 회수 시 영업활동 현금흐름 −300원 → 0원" });
    expect(r.worst?.level).toBe("나쁨"); // 가장 걸리는 점은 나쁨 가운데 앞 순서
  });
  it("회수 날수·금융비용 대 매출·매출 규모", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, collectDays: 75 });
    expect(ratio(r, "collect")).toMatchObject({ level: "보통", text: "75일" });
    expect(ratio(r, "fin").value).toBeCloseTo(0.833, 2);
    expect(ratio(r, "size").value).toBe(2400);
    expect(r.ratios).toHaveLength(12);
  });
  it("거래처 집중도·직원 수·임차보증금", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: { ...good, site: undefined }, conc: { n: 12, top1: 35, top3: 60 }, staff: { n: 9, month: "202611" }, leaseDeposit: true });
    const nf = (k: string) => r.nonfin.find((x) => x.key === k)!;
    expect(nf("conc")).toMatchObject({ level: "주의", src: "장부", value: "12곳 · 상위 1곳 35.0% · 상위 3곳 60.0%" });
    expect(nf("staff")).toMatchObject({ level: "주의", value: "9명(2026년 11월 급여 기준)" });
    expect(nf("site")).toMatchObject({ value: "임차", src: "장부", level: "보통" });
    expect(r.nonfin).toHaveLength(11);
  });
  it("작년 장부 같은 기간 매출이 있으면 답보다 먼저 쓴다", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, prevLedgerRevenue: 800, prevYearRevenueSameRange: 1000 });
    expect(ratio(r, "growth").value).toBeCloseTo(50);
    expect(r.growthSrc).toContain("작년 장부");
  });
  it("설립한 해는 영업한 달 수로 1년 환산해 견준다", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, founded: "20250201", lastYear: { year: 2025, revenue: 1100 } });
    expect(ratio(r, "growth").value).toBeCloseTo(100); // 올해 매출 2400 ÷ (1100 × 12 ÷ 11) − 1
    expect(r.growthSrc).toContain("11개월 → 12개월");
  });
  it("올해 매출은 넘겨받은 한 값(끝난 달 장부 + 남은 달 예상)을 쓰고 12달로 늘리지 않는다", () => {
    // 6달 매출 1200 을 12달로 늘리면 2400. 넘겨받은 값 1800 을 그대로 써야 한다.
    const yr = { amount: 1800, detail: "1~6월 매출 1,200원 + 남은 달 예상 600원 = 연 1,800원(추정)" };
    const r = creditPreview(makeSt(), { revenueYear: yr, revenueToDate: 1200, nonfin: good, lastYear: { year: 2025, revenue: 1200 } });
    expect(ratio(r, "size").value).toBe(1800);
    expect(ratio(r, "turn").value).toBeCloseTo(0.9);
    expect(ratio(r, "growth").value).toBeCloseTo(50);
    expect(ratio(r, "size").formula).toContain("남은 달 예상 600원");
    expect(r.growthSrc).not.toContain("환산 1,800");
    expect(r.growthSrc).toContain("1,800");
  });
});

describe("차입금 만기", () => {
  const loan = (p: Partial<import("./creditloans").LoanAt>) => ({ name: "가", trade: "1", balance: 300, balanceFrom: "장부" as const, long: 300, due: "20270421", kind: "일시", within: 300, status: "1년 안" as const, ...p });
  it("1년 안에 갚을 장기차입금은 유동부채로 옮겨 유동비율을 센다", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, loans: [loan({})] });
    expect(r.moved).toBe(300);
    expect(ratio(r, "current").value).toBeCloseTo(125); // 1000 ÷ (500 + 300)
    const t = r.todos.find((x) => x.title === "1년 안 만기 차입금 정리")!;
    expect(t.effect).toBe("유동비율 200.0% → 125.0%(옮기기 전 → 후)");
  });
  it("만기가 지났는데 잔액이 남으면 확인하라고 한다", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, loans: [loan({ due: "20260417", status: "만기 지남" })] });
    expect(r.todos.some((x) => x.title === "만기 지난 차입금 확인" && x.text.includes("2026-04-17"))).toBe(true);
  });
  it("단기차입금은 이미 유동부채라 옮기지 않는다", () => {
    expect(creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, loans: [loan({ long: 0 })] }).moved).toBe(0);
  });
});

describe("작년 비교와 결산 전 할 일", () => {
  it("작년 실제 등급이 같은 규칙으로 센 작년 등급과 다르면 그만큼 올해 범위를 옮긴다", () => {
    const base = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, prevYearRevenueSameRange: 1000 });
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, prevYearRevenueSameRange: 1000, lastYear: { grade: "BBB", debt: 100, agency: "가나평가", year: 2025 }, lastSt: makeSt({ year: 2025, asOf: "20251231", months: 12, elapsed: 12 }) });
    expect(r.last).toMatchObject({ grade: "BBB0", year: 2025 });
    expect(r.last!.adj).toBe(["AAA", "AA+", "AA0", "AA-", "A+", "A0", "A-", "BBB+", "BBB0"].indexOf(r.last!.mine) - 8);
    expect(r.gradeRaw).toEqual(base.grade);
    expect(r.last!.rows.find((x) => x.key === "debt")).toMatchObject({ last: "100.0%", src: "평가서", now: "66.7%", change: "변동 없음" });
    expect(r.last!.rows.find((x) => x.key === "opm")).toMatchObject({ src: "장부" });
    expect(r.explain[0]).toContain("22개 등급 가운데 9번째");
    expect(creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good }).last).toBeNull();
  });
  it("작년 등급을 낮춘 항목과 올해 변화를 문장으로", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, lastYear: { grade: "BB+", debt: 450 } });
    expect(r.explain.join(" ")).toContain("작년 등급을 가장 낮춘 항목은 부채비율 450.0%(부채가 자기자본의 4.5배)입니다.\n올해는 66.7%(부채가 자기자본의 0.7배)로 개선되었습니다.");
    expect(r.explain.join(" ")).not.toMatch(/돈|빚|통장/);
  });
  it("가지급금이 있으면 금액과 함께 정리하라고 한다", () => {
    const r = creditPreview(makeSt({ officerLoan: 300 }), { revenueYear: YR, revenueToDate: 1200, nonfin: good });
    expect(r.todo.some((t) => t.includes("가지급금") && t.includes("300"))).toBe(true);
  });
  it("유동비율이 100~120%면 단기차입금 상환액을 숫자로", () => {
    // 유동자산 1100, 유동부채 1000 → 110%. x 갚으면 (1100−x)/(1000−x)=120% → x=500
    const st = makeSt({ currentAssets: 1100, currentLiab: 1000, totalAssets: 2100, totalLiab: 1300, equity: 800 },
      [["26000", "단기차입금", 600, "유동부채"]]);
    const r = creditPreview(st, { revenueYear: YR, revenueToDate: 1200, nonfin: good });
    expect(r.todos.find((t) => t.title === "단기차입금 상환")).toMatchObject({ effect: "유동비율 110.0% → 120.0%" });
    expect(r.todo.some((t) => t.includes("단기차입금 500원"))).toBe(true);
  });
  it("가수금이 있으면 출자전환 효과를 숫자로", () => {
    const st = makeSt({}, [["25700", "가수금", 200, "유동부채"]]);
    const r = creditPreview(st, { revenueYear: YR, revenueToDate: 1200, nonfin: good });
    expect(r.todos.find((t) => t.title === "대표 가수금 정리")!.effect).toBe("출자전환하면 부채비율 66.7% → 42.9%");
  });
  it("비재무 빈칸이 있으면 채우라고 한다", () => {
    expect(creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: {} }).todo.join(" ")).toContain("채우");
  });
});

describe("신용평가 문구(2026-12-07 제안서 25번)", () => {
  it("미확인 항목이 없으면 「채울수록」 문장을 빼고, 있으면 개수와 함께", () => {
    expect(unknownNote(0)).toBe("");
    expect(unknownNote(3)).toBe("\n미확인 항목(3개)을 채울수록 범위가 좁아집니다.");
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good });
    const n = r.ratios.filter((x) => x.level === "모름").length + r.nonfin.filter((x) => x.level === "모름").length;
    expect(n).toBeGreaterThan(0);
    expect(r.explain.join(" ")).toContain(`미확인 항목(${n}개)을 채울수록`);
  });
  it("점수 범위가 한 점이면 괄호 범위를 빼고, 다르면 범위를 적는다", () => {
    expect(scoreText({ mid: 61.2, lo: 61.4, hi: 60.6 })).toBe("점수 61점");
    expect(scoreText({ mid: 61, lo: 55, hi: 70 })).toBe("점수 61점(미확인 항목에 따라 55~70점)");
  });
  it("판정 낱말은 화면 표와 같은 「양호·미흡」으로", () => {
    const r = creditPreview(makeSt(), { revenueYear: YR, revenueToDate: 1200, nonfin: good, ocf: -300 });
    expect(r.todos[0]!.text).toContain("(현금흐름 「미흡」)");
    expect(ratio(r, "ocf").threshold).toBe("0보다 크면 양호 · 0 이하면 미흡");
    expect(ratio(r, "debt").threshold).not.toMatch(/좋음|나쁨/);
  });
});

describe("concLevel: 매출 거래처 집중도 등급 한 기준(신용평가·경영 살핌)", () => {
  it("상위 1곳 몫 20 미만 좋음 · 30 미만 보통 · 50 미만 주의 · 그 위 나쁨", () => {
    expect([19.9, 20, 29.9, 30, 49.9, 50].map(concLevel)).toEqual(["좋음", "보통", "보통", "주의", "주의", "나쁨"]);
  });
});
