// 「잔액이 기준보다 낮아짐」 조언과 대표 보고의 「4주 중 가장 적은 잔액」은 같은 4주 잔액 한 벌(projectFourWeeks)에서 나온다
// (중복 계산 묶음 3, H4). 예전엔 조언만 자금계획 줄로만 다시 셈(확실한 예상·금요일 출금 체크 빠짐)해 숫자가 달랐다.
import { describe, it, expect } from "vitest";
import type { Captures } from "../localstore";
import { buildOwn } from "./fromCalc";
import { projectFourWeeks } from "./derive";

const at = "2026-11-30T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: "", nm_remark: "" });
// 손숫자(실제 금액 아님)
const caps = (): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "9", "가은행"),
    j("20261209", "4", "7", "83100", "지급수수료", 1, 0, "2", "B"), j("20261209", "4", "8", "10300", "보통예금", 0, 1, "9", "가은행"),
  ] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 1000, rrp: 0 }], info: { 기준일: "20261209" } } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [
    { date: "20261211", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
  ] } } },
} as Captures);
// 확실한 예상(직접 넣은 다른 날 출금): 자금계획에는 없지만 4주 잔액(확정)에는 들어간다.
const later = { id: "b", date: "20261218", label: "보증금", amount: 400 };

describe("잔액 낮아짐 조언 = 4주 잔액 한 벌", () => {
  it("조언 숫자·날짜가 projectFourWeeks 의 가장 적은 잔액과 같다", () => {
    const m = buildOwn(caps(), "20261209", { minCash: 10_000, loanDue: null, loanState: null, manualOut: [later] } as never)!.model;
    const pj = projectFourWeeks(m.fourWeeks, m.payouts);
    const a = m.advice.find((x) => x.ref === "fw-low");
    expect(a).toBeDefined();
    expect(a!.figure).toBe(pj.low.balance);
    const [, mm, dd] = pj.low.date.split("-");
    expect(a!.text).toContain(`${+mm!}월 ${+dd!}일`);
  });
  it("4주 가장 적은 잔액이 기준 이상이면 조언이 없다", () => {
    const m0 = buildOwn(caps(), "20261209", { minCash: 0, loanDue: null, loanState: null, manualOut: [later] } as never)!.model;
    const pj = projectFourWeeks(m0.fourWeeks, m0.payouts);
    const m = buildOwn(caps(), "20261209", { minCash: pj.low.balance, loanDue: null, loanState: null, manualOut: [later] } as never)!.model;
    expect(m.advice.some((x) => x.ref === "fw-low")).toBe(false);
    const m2 = buildOwn(caps(), "20261209", { minCash: pj.low.balance + 1, loanDue: null, loanState: null, manualOut: [later] } as never)!.model;
    expect(m2.advice.some((x) => x.ref === "fw-low")).toBe(true);
  });
  it("통장 잔액을 모르면(시산표 없음) 잔액 조언을 하지 않는다", () => {
    const c = caps(); delete (c as Record<string, unknown>).wehago_trial_balance;
    const m = buildOwn(c, "20261209", { minCash: 10_000, loanDue: null, loanState: null, manualOut: [later] } as never)!.model;
    expect(m.advice.some((x) => x.ref === "fw-low")).toBe(false);
  });
  it("최소 보유현금 빈칸은 모델에서도 null(0 으로 바꾸지 않음), 0 은 0", () => {
    expect(buildOwn(caps(), "20261209", { minCash: null, loanDue: null, loanState: null } as never)!.model.minCash).toBeNull();
    expect(buildOwn(caps(), "20261209", { minCash: 0, loanDue: null, loanState: null } as never)!.model.minCash).toBe(0);
  });
});
