import { describe, expect, it } from "vitest";
import { NAV_ONLY, rowBody } from "./proof";
import { howTable } from "./calc/how";

const HOW = howTable([["장부 이익", "매출 − 원가"]]);
describe("줄 서랍 본문(2026-12-04 제안서 4번: 프로젝트 서랍은 숫자 → 차이 까닭 → 계산 방법 접기)", () => {
  const pairs = [{ head: "장부 이익", html: "100" }];
  it("까닭이 있으면 숫자 다음에 까닭, 계산식은 맨 아래 접기 안", () => {
    const h = rowBody({ pairs, how: HOW, why: '<table class="gap-bridge"></table>', whyHref: "#own/gap-1", foldHow: true });
    const iDl = h.indexOf("proof-dl"), iWhy = h.indexOf("차이 사유"), iHow = h.indexOf("계산 방법");
    expect(iDl).toBeGreaterThanOrEqual(0);
    expect(iWhy).toBeGreaterThan(iDl);
    expect(iHow).toBeGreaterThan(iWhy);
    expect(h).toMatch(/<details class="proof-howd"><summary>계산 방법<\/summary><div class="proof-how"><table class="how-t">.*장부 이익.*<\/table><\/div><\/details>/);
    expect(h).toContain('href="#own/gap-1"');
    expect(h).toContain("차이 사유 화면에서 이 프로젝트 보기");
  });
  it("다른 줄 서랍은 지금처럼 계산식이 맨 위", () => {
    const h = rowBody({ pairs, how: HOW });
    expect(h.indexOf("proof-how")).toBeLessThan(h.indexOf("proof-dl"));
    expect(h).not.toContain("<details");
  });
});

it("값을 넣는 칸으로 가는 링크는 서랍에 열지 않고 그 화면으로 간다(2026-12-29 문제 분석 2-5)", () => {
  for (const ref of ["mincash", "manual", "loans", "o-whatif", "team-goal"]) expect(NAV_ONLY.test(ref), ref).toBe(true);
  for (const ref of ["pay", "chk-a", "proj-26001", "manual-a"]) expect(NAV_ONLY.test(ref), ref).toBe(false);
});
