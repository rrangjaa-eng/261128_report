import { describe, expect, it } from "vitest";
import { findWords, hasWords } from "./find";

describe("찾기 규칙 한 곳", () => {
  it("띄어 쓴 낱말이 순서와 상관없이 모두 들어 있으면 찾는다, 대소문자는 가리지 않는다", () => {
    expect(findWords("  Expo  가나 ")).toEqual(["expo", "가나"]);
    expect(hasWords("가나상사 EXPO 박람회", "expo 가나")).toBe(true);
    expect(hasWords("가나상사 EXPO 박람회", "expo 다라")).toBe(false);
  });
  it("빈 말이면 모두 보인다", () => expect(hasWords("아무거나", "  ")).toBe(true));
});
