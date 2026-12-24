import { describe, expect, it } from "vitest";
import { ftSort, ftSumText, ftWrap } from "./filterTable";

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

describe("휴대폰 표(2026-12-04 제안서 12번, 사용자 「한 쪽 15줄」)", () => {
  it("휴대폰은 한 쪽 15줄(표 상한이 더 작으면 상한), PC는 12줄", async () => {
    const { rowsPerPage, PHONE_ROWS } = await import("./filterTable");
    expect(PHONE_ROWS).toBe(15);
    expect(rowsPerPage(true, 50)).toBe(15);
    expect(rowsPerPage(true, 8)).toBe(8);
    expect(rowsPerPage(false, 50)).toBe(12);
  });
  it("쌓는 표는 머리줄 정렬 단추를 고르기 상자 하나로도 낸다(휴대폰에서만 보임)", () => {
    // ftSort 로 만든 머리칸 그대로(머리칸 모양이 바뀌면 이 시험이 깨지게)
    const tbl = `<table><thead><tr><th>${ftSort("코드", "code", 1)}</th><th>${ftSort("금액", "amt")}</th></tr></thead></table>`;
    const h = ftWrap("x", { find: "이름", stack: true }, tbl);
    expect(h).toMatch(/<select class="ft-sortsel"[^>]*aria-label="정렬"/);
    expect(h).toContain('<option value="">정렬: 처음 순서</option>');
    expect(h).toContain('<option value="code|1">코드 ▲</option>');
    expect(h).toContain('<option value="code|-1">코드 ▼</option>');
    expect(h).toContain('<option value="amt|-1">금액 ▼</option>');
    // 처음 방향이 먼저
    expect(h.indexOf('"amt|-1"')).toBeLessThan(h.indexOf('"amt|1"'));
    expect(h.indexOf("ft-sortsel")).toBeGreaterThan(h.indexOf("ft-tools"));
  });
  it("쌓지 않는 표나 정렬 단추가 없는 표는 고르기 상자를 내지 않는다", () => {
    const tbl = `<table><thead><tr><th><button type="button" class="ft-sort" data-col="a" data-first="1">가</button></th></tr></thead></table>`;
    expect(ftWrap("x", { find: "이름" }, tbl)).not.toContain("ft-sortsel");
    expect(ftWrap("x", { find: "이름", stack: true }, "<table></table>")).not.toContain("ft-sortsel");
  });
});

describe("표 합계 줄: 값이 빈 칸(모름)은 합계에서 빼고 「모름 N건」(사용자 카드 Q3 2026-12-23)", () => {
  it("읽은 값만 더하고 빈 값 개수를 붙임", () => {
    expect(ftSumText(["100", "", "50", undefined])).toBe("150 · 모름 2건");
    expect(ftSumText(["100", "50"])).toBe("150");
  });
});
