// 긴 표·목록 공용 부품(사용자 카드 「B 표 안에서 이어 보기」 2026-12-28): 쪽으로 나누지 않는다. PC 는 모든 줄이 이어지고, 휴대폰만 15건씩 더 보기.
import { describe, expect, it } from "vitest";
import { moreCut, moreFor, moreText, unpagedHtml } from "./pager";

describe("휴대폰 「더 보기」", () => {
  const row = { row: true }, shut = { row: false };
  it("글은 더 보일 건수와 (보인 수 / 전체)", () => {
    expect(moreText(15, 48)).toBe("15건 더 보기 (15 / 48)");
    expect(moreText(45, 1048)).toBe("15건 더 보기 (45 / 1,048)");
    expect(moreText(45, 48)).toBe("3건 더 보기 (45 / 48)");
  });
  it("줄만 세고, 접힌 묶음 이름은 세지 않는다. 다음 줄에서 멈춘다", () => {
    expect(moreCut([row, row, shut, row, shut], 2)).toBe(3);   // 두 줄 + 그 뒤 접힌 묶음
    expect(moreCut([row, row, shut, row, shut], 3)).toBe(5);
    expect(moreCut([shut, shut], 15)).toBe(2);
    expect(moreCut([], 15)).toBe(0);
  });
  it("찾아온 줄까지 보이게 15건 단위로 편다", () => {
    expect([moreFor(-1), moreFor(0), moreFor(14), moreFor(15), moreFor(31)]).toEqual([15, 15, 15, 30, 45]);
  });
});

describe("옮겨 보이는 표에서 화면 전용 표시 빼기", () => {
  it("접은 묶음·더 보기 표시와 style·더 보기 단추를 빼고 거르기(ft-off)는 둔다", () => {
    const h = `<table class="ft"><tr class="more-off row-click"><td>a</td></tr><tr class="shut-off"><td>b</td></tr><tr class="ft-off"><td>c</td></tr><tr style="display:none"><td>d</td></tr><tbody class="show-more no-print"><tr><td><button>15건 더 보기</button></td></tr></tbody></table><p class="show-more no-print"><button>15건 더 보기</button></p>`;
    expect(unpagedHtml(h)).toBe(`<table class="ft"><tr class="row-click"><td>a</td></tr><tr><td>b</td></tr><tr class="ft-off"><td>c</td></tr><tr><td>d</td></tr></table>`);
  });
});

describe("딸린 줄(근거·펼친 내용·계좌 넣기 칸)은 몇 개든 제 윗줄과 함께 숨는다(전수 조사 뒤 남은 것 1)", () => {
  // 가짜 줄: 형제 순서·class 만(시험 환경에 DOM 없음)
  const rowsOf = (cls: string[]) => {
    const rs = cls.map((c) => { const s = new Set(c.split(" ").filter(Boolean)); return { s, next: null as unknown, classList: { toggle: (k: string, on: boolean) => { if (on) s.add(k); else s.delete(k); }, contains: (k: string) => s.has(k) }, matches: (sel: string) => sel.split(",").some((x) => { const k = x.trim().replace(/^tr\./, ""); return s.has(k); }) }; });
    rs.forEach((r, i) => { Object.defineProperty(r, "nextElementSibling", { get: () => rs[i + 1] ?? null }); });
    return rs as unknown as (Element & { s: Set<string> })[];
  };
  it("딸린 줄이 둘 이상이어도 모두 따라가고, 다음 본 줄에서 멈춘다", async () => {
    const { tailRows, markRow } = await import("./pager");
    const [a, t1, t2, t3, b, bt] = rowsOf(["", "ev-row", "ev-row", "xr", "", "xr"]);
    expect(tailRows(a!)).toEqual([t1, t2, t3]);
    markRow(a!, "more-off", true);
    expect([a, t1, t2, t3].every((r) => r!.s.has("more-off"))).toBe(true);
    expect(b!.s.has("more-off") || bt!.s.has("more-off")).toBe(false);
    markRow(a!, "more-off", false);
    expect([a, t1, t2, t3].some((r) => r!.s.has("more-off"))).toBe(false);
  });
  it("둘째·셋째 딸린 줄에서도 주인 줄을 찾는다(#own 으로 온 줄 드러내기)", async () => {
    const { headRow } = await import("./pager");
    const rs = rowsOf(["", "ev-row", "xr", ""]);
    rs.forEach((r, i) => { Object.defineProperty(r, "previousElementSibling", { get: () => rs[i - 1] ?? null }); });
    expect(headRow(rs[2]!)).toBe(rs[0]);
    expect(headRow(rs[1]!)).toBe(rs[0]);
    expect(headRow(null)).toBe(null);
  });
});

describe("딸린 줄 숨김은 한 곳(pager.ts tailRows·markRow)만", () => {
  it("CSS 가 바로 다음 줄 하나만 숨기는 규칙(off + tr.…)을 쓰지 않고, 쪽 나누기 코드가 딸린 줄을 따로 가리지 않는다", async () => {
    const fs = await import("node:" + "fs");
    const dir = new URL("./styles/", import.meta.url);
    for (const f of fs.readdirSync(dir)) {
      const css = fs.readFileSync(new URL(f, dir), "utf8");
      expect(css, f).not.toMatch(/(?:shut|more|ft)-off\s*\+/);
    }
    const tsFiles = (d = ""): string[] => fs.readdirSync(new URL(`./${d}`, import.meta.url)).flatMap((n: string) => /\.test\.ts$/.test(n) ? [] : n.endsWith(".ts") ? [d + n] : n.includes(".") ? [] : tsFiles(`${d}${n}/`));
    for (const f of tsFiles().filter((x) => x !== "pager.ts")) {
      const src = fs.readFileSync(new URL(`./${f}`, import.meta.url), "utf8");
      expect(src, f).not.toMatch(/classList\.contains\("(?:ev-row|xr)"\)/);
      expect(src, f).not.toMatch(/hasAttribute\("data-ft-row"\)/);
    }
  });
});
