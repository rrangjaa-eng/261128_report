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
