// 긴 표 인쇄 = 모든 줄(전수 조사 묶음 8·Q9, 사용자 카드 2026-12-24): 화면에서만 숨기는 줄은 두 가지 표시(pager.ts SHUT_OFF = 접은 묶음, MORE_OFF = 휴대폰에서 아직 안 편 줄)뿐이고,
// 그 숨김은 화면(@media screen)에서만 듣는다. 거르기·찾기로 빠진 줄(ft-off)은 인쇄에도 빠진다.
// 예전: 찾기 표(filterTable)는 다른 쪽 줄과 거른 줄을 같은 ft-off 로 숨겨 인쇄에도 한 쪽만 나왔고, 근거 표(secTabs pageTable)는 줄마다 style.display 로 숨겼다.
import { describe, expect, it } from "vitest";
import { MORE_OFF, SHUT_OFF } from "./pager";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const read = (f: string) => fs.readFileSync(new URL(f, import.meta.url), "utf8");
const code = (f: string) => read(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const tsFiles = (d = ""): string[] => fs.readdirSync(new URL(d || "./", import.meta.url)).flatMap((n) => /\.test\.ts$/.test(n) ? [] : n.endsWith(".ts") ? [d + n] : n.includes(".") ? [] : tsFiles(`${d}${n}/`));

describe("긴 표 인쇄 = 모든 줄", () => {
  it("화면에서만 숨기는 표시는 shut-off·more-off 두 가지", () => {
    expect([SHUT_OFF, MORE_OFF]).toEqual(["shut-off", "more-off"]);
    // 가져오기만 하고 안 쓰는 것도 잡게, 주석을 뺀 코드에서 실제로 표시를 다는지 본다.
    for (const f of ["secTabs.ts", "report/filterTable.ts"]) expect(code(f), f).toMatch(/markRow\([^)]*MORE_OFF,/);
    expect(code("report/filterTable.ts")).toMatch(/markRow\([^)]*SHUT_OFF,/);   // 줄과 딸린 줄 모두(pager.ts markRow)
    expect(code("todoSheet.ts")).toMatch(/ftWrap\(/);   // 현황 「그 밖의 할 일」도 찾기 표 한 벌
    expect(read("secTabs.ts")).not.toMatch(/\.style\.display\s*=/);
  });
  it("접은 묶음은 화면에서만, 더 보기는 휴대폰 화면에서만 숨기고, 인쇄에서 숨기는 규칙은 없다", () => {
    const css = fs.readdirSync(new URL("styles/", import.meta.url)).filter((f) => f.endsWith(".css")).map((f) => read(`styles/${f}`)).join("\n");
    expect(css).toMatch(/@media screen\s*\{\s*\.shut-off\s*[,{][^}]*display:\s*none !important;/);
    expect(css).toMatch(/@media screen and \(max-width: 860px\)\s*\{\s*\.more-off\s*\{\s*display:\s*none !important;/);
    // 이 표시를 숨기는 규칙은 모두 @media screen 안
    const outside = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media screen(?: and \(max-width: 860px\))?\s*\{[^{}]*(\{[^{}]*\}[^{}]*)*\}/g, "");
    expect(outside).not.toMatch(/shut-off|more-off/);
    // 인쇄에서 줄을 억지로 다 보이는 사본 규칙 없음(거른 줄까지 나옴): 예전 비용표 「.cost-t tbody tr { display: table-row }」
    expect(css).not.toMatch(/tbody tr\s*\{\s*display:\s*table-row/);
  });
  it("화면 전용 표시를 화면 전체에서 쓸어 지우는 코드·옮긴 표의 흔적을 따로 빼는 사본이 없다", () => {
    const bad: string[] = [];
    for (const f of tsFiles()) {
      const c = code(f);
      if (/querySelectorAll(?:<\w+>)?\([`"']\.(?:\$\{(?:SHUT|MORE)_OFF\}|shut-off|more-off)/.test(c)) bad.push(`${f}: 화면 전용 표시 쓸어 지우기`);
      if (f !== "pager.ts" && /\/ style="\[\^"\]\*"\//.test(c)) bad.push(`${f}: style 빼기 사본(pager.ts unpagedHtml 을 씀)`);
    }
    expect(bad).toEqual([]);
  });
});
