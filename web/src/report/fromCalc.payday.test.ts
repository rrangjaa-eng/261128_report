// 금요일 당일 = 이번 지급일(사용자 카드 2026-12-17). 장부가 금요일까지 들어와 있어도 그날 아직 남은 자금계획 지급은
// 「이번 금요일 출금」으로 보고, 4주 잔액에서도 한 번 빠진다(다음 주로 넘기지 않음). 대량이체(transfer)와 같은 날.
import { describe, it, expect } from "vitest";
import type { Captures } from "../localstore";
import { buildOwn } from "./fromCalc";
import { projectFourWeeks } from "./derive";
import { payDayFrom } from "../calc/bizday";
import { thisWeekFriday } from "../calc/inflow";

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
});
