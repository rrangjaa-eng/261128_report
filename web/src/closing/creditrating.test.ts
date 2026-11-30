import { describe, it, expect } from "vitest";
import { creditPreview, type NonfinKey } from "./creditrating";
import type { Statements } from "./statements";
import type { Group } from "./classify";

// 손자료: 실제 회사 금액 아님
function makeSt(p: Partial<Statements> = {}, bal: [string, string, number, Group][] = []): Statements {
  return {
    year: 2026, asOf: "20260630", months: 6, elapsed: 6,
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
const ratio = (r: ReturnType<typeof creditPreview>, key: string) => r.ratios.find((x) => x.key === key)!;

describe("재무 비율", () => {
  const r = creditPreview(makeSt(), { nonfin: good });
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
    const g = creditPreview(makeSt(), { nonfin: good, prevYearRevenueSameRange: 1000 });
    expect(ratio(g, "growth").value).toBeCloseTo(20);
    expect(ratio(g, "growth").level).toBe("좋음");
  });
  it("이자가 0이면 이자보상배율은 좋음", () => {
    const z = creditPreview(makeSt({ interest: 0 }), { nonfin: good });
    expect(ratio(z, "icr").level).toBe("좋음");
  });
  it("자본이 0 이하(자본잠식)면 부채비율은 나쁨", () => {
    const z = creditPreview(makeSt({ equity: -10, totalLiab: 2010 }), { nonfin: good });
    expect(ratio(z, "debt").level).toBe("나쁨");
  });
  it("비율마다 계산식과 쉬운 설명", () => {
    expect(ratio(r, "debt").formula).toContain("÷");
    expect(ratio(r, "debt").plain.length).toBeGreaterThan(5);
  });
});

describe("점수와 등급 범위", () => {
  it("모르는 값은 범위의 아래·위로 넣어 점수 범위를 만든다", () => {
    const r = creditPreview(makeSt(), { nonfin: good });
    // 재무 80~86.25(매출증가율 모름), 비재무 820/9 → 83.3~87.7
    expect(r.score.lo).toBeCloseTo(83.33, 1);
    expect(r.score.hi).toBeCloseTo(87.71, 1);
    expect(r.grade).toEqual({ lo: "A-", hi: "A0" });
  });
  it("비재무를 모르면 범위가 넓어지고 물어볼 목록이 나온다", () => {
    const r = creditPreview(makeSt(), { nonfin: {} });
    expect(r.grade).toEqual({ lo: "BBB-", hi: "A-" });
    expect(r.questions.length).toBe(9);
    expect(r.questions.join(" ")).toContain("대표");
  });
  it("연체·체납이 있으면 B+ 위로 못 본다", () => {
    const r = creditPreview(makeSt(), { nonfin: { ...good, tax: "있음" } });
    expect(r.capped).toBe(true);
    expect(r.grade.hi).toBe("B+");
    expect(r.grade.lo).toBe("B+");
    expect(r.todo.join(" ")).toContain("체납");
  });
  it("업력 3년 미만이면 아래쪽을 한 칸 더 낮춘다", () => {
    expect(creditPreview(makeSt(), { nonfin: { ...good, age: "2" } }).grade.lo).not.toBe(creditPreview(makeSt(), { nonfin: { ...good, age: "4" } }).grade.lo);
  });
  it("평가사 모형은 공개되지 않아 추정 범위라는 문구", () => {
    const r = creditPreview(makeSt(), { nonfin: good });
    expect(r.notes.join(" ")).toContain("평가사 모형은 공개되지 않아");
    expect(r.notes.join(" ")).toContain("세무사 확인");
  });
});

describe("작년 비교와 결산 전 할 일", () => {
  it("작년 실제 등급과 비율을 비교한다", () => {
    const r = creditPreview(makeSt(), { nonfin: good, lastYear: { grade: "BBB", debt: 100 } });
    expect(r.vsLastYear).toContain("BBB0");
    expect(r.vsLastYear).toContain("부채비율");
    expect(creditPreview(makeSt(), { nonfin: good }).vsLastYear).toBeNull();
  });
  it("가지급금이 있으면 금액과 함께 정리하라고 한다", () => {
    const r = creditPreview(makeSt({ officerLoan: 300 }), { nonfin: good });
    expect(r.todo.some((t) => t.includes("가지급금") && t.includes("300"))).toBe(true);
  });
  it("유동비율이 100~120%면 단기차입금 상환액을 숫자로", () => {
    // 유동자산 1100, 유동부채 1000 → 110%. x 갚으면 (1100−x)/(1000−x)=120% → x=500
    const st = makeSt({ currentAssets: 1100, currentLiab: 1000, totalAssets: 2100, totalLiab: 1300, equity: 800 },
      [["26000", "단기차입금", 600, "유동부채"]]);
    const r = creditPreview(st, { nonfin: good });
    expect(r.todo.some((t) => t.includes("단기차입금") && t.includes("500") && t.includes("120%"))).toBe(true);
  });
  it("가수금이 있으면 출자전환 효과를 숫자로", () => {
    const st = makeSt({}, [["25700", "가수금", 200, "유동부채"]]);
    const r = creditPreview(st, { nonfin: good });
    expect(r.todo.some((t) => t.includes("가수금") && t.includes("200"))).toBe(true);
  });
  it("비재무 빈칸이 있으면 채우라고 한다", () => {
    expect(creditPreview(makeSt(), { nonfin: {} }).todo.join(" ")).toContain("채우");
  });
});
