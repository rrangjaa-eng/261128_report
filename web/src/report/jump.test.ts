import { describe, expect, it } from "vitest";
import { headingsOf, jumped, jumpHtml } from "./jump";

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
  it("고르면 그 항목으로 가고 고른 이름이 남는다. 다시 누르면 처음으로 돌려 같은 항목도 또 고른다", () => {
    let went = "", down = () => {};
    const h2 = ["가", "나"].map((n) => ({ scrollIntoView: () => { went = n; } })), doc = { querySelectorAll: () => h2 };
    const box = { value: "1", matches: () => true, addEventListener: (_: string, f: () => void) => { down = f; } };
    expect(jumped({ querySelector: () => doc } as unknown as HTMLElement, { target: box } as unknown as Event)).toBe(true);
    expect([went, box.value]).toEqual(["나", "1"]);
    down();
    expect(box.value).toBe("");
    // 키보드로 「항목 고르기」까지 올라가면 갈 곳이 없다(예전: 빈 이름을 찾다 오류)
    const none = { querySelector: () => ({ querySelector: () => { throw new Error("빈 이름"); } }) };
    expect(jumped(none as unknown as HTMLElement, { target: box } as unknown as Event)).toBe(true);
  });
});
