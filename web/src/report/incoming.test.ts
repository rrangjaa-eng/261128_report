// 입금 예정 표가 읽는 자료(incoming.ts): 계산서 전표·프로젝트·부가세, 거래처가 받아 온 날, 지난 보고 날짜와 까닭. 손숫자(실제 금액 아님).
import { describe, it, expect } from "vitest";
import type { Captures } from "../localstore";
import type { PlanFlow } from "./model";
import type { JournalLine } from "../calc/journal";
import { invoiceOf } from "./incoming";
import { flowPairs, flowWhy } from "./changes";
import { buildOwn } from "./fromCalc";
import { withHistory } from "./reportPage";

const jl = (x: Partial<JournalLine>) => ({ date: "20261106", voucher: "7", seq: "", account: "", accountName: "", debit: 0, credit: 0, tradeCode: "5", tradeName: "다", project: "", projectCode: "", remark: "", ...x }) as JournalLine;
const sale = [jl({ account: "10800", debit: 110 }), jl({ account: "40100", credit: 100, projectCode: "26001" }), jl({ account: "25500", credit: 10 })];

describe("invoiceOf: 매출 전표 한 장에서 읽는 것", () => {
  it("부가세 뺀 금액·부가세·프로젝트·날짜", () => {
    expect(invoiceOf(sale)).toEqual({ invoice: "2026-11-06", net: 100, vat: 10, codes: ["26001"] });
  });
  it("한 전표에 외상매출금이 둘이면 어느 몫인지 몰라 금액을 적지 않는다", () => {
    expect(invoiceOf([...sale, jl({ account: "10800", debit: 5, tradeCode: "6" })])).toMatchObject({ net: null, vat: null });
  });
  it("매출 줄이 없는 전표면 금액을 적지 않는다", () => {
    expect(invoiceOf([sale[0]!])).toEqual({ invoice: "2026-11-06", net: null, vat: null, codes: [] });
  });
  it("전표가 없으면 모두 모름", () => { expect(invoiceOf([])).toEqual({ invoice: null, net: null, vat: null, codes: [] }); });
});

const f = (key: string, date: string, amount: number, kind: PlanFlow["kind"] = "들어옴"): PlanFlow => ({ key, date, kind, label: key, amount });
describe("flowPairs: 지난 보고의 줄과 지금 줄을 하나씩 잇는다", () => {
  it("같은 거래처·같은 금액이 먼저, 날짜가 같은 것부터", () => {
    const was = [f("t:1", "2026-12-20", 50), f("t:1", "2026-12-30", 50)], now = [f("t:1", "2026-12-30", 50), f("t:1", "2027-01-05", 50)];
    const r = flowPairs(was, now);
    expect(r.pairs.map((p) => [p.was!.date, p.now!.date])).toEqual([["2026-12-30", "2026-12-30"], ["2026-12-20", "2027-01-05"]]);
  });
  it("금액이 바뀐 것은 그 거래처에 하나씩만 남았을 때만 잇는다", () => {
    expect(flowPairs([f("t:1", "2026-12-20", 50)], [f("t:1", "2026-12-20", 70)]).pairs).toMatchObject([{ was: { amount: 50 }, now: { amount: 70 } }]);
    const two = flowPairs([f("t:1", "2026-12-20", 50)], [f("t:1", "2026-12-20", 70), f("t:1", "2026-12-21", 80)]);
    expect(two.pairs.filter((p) => p.was && p.now)).toEqual([]);
    expect(two.unsure.has("들어옴|t:1")).toBe(true);
  });
  it("지난 보고 뒤 장부로 이미 들고 난 줄은 금액이 같아도 남은 줄과 잇지 않는다", () => {
    const was = [f("t:1", "2026-12-20", 50), f("t:1", "2026-12-30", 50)], now = [f("t:1", "2027-01-05", 50)];
    const r = flowPairs(was, now, { since: "2026-12-17", moves: [f("t:1", "2026-12-20", 50)] });
    expect(r.pairs).toEqual([{ was: was[0], now: null }, { was: was[1], now: now[0] }]);
    // 기준일 전에 들어온 것은 지난 보고가 이미 뺀 것이라 보지 않는다
    expect(flowPairs(was, now, { since: "2026-12-20", moves: [f("t:1", "2026-12-20", 50)] }).pairs[0]).toEqual({ was: was[0], now: now[0] });
  });
  it("날짜와 금액이 그대로인 줄은 이미 들어온 같은 금액보다 먼저 잇는다", () => {
    const r = flowPairs([f("t:1", "2026-12-30", 50)], [f("t:1", "2026-12-30", 50)], { since: "2026-12-17", moves: [f("t:1", "2026-12-18", 50)] });
    expect(r.pairs).toMatchObject([{ was: { date: "2026-12-30" }, now: { date: "2026-12-30" } }]);
  });
  it("원전표가 같으면 날짜·금액이 다 바뀌어도 그 줄이고, 원전표가 다르면 금액이 같아도 다른 줄이다", () => {
    const r = (ref: string, date: string, amount: number) => ({ ...f("t:1", date, amount), ref });
    const was = [r("a", "2026-12-20", 50), r("b", "2026-12-30", 70)], now = [r("b", "2027-01-05", 50), r("a", "2027-01-08", 90)];
    const x = flowPairs(was, now);
    expect(x.pairs).toEqual([{ was: was[0], now: now[1] }, { was: was[1], now: now[0] }]);
    const y = flowPairs([r("a", "2026-12-20", 50)], [r("c", "2026-12-20", 50)]);
    expect(y.pairs).toEqual([{ was: r("a", "2026-12-20", 50), now: null }, { was: null, now: r("c", "2026-12-20", 50) }]);
    expect(y.unsure.size).toBe(0);
    // 옛 기록(원전표 없음)은 날짜·금액으로 잇는다
    expect(flowPairs([f("t:1", "2026-12-20", 50)], [r("c", "2026-12-27", 50)]).pairs).toHaveLength(1);
  });
  it("여러 줄을 한 번에 받은 입금은 이른 줄부터의 합으로 이미 들어온 줄을 가린다", () => {
    const was = [f("t:1", "2026-12-18", 30), f("t:1", "2026-12-20", 50), f("t:1", "2026-12-30", 50)], now = [f("t:1", "2027-01-05", 50)];
    const x = flowPairs(was, now, { since: "2026-12-17", moves: [f("t:1", "2026-12-20", 80)] });
    expect(x.pairs).toContainEqual({ was: was[2], now: now[0] });
    expect(x.pairs.filter((q) => q.was && !q.now)).toHaveLength(2);
  });
  it("입금과 출금은 거래처가 같아도 잇지 않는다", () => {
    expect(flowPairs([f("t:1", "2026-12-20", 50)], [f("t:1", "2026-12-20", 50, "나감")]).pairs.length).toBe(2);
  });
});

describe("flowWhy: 달라진 까닭 한 줄", () => {
  const c = { wasEnd: "2027-01-17" };
  it("미룸·앞당김·금액·새로 들어온 주", () => {
    expect(flowWhy(f("t", "2026-12-30", 5), f("t", "2027-01-14", 5), c)).toBe("15일 미뤄졌습니다.");
    expect(flowWhy(f("t", "2026-12-30", 5), f("t", "2026-12-29", 5), c)).toBe("1일 앞당겨졌습니다.");
    expect(flowWhy(f("t", "2026-12-30", 5), f("t", "2026-12-30", 7), c)).toBe("금액이 2원 늘었습니다.");
    expect(flowWhy(null, f("t", "2027-01-20", 5), c)).toBe("한 주가 지나 4주 안에 들어왔습니다.");
    expect(flowWhy(null, f("t", "2027-01-10", 5), c)).toBe("새로 잡혔습니다.");
    expect(flowWhy(f("t", "2026-12-30", 5), f("t", "2026-12-30", 5), c)).toBe("");
  });
});

const at = "2026-12-09T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: "", nm_remark: "" });
const plan = (date: string, amt: string, remark: string) => ({ date, yn_inout: "입금", nm_fitem: "매출입금", cd_trade: "5", nm_trade: "다", mn_fplan: amt, rmk_fplan: remark });
const caps = (rows: unknown[]): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20260801", "1", "1", "10800", "외상매출금", 330, 0, "5", "다"), j("20260801", "1", "2", "40100", "매출", 0, 300, "5", "다"), j("20260801", "1", "3", "25500", "부가세예수금", 0, 30, "5", "다"),
    j("20261001", "2", "4", "10300", "보통예금", 330, 0, "9", "가은행"), j("20261001", "2", "5", "10800", "외상매출금", 0, 330, "5", "다"),
    j("20261120", "3", "6", "10800", "외상매출금", 330, 0, "5", "다"), j("20261120", "3", "7", "40100", "매출", 0, 300, "5", "다"), j("20261120", "3", "8", "25500", "부가세예수금", 0, 30, "5", "다"),
    j("20261209", "5", "9", "83100", "지급수수료", 1, 0, "2", "B"), j("20261209", "5", "10", "10300", "보통예금", 0, 1, "9", "가은행"),
  ] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows } } },
} as Captures);
const model = (rows: unknown[]) => buildOwn(caps(rows), "20261209", { minCash: 0, loanDue: null, loanState: null })!.model;

describe("모델의 입금 예정", () => {
  const m = model([plan("20261209", "10", ""), plan("20261211", "300", ""), plan("20270301", "50", "")]);
  it("오늘 예정인 것도 빠뜨리지 않고, 4주 안과 뒤를 나눈다", () => {
    expect(m.incoming!.rows.map((r) => [r.due, r.amount, r.in4w])).toEqual([["2026-12-09", 10, true], ["2026-12-11", 300, true], ["2027-03-01", 50, false]]);
  });
  it("오늘 뒤 4주 안 합은 주간 보고 4주 일정의 들어옴 합과 같다", () => {
    const a = m.incoming!.rows.filter((r) => r.in4w && r.due > m.asOf).reduce((s, r) => s + r.amount, 0);
    expect(a).toBe(m.fourWeeks.plan!.filter((p) => p.kind === "들어옴").reduce((s, p) => s + p.amount, 0));
  });
  it("원전표로 이어진 계산서만 날짜와 금액을 적고, 못 이으면 비운다", () => {
    const x = model([plan("20261211", "330", "매출 - 0000000005-2026112003-[입금예정일:2026.12.11]-"), plan("20261212", "77", "")]).incoming!;
    expect(x.rows.map((r) => x.of[r.id])).toEqual([{ invoice: "2026-11-20", net: 300, vat: 30, projects: [], key: "t:5", ref: "0000000005-2026112003" }, { invoice: null, net: null, vat: null, projects: [], key: "t:5" }]);
  });
  it("원전표가 4주 일정과 입금 줄에 함께 실린다", () => {
    const x = model([plan("20261211", "330", "매출 - 0000000005-2026112003-[입금예정일:2026.12.11]-")]);
    expect(x.fourWeeks.plan![0]!.ref).toMatch(/2026112003$/);
    expect(x.incoming!.of[x.incoming!.rows[0]!.id]!.ref).toBe(x.fourWeeks.plan![0]!.ref);
    const y = model([plan("20261201", "330", "매출 - 0000000005-2026112003-[입금예정일:2026.12.01]-")]);
    expect(y.incoming!.of[y.overdue[0]!.id]!.ref).toMatch(/2026112003$/);
  });
  it("약속한 날이 지난 입금도 같은 자료를 가진다", () => {
    const y = model([plan("20261201", "330", "매출 - 0000000005-2026112003-[입금예정일:2026.12.01]-")]);
    expect(y.overdue.length).toBe(1);
    expect(y.incoming!.of[y.overdue[0]!.id]).toMatchObject({ invoice: "2026-11-20", net: 300, vat: 30, key: "t:5" });
  });
  it("그 거래처가 지금까지 준 날", () => {
    expect(m.incoming!.paid["t:5"]).toEqual([{ date: "2026-08-01", paidOn: "2026-10-01", days: 61, amount: 330 }]);
  });
  it("지난 보고의 일정이 화면까지 온다", () => {
    const lw = { payDate: "2026-12-04", asOf: "2026-12-03", payTotal: 0, opening: 0, low: 0, end4w: 0, overdue: 0, sales: 0, plan: [f("t:5", "2026-12-31", 300)] };
    expect(withHistory(m, { weeks: { "2026-12-04": lw }, months: {} }).lastWeek!.plan).toEqual(lw.plan);
  });
});
