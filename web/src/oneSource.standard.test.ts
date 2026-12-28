// 화면 부품 한 곳(2026-12-25 사용자 카드 「전부, 위험한 순서로」 4묶음): 찾기·짧은 날짜·파일 내려받기·점검 상태 이름을 화면마다 따로 만들지 않는다.
import { afterEach, describe, expect, it, vi } from "vitest";
import { mdDot, mdKo, mdPad, mdSlash } from "./calc/util";
import { MORE_OFF } from "./pager";
import { moreList, moreTable } from "./secTabs";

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
    const drawn: Record<string, string> = { "worklog/uiParts.ts": "worklog/projpick.ts", "worklog/pastPart.ts": "worklog/entryFacts.ts", "closing/valuesview.ts": "closing/values.ts" };   // 왼쪽은 찾기 칸만 그리고, 무엇이 맞는지는 오른쪽 파일이 본다
    const boxes = walk("").filter((f) => text(f).includes('type="search"')).map((f) => drawn[f] ?? f);
    expect(boxes.sort()).toEqual(["closing/values.ts", "report/filterTable.ts", "report/ownPage.ts", "worklog/digestPart.ts", "worklog/entryFacts.ts", "worklog/projpick.ts"]);
    for (const f of [...boxes, "shell.ts"]) expect(/import \{[^}]*hasWords[^}]*\} from "\.{1,2}\/find"/.test(text(f)), f).toBe(true);
    expect(hits("find.ts", /\.includes\((q|caseQ|query|norm\(q\)|q\.toLowerCase\(\))\)/)).toEqual([]);
  });
  it("낱말 나누기는 find.ts, 내려받기는 download.ts, 점검 상태 이름은 checkState.ts 만 한다", () => {
    expect(hits("find.ts", /toLowerCase\(\)\.split\(\/\\s/)).toEqual([]);
    expect(hits("download.ts", /createObjectURL/)).toEqual([]);
    expect(hits("checkState.ts", /unknown: "미확인"/)).toEqual([]);
  });
  it("불일치 점검 수는 calc/advice.ts openFails 만 센다: 화면마다 따로 세면 일부만 다시 보는 점검을 두 번 센다(사용자 카드 2026-12-28)", () => {
    const count = /\b(checks|cs|xs)\.filter\(\((\w+)\) => \2\.status === "fail"\)(\.length|;)|\bof\(\w+, "fail"\)/;
    for (const old of ['const f = checks.filter((c) => c.status === "fail").length, h', 'const fails = m.checks.filter((c) => c.status === "fail");', 'const bad = of(xs, "fail"), dunno']) expect(count.test(old)).toBe(true);
    expect(hits("calc/advice.ts", count)).toEqual([]);
  });
  it("근거 표(moreTable)는 휴대폰에서 15건 넘는 줄에만 표시를 붙인다", () => {
    const rows = Array.from({ length: 20 }, () => { const c = new Set<string>(); return { matches: () => false, nextElementSibling: null, classList: { contains: (x: string) => c.has(x), toggle: (x: string, on: boolean) => (on ? c.add(x) : c.delete(x)) } }; });
    const el = () => ({ append() {}, setAttribute() {}, addEventListener() {}, style: {}, dataset: {} });
    vi.stubGlobal("document", { createElement: el });
    moreTable({ tBodies: [{ rows, after() {} }], rows: [{ cells: [{ colSpan: 1 }] }], dataset: {} } as never);
    expect(rows.map((r) => r.classList.contains(MORE_OFF)).indexOf(true)).toBe(15);
  });
  it("목록의 머리줄(data-lead: 날짜·원래 건)은 15건에 세지 않고, 이어지는 줄이 숨으면 함께 숨는다", () => {
    const li = (lead: boolean) => { const c = new Set<string>(); return { matches: (q: string) => lead && q === "[data-lead]", nextElementSibling: null as unknown, classList: { contains: (x: string) => c.has(x), toggle: (x: string, on: boolean) => (on ? c.add(x) : c.delete(x)) } }; };
    const el = () => ({ append() {}, setAttribute() {}, addEventListener() {}, style: {}, dataset: {} });
    vi.stubGlobal("document", { createElement: el });
    const kids = [li(true), ...Array.from({ length: 15 }, () => li(false)), li(true), li(true), li(false)];
    kids.forEach((k, i) => { k.nextElementSibling = kids[i + 1] ?? null; });
    moreList({ children: kids, after() {} } as never);
    expect(kids.map((k) => k.classList.contains(MORE_OFF)).indexOf(true)).toBe(16);
    expect(kids.filter((k) => k.classList.contains(MORE_OFF))).toHaveLength(3);
  });
  it("표·목록을 쪽으로 나누는 길이 남아 있지 않다(사용자 카드 B안 2026-12-28: 표 안에서 이어 보기)", () => {
    expect(hits("", /ft-pager|data-ftp|data-tp=|cutPages|pageTable|pageList|pagerText|perPage|pg-off|PAGE_OFF/)).toEqual([]);
    const dir = new URL("styles/", src);
    for (const f of fs.readdirSync(dir)) expect(fs.readFileSync(new URL(f, dir), "utf8"), f).not.toMatch(/ft-pager|ft-pn|pg-off/);
  });
  it("휴대폰에서 보일 줄 수를 화면에서 따로 정하지 않는다", () => {
    expect(hits("pager.ts", /isNarrow\(\) \? \d/)).toEqual([]);
  });
  it("전표의 줄은 groupByVoucher 묶음에서 찾는다: 분개장 전체를 전표마다 다시 훑지 않는다", () => {
    const scan = /\.filter\(\((\w+)\) => (\1\.date === [\w.]+ && \1\.voucher === |\w+\.has\(voucherKey\(\1\)\))/;
    expect(scan.test("journal.filter((l) => vs.has(voucherKey(l)) && l.debit > 0)")).toBe(true);
    expect(hits("", scan)).toEqual([]);
  });
});
