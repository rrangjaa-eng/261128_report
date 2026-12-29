// 손익·세금 네 화면의 인쇄(시안 승인 2026-12-28): 고를 것 목록과 종이 한 장의 글. 화면 표를 읽어 쪽으로 나누는 일은 e2e/run.mjs 가 본다.
import { describe, expect, it } from "vitest";
import { ALL_IDS, GROUPS, paperTable, presetOf, sheetHtml } from "./printpick";
import type { PaperTable } from "./readTable";
import { MENUS } from "./shell";
import { PARTS } from "./closing/view";

const t: PaperTable = { title: "손익계산서", unit: true, cols: [{ name: "연말 예상", x: false }, { name: "근거", x: true }], rows: [{ name: "매출 <A>", kind: "h", cells: ["1,000", "—"] }, { name: "세전이익", kind: "f", cells: ["-200", "법"] }] };

describe("인쇄 창", () => {
  it("고를 것은 손익 둘·결산·세금 일곱·경영 살핌이고, 이름은 메뉴·서류 이름 그대로", () => {
    const parts = MENUS.find((m) => m.name === "손익·세금")!.parts.map((p) => p.name);
    expect(GROUPS.map((g) => g.name)).toEqual(["손익", "결산·세금", "살핌"]);
    expect(GROUPS[1]!.items.map((i) => i.name)).toEqual(PARTS.map(([, n]) => n));
    for (const i of [...GROUPS[0]!.items, ...GROUPS[2]!.items]) expect(parts).toContain(i.name);
    expect(ALL_IDS).toHaveLength(10);
  });
  it("「지금 보는 것만」·「전부」는 지금 고른 것이 그와 같을 때만 눌린 표시", () => {
    expect(presetOf(["tax"], "tax")).toBe("one");
    expect(presetOf(["law"], "tax")).toBeNull();
    expect(presetOf(ALL_IDS, "tax")).toBe("all");
    expect(presetOf([], "tax")).toBeNull();
  });
});

describe("종이", () => {
  it("표는 이름·칸·줄 종류를 그대로 적고, 글은 바꿔 쓰지 않게 막는다", () => {
    const h = paperTable(t);
    expect(h).toContain("매출 &lt;A&gt;");
    expect(h).toContain('<tr class="h">');
    expect(h).toContain('<tr class="f">');
    expect(h).toContain('<td class="n">1,000</td>');
    expect(h).toContain('<td class="x">—</td>');
  });
  it("줄이 없는 표는 화면의 안내 한 줄을 온 칸에 적는다(빈 칸으로 두면 빠뜨린 것처럼 보인다)", () => {
    expect(paperTable({ ...t, rows: [{ name: "표에 적을 줄이 없습니다.", kind: "", cells: [] }] })).toContain('<td colspan="3">표에 적을 줄이 없습니다.</td>');
  });
  it("표가 하나면 표 이름을 되풀이하지 않고, 둘이면 표마다 이름을 적는다", () => {
    const one = sheetHtml({ name: "비용표", est: false, tables: [{ ...t, title: "12월 비용" }] }, "2026-12-28");
    expect(one).toContain("<h1>비용표</h1>");
    expect(one).toContain("2026-12-28 기준");
    expect(one).toContain("단위: 원");
    expect(one).not.toContain("세무사 확인 전");
    const two = sheetHtml({ name: "법인세", est: true, tables: [t, { ...t, title: "법인세 계산서" }] }, "2026-12-28");
    expect(two).toContain("<h2>손익계산서</h2>");
    expect(two).toContain("<h2>법인세 계산서</h2>");
    expect(two).toContain("세무사 확인 전 예상 금액");
  });
  it("숫자 칸이 여섯을 넘는 표만 가로 종이", () => {
    const wide = { ...t, cols: Array.from({ length: 7 }, (_, i) => ({ name: `${i}월`, x: false })) };
    expect(sheetHtml({ name: "비용표", est: false, tables: [wide] }, "2026-12-28")).toContain("paper-a4 paper-wide");
    expect(sheetHtml({ name: "비용표", est: false, tables: [t] }, "2026-12-28")).not.toContain("paper-wide");
  });
});
