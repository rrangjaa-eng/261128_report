// 세 해에 걸친 프로젝트(사용자 카드 2026-12-28 「함께 고치기」): 모은 자료에서 화면 모델까지, 프로젝트를 세는 자리마다 재작년 장부가 함께 들어가는지.
import { describe, expect, it } from "vitest";
import type { Captures } from "../localstore";
import { ledgerProfit } from "./derive";
import { buildOwn } from "./fromCalc";
import raw from "./fromCalc.ts?raw";
import { caps, j } from "./judge.test.data";
import { auditAll } from "./selfaudit";

const at = "2026-12-01T00:00:00Z", P1 = "[W1][P1] 행사";
const book = (rows: ReturnType<typeof j>[]) => ({ label: "분개장", parts: { a: { at, rows } } });
const pair = (d: string, no: string, dr: [string, string, string], cr: [string, string, string], amt: number) =>
  [j(d, no, "1", dr[0], dr[1], amt, 0, "1", "A", dr[2]), j(d, no, "2", cr[0], cr[1], 0, amt, "1", "A", cr[2])];
const CASH: [string, string, string] = ["10300", "보통예금", ""];
/** 재작년: 매출 100 · 원가 40 · 선수금 60 · 선급금 20(모두 P1). 작년: 원가 10. */
const older = [...pair("20241210", "1", ["10800", "외상매출금", P1], ["40100", "용역매출", P1], 100), ...pair("20241211", "2", ["45500", "외주용역비", P1], CASH, 40),
  ...pair("20241212", "3", CASH, ["25900", "선수금", P1], 60), ...pair("20241213", "4", ["13100", "선급금", P1], CASH, 20)];
const make = (edit: (c: Captures) => void = () => {}) => {
  const c = caps();
  Object.assign(c.intranet_projects!.parts.p!.rows[0] as object, { 견적금액: "1000", 사장님승인: "승인완료", 팀장승인: "승인완료" });
  c.wehago_opening!.parts.bsflist_01!.rows.push({ cd_acctit: "25900", nm_acctit: "선수금", mn_amt: 60 }, { cd_acctit: "13100", nm_acctit: "선급금", mn_amt: 20 });
  c.wehago_journal_prev = book(pair("20251210", "1", ["45500", "외주용역비", P1], CASH, 10)) as never;
  c.wehago_journal_prev2 = book(older) as never;
  edit(c); return c;
};
const model = (edit?: (c: Captures) => void) => buildOwn(make(edit), "20261201", { minCash: null })!.model;

describe("재작년 장부가 프로젝트를 세는 자리마다 들어간다", () => {
  it("「전체 표」의 근거 전표 합 = 장부 매출 − 장부 원가(앞선 해 포함)", () => {
    const m = model(), p = m.projects.find((x) => x.id === "P1")!, ev = m.evidence["proj-P1"]!;
    expect(p.prior).toMatchObject({ revenue: 100, cost: 50 });
    expect(ev.reduce((a, l) => a + l.amount, 0)).toBe(ledgerProfit(p));
    expect(ev.map((l) => l.date)).toEqual(expect.arrayContaining(["2024-12-10", "2024-12-11", "2025-12-10"]));
    expect(auditAll(make(), "20261201")!.find((x) => x.rule.startsWith("근거 전표 합 = 매출 − 원가"))!.status).toBe("통과");
  });
  it("재작년에 받은 선수금도 어느 행사 것인지 알아 그 행사에 낸 선급금을 뺀다", () => {
    expect(model().usable!.advance).toMatchObject({ total: 60, prepaid: 20 });
  });
  it("재작년에 낸 선급금은 묻는 줄의 근거 표에 전표가 보이고, 「작년에서 넘어온 선급금」으로 또 묻지 않는다", () => {
    const m = model();
    expect(JSON.stringify(m.judged)).not.toContain("prepaid-carried"); expect(JSON.stringify(m)).toContain("2024-12-13");
  });
  it("예전 계산서와 견줄 때 재작년 매출까지 더한다", () => {
    const old = (c: Captures) => { c.wehago_journal!.parts.a!.rows.push(...pair("20261120", "8", ["10800", "외상매출금", "[W1][Z9] 예전"], ["40100", "용역매출", "[W1][Z9] 예전"], 5));
      (c.wehago_journal_prev2!.parts.a!.rows as unknown[]).push(...pair("20241220", "9", ["10800", "외상매출금", "[W1][Z9] 예전"], ["40100", "용역매출", "[W1][Z9] 예전"], 95));
      c.upload_old_projects = { label: "x", parts: { a: { at, rows: [{ 행사명: "[Z9] 예전", 견적금액: "100", 실행가: "1", 행사일: "2026-01-01", 계산서: "100" }] } } } as never; };
    expect(JSON.stringify(model(old).checks)).not.toContain("장부 매출과 예전 계산서 금액이 다름");
  });
  it("재작년 분개장이 없으면 없다고 알린다", () => {
    expect(model().invoiceGap).toMatchObject({ noPrev: false, noPrev2: false });
    expect(model((c) => { delete c.wehago_journal_prev2; }).invoiceGap).toMatchObject({ noPrev: false, noPrev2: true });
  });
});

// 근원: 앞선 해 줄을 쓰는 자리마다 그 자리에서 따로 이어 붙여 재작년이 든 곳과 빠진 곳이 생겼다. 이어 붙이는 곳을 이름 붙인 두 목록 한 곳으로 묶는다.
it("fromCalc 는 앞선 해 줄을 그 자리에서 이어 붙이지 않고 allYears(세 해)·bothYears(작년 + 올해)에서 고른다", () => {
  const src = raw.split("\n").filter((l) => /\.\.\.\(?(prev2?\.lines|older)\b/.test(l));
  expect(src.map((l) => l.trim().split(" ")[1])).toEqual(["older", "allYears", "bothYears"]);
});
