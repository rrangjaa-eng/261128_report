import { describe, expect, it } from "vitest";
import { DOC_LINES } from "./docs/sheet";
import { hasWords } from "./find";
import { screenItems } from "./findScreens";
import { findHits, MENUS } from "./shell";

// 2026-12-29 E-16: 화면에 적힌 말로 찾으면 나온다. 이름은 메뉴 표(MENUS)·서류 표(DOC_LINES)에서 가져온다.
const xs = screenItems(), titles = (q: string) => findHits(xs, q, 12).map((x) => x.title);

describe("찾기: 화면", () => {
  it("메뉴와 부분 단추에 적힌 이름이 빠짐없이 나온다", () => {
    for (const m of MENUS) {
      expect(findHits(xs, m.name, 30).length, m.name).toBeGreaterThan(0);
      for (const p of m.parts) expect(findHits(xs, `${m.name} ${p.name}`, 30).map((x) => x.hash), `${m.name} ${p.name}`).toContain(`#${p.go}`);
    }
  });
  it("같은 주소가 두 번 나오지 않는다", () => { const hs = xs.filter((x) => x.kind === "화면").map((x) => x.hash); expect(new Set(hs).size).toBe(hs.length); });
  it("서류 아홉 가지를 이름으로 찾는다", () => { for (const d of DOC_LINES) expect(findHits(xs, d.name)[0], d.name).toMatchObject({ title: d.name, hash: "#data/docs" }); });
  it("비슷한 말로도 나온다", () => {
    expect(titles("미수")).toEqual(expect.arrayContaining(["입금 예정", "거래처"]));
    expect(titles("인쇄")).toEqual(expect.arrayContaining(["대표 주간 보고", "월별 손익"]));
    expect(titles("이체")).toContain("대량이체 파일");
  });
  it("첫소리로도 찾는다(ㅈㄱ)", () => {
    expect(titles("ㅈㄱ")).toContain("자금 · 주별 예상");
    expect(hasWords("자금", "ㅈㄱ")).toBe(true);
    expect(hasWords("현황", "ㅈㄱ")).toBe(false);
  });
});
it("비슷한 말로 맞은 화면이 이름에 그 말이 든 거래처 여럿에 밀리지 않는다(인쇄)", () => {
  const trades = Array.from({ length: 20 }, (_, i) => ({ kind: "거래처", title: `가나인쇄${i}`, hash: "#results/clients" }));
  expect(findHits([...screenItems(), ...trades], "인쇄", 12).map((x) => x.title)).toContain("대표 주간 보고");
});
