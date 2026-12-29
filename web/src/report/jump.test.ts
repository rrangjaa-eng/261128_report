import { describe, expect, it } from "vitest";
import { headingsOf, jumpHtml } from "./jump";

describe("긴 보고의 항목 바로 가기(휴대폰·태블릿)", () => {
  const doc = `<h1>제목</h1><section><h2>보고 요약</h2></section><section><h2>1. 매출 &amp; <b>손익</b></h2></section><h2 class="annex-title">연말 전망</h2>`;
  it("문서의 항목 이름을 나온 차례대로 읽는다", () =>
    expect(headingsOf(doc)).toEqual([["0", "보고 요약"], ["1", "1. 매출 &amp; 손익"], ["2", "연말 전망"]]));
  it("고르는 상자 하나로 보이고 인쇄에는 나오지 않는다", () => {
    const h = jumpHtml(headingsOf(doc));
    expect(h).toContain('class="rp-jump no-print"');
    expect(h).toContain('<option value="1">1. 매출 &amp; 손익</option>');
  });
  it("항목이 셋이 안 되면 두지 않는다", () => expect(jumpHtml([["0", "가"], ["1", "나"]])).toBe(""));
});
