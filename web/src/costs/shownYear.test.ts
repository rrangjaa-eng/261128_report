import { describe, expect, it } from "vitest";
import { shownYear } from "./ui";

const L = (date: string) => ({ date }) as never;
describe("비용표가 여는 해", () => {
  it("올해 줄이 있으면 장부 해", () => {
    expect(shownYear({ year: 2027, lines: [L("20270105")], prevLines: [L("20261230")] })).toBe("2027");
  });
  it("1월 초 올해 분개장이 비어 작년 줄만 있으면 작년(빈 해를 열지 않음)", () => {
    expect(shownYear({ year: 2027, lines: [], prevLines: [L("20261103"), L("20261230")] })).toBe("2026");
  });
  it("줄이 하나도 없으면 null", () => {
    expect(shownYear({ year: null, lines: [], prevLines: null })).toBeNull();
  });
});
