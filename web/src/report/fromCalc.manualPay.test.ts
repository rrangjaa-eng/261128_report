// 직접 넣은 예정 출금 중 이번 금요일 것은 금요일 출금 표(payouts)에 줄로, 출금 합계에도 더한다(사용자 카드 2026-12-17).
// 4주 잔액에서 두 번 빠지지 않게: 금요일 출금으로 옮긴 것은 예상(expected)에서 뺀다. 통장 간 이체는 여전히 합계·잔액에 넣지 않는다.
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
    j("20261121", "3", "5", "10300", "보통예금", 0, 50, "9", "가은행"), j("20261121", "3", "6", "10300", "보통예금", 50, 0, "8", "나은행"),
    j("20261209", "4", "7", "83100", "지급수수료", 1, 0, "2", "B"), j("20261209", "4", "8", "10300", "보통예금", 0, 1, "9", "가은행"),
  ] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [
    { date: "20261211", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
  ] } } },
} as Captures);
const base = { minCash: 0, loanDue: null, loanState: null };
const fri = { id: "a", date: "20261211", label: "행사장 계약금", amount: 70 };
const later = { id: "b", date: "20261218", label: "보증금", amount: 40 };
const tr = { id: "t", date: "20261211", label: "통장 간 이체", amount: 30, from: { key: "9", name: "가은행" }, to: { key: "8", name: "나은행" } };

describe("직접 넣은 예정 출금 → 금요일 출금 표", () => {
  it("이번 금요일 것은 출금 표 줄·합계에, 예상에서는 빠짐. 다른 날 것은 예상 그대로. 4주 끝 잔액은 한 번씩만 빠짐", () => {
    const none = buildOwn(caps(), "20261209", { ...base, manualOut: [] })!.model;
    const m = buildOwn(caps(), "20261209", { ...base, manualOut: [fri, later, tr] })!.model;
    expect(m.fourWeeks.payDate).toBe("2026-12-11");
    const p = m.payouts.find((x) => x.client === "행사장 계약금");
    expect(p).toMatchObject({ amount: 70, checked: true, request: null, manual: true });
    expect(m.payouts.some((x) => x.amount === 30)).toBe(false);                 // 이체는 출금 줄 아님
    expect(m.fourWeeks.expected.some((e) => e.id === "manual_a")).toBe(false);  // 금요일로 옮긴 것은 예상에서 빠짐
    expect(m.fourWeeks.expected.some((e) => e.id === "manual_b")).toBe(true);
    const a = projectFourWeeks(none.fourWeeks, none.payouts), b = projectFourWeeks(m.fourWeeks, m.payouts);
    expect(b.payTotal - a.payTotal).toBe(70);
    expect(a.weeks.at(-1)!.end - b.weeks.at(-1)!.end).toBe(70 + 40);
    expect(m.plannedTransfers.map((x) => [x.id, x.state])).toEqual([["t", "todo"]]);
  });
});
