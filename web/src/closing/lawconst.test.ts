import { afterEach, describe, expect, it } from "vitest";
import { dividendPlan, lawFor } from "./dividend";
import { personTotalTax } from "./payout";
import { dividendLimit } from "./surplusbook";
import { setRuleState, type Confirms } from "./rules";

// 세법 숫자는 코드에 박지 않고 해마다 바뀌는 기준표(rules.ts)에서 읽는다 — 몇 년 뒤 기준이 바뀌어도 계산이 따라가야 한다.
const confirm = (year: number, key: string, value: unknown): Confirms =>
  ({ [String(year)]: { [key]: { value, by: "자료", src: "시험", who: "시험", effective: "", at: `${year}0101` } } });
afterEach(() => setRuleState());

describe.each([2027, 2030])("%i년 기본공제가 바뀌면", (year) => {
  it("기준표 값이 배당·급여 비교 세금에 들어간다", () => {
    const s = { wage: 60_000_000, otherIncome: 0, interest: 0 };
    const before = personTotalTax(lawFor(year), s, 0);
    setRuleState(confirm(year, "기본공제", 3_000_000));
    expect(lawFor(year).personal).toBe(3_000_000);
    expect(personTotalTax(lawFor(year), s, 0)).toBeLessThan(before);
  });
  it("배당 안내 문구도 그 금액", () => {
    setRuleState(confirm(year, "기본공제", 2_000_000));
    const p = dividendPlan({ year, distributable: 0, shareholders: [{ name: "가", share: 1, minor: false, wage: 0, otherFinancial: 0, otherIncome: 0 }] });
    expect(p.assumptions.join("\n")).toContain("본인 기본공제 2,000,000원");
  });
});

describe.each([2027, 2030])("%i년 이익준비금 비율", (year) => {
  it("기본 10%는 예전과 같다", () => { expect(dividendLimit(110, null, null, year)).toBe(100); });
  it("비율이 20%로 바뀌면 배당 + 20% 적립이 미처분이익잉여금 안", () => {
    setRuleState(confirm(year, "이익준비금비율", 0.2));
    expect(dividendLimit(120, null, null, year)).toBe(100);
    // 자본금 절반까지 남은 자리 10 < 100의 20% → 120 − 10
    expect(dividendLimit(120, 100, 40, year)).toBe(110);
  });
});

// 전수 조사 묶음 6: 원천 소득세율·중소기업 매출 기준도 기준표에서 읽는다(2027년 사업소득 2% 인하안·중소기업 기준 상향안이 나와 있음).
describe.each([2027, 2030])("%i년 원천 소득세율이 바뀌면", (year) => {
  it("사업소득 2%가 되면 지급요청 맞추기가 2%로 뗀 금액을 같은 건으로 본다(작년 3%도 함께)", async () => {
    const { fitsPay } = await import("../calc/projects");
    const { withholdOf } = await import("./rules");
    setRuleState(confirm(year, "사업소득원천세율", 0.02));
    const w = withholdOf(year);
    expect(w.rates).toContain(0.02);
    expect(fitsPay(1_000_000, 978_000, w)).toBe(true);    // 2%: 소득세 20,000 · 지방 2,000
    expect(w.rates).toContain(0.03);                       // 작년 3%도 함께(해가 바뀐 직후 작년 비율로 뗀 지급)
    expect(fitsPay(1_000_000, 967_000, w)).toBe(true);
  });
  it("원천세 용어 글도 그 비율", async () => {
    const { whtWords } = await import("./whtform");
    setRuleState(confirm(year, "사업소득원천세율", 0.02));
    expect(whtWords(year).map((x) => x[1]).join("\n")).toContain("2.2%");
  });
});

describe.each([2027, 2030])("%i년 중소기업 매출 기준이 바뀌면", (year) => {
  it("상한 1,800억이면 1,600억 매출은 「확인 필요」(넘음 아님), 글도 그 금액", async () => {
    const { smeStatus } = await import("./sme");
    expect(smeStatus(1600e8, "아니오", year).ok).toBe(false);
    setRuleState(confirm(year, "중소기업매출상한", 1800e8));
    const s = smeStatus(1600e8, "아니오", year);
    expect(s.ok).toBeNull();
    expect(s.why).toContain("180,000,000,000원");
  });
});
