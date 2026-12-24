// 쪽 나눈 표 인쇄 = 모든 줄(전수 조사 묶음 8·Q9, 사용자 카드 2026-12-24): 화면에서 다른 쪽 줄은 한 가지 표시(pager.ts PAGE_OFF = pg-off)로만 숨기고,
// 그 숨김은 화면(@media screen)에서만 듣는다. 거르기·찾기로 빠진 줄(ft-off)은 인쇄에도 빠진다.
// 예전: 찾기 표(filterTable)는 다른 쪽 줄과 거른 줄을 같은 ft-off 로 숨겨 인쇄에도 한 쪽만 나왔고, 근거 표(secTabs pageTable)는 줄마다 style.display 로 숨겼다.
import { describe, expect, it } from "vitest";
import { PAGE_OFF } from "./pager";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const read = (f: string) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const tsFiles = (d = ""): string[] => fs.readdirSync(new URL(d || "./", import.meta.url)).flatMap((n) => /\.test\.ts$/.test(n) ? [] : n.endsWith(".ts") ? [d + n] : n.includes(".") ? [] : tsFiles(`${d}${n}/`));

describe("쪽 표 인쇄 = 모든 줄", () => {
  it("다른 쪽 줄 숨김은 pg-off 한 가지", () => {
    expect(PAGE_OFF).toBe("pg-off");
    // 가져오기만 하고 안 쓰는 것도 잡게, 주석을 뺀 코드에서 실제로 표시를 다는지 본다.
    for (const f of ["secTabs.ts", "report/filterTable.ts"]) expect(code(f), f).toMatch(/markRow\([^)]*PAGE_OFF,/);   // 줄과 딸린 줄 모두(pager.ts markRow)
    expect(code("today.ts")).toMatch(/class="\$\{PAGE_OFF\}"/);
    // 결산 묶음은 자기가 단 표시만 기억해 지운다(안쪽 목록 쪽 나누기 표시를 지우지 않게, Codex PR 345).
    expect(code("closing/blockPager.ts")).toMatch(/pageMarks\(\)/);
    expect(read("secTabs.ts")).not.toMatch(/\.style\.display\s*=/);
    expect(read("closing/blockPager.ts")).not.toMatch(/data-pg-off/);
  });
  it("pg-off 는 화면에서만 숨기고, 인쇄에서 숨기는 규칙은 없다", () => {
    const css = fs.readdirSync(new URL("styles/", import.meta.url)).filter((f) => f.endsWith(".css")).map((f) => read(`styles/${f}`)).join("\n");
    expect(css).toMatch(/@media screen\s*\{\s*\.pg-off\s*[,{][^}]*display:\s*none !important;/);
    // pg-off 를 숨기는 규칙은 모두 @media screen 안
    const outside = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media screen\s*\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "");
    expect(outside).not.toMatch(/pg-off/);
    // 인쇄에서 줄을 억지로 다 보이는 사본 규칙 없음(거른 줄까지 나옴): 예전 비용표 「.cost-t tbody tr { display: table-row }」
    expect(css).not.toMatch(/tbody tr\s*\{\s*display:\s*table-row/);
  });
  it("pg-off 를 화면 전체에서 쓸어 지우는 코드·옮긴 표의 쪽 흔적을 따로 빼는 사본이 없다", () => {
    const bad: string[] = [];
    for (const f of tsFiles()) {
      const c = code(f);
      if (/querySelectorAll\(`\.\$\{PAGE_OFF\}`\)|querySelectorAll\(["']\.pg-off["']\)/.test(c)) bad.push(`${f}: pg-off 쓸어 지우기`);
      if (f !== "pager.ts" && /\/ style="\[\^"\]\*"\//.test(c)) bad.push(`${f}: style 빼기 사본(pager.ts unpagedHtml 을 씀)`);
    }
    expect(bad).toEqual([]);
  });
});
