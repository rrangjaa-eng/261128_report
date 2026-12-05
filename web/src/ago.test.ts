import { describe, expect, it } from "vitest";
import { agoKo, isStale } from "./ago";

const NOW = Date.parse("2026-12-05T12:00:00Z");
describe("수집 시각 「N 전」과 오래된 자료(사용자 2026-12-05 휴대폰 시안: 하루가 넘으면 경고 색)", () => {
  it("분·시간·일 전", () => {
    expect(agoKo("2026-12-05T11:30:00Z", NOW)).toBe(" · 30분 전");
    expect(agoKo("2026-12-04T12:00:00Z", NOW)).toBe(" · 24시간 전");
    expect(agoKo("2026-12-02T12:00:00Z", NOW)).toBe(" · 3일 전");
    expect(agoKo("나쁜 값", NOW)).toBe("");
  });
  it("수집한 지 하루(24시간)가 넘으면 오래된 자료", () => {
    expect(isStale("2026-12-04T12:00:00Z", NOW)).toBe(false);
    expect(isStale("2026-12-04T11:59:00Z", NOW)).toBe(true);
    expect(isStale("", NOW)).toBe(false);
  });
});
