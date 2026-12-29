import { describe, it, expect } from "vitest";
import { rule, corpTax, RULE_KEYS, ruleRef, corpTaxDue, corpLocalDue, interimDue, interimMin, vatDueDate, whtDueDate, agmDay } from "./rules";
import { creditLaws } from "./creditlaw";
// @ts-expect-error 서버 모듈(JS)
import { LAWS } from "../../../server/lawwatch.mjs";

describe("세법 기준표", () => {
  it("값마다 근거 조문이 있다", () => {
    for (const k of RULE_KEYS) expect(rule(k, 2026).ref.law).toBeTruthy();
  });
  it("그해 값이 없으면 가장 가까운 앞 해 값을 쓰되 '확인 필요'", () => {
    const r = rule("최저한세율", 2031);
    expect(r.value).toBe(0.07);
    expect(r.status).toBe("확인 필요");
  });
  it("2026년 법인세: 2억 10%, 초과분 20%", () => {
    expect(corpTax(100_000_000, 2026)).toBe(10_000_000);
    expect(corpTax(300_000_000, 2026)).toBe(20_000_000 + 20_000_000);
  });
  it("2025년 법인세: 2억 9%", () => { expect(corpTax(200_000_000, 2025)).toBe(18_000_000); });
  it("과세표준이 0 이하면 0", () => { expect(corpTax(-5, 2026)).toBe(0); });
});
describe("기준표 해", () => {
  it("그해 값이 따로 없으면 앞 해 값을 쓰되 확인 필요", () => { expect(rule("최저한세율", 2026).status).toBe("확인 필요"); });
  it("그해 값이 있으면 자료확인", () => { expect(rule("법인세율", 2026).status).toBe("자료확인"); });
  it("살펴본 해 뒤는 확인 필요", () => { expect(rule("법인세율", 2028).status).toBe("확인 필요"); });
});

describe("조문을 받을 수 있는 법령", () => {
  it("기준표와 감면·공제 후보가 쓰는 법령은 모두 서버가 받는 법령 목록(server/lawwatch.mjs)에 있다", () => {
    const laws = [...RULE_KEYS.map((k) => ruleRef(k).law), ...creditLaws(2026).map((c) => c.ref.law)];
    expect(laws.filter((l) => !(LAWS as string[]).includes(l))).toEqual([]);
  });
});

describe("법인세+지방소득세 한 곳", () => {
  it("지방소득세는 산출세액 × 비율, 10원 아래 버림", async () => {
    const { localTax, taxWithLocal } = await import("./rules");
    expect(localTax(1_234_567, 2026)).toBe(123_450);
    expect(taxWithLocal(100_000_000, 2026)).toBe(corpTax(100_000_000, 2026) + localTax(corpTax(100_000_000, 2026), 2026));
  });
  it("과세표준에서 금액을 빼면 줄어드는 세금(한계세율, 0 아래로 안 감)", async () => {
    const { taxCut, taxWithLocal } = await import("./rules");
    expect(taxCut(300_000_000, 100_000_000, 2026)).toBe(taxWithLocal(300_000_000, 2026) - taxWithLocal(200_000_000, 2026));
    expect(taxCut(50_000_000, 80_000_000, 2026)).toBe(taxWithLocal(50_000_000, 2026));
    expect(taxCut(50_000_000, -10_000_000, 2026)).toBe(taxWithLocal(50_000_000, 2026) - taxWithLocal(60_000_000, 2026));
  });
});

describe("지방소득세 끝수·개인 비율", () => {
  it("localOf: 세액 × 비율, 10원 아래 버림", async () => {
    const { localOf } = await import("./rules");
    expect(localOf(140_007, 0.1)).toBe(14_000);
  });
  it("개인지방소득세 비율은 법인 것과 따로(지방세법 92조)", () => {
    expect(rule<number>("개인지방소득세비율", 2026).value).toBe(0.1);
    expect(ruleRef("개인지방소득세비율")).toMatchObject({ law: "지방세법", jo: 92 });
  });
});


// 중복 계산 묶음 4: 신고·납부 기한은 rules.ts 한 곳. 여러 해(2027~2031) 쉬는 날을 넘기는지 본다.
describe("신고·납부 기한 한 곳", () => {
  it("법인세·지방소득세·중간예납: 쉬는 날이면 다음 영업일", () => {
    expect(corpTaxDue(2027)).toBe("20280331");
    expect(corpTaxDue(2028)).toBe("20290402");   // 2029-03-31 토
    expect(corpTaxDue(2029)).toBe("20300401");   // 2030-03-31 일
    expect(corpLocalDue(2027)).toBe("20280501"); // 2028-04-30 일
    expect(interimDue(2030)).toBe("20300902");   // 2030-08-31 토
    expect(interimMin(2027)).toBe(500_000);
  });
  it("부가세 25일·원천세 10일", () => {
    expect(vatDueDate("202704")).toBe("20270426"); // 2027-04-25 일
    expect(whtDueDate("202701")).toBe("20270111"); // 2027-01-10 일
  });
  it("정기 주주총회 기본 날짜는 법인세 기한과 같은 날(끝날이 쉬는 날이면 다음 영업일, 민법 161조)", () => {
    expect(agmDay(2028)).toBe("20290402");   // 2029-03-31 토 → 월
    expect(agmDay(2029)).toBe("20300401");   // 2030-03-31 일 → 월
    expect(agmDay(2026)).toBe("20270331");
  });
});

describe("원천 소득세율·중소기업 매출 기준(전수 조사 묶음 6)", () => {
  it("2026년 값은 그해 값으로 적혀 있다(확인 필요 아님)", async () => {
    const { rule, withholdOf } = await import("./rules");
    for (const k of ["사업소득원천세율", "기타소득원천세율", "기타소득필요경비율", "중소기업매출상한", "중소기업매출하한"] as const)
      expect(rule(k, 2026).status).toBe("자료확인");
    expect(withholdOf(2026)).toEqual({ rates: [0.03, 0.08], local: 0.1 });
  });
});

describe("낼·받을 국세 10원 아래 버림(payWon)", () => {
  it("낼 금액은 내리고, 환급도 0 쪽으로 버린다", async () => {
    const { payWon } = await import("./rules");
    expect(payWon(12_349)).toBe(12_340);
    expect(payWon(-12_349)).toBe(-12_340);
    expect(payWon(9)).toBe(0);
  });
});

// 2026-12-22 공포, 2027-01-01 시행 법률(소득세법 제22151호·법인세법 제22148호·조세특례제한법 제22152호) 원문과 대조한 값.
describe("2027년 값(1-4)", () => {
  it("바뀐 값: 사업소득 원천세율 2%, 장기요양 13.90%", async () => {
    const { withholdOf, withholdRates } = await import("./rules");
    expect(withholdRates(2027)).toEqual([0.02, 0.08]);
    expect(withholdOf(2027).rates).toEqual([0.02, 0.08, 0.03]);   // 1월엔 작년에 3%로 뗀 지급도 남는다
    expect(rule("장기요양보험료비율", 2027)).toMatchObject({ value: 0.139, status: "자료확인" });
  });
  it("원문에서 바뀌지 않은 것을 본 값은 자료확인, 시행령·시행규칙 값은 새해 개정 전이라 확인 필요", () => {
    for (const k of ["법인세율", "최저한세율", "접대비기본한도_중소", "이월결손금공제율_일반", "소득세율", "기본공제", "근로소득공제", "근로소득세액공제", "배당원천세율", "기타소득원천세율", "건강보험료율"] as const)
      expect(rule(k, 2027).status, k).toBe("자료확인");
    for (const k of ["대손충당금률", "인정이자율", "기타소득필요경비율", "통합고용공제액", "승용차비용한도_기록없음", "농어촌특별세율", "중소기업매출상한"] as const)
      expect(rule(k, 2027).status, k).toBe("확인 필요");
  });
  it("승용차 감가상각 한도는 산 날로 가른다: 2027년 전 800만, 뒤 700만(전기·수소차 1,000만)", async () => {
    const { carDepCap } = await import("./rules");
    expect(carDepCap("20261231", 2027)).toBe(8_000_000);
    expect(carDepCap("20270101", 2027)).toBe(7_000_000);
    expect(carDepCap("20270101", 2030)).toBe(7_000_000);
    expect(carDepCap(null, 2027)).toBe(8_000_000);
  });
});
