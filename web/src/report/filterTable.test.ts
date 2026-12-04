import { describe, expect, it } from "vitest";
import { ftWrap } from "./filterTable";

describe("거르기 단추가 많으면 앞 몇 개만 단추, 나머지는 고르기 상자(2026-12-04 제안서 3번)", () => {
  const chips = [{ k: "all", label: "전체", n: 9 }, { k: "a", label: "가", n: 5 }, { k: "b", label: "나", n: 3 }, { k: "c", label: "다", n: 2 }, { k: "d", label: "라", n: 1 }];
  it("chipMax 를 넘는 것은 찾기 칸 옆 고르기 상자로", () => {
    const h = ftWrap("x", { chips, chipMax: 3, moreLabel: "다른 까닭", find: "이름" }, "<table></table>");
    expect(h.match(/class="ft-chip"/g)?.length).toBe(3);
    expect(h).toMatch(/<select class="ft-more"[^>]*aria-label="다른 까닭"/);
    expect(h).toContain('<option value="c">다 2건</option>');
    expect(h).toContain('<option value="d">라 1건</option>');
    expect(h).not.toContain('data-ftk="c"');
    // 고르기 상자는 찾기 칸과 같은 줄(ft-tools) 안
    expect(h.indexOf("ft-more")).toBeGreaterThan(h.indexOf("ft-tools"));
  });
  it("chipMax 가 없거나 넘지 않으면 지금처럼 모두 단추", () => {
    const h = ftWrap("x", { chips, find: "이름" }, "<table></table>");
    expect(h.match(/class="ft-chip"/g)?.length).toBe(5);
    expect(h).not.toContain("ft-more");
  });
});
