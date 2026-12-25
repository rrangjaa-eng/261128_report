// 금요일 당일 = 이번 지급일(사용자 카드 2026-12-17). 장부가 금요일까지 들어와 있어도 그날 아직 남은 자금계획 지급은
// 「이번 금요일 출금」으로 보고, 4주 잔액에서도 한 번 빠진다(다음 주로 넘기지 않음). 대량이체(transfer)와 같은 날.
import { describe, it, expect } from "vitest";
import type { Captures } from "../localstore";
import { buildOwn } from "./fromCalc";
import { projectFourWeeks } from "./derive";
import { payDayFrom } from "../calc/bizday";
import { thisWeekFriday } from "../calc/inflow";
import { renderCeoWeek } from "./docs";
import { renderMgmtWeek } from "./mgmtDocs";
import { weekRows } from "./proofs";
import { collectFigures } from "./format";

const at = "2026-12-11T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: "", nm_remark: "" });
// 손숫자(실제 금액 아님). 장부 마지막 날 = 12-11(금).
const caps = (): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261211", "4", "7", "83100", "지급수수료", 1, 0, "2", "B"), j("20261211", "4", "8", "10300", "보통예금", 0, 1, "9", "가은행"),
  ] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 999, rrp: 0 }], info: { 기준일: "20261211" } } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [
    { date: "20261211", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "3", nm_trade: "C", mn_fplan: "300" },
    { date: "20261218", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "4", nm_trade: "D", mn_fplan: "50" },
  ] } } },
} as Captures);

describe("금요일 당일 = 이번 지급일", () => {
  it("지급일 고르기 한 곳: 금요일은 그날, 토요일은 다음 주 금요일, 공휴일 금요일은 그 전 영업일", () => {
    expect(payDayFrom("20261211")).toBe("20261211");
    expect(payDayFrom("20261212")).toBe("20261218");
    expect(payDayFrom("20261223")).toBe("20261224");   // 12-25(금) 공휴일 → 12-24(목)
    expect(payDayFrom("20261224")).toBe("20261224");
    expect(thisWeekFriday("20261211")).toBe("20261218");   // 예상(어림) 날짜는 장부 다음 날부터
  });
  it("장부가 금요일까지 있어도 그날 남은 자금계획 지급은 이번 금요일 출금, 4주 잔액에서 한 번 빠짐", () => {
    const m = buildOwn(caps(), "20261211", { minCash: null, loanDue: null, loanState: null } as never)!.model;
    expect(m.fourWeeks.payDate).toBe("2026-12-11");
    expect(m.payouts.map((p) => [p.client, p.amount])).toEqual([["C", 300]]);
    expect(m.fourWeeks.expected.some((e) => e.amount === 300)).toBe(false);   // 「예정일 지남」으로 다음 주에 또 넣지 않음
    const pj = projectFourWeeks(m.fourWeeks, m.payouts);
    expect(pj.payTotal).toBe(300);
    expect(pj.weeks.at(-1)!.end).toBe(999 - 300 - 50);
  });
  it("다음 날(토)에 보면 다음 주 금요일이 지급일, 금요일에 못 낸 줄은 「예정일 지남」 예상으로", () => {
    const m = buildOwn(caps(), "20261212", { minCash: null, loanDue: null, loanState: null } as never)!.model;
    expect(m.fourWeeks.payDate).toBe("2026-12-18");
    expect(m.payouts.map((p) => [p.client, p.amount])).toEqual([["D", 50]]);
    expect(m.fourWeeks.expected.filter((e) => e.amount === 300).map((e) => e.date)).toEqual(["2026-12-18"]);
  });
  it("금요일 당일: 경영관리 보고 4주 근거·주 서랍 건별 줄이 대표 보고 4주 표와 같은 값(금요일 출금은 4주 첫날에)", () => {
    const m = buildOwn(caps(), "20261211", { minCash: 800, loanDue: null, loanState: null } as never)!.model;
    const st = { added: new Set<string>() };
    const pj = projectFourWeeks(m.fourWeeks, m.payouts);
    const d = renderMgmtWeek(m, st, { ceo: collectFigures(() => renderCeoWeek(m, st)).figs, edits: [], missing: [] });
    expect(d.rec.filter((r) => !r.ok).map((r) => [r.ref, r.ceo, r.mgmt])).toEqual([]);
    expect(d.rec.some((r) => r.ref === "fw-low")).toBe(true);
    pj.weeks.forEach((w, i) => {
      const rs = weekRows(m, st, w).filter((r) => !r.rough);
      expect(rs.filter((r) => r.sign === "−").reduce((a, r) => a + r.amount, 0), `주 ${i}`).toBe(w.out);
      expect(rs.filter((r) => r.sign === "+").reduce((a, r) => a + r.amount, 0), `주 ${i}`).toBe(w.in);
    });
    expect(weekRows(m, st, pj.weeks[0]!).some((r) => r.pay && r.amount === 300)).toBe(true);
  });
  it("금요일 당일인데 그 자금계획 지급이 장부에 이미 나갔으면 금요일 출금에도 4주 잔액에도 넣지 않음", () => {
    const c = caps();
    // C 미지급금: 12-01 매입 300(원전표 2026120101) → 12-11 지급 300(잔액 0). 자금계획 줄 비고에 원전표.
    (c.wehago_journal!.parts.a!.rows as unknown[]).push(
      j("20261201", "1", "11", "83100", "지급수수료", 300, 0), j("20261201", "1", "12", "25300", "미지급금", 0, 300, "3", "C"),
      j("20261211", "5", "13", "25300", "미지급금", 300, 0, "3", "C"), j("20261211", "5", "14", "10300", "보통예금", 0, 300, "9", "가은행"));
    (c.wehago_plan_detail!.parts["date=202612&cd_fitem=1"]!.rows[0] as Record<string, string>).rmk_fplan = "매입 - 0000000003-2026120101-[지급예정일:2026.12.11]-";
    const m = buildOwn(c, "20261211", { minCash: null, loanDue: null, loanState: null } as never)!.model;
    expect(m.payouts.map((p) => p.client)).toEqual([]);
    expect(projectFourWeeks(m.fourWeeks, m.payouts).payTotal).toBe(0);
  });
  it("공휴일 앞 목요일 당일(12-24, 12-25 금 공휴일)도 그날이 지급일", () => {
    const c = caps();
    const rows = c.wehago_plan_detail!.parts["date=202612&cd_fitem=1"]!.rows as Record<string, string>[];
    rows.push({ date: "20261224", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "5", nm_trade: "E", mn_fplan: "70" });
    (c.wehago_journal!.parts.a!.rows as unknown[]).push(j("20261224", "6", "21", "83100", "지급수수료", 1, 0, "2", "B"), j("20261224", "6", "22", "10300", "보통예금", 0, 1, "9", "가은행"));
    (c.wehago_trial_balance!.parts.t as { info: Record<string, string> }).info["기준일"] = "20261224";
    const m = buildOwn(c, "20261224", { minCash: null, loanDue: null, loanState: null } as never)!.model;
    expect(m.fourWeeks.payDate).toBe("2026-12-24");
    expect(m.payouts.map((p) => [p.client, p.amount])).toEqual([["E", 70]]);
  });
  it("금요일에 자금계획 입금이 있으면 주 「크게 움직이는 것」에도 나옴(빼는 건 금요일 출금 줄만, weekRows 와 같은 규칙)", () => {
    const c = caps();
    (c.wehago_plan_detail!.parts["date=202612&cd_fitem=1"]!.rows as Record<string, string>[]).push({ date: "20261218", yn_inout: "입금", nm_fitem: "매출", cd_trade: "6", nm_trade: "F", mn_fplan: "900" });
    const m = buildOwn(c, "20261212", { minCash: null, loanDue: null, loanState: null } as never)!.model;
    const w = projectFourWeeks(m.fourWeeks, m.payouts).weeks.find((x) => x.from <= "2026-12-18" && "2026-12-18" <= x.to)!;
    expect(m.fourWeeks.payDate).toBe("2026-12-18");
    expect(weekRows(m, { added: new Set() }, w).some((r) => r.sign === "+")).toBe(true);
  });
});
