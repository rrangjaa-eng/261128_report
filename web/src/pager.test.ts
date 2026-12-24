// 쪽 나누기 공용 부품(사용 편의성 3단계, 2026-12-17): 현황 목록·찾기 표·근거 표가 같은 셈으로 쪽을 나누고 같은 글로 쪽을 알린다.
import { describe, expect, it } from "vitest";
import { cutPages, pageMarks, pageOf, pagerText, unpagedHtml } from "./pager";

describe("잰 줄 높이로 쪽 나누기", () => {
  it("묶음이 바뀌면 머리 줄 높이를 더하고, 넘치면 다음 쪽", () => {
    const rows = [{ g: "가", h: 30 }, { g: "가", h: 30 }, { g: "나", h: 30 }, { g: "나", h: 30 }, { g: "다", h: 30 }];
    expect(cutPages(rows, () => 20, 120)).toEqual([0, 2, 4]);
  });
  it("묶음 없는 표: 높이가 제각각이어도 칸을 꽉 채운다(큰 줄 하나 때문에 모든 쪽을 줄이지 않음)", () => {
    const rows = [100, 20, 20, 20, 20, 20, 20, 20].map((h) => ({ h }));
    expect(cutPages(rows, () => 0, 140)).toEqual([0, 3]);   // 둘째 쪽은 20짜리 5줄을 다 싣는다
  });
  it("한 쪽 줄 수 상한(max)을 넘지 않는다", () => {
    const rows = Array.from({ length: 7 }, () => ({ h: 10 }));
    expect(cutPages(rows, () => 0, 1000, 3)).toEqual([0, 3, 6]);
  });
  it("한 줄이 칸보다 커도 쪽마다 한 줄은 싣는다", () => {
    expect(cutPages([{ h: 500 }, { h: 500 }], () => 0, 100)).toEqual([0, 1]);
  });
  it("줄 번호가 든 쪽", () => {
    expect(pageOf([0, 3, 7], 0)).toBe(0);
    expect(pageOf([0, 3, 7], 6)).toBe(1);
    expect(pageOf([0, 3, 7], 99)).toBe(2);
  });
});

describe("쪽 글은 한 가지(쪽 · 몇 번째 / 모두 몇 건)", () => {
  it("1 / 11쪽 · 1–12 / 111건", () => {
    expect(pagerText(0, 11, 0, 12, 111)).toBe("1 / 11쪽 · 1–12 / 111건");
    expect(pagerText(1, 2, 12, 16, 1234)).toBe("2 / 2쪽 · 13–16 / 1,234건");
  });
});

describe("다른 쪽 표시(pg-off)는 표시한 쪽 나누기만 지운다", () => {
  const fake = () => { const s = new Set<string>(); return { classList: { toggle: (c: string, on: boolean) => { if (on) s.add(c); else s.delete(c); }, remove: (c: string) => s.delete(c), contains: (c: string) => s.has(c) } }; };
  it("결산 묶음 쪽 나누기를 다시 해도 안쪽 목록 쪽 나누기가 숨긴 줄은 그대로(Codex PR 345)", () => {
    const outer = pageMarks(), block = fake(), inner = fake();
    inner.classList.toggle("pg-off", true);           // 안쪽 목록(pageList)이 숨긴 줄
    outer.set(block as unknown as Element, true);
    outer.clear();
    expect(block.classList.contains("pg-off")).toBe(false);
    expect(inner.classList.contains("pg-off")).toBe(true);
  });
});

describe("옮겨 보이는 표에서 쪽 나누기 흔적 빼기", () => {
  it("다른 쪽 표시·쪽 나눔 표시·style·쪽 넘기기 줄을 빼고 거르기(ft-off)는 둔다", () => {
    const h = `<table data-paged="1" class="ft"><tr class="pg-off row-click"><td>a</td></tr><tr class="pg-off"><td>b</td></tr><tr class="ft-off"><td>c</td></tr><tr style="display:none"><td>d</td></tr></table><nav class="ft-pager no-print"><button>‹</button></nav>`;
    expect(unpagedHtml(h)).toBe(`<table class="ft"><tr class="row-click"><td>a</td></tr><tr><td>b</td></tr><tr class="ft-off"><td>c</td></tr><tr><td>d</td></tr></table>`);
  });
});
