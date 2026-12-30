import { describe, expect, it } from "vitest";
import { advanceHeld, usableCash } from "./usable";
import { prepayments } from "./prepaid";
import type { TaxItem } from "./cashflow";
import type { JournalLine } from "./journal";
import { line } from "./testdata";

const L = (d: string, v: string, a: string, dr: number, cr: number, code: string | null, trade = "0000000007"): JournalLine => ({ ...line(d, v, a, dr, cr), projectCode: code, tradeCode: trade });
const ASOF = "20261130";
const held = (ls: JournalLine[], opening: { account: string; name: string; amount: number }[] = [], owed: { tradeCode: string; balance: number }[] = [], planned: { tradeCode: string; amount: number }[] = [], share: (code: string | null) => number = () => 1) =>
  advanceHeld({ asOf: ASOF, opening, lines: ls, allLines: ls, prepaid: prepayments(ls, ASOF), payables: owed, planned, share });
const tax = (due: string, amount: number | null, status: TaxItem["status"] = "added") => ({ id: due, kind: "vat", period: "", due, amount, status, planId: null }) as TaxItem;

describe("advanceHeld (행사 전에 미리 받아 둔 자금 가운데 아직 쓰지 않은 몫)", () => {
  it("선수금에서 그 행사에 먼저 지급한 선급금만 뺀다. 다른 행사의 선급금은 빼지 않는다", () => {
    const h = held([L("20261101", "1", "25900", 0, 1000, "A"), L("20261102", "2", "13100", 300, 0, "A", "8"), L("20261103", "3", "13100", 500, 0, "B", "9")]);
    expect(h).toMatchObject({ total: 1000, prepaid: 300, held: 700 });
  });
  it("선급금이 선수금보다 많아도 그 행사의 선수금까지만 뺀다", () => {
    expect(held([L("20261101", "1", "25900", 0, 1000, "A"), L("20261102", "2", "13100", 3000, 0, "A", "8")]).held).toBe(0);
  });
  it("전표만 있고 아직 지급하지 않은 선급금은 빼지 않는다(그 거래처의 미지급금이 남아 있음)", () => {
    const ls = [L("20261101", "1", "25900", 0, 1000, "A"), L("20261102", "2", "13100", 300, 0, "A", "8")];
    expect(held(ls, [], [{ tradeCode: "8", balance: 100 }])).toMatchObject({ prepaid: 200, pending: 0, held: 800 });
    // 예정 출금에 든 몫(pending)은 그 거래처의 지급 예정이 있을 때만, 다른 미지급금을 먼저 채우고 남은 만큼.
    expect(held(ls, [], [{ tradeCode: "8", balance: 100 }], [{ tradeCode: "9", amount: 500 }]).pending).toBe(0);
    expect(held(ls, [], [{ tradeCode: "8", balance: 100 }], [{ tradeCode: "8", amount: 60 }]).pending).toBe(60);
    expect(held(ls, [], [{ tradeCode: "8", balance: 900 }], [{ tradeCode: "8", amount: 700 }]).pending).toBe(100);
    expect(held(ls, [], [{ tradeCode: "8", balance: 900 }]).prepaid).toBe(0);
  });
  it("행사 코드를 모르는 선수금(앞선 해 이월)은 전부 남긴다", () => {
    expect(held([L("20261102", "2", "13100", 300, 0, "A", "8")], [{ account: "25900", name: "선수금", amount: 1000 }]).held).toBe(1000);
  });
  it("매출로 대체된 선수금과 기준일 뒤 전표는 세지 않는다", () => {
    expect(held([L("20261101", "1", "25900", 0, 1000, "A"), L("20261110", "2", "25900", 1000, 0, "A"), L("20261201", "3", "25900", 0, 500, "C")]).total).toBe(0);
  });
});

describe("advanceHeld 원가 몫(사용자 2026-12-27 「선수금도 매출이라 원가율만큼 비용으로 사용」)", () => {
  const share = (c: string | null) => (c === "A" ? 0.7 : c === "B" ? 0 : 0.5);
  it("선수금 × 그 행사 원가 비율에서 이미 지급한 선급금을 빼고, 0 아래로 내려가지 않는다", () => {
    const ls = [L("20261101", "1", "25900", 0, 1000, "A"), L("20261102", "2", "13100", 300, 0, "A", "8"), L("20261101", "3", "25900", 0, 400, "C", "9"), L("20261102", "4", "13100", 900, 0, "C", "9")];
    expect(held(ls, [], [], [], share)).toMatchObject({ total: 1400, cost: 900, prepaid: 500, pending: 0, held: 400 });
  });
  it("정산이 끝난 행사(비율 0)는 남기지 않고, 행사 코드를 모르는 선수금은 회사 비율로 센다", () => {
    expect(held([L("20261101", "1", "25900", 0, 1000, "B")], [{ account: "25900", name: "선수금", amount: 600 }], [], [], share)).toMatchObject({ total: 1600, cost: 300, held: 300 });
  });
  it("행사 코드 없이 상계한 몫이 있으면 장부 잔액에 맞춰 원가 몫도 같은 비율로 줄인다", () => {
    expect(held([L("20261101", "1", "25900", 0, 1000, "A"), L("20261110", "2", "25900", 400, 0, null)], [], [], [], share)).toMatchObject({ total: 600, cost: 420, held: 420 });
  });
  it("지급 예정에 든 선급금 몫도 남은 원가 몫까지만", () => {
    const ls = [L("20261101", "1", "25900", 0, 1000, "A"), L("20261102", "2", "13100", 900, 0, "A", "8")];
    expect(held(ls, [], [{ tradeCode: "8", balance: 900 }], [{ tradeCode: "8", amount: 900 }], share)).toMatchObject({ cost: 700, prepaid: 0, pending: 700, held: 700 });
  });
  // 근거(사용자 2026-12-30 「빠진 10가지 모두 붙이기」): 합계를 낸 바로 그 줄을 함께 돌려주므로 줄 합이 합계와 원 단위로 같다.
  it("행사별 줄의 합이 선수금·원가 몫·먼저 지급한 선급금과 같다(코드 모르는 선수금·코드 없이 상계한 몫도 한 줄)", () => {
    const sum = (h: ReturnType<typeof held>) => ({ total: h.rows.reduce((s, r) => s + r.got, 0), cost: h.rows.reduce((s, r) => s + r.cost, 0), prepaid: h.rows.reduce((s, r) => s + r.paid, 0) });
    const known = held([L("20261101", "1", "25900", 0, 1000, "A"), L("20261102", "2", "13100", 300, 0, "A", "8")], [{ account: "25900", name: "선수금", amount: 600 }], [], [], share);
    expect(known.rows).toEqual([{ kind: "행사", code: "A", got: 1000, share: 0.7, cost: 700, paid: 300 }, { kind: "코드 모름", code: null, got: 600, share: 0.5, cost: 300, paid: 0 }]);
    expect(sum(known)).toEqual({ total: known.total, cost: known.cost, prepaid: known.prepaid });
    const cut = held([L("20261101", "1", "25900", 0, 1000, "A"), L("20261102", "2", "13100", 600, 0, "A", "8"), L("20261110", "3", "25900", 400, 0, null)], [], [], [], share);
    expect(cut.rows.map((r) => r.kind)).toEqual(["행사", "코드 없이 상계"]);
    expect(sum(cut)).toEqual({ total: cut.total, cost: cut.cost, prepaid: cut.prepaid });
  });
});

describe("usableCash", () => {
  const h = { total: 1000, cost: 1000, prepaid: 300, pending: 0, held: 700, rows: [] };
  const base = { asOf: ASOF, until: "20261231", balance: 5000, advance: h, taxes: [] as TaxItem[], fixed: 1000 };
  it("잔액 − 남은 선수금 − 곧 납부할 세금, 고정비 몇 달분인지", () => {
    const u = usableCash({ ...base, taxes: [tax("20261210", 300), tax("20270125", 9999), tax("20261110", 9999), tax("20261215", 9999, "none")] })!;
    expect(u).toMatchObject({ tax: 300, taxUnknown: 0, amount: 4000, months: 4 });
  });
  it("기간이 안 끝난 세금은 자금 전망이 추정한 금액(없으면 지금까지 쌓인 금액)으로 빼고 추정이라고 남긴다", () => {
    const u = usableCash({ ...base, taxes: [{ ...tax("20261210", null, "unknown"), estimate: 200, accrued: 50 }, { ...tax("20261211", null, "unknown"), accrued: 100 }] });
    expect(u).toMatchObject({ tax: 300, taxRough: 2, taxUnknown: 0, amount: 4000 });
  });
  it("추정도 없는 세금은 0원으로 넣지 않고 건수로 남긴다", () => {
    expect(usableCash({ ...base, taxes: [tax("20261210", null, "unknown")] })).toMatchObject({ tax: 0, taxRough: 0, taxUnknown: 1 });
  });
  it("잔액을 모르면 계산하지 않고, 고정비를 모르면 개월 수만 비운다", () => {
    expect(usableCash({ ...base, balance: null })).toBeNull();
    expect(usableCash({ ...base, fixed: null })!.months).toBeNull();
  });
  it("뺀 세금을 건별로 함께 준다(확정·추정·미정), 줄 합 = 뺀 세금", () => {
    const u = usableCash({ ...base, taxes: [tax("20261215", 300), { ...tax("20261210", null, "unknown"), estimate: 200, label: "국민연금", payee: { code: "1", name: "공단" } }, tax("20261220", null, "unknown"), tax("20261221", 0, "none")] })!;
    expect(u.taxes).toEqual([{ id: "20261210", due: "20261210", name: "국민연금", payee: "공단", amount: 200, state: "추정" }, { id: "20261215", due: "20261215", name: "부가세 ", payee: "", amount: 300, state: "확정" }, { id: "20261220", due: "20261220", name: "부가세 ", payee: "", amount: null, state: "미정" }]);
    expect(u.taxes.reduce((s, t) => s + (t.amount ?? 0), 0)).toBe(u.tax);
  });
});
