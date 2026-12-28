import { describe, expect, it } from "vitest";
import { ARTICLE_RULES } from "./articles";

// 정관 원문 15조와 대조(2026-12-28): 명부 정지는 「영업년도 종료익일」부터다. 배당받을 주주를 정하는 날(12월 31일, 41조)과 하루 다르다.
describe("정관 규칙 표", () => {
  it("배당받을 주주는 12월 31일 명부로 정하고, 명부 변경 정지는 그다음 날인 1월 1일부터", () => {
    const row = ARTICLE_RULES.find(([k]) => k === "배당 수령인")!;
    expect(row[2]).toContain("12월 31일에 주주명부에 있는 주주");
    expect(row[2]).toContain("15조: 다음 해 1월 1일부터 정기 주주총회가 끝날 때까지 주주명부 변경 정지");
  });
});
