// 대표 보고 손익 = 장부에 넣은 그해 전표 전부(기준일 뒤 날짜로 미리 넣은 것도, 사용자 카드 2026-12-17 「대표 보고도 전표 전부로」).
// 통장 잔액·앞으로의 예상은 오늘(기준일) 그대로. 위하고 시산표 대조는 시산표 날짜(오늘)의 손익으로.
import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import type { Captures } from "../localstore";

const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number) =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, nm_project: "", nm_dept: "", nm_remark: "" });
const t = (cd: string, nm: string, llp: number, rrp: number) => ({ cd_acctit: cd, nm_acctitpr: nm, llp, rrp });
const caps = (y: number): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
    j(`${y}1105`, "1", "1", "10300", "보통예금", 100_000, 0), j(`${y}1105`, "1", "2", "40100", "용역매출", 0, 100_000),
    j(`${y}1210`, "2", "3", "83100", "지급수수료", 10_000, 0), j(`${y}1210`, "2", "4", "10300", "보통예금", 0, 10_000),
    // 오늘(12/17) 뒤 날짜로 미리 넣은 전표: 비용 5,000(미지급비용), 이자 300(통장에서 12/21 나갈 것)
    j(`${y}1218`, "1", "5", "80600", "퇴직급여", 5_000, 0), j(`${y}1218`, "1", "6", "26200", "미지급비용", 0, 5_000),
    j(`${y}1221`, "1", "7", "93100", "이자비용", 300, 0), j(`${y}1221`, "1", "8", "10300", "보통예금", 0, 300),
    // 감가상각비 2,000(판관비, 묶음 7: 비용에 들고 「그중 감가상각비」로만 따로 보임)
    j(`${y}1130`, "3", "9", "81800", "감가상각비", 2_000, 0), j(`${y}1130`, "3", "10", "20900", "감가상각누계액", 0, 2_000),
  ] as never[] } } },
  wehago_trial_balance: { label: "시산표", parts: { a: { at: "x", info: { 기준일: `${y}-12-17` }, rows: [
    t("10300", "보통예금", 90_000, 0), t("40100", "용역매출", 0, 100_000), t("83100", "지급수수료", 10_000, 0),
    t("81800", "감가상각비", 2_000, 0), t("20900", "감가상각누계액", 0, 2_000),
  ] as never[] } } },
} as unknown as Captures);

describe("대표 보고 손익 = 넣은 올해 전표 전부", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    const d = buildOwn(caps(y), `${y}1217`, { minCash: null })!;
    const p = d.model.profit.ytd;
    it(`${y}: 올해 누계에 12/18·12/21 날짜 전표가 든다`, () => {
      expect(p.revenue).toBe(100_000);
      expect(p.cost).toBe(10_000 + 5_000 + 2_000);   // 감가상각비 포함
      expect(p.depreciation).toBe(2_000);
      expect(p.nonOpExpense).toBe(300);
      expect(d.model.plMonths.reduce((s, m) => s + m.cost, 0)).toBe(p.cost);
    });
    it(`${y}: 통장 잔액은 오늘 그대로(12/21 이자 출금을 미리 빼지 않음)`, () => {
      expect(d.model.fourWeeks.opening).toBe(90_000);
    });
    it(`${y}: 위하고 시산표 대조는 시산표 날짜의 손익으로 맞춰 본다`, () => {
      expect(d.model.profit.recon?.asOf).toBe(`${y}-12-17`);
      expect(d.model.profit.recon?.rows.every((r) => r.trial === r.report)).toBe(true);
    });
  }
});

describe("기준일 다음 달 날짜로 미리 넣은 전표: 그 달은 손익 달 표에 나오되 끝나지 않은 달", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    it(`${y}: 11/17 기준, 12/18 전표 → 12월 줄은 잠정, 당월 이익 표는 11월`, () => {
      const c = caps(y);
      (c.wehago_trial_balance!.parts.a as { info: Record<string, string> }).info.기준일 = `${y}-11-17`;
      const rows = (c.wehago_journal!.parts.a!.rows as { da_date: string }[]).filter((r) => r.da_date !== `${y}1210` && r.da_date !== `${y}1221`);
      c.wehago_journal!.parts.a!.rows = rows as never[];
      const d = buildOwn(c, `${y}1117`, { minCash: null })!;
      const dec = d.model.plMonths.find((m) => m.month === `${y}-12`)!;
      expect(dec.cost).toBe(5_000);
      expect(dec.provisional).toBe(true);
      expect(d.model.profit.month.label).toBe("11월");
    });
  }
});

describe("장부를 받은 날과 자금계획을 받은 날(2026-12-24 전수 조사)", () => {
  const at = (book: string, plan: string): Captures => {
    const c = caps(2026) as unknown as Record<string, { label: string; parts: Record<string, { at: string; rows: never[]; info?: Record<string, string> }> }>;
    c.wehago_journal!.parts.a!.at = book; c.wehago_trial_balance!.parts.a!.at = book;
    c.wehago_plan_detail = { label: "자금계획", parts: { a: { at: plan, rows: [] } } };
    return c as unknown as Captures;
  };
  it("12/17 에 받은 장부를 12/31 에 열어도 12/21 날짜 전표까지 받은 것으로 보지 않는다", () => {
    const d = buildOwn(at("2026-12-17T01:00:00Z", "2026-12-17T01:00:00Z"), "20261231", { minCash: null })!;
    expect(d.model.asOf).toBe("2026-12-17");
    expect(d.model.fourWeeks.opening).toBe(90_000);
    expect(d.missing.join(" ")).not.toContain("자금계획은 12월");
  });
  it("받은 날이 다르면 한 줄로 알린다", () => {
    expect(buildOwn(at("2026-12-17T01:00:00Z", "2026-12-10T01:00:00Z"), "20261217", { minCash: null })!.missing.join(" ")).toContain("장부는 12월 17일, 자금계획은 12월 10일");
  });
});
