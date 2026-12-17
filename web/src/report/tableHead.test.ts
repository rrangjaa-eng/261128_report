import { describe, it, expect } from "vitest";
import { table } from "./docs";

describe("표 머리칸 꼴(묶음 7: 칸 자리 번호 대신 이름으로 숨기기)", () => {
  it("「이름|n」은 숫자 칸, 「이름|클래스」는 그 클래스를 머리칸에 붙인다", () => {
    const h = table(["가", "금액|n", "내용|c-note", "합|n c-wide"], []);
    expect(h).toContain("<th>가</th>");
    expect(h).toContain('<th class="n">금액</th>');
    expect(h).toContain('<th class="c-note">내용</th>');
    expect(h).toContain('<th class="n c-wide">합</th>');
  });
});

import { paper } from "./docs";
import { makeSample } from "../mock/sample";
describe("결재 문서 틀의 덧붙일 클래스(묶음 7: 만든 HTML 글을 바꾸던 것)", () => {
  it("cls 를 주면 article 에 붙는다", () => {
    const h = paper({ m: makeSample(), kind: "경영-주간", title: "t", period: "p", to: "대표이사", approve: ["담당"], gist: "", body: "", attach: [], pending: false, cls: "mgdoc" });
    expect(h).toMatch(/^<article class="doc kdoc mgdoc">/);
  });
});
