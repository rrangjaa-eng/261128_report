// 화면 부품 한 곳(2026-12-25 사용자 카드 「전부, 위험한 순서로」 4묶음): 찾기·짧은 날짜·파일 내려받기·점검 상태 이름을 화면마다 따로 만들지 않는다.
import { afterEach, describe, expect, it, vi } from "vitest";
import { mdDot, mdKo, mdPad, mdSlash } from "./calc/util";
import { PAGE_OFF, perPage } from "./pager";
import { pageTable } from "./secTabs";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const src = new URL("./", import.meta.url);
const walk = (d: string): string[] => fs.readdirSync(new URL(d, src)).flatMap((f) =>
  f.endsWith(".ts") ? (f.endsWith(".test.ts") ? [] : [`${d}${f}`]) : /^[\w-]+$/.test(f) ? walk(`${d}${f}/`) : []);
const hits = (home: string, re: RegExp) => walk("").filter((f) => f !== home).flatMap((f) => fs.readFileSync(new URL(f, src), "utf8").split("\n")
  .map((l, i) => (re.test(l) ? `${f}:${i + 1}` : "")).filter(Boolean));

describe("화면 부품 한 곳", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("짧은 날짜 네 꼴은 두 날짜 꼴을 모두 받는다", () => {
    for (const d of ["20261205", "2026-12-05"]) expect([mdSlash(d), mdPad(d), mdKo(d), mdDot(d)]).toEqual(["12/5", "12/05", "12월 5일", "12. 5."]);
  });
  it("짧은 날짜(월·일만)를 calc/util.ts 밖에서 잘라 만들지 않는다: 함수든 문장 속이든", () => {
    const cut = /slice\((4, ?6|5, ?7)\)\)?\}(\/|월 |\. )\$\{(\+|Number\()?[\w$.!?]+\.slice\((6|8)\b/;
    for (const old of ["`${+k.slice(4, 6)}. ${+k.slice(6, 8)}. 1번`", "`${pd.slice(5, 7)}/${pd.slice(8, 10)}`", "`${Number(x.date.slice(4, 6))}월 ${Number(x.date.slice(6, 8))}일`"]) expect(cut.test(old)).toBe(true);
    expect(hits("calc/util.ts", cut)).toEqual([]);
  });
  it("찾기 칸이 있는 파일은 find.ts 로 찾고, 찾는 말을 통째로 견주지 않는다", () => {
    const text = (f: string) => fs.readFileSync(new URL(f, src), "utf8");
    const boxes = walk("").filter((f) => text(f).includes('type="search"')).map((f) => (f === "worklog/uiParts.ts" ? "worklog/projpick.ts" : f));   // uiParts 는 칸만 그리고 찾기는 projpick
    expect(boxes.sort()).toEqual(["costs/ui.ts", "report/filterTable.ts", "report/ownPage.ts", "worklog/projpick.ts", "worklog/ui.ts"]);
    for (const f of [...boxes, "shell.ts"]) expect(/import \{[^}]*hasWords[^}]*\} from "\.{1,2}\/find"/.test(text(f)), f).toBe(true);
    expect(hits("find.ts", /\.includes\((q|caseQ|query|norm\(q\)|q\.toLowerCase\(\))\)/)).toEqual([]);
  });
  it("비용표 찾기: 낱말 순서·대소문자를 가리지 않는다", async () => {
    vi.stubGlobal("window", { addEventListener() {} });
    const { buildCostTable } = await import("./costs/table"), { normalizeJournal } = await import("./calc/journal"), { renderCosts } = await import("./costs/ui");
    const row = (cd_acctit: string, nm_acctit: string, n: number) => ({ da_date: "20260105", no_acct: "1", sq_acttax2: n, cd_acctit, nm_acctit, mn_bungae1: 1000, mn_bungae2: 0, nm_dept: "[0002]기획1팀" });
    const t = buildCostTable(normalizeJournal([row("63300", "행사외주비 AV(도)", 1), row("80200", "직원급여(판)", 2)]).lines, { year: "2026", from: 1, to: 1 });
    const html = renderCosts(t, { year: "2026", from: 1, to: 1, dept: null, q: "av 외주비", subs: false, sort: "code", dir: 1, ev: null } as never, { depts: [], years: ["2026"], today: "20260110", book: "20260105", trial: null, lines: [] });
    expect(html).toContain("행사외주비 AV"); expect(html).not.toContain("직원급여");
  });
  it("낱말 나누기는 find.ts, 내려받기는 download.ts, 점검 상태 이름은 checkState.ts 만 한다", () => {
    expect(hits("find.ts", /toLowerCase\(\)\.split\(\/\\s/)).toEqual([]);
    expect(hits("download.ts", /createObjectURL/)).toEqual([]);
    expect(hits("checkState.ts", /unknown: "미확인"/)).toEqual([]);
  });
  it("휴대폰 표는 한 쪽 15줄(사용자 2026-12-04), 표가 정한 상한이 더 작으면 상한", () => {
    expect([perPage(true, Infinity, 12), perPage(true, 6, 6), perPage(false, Infinity, 12), perPage(false, 10, 12)]).toEqual([15, 6, 12, 10]);
  });
  it("근거 표(pageTable)도 휴대폰에서 15줄, fixed 표는 정한 줄 수", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    vi.stubGlobal("document", { createElement: () => ({ setAttribute() {}, querySelector: () => ({}), querySelectorAll: () => [], addEventListener() {} }) });
    const shown = (n: number, pc: number, opt: { fixed?: boolean }) => {
      const rows = Array.from({ length: n }, () => { const c = new Set<string>(); return { matches: () => false, nextElementSibling: null, classList: { contains: (x: string) => c.has(x), toggle: (x: string, on: boolean) => (on ? c.add(x) : c.delete(x)) } }; });
      pageTable({ tBodies: [{ rows }], dataset: {}, closest: () => null, after() {} } as never, pc, opt);
      return rows.filter((r) => !r.classList.contains(PAGE_OFF)).length;
    };
    expect([shown(20, 10, {}), shown(20, 6, { fixed: true })]).toEqual([15, 6]);
  });
  it("휴대폰 줄 수를 화면에서 따로 정하지 않는다(카드 목록 pageList 하나만 예외)", () => {
    expect(hits("pager.ts", /isNarrow\(\) \? \d/).length).toBe(1);
  });
  it("전표의 줄은 groupByVoucher 묶음에서 찾는다: 분개장 전체를 전표마다 다시 훑지 않는다", () => {
    const scan = /\.filter\(\((\w+)\) => (\1\.date === [\w.]+ && \1\.voucher === |\w+\.has\(voucherKey\(\1\)\))/;
    expect(scan.test("journal.filter((l) => vs.has(voucherKey(l)) && l.debit > 0)")).toBe(true);
    expect(hits("", scan)).toEqual([]);
  });
});
