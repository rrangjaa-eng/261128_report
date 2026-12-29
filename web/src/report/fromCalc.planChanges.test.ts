// 지난주 보고보다 바뀐 일정: 입금 예정이 예정보다 일찍 장부로 들어와 자금계획에서 빠지면 잔액에 마이너스가 아니다(사용자 2026-12-17).
// 장부로 실제 들고 난 것(fourWeeks.settled)을 buildOwn 이 만들고, withHistory 가 지난 보고 기준일 뒤 몫을 가린다.
import { describe, it, expect } from "vitest";
import type { Captures } from "../localstore";
import { buildOwn } from "./fromCalc";
import { withHistory } from "./reportPage";

const at = "2026-12-09T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: "", nm_remark: "" });
// 손숫자(실제 금액 아님)
const caps = (): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "9", "가은행"),
    j("20261121", "3", "5", "10300", "보통예금", 0, 50, "9", "가은행"), j("20261121", "3", "6", "10300", "보통예금", 50, 0, "8", "나은행"),
    j("20261208", "4", "7", "10300", "보통예금", 500, 0, "9", "가은행"), j("20261208", "4", "8", "10800", "외상매출금", 0, 500, "5", "다"),
    j("20261209", "5", "9", "83100", "지급수수료", 1, 0, "2", "B"), j("20261209", "5", "10", "10300", "보통예금", 0, 1, "9", "가은행"),
  ] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [
    { date: "20261211", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
  ] } } },
} as Captures);

describe("바뀐 일정: 일찍 들어온 입금", () => {
  const m = buildOwn(caps(), "20261209", { minCash: 0, loanDue: null, loanState: null })!.model;
  it("장부로 실제 들고 난 것을 거래처·날짜별로 남긴다(통장 간 이체는 뺌)", () => {
    expect(m.fourWeeks.settled).toEqual(expect.arrayContaining([
      { key: "t:5", date: "2026-12-08", kind: "들어옴", amount: 500, label: "다" },
      { key: "t:2", date: "2026-11-20", kind: "나감", amount: 200, label: "B" },
    ]));
    expect(m.fourWeeks.settled!.some((x) => x.date === "2026-11-21")).toBe(false);
  });
  it("지난 보고 12/31 입금 예정이 12/8 에 들어와 계획에서 빠지면 「일찍 들어옴」, 잔액에 0", () => {
    const lw = { payDate: "2026-12-04", asOf: "2026-12-03", payTotal: 0, opening: 0, low: 0, end4w: 0, overdue: 0, sales: 0,
      plan: [{ key: "t:5", date: "2026-12-31", kind: "들어옴" as const, label: "다", amount: 500 }] };
    const r = withHistory(m, { weeks: { "2026-12-04": lw }, months: {} }).planChanges!;
    expect(r.map((x) => [x.label, x.diff, x.early])).toEqual([["B", -300, 0], ["다", 0, 500]]);   // B 는 정말 새로 생긴 출금
  });
});
