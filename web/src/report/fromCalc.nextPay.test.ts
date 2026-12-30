// 주간 대표 보고 「다음 지급 주 · 예상」(사용자 지시 2026-12-30 「다음 지급 주를 넣어」).
// 이번 주 입출금 예정을 모두 반영한 잔액에서 시작하고, 같은 금액을 두 주에 걸쳐 두 번 세지 않는다.
import { describe, expect, it } from "vitest";
import type { Captures } from "../localstore";
import { buildOwn } from "./fromCalc";
import { projectFourWeeks } from "./derive";
import { nextWeekModel } from "./nextWeek";
import { applyEdits } from "./edits";
import { payoutsOf, renderCeoWeek, type ViewState } from "./docs";
import { renderMgmtWeek } from "./mgmtDocs";
import { collectFigures } from "./format";
import type { ReportModel } from "./model";

const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: "", nm_remark: "" });
const plan = (date: string, io: "지급" | "입금", nm: string, amt: number, cd = nm.charCodeAt(0) + "") => ({ date, yn_inout: io, nm_fitem: io === "지급" ? "외주비" : "매출", cd_trade: cd, nm_trade: nm, mn_fplan: String(amt) });
const req = (no: string, nm: string, amt: string, due: string) => ({ 번호: no, 파트너: nm, 금액: amt, 지급예정일: due, 등록일: "2026-12-08", 행사명: "[P1] 행사", pro_num: "77", quo_num: no });
// 손숫자(실제 금액 아님). asOf = 장부 마지막 날, 통장 잔액 999.
const caps = (asOf: string, plans: object[], reqs: object[] = [], at = `${asOf.slice(0, 4)}-${asOf.slice(4, 6)}-${asOf.slice(6)}T00:00:00Z`): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j(asOf, "4", "7", "83100", "지급수수료", 1, 0, "2", "B"), j(asOf, "4", "8", "10300", "보통예금", 0, 1, "9", "가은행"),
  ] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 999, rrp: 0 }], info: { 기준일: asOf } } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: plans } } },
  ...(reqs.length ? { intranet_payments: { label: "지급", parts: { p: { at, rows: reqs } } } } : {}),
} as unknown as Captures);
const opts = { minCash: null, loanDue: null, loanState: null };
const st = (...ids: string[]): ViewState => ({ added: new Set(ids) });
const own = (c: Captures, today: string, o: object = {}) => buildOwn(c, today, { ...opts, ...o } as never)!.model;
const next = (m: ReportModel, s = st()) => nextWeekModel(m, m, s)!;
const PLANS = [plan("20261210", "입금", "가", 100), plan("20261211", "지급", "나", 300), plan("20261214", "입금", "다", 40), plan("20261218", "지급", "라", 50), plan("20261222", "지급", "마", 7)];

describe("다음 지급 주", () => {
  it("다음 지급일의 출금, 이번 주 끝 예상 잔액에서 시작하는 4주", () => {
    const m = own(caps("20261209", PLANS), "20261209"), n = next(m);
    expect(m.fourWeeks.payDate).toBe("2026-12-11");
    expect(n.fourWeeks.payDate).toBe("2026-12-18");
    expect(n.fourWeeks.weeks[0]).toEqual({ from: "2026-12-14", to: "2026-12-20" });
    expect(n.fourWeeks.weeks).toHaveLength(4);
    expect(n.payouts.map((p) => [p.client, p.amount])).toEqual([["라", 50]]);
    expect(n.fourWeeks.opening).toBe(999 + 100 - 300);
    expect(n.fourWeeks.ahead).toMatchObject({ payDate: "2026-12-11", today: 999, in: 100, out: 300 });
    const pj = projectFourWeeks(n.fourWeeks, n.payouts), now = projectFourWeeks(m.fourWeeks, m.payouts);
    expect(pj.weeks[0]).toMatchObject({ in: 40, out: 50, end: 789 });
    expect(pj.weeks[0]!.end).toBe(now.weeks[1]!.end);   // 이번 보고 4주 표의 둘째 주와 같은 끝 잔액
    expect(pj.weeks[1]!.end).toBe(now.weeks[2]!.end);
    expect(m.fourWeeks.ahead).toBeUndefined();   // 이번 주 모델은 그대로
  });
  it("장부가 뒤처져도 지난 주가 아니라 오늘이 든 지급 주 다음부터", () => {
    const m = own(caps("20261202", PLANS), "20261209"), n = next(m);
    expect(m.fourWeeks.payDate).toBe("2026-12-11");
    expect(n.fourWeeks.weeks[0]!.from).toBe("2026-12-14");
    expect(n.fourWeeks.opening).toBe(999 + 100 - 300);
  });
  it("금요일 당일(장부도 그날)에는 그날 출금을 뺀 뒤 다음 주부터", () => {
    const n = next(own(caps("20261211", PLANS.slice(1)), "20261211"));
    expect([n.fourWeeks.payDate, n.fourWeeks.weeks[0]!.from, n.fourWeeks.opening]).toEqual(["2026-12-18", "2026-12-14", 699]);
  });
  it("연휴로 당겨진 지급일(12-31) 다음은 1-8, 12-25 공휴일 주는 12-24", () => {
    const m = own(caps("20261229", [plan("20261231", "지급", "가", 10), plan("20270108", "지급", "나", 20)]), "20261229"), n = next(m);
    expect([m.fourWeeks.payDate, n.fourWeeks.payDate, n.fourWeeks.weeks[0]!.from]).toEqual(["2026-12-31", "2027-01-08", "2027-01-04"]);
    expect(n.payouts.map((p) => p.amount)).toEqual([20]);
    expect(n.fourWeeks.opening).toBe(989);
    expect(next(own(caps("20261216", PLANS), "20261216")).fourWeeks.payDate).toBe("2026-12-24");
  });
  it("이번 주에 체크해 낸 요청은 시작 잔액에서 한 번만 빠지고, 다음 주까지 낼 요청은 고를 수 있게 나온다", () => {
    const c = caps("20261209", PLANS, [req("5", "바", "11", "2026-12-11"), req("6", "사", "13", "2026-12-18"), req("7", "아", "17", "2026-12-30"), req("8", "자", "삼백", "2026-12-17")]);
    const m = own(c, "20261209"), id = m.unplannedRequests[0]!.id;
    expect(m.unplannedRequests.map((q) => q.client)).toEqual(["바"]);
    const un = next(m), on = next(m, st(id));
    expect(un.unplannedRequests.map((q) => q.client)).toEqual(["사"]);
    expect(un.unreadRequests.map((q) => q.client)).toEqual(["자"]);
    const end = (x: ReportModel, s = st()) => projectFourWeeks(x.fourWeeks, payoutsOf(x, s)).weeks.at(-1)!.end;
    const next1 = un.unplannedRequests[0]!.id, picked = st(next1);
    expect(end(un) - end(on)).toBe(11);   // 예상에 없던 요청: 체크하면 한 번 빠짐
    expect(end(un) - end(un, picked)).toBe(13);
    // 예상 출금으로 이미 잔액에 든 요청(프로젝트가 이어진 것): 이번 주에 체크하든 다음 주에 체크하든 한 번만 빠진다.
    const exp = (rid: string, date: string, amount: number) => ({ id: `req_${rid}`, date, kind: "나감" as const, label: "요청", amount, cat: "지급 요청(장부에 없음)" });
    const late = exp(id, "2026-12-16", 11), later = exp(next1, "2026-12-18", 13);
    m.fourWeeks.expected.push(late, later); m.nextPay!.expected.push(late, later);
    expect(end(next(m))).toBe(end(un) - 24);
    expect(end(next(m, st(id)))).toBe(end(un) - 24);
    expect(end(next(m), picked)).toBe(end(un) - 24);
    expect(un.requests).toBe(m.requests);   // 요청 목록 전체는 그대로
  });
  it("다음 지급일에 직접 넣은 출금은 출금 표에 한 번만", () => {
    const out = [{ id: "a", date: "20261211", label: "계약금", amount: 70 }, { id: "b", date: "20261218", label: "보증금", amount: 40 }];
    const m = own(caps("20261209", PLANS), "20261209", { manualOut: out }), n = next(m);
    expect(n.payouts.map((p) => p.client)).toEqual(["라", "보증금"]);
    expect(n.fourWeeks.expected.some((e) => e.id === "manual_b")).toBe(false);
    expect(n.fourWeeks.opening).toBe(799 - 70);
    expect(projectFourWeeks(n.fourWeeks, n.payouts).weeks[0]!.end).toBe(799 - 70 + 40 - 50 - 40);
  });
  it("어림 예상은 「예상까지」 시작 잔액에만 이어진다", () => {
    const m = own(caps("20261209", PLANS), "20261209");
    m.fourWeeks.expected.push({ id: "x", date: "2026-12-10", kind: "들어옴", label: "어림 입금", amount: 5, cat: "자금계획에 없는 미수" });
    const n = next(m), pj = projectFourWeeks(n.fourWeeks, []);
    expect([n.fourWeeks.opening, n.fourWeeks.openingExp]).toEqual([799, 804]);
    expect(pj.weeks[0]!.endExp - pj.weeks[0]!.end).toBe(5);
    expect(pj.lowExp.balance - pj.low.balance).toBe(5);
  });
  it("이번 주 보고에서 고친 금액이 다음 주 시작 잔액에 들어가고, 「고친 곳」의 원래 값은 바뀌지 않는다", () => {
    const m = own(caps("20261209", PLANS), "20261209");
    const edited = applyEdits(m, {}, "week"); edited.payouts = edited.payouts.map((p) => ({ ...p, amount: 250 }));
    const n = nextWeekModel(m, edited, st())!;
    expect(n.fourWeeks.opening).toBe(999 + 100 - 250);
    expect(n.payouts.map((p) => p.amount)).toEqual([50]);
  });
  it("지난 보고에는 없고, 통장 잔액을 모르면 모르는 채로", () => {
    expect(nextWeekModel(own(caps("20261209", PLANS), "20261209", { until: "20261204" }), {} as never, st())).toBeNull();
    const c = caps("20261209", PLANS); delete (c as Record<string, unknown>).wehago_trial_balance; delete (c as Record<string, unknown>).wehago_opening;
    const m = own(c, "20261209");
    if (m.fourWeeks.noBalance) expect(next(m).fourWeeks.noBalance).toBe(true);
  });
  it("대표 보고는 예상임을 적고, 경영관리 보고 근거와 모두 맞는다", () => {
    const m = own(caps("20261209", PLANS, [req("6", "사", "13", "2026-12-18")]), "20261209", { minCash: 100 }), n = next(m);
    const c = collectFigures(() => renderCeoWeek(n, st())), d = renderMgmtWeek(n, st(), { ceo: c.figs, edits: [], missing: [] });
    expect(c.out).toContain("(예상)");
    expect(c.out).toContain("예상 이월 잔액");
    expect(c.out).not.toContain("현재 잔액");
    expect(collectFigures(() => renderCeoWeek(m, st())).out).not.toContain("(예상)");
    expect(d.rec.filter((r) => !r.ok).map((r) => [r.ref, r.ceo, r.mgmt])).toEqual([]);
    expect(d.html).toContain("이번 주 입금 예정");
    expect(d.html).toContain("(예상)");
  });
});

it("한 원전표를 이번 주와 다음 주에 나눠 내면, 이번 주에 고친 금액이 다음 주 줄에 붙지 않는다", () => {
  const split = (date: string, amt: number) => ({ ...plan(date, "지급", "나", amt), cd_trade: "0000000009", rmk_fplan: "매입 - 0000000009-2026110101-[지급예정일:2026.12.11]" });
  const m = own(caps("20261209", [split("20261211", 300), split("20261218", 500)]), "20261209"), [a] = m.payouts, [b] = m.nextPay!.payouts;
  expect(a!.key).toMatch(/^plan:/);
  expect(b!.key).toMatch(/^plan:/);
  expect(a!.key).not.toBe(b!.key);
});
