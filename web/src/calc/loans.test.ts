import { describe, expect, it } from "vitest";
import { installments, monthlyRepay, planPrincipal, loanBooks, loanMoves, loanForecastRows, readLoanDue, readLoanState, saveLoanDue, LOAN_DUE_KEY, LOAN_STATE_KEY } from "./loans";
import { addDays } from "./util";
import { memoryBackend } from "../localstore";
import type { JournalLine } from "./journal";
import { loanMaturities, type PlanItem } from "./cashflow";

const L = (date: string, account: string, tradeCode: string, debit: number, credit: number, tradeName = ""): JournalLine =>
  ({ date, voucher: "1", seq: "", account, accountName: "", debit, credit, tradeCode, tradeName, remark: "", project: "", projectCode: null, wehagoProject: null, dept: "", deptCode: null, deptName: "" }) as unknown as JournalLine;

const opening = [
  { cd_acctit: "29300", mn_amt: 200_000_000, cd_trade: "0000000256", nm_trade: "가은행" },
  { cd_acctit: "29300", mn_amt: 76_000_000, cd_trade: "0000000679", nm_trade: "나캐피탈" },
  { cd_acctit: "10800", mn_amt: 5_000_000, cd_trade: "0000000256" },
];
const lines = [
  L("20260511", "29300", "01107", 0, 300_000_000, "다은행"),
  L("20260921", "29300", "00679", 1_000_000, 0), L("20260921", "93100", "00679", 300_000, 0),
  L("20261021", "29300", "00679", 1_010_000, 0), L("20261021", "93100", "00679", 290_000, 0),
  L("20261123", "29300", "00679", 1_020_000, 0), L("20261123", "93100", "00679", 280_000, 0),
  L("20261117", "93100", "00256", 600_000, 0),
  L("20261205", "29300", "00679", 9_999_999, 0),   // 기준일 뒤: 세지 않음
];
const loanRows = [
  { cd_trade: "0000000256", nm_trade: "가은행_250417", mn_janac: 200_000_000, da_expire: "20260417", ty_refund2: "일시" },
  { cd_trade: "0000000679", nm_trade: "나캐피탈", mn_janac: 75_000_000, da_expire: "20300921", ty_refund2: "분할(원리금)" },
  { cd_trade: "0000001107", nm_trade: "다은행_260511", mn_janac: 300_000_000, da_expire: "20270421", ty_refund2: "일시" },
  { cd_trade: "0000009999", nm_trade: "장부에 없는 곳", mn_janac: 1_000, da_expire: "20270101", ty_refund2: "일시" },
];

describe("loanBooks: 차입금은 장부(차입금 계정 × 거래처코드)로 센다", () => {
  const r = loanBooks({ lines, openingRows: opening, loanRows, asOf: "20261130" });
  const by = (k: string) => r.loans.find((b) => b.key === k)!;
  it("잔액 = 초기이월 + 분개장(대변 − 차변), 차입금현황 잔액은 참고", () => {
    expect(r.loans.map((b) => [b.key, b.balance])).toEqual([["256", 200_000_000], ["679", 72_970_000], ["1107", 300_000_000]]);
    expect(by("679").listed).toBe(75_000_000);
    expect([by("679").repaid, by("679").interest, by("679").interestLast]).toEqual([3_030_000, 870_000, "20261123"]);
    expect(by("1107").borrowed).toBe(300_000_000);
  });
  it("만기·상환 방식은 차입금현황, 만기 뒤 이자 전표는 장부", () => {
    expect([by("256").due, by("256").dueFrom, by("256").kind, by("256").interestAfterDue]).toEqual(["20260417", "차입금현황", "일시", "20261117"]);
    expect(by("256").name).toBe("가은행_250417");
  });
  it("차입금현황에만 있는 줄은 따로", () => expect(r.onlyListed).toMatchObject([{ name: "장부에 없는 곳", listed: 1_000 }]));
  it("사이트에서 넣은 만기일이 차입금현황보다 우선", () => {
    const r2 = loanBooks({ lines, openingRows: opening, loanRows, asOf: "20261130", dueInput: readLoanDue({ "0000000256": "2027-04-17", x: "없음" }) });
    const b = r2.loans.find((x) => x.key === "256")!;
    expect([b.due, b.dueFrom, b.listedDue]).toEqual(["20270417", "입력", "20260417"]);
  });
  it("만기 상태: 없으면 만기에 연장, 예정·상환만 저장값으로. 상환 예정은 분할 방식이어도 그 날짜에 잔액 출금", () => {
    const r4 = loanBooks({ lines, openingRows: opening, loanRows, asOf: "20261130", dueInput: { "256": "20270417", "679": "20270301", "1107": "20280421" },
      stateInput: readLoanState({ "0000000256": "예정", "679": "상환", "1107": "이상한 값" }) });
    expect(r4.loans.map((b) => b.dueState)).toEqual(["예정", "상환", "완료"]);
    expect(loanBooks({ lines, openingRows: opening, loanRows, asOf: "20261130", stateInput: { "256": "예정" } }).loans[0].dueState).toBeNull();
    expect(loanForecastRows(r4.loans).rows.map((x) => [x.ty_refund2, x.repay])).toEqual([["일시", false], ["일시(상환 예정)", true], ["일시", false]]);
  });
  it("거래처코드 없는 차입금은 나누지 못한 금액으로", () => {
    const r3 = loanBooks({ lines: [], openingRows: [{ cd_acctit: "29300", mn_amt: 500 }], loanRows: [], asOf: "20261130" });
    expect([r3.loans.length, r3.noTrade]).toEqual([0, 500]);
  });
  it("전망에 넘길 줄: 잔액은 장부, 만기는 쓰는 만기일", () => {
    const { rows, noDue } = loanForecastRows(r.loans);
    expect(rows.map((x) => [x.cd_trade, x.mn_janac, x.da_expire])).toEqual([["256", 200_000_000, "20260417"], ["679", 72_970_000, "20300921"], ["1107", 300_000_000, "20270421"]]);
    expect(noDue).toEqual([]);
  });
});

const repay777 = (date: string, debit: number) => ({ ...lines[0]!, date, voucher: date, account: "29300", debit, credit: 0, tradeCode: "777", tradeName: "가은행" });
const open777 = [{ cd_acctit: "29300", cd_trade: "0000000777", mn_amt: 10_000 }];

describe("installments: 장부의 상환 패턴으로 분할 상환 추정", () => {
  const r = loanBooks({ lines, openingRows: opening, loanRows, asOf: "20261130" });
  it("이어진 세 달 상환이 있으면 직전 상환액을 매달 같은 날에", () => {
    const x = installments(r.loans, [], "20261130", "20270531");
    expect(x.map((i) => [i.key, i.amount, i.day])).toEqual([["679", 1_020_000, 21]]);
    expect(x[0].events.map((e) => e.date)).toEqual(["20261221", "20270121", "20270221", "20270321", "20270421", "20270521"]);
    expect(x[0].events.every((e) => e.amount === 1_020_000 && e.direction === "out" && !!e.how)).toBe(true);
  });
  it("자금계획에 그 거래처코드 지급이 있는 달은 넣지 않음", () => {
    const plan = [{ id: "plan:0", date: "20261221", direction: "out", amount: 1, source: "plan", label: "", tradeCode: "0000000679" }] as unknown as PlanItem[];
    expect(installments(r.loans, plan, "20261130", "20270531")[0].events.map((e) => e.date)[0]).toBe("20270121");
  });
  it("한 달에 두 번 갚으면 그 달 합계가 한 달 상환액이다(결산의 1년 안 몫과 같은 셈)", () => {
    const L2 = (date: string, debit: number) => repay777(date, debit);
    const b = loanBooks({ lines: ["09", "10", "11"].flatMap((m) => [L2(`2026${m}10`, 100), L2(`2026${m}20`, 200)]), openingRows: open777, loanRows: [], asOf: "20261130" });
    expect(monthlyRepay(b.loans[0]!.repayments, "20261130")).toEqual([{ month: "202609", amount: 300, n: 2, date: "20260920" }, { month: "202610", amount: 300, n: 2, date: "20261020" }, { month: "202611", amount: 300, n: 2, date: "20261120" }]);
    expect(installments(b.loans, [], "20261130", "20270131").map((i) => [i.amount, i.day, i.events.map((e) => e.date)])).toEqual([[300, 20, ["20261220", "20270120"]]]);
  });
  it("이번 달 두 번째 상환 전이면 지난달까지로 보고, 이번 달은 남은 몫만 예상한다", () => {
    const ls = [...["09", "10", "11"].flatMap((m) => [repay777(`2026${m}10`, 100), repay777(`2026${m}20`, 200)]), repay777("20261210", 100)];
    const b = loanBooks({ lines: ls, openingRows: open777, loanRows: [], asOf: "20261212" });
    expect(monthlyRepay(b.loans[0]!.repayments, "20261212").at(-1)).toMatchObject({ month: "202611", amount: 300 });
    expect(installments(b.loans, [], "20261212", "20270131")[0]!.events.map((e) => [e.date, e.amount])).toEqual([["20261220", 200], ["20270120", 300]]);
  });
  it("달마다 상환 횟수가 다르면(한 번 더 앞당겨 갚은 달) 매달 되풀이로 보지 않는다", () => {
    const ls = [repay777("20260910", 100), repay777("20261010", 100), repay777("20261110", 100), repay777("20261115", 3_000)];
    expect(installments(loanBooks({ lines: ls, openingRows: open777, loanRows: [], asOf: "20261130" }).loans, [], "20261130", "20270131")).toEqual([]);
  });
  // 재검토 지적(2026-12-29)과 같은 원인: 말일이 쉬는 날이라 다음 달 첫 영업일로 밀린 상환은 앞 달 것이다.
  describe("말일이 쉬는 날이라 밀린 상환", () => {
    const winter = ["20261031", "20261130", "20261231"].map((d) => repay777(d, 100)), at = (days: string[], asOf: string, plan: PlanItem[] = []) =>
      installments(loanBooks({ lines: [...winter, ...days.map((d) => repay777(d, 100))], openingRows: open777, loanRows: [], asOf }).loans, plan, asOf, "20270430").flatMap((x) => x.events.map((e) => e.date));
    it("밀린 날이 아직 안 왔으면 앞 달 상환이 남아 있다", () => expect(at([], "20270131")).toEqual(["20270201", "20270228", "20270331", "20270430"]));
    it("두 달 연속 밀려도 매달 이어진 상환으로 본다", () => {
      expect(at(["20270201"], "20270210")).toEqual(["20270228", "20270331", "20270430"]);
      expect(at(["20270201", "20270302"], "20270310")).toEqual(["20270331", "20270430"]);
    });
    it("밀린 날에 잡힌 자금계획은 앞 달 상환이다", () =>
      expect(at([], "20270110", [{ id: "p", date: "20270201", direction: "out", amount: 100, source: "plan", label: "", tradeCode: "777" } as unknown as PlanItem])).toEqual(["20270228", "20270331", "20270430"]));
  });
  it("만기 뒤: 연장으로 보는 차입금은 매달 상환이 이어지고, 상환 예정이면 만기일까지만", () => {
    const at = (state: "상환" | "완료") => installments(r.loans.map((b) => (b.key === "679" ? { ...b, due: "20270131", dueState: state } : b)), [], "20261130", "20270331")[0]!.events.map((e) => e.date.slice(0, 6));
    expect(at("완료")).toEqual(["202612", "202701", "202702", "202703"]);
    expect(at("상환")).toEqual(["202612", "202701"]);
  });
  it("자금계획에 잔액을 다 갚는 지급이 있으면 그 뒤 달에는 분할 상환을 더 세지 않는다", () => {
    const b = r.loans.find((x) => x.key === "679")!, free = installments([b], [], "20261130", "20270331")[0]!.events, two = { ...b, balance: free[0]!.amount * 3 };
    const plan = [{ id: "p", date: "20270115", direction: "out", amount: free[0]!.amount * 2, source: "plan", label: "", tradeCode: "679" }] as never;
    expect(installments([two], plan, "20261130", "20270331")[0]!.events.map((e) => e.date.slice(0, 6))).toEqual(["202612"]);
  });
  it("만기 상환 예정이면 만기에는 그 전 분할 상환을 뺀 남은 잔액만 갚는다(두 번 세지 않음)", () => {
    const b = { ...r.loans.find((x) => x.key === "679")!, due: "20270131", dueState: "상환" as const }, pay = installments([b], [], "20261130", "20270331"), before = pay[0]!.events.reduce((s, e) => s + e.amount, 0);
    expect(before).toBeGreaterThan(0);
    expect(loanForecastRows([b], [], "20261130").rows[0]!.mn_janac).toBe(b.balance - before);
  });
  describe("자금계획의 차입처 지급과 맞추기(만기까지 나가는 원금의 합은 잔액을 넘지 않는다)", () => {
    const base = { ...r.loans.find((x) => x.key === "679")!, balance: 10_200_000, due: "20270131", dueState: "상환" as const }, M = 1_020_000;
    const pay = (id: string, date: string, amount: number) => ({ id, date, direction: "out", amount, source: "plan", label: "", tradeCode: "679" }) as unknown as PlanItem;
    const run = (plan: PlanItem[], principal: Record<string, number> = {}, b: typeof base = base) => {
      const of = (p: PlanItem) => principal[p.id] ?? null, est = installments([b], plan, "20261130", "20270331", of);
      const fc = loanForecastRows([b], plan, "20261130", of), row = fc.rows[0]!, m = loanMaturities([row], "20261130", "20270331");
      return { est: est.flatMap((x) => x.events.map((e) => [e.date.slice(0, 6), e.amount])), left: row.mn_janac, added: m.events.map((e) => e.amount), match: m.matches.map((x) => x.planId), planned: [...fc.planned.keys()], paid: Object.fromEntries(fc.principal), due: row.da_expire };
    };
    it("지금 잔액 그대로 갚는 계획이 있으면 그 계획이 상환이고, 분할 상환 예상·만기 상환을 더하지 않는다", () =>
      expect(run([pay("p", "20270115", base.balance)])).toMatchObject({ est: [], left: base.balance, added: [], match: ["p"], planned: ["679"] }));
    it("분할 상환을 뺀 잔액으로 갚는 계획도 상환으로 본다", () =>
      expect(run([pay("p", "20270115", base.balance - M)])).toMatchObject({ est: [["202612", M]], left: base.balance - M, added: [], match: ["p"], planned: ["679"] }));
    it("계획에 만기 전 분할 상환과 마지막 상환이 따로 있으면 둘만 센다", () =>
      expect(run([pay("a", "20261221", M), pay("p", "20270125", base.balance - M)], { a: M, p: base.balance - M })).toMatchObject({ est: [], left: base.balance - M, added: [], match: ["p"], planned: ["679"] }));
    it("계획에 원금 일부만 있으면 만기에는 그만큼 뺀 나머지만 더한다", () =>
      expect(run([pay("a", "20261221", 5_000_000), pay("b", "20270121", M)], { a: 5_000_000, b: M })).toMatchObject({ est: [], left: base.balance - 5_000_000 - M, added: [base.balance - 5_000_000 - M], match: [null], planned: [] }));
    it("일부 상환 계획의 금액이 우연히 남은 잔액과 같아도 만기 상환으로 다시 쓰지 않고, 나머지는 만기에 더한다", () => {
      const half = base.balance / 2;
      expect(run([pay("a", "20270115", half)], { a: half }, { ...base, repayments: [] }))
        .toMatchObject({ est: [], left: half, added: [half], match: [null], planned: [] });
    });
    it("원금과 이자를 합쳐 낸 줄도 원금이 남은 잔액과 같으면 그 줄이 만기 상환이다", () =>
      expect(run([pay("p", "20270131", base.balance + 7_000)], { p: base.balance }, { ...base, repayments: [] }))
        .toMatchObject({ est: [], left: base.balance, added: [], match: ["p"], planned: ["679"] }));
    it("만기보다 훨씬 이르거나 늦게 다 갚는 계획도 상환이라 만기에 또 더하지 않는다", () => {
      for (const d of [addDays(base.due, -40), addDays(base.due, 45)]) for (const known of [{}, { p: base.balance }] as Record<string, number>[])
        expect(run([pay("p", d, base.balance)], known)).toMatchObject({ est: [], added: [], match: ["p"], planned: ["679"] });
    });
    it("만기에 갚는 차입금: 만기 전 계획이 어떤 금액·날짜로 섞여도 분할 상환 예상 + 계획의 원금 + 만기 상환 = 잔액", () => {
      const dates = ["20261205", "20261221", "20270110", "20270121", "20270131"], parts = [M / 2, M, M * 3, base.balance / 2, base.balance - M, base.balance - M / 2], wrong: string[] = [];
      for (const d1 of dates) for (const d2 of dates.filter((d) => d > d1)) for (const a of parts) for (const c of [0, ...parts]) {
        if (a + c > base.balance) continue;
        const r = run([pay("a", d1, a), pay("c", d2, c || 70_000)], { a, c }), sum = r.est.reduce((s, [, x]) => s + Number(x), 0) + a + c + r.added.reduce((s, x) => s + x, 0);
        if (sum !== base.balance) wrong.push(`${d1} ${a} ${d2} ${c} → ${sum}`);
      }
      expect(wrong).toEqual([]);
    });
    it("다른 거래처의 지급은 금액이 같아도 상환이 아니다(거래처코드 앞 0은 무시)", () => {
      const b = { ...base, repayments: [] };
      expect(run([{ ...pay("p", base.due, base.balance), tradeCode: "999" }], {}, b)).toMatchObject({ added: [base.balance], planned: [] });
      expect(run([{ ...pay("p", base.due, base.balance), tradeCode: "0000000679" }], {}, b)).toMatchObject({ added: [], match: ["p"] });
    });
    it("기준일까지의 계획은 만기 상환으로 보지 않는다", () =>
      expect(run([pay("p", "20261130", base.balance)], {}, { ...base, due: "20261205", repayments: [] })).toMatchObject({ added: [base.balance], planned: [] }));
    it("한 달 상환액과 다른 원금을 먼저 갚고 나머지를 다 갚는 계획이면, 그 뒤 달에 분할 상환을 더하지 않는다", () => {
      const half = M / 2, b = { ...base, dueState: "완료" as never };
      expect(run([pay("a", "20261221", half), pay("p", "20270115", base.balance - half)], { a: half }, b))
        .toMatchObject({ est: [], left: base.balance - half, added: [], match: ["p"], planned: ["679"] });
      expect(run([pay("a", "20261221", half), pay("p", "20270225", base.balance - half)], { a: half }, b))
        .toMatchObject({ est: [], left: base.balance - half, added: [], match: ["p"], planned: ["679"] });
    });
    it("원전표를 모르는 지급이 한 달 상환액과 같으면 그달 분할 상환이다", () =>
      expect(run([pay("a", "20261221", M), pay("p", "20270115", base.balance - M)])).toMatchObject({ est: [], left: base.balance - M, added: [], match: ["p"], planned: ["679"] }));
    it("원금이 잔액에 없는 지급(이자·이미 전표로 뺀 원금)은 금액이 남은 잔액과 같아도 만기 상환으로 보지 않는다", () =>
      expect(run([pay("i", "20270125", base.balance - M)], { i: 0 })).toMatchObject({ est: [["202612", M]], left: base.balance - M, added: [base.balance - M], match: [null], planned: [] }));
    it.each(["완료", "상환"] as const)("만기 앞뒤 31일 어느 날에 다 갚는 계획이든 상환으로 보고, 나가는 원금의 합은 잔액과 같다(%s)", (state) => {
      const b = { ...base, dueState: state as never }, wrong: string[] = [];
      for (let d = addDays(base.due, -31); d <= addDays(base.due, 31); d = addDays(d, 1)) {
        // 그 달에 계획 지급이 있을 때의 분할 상환 예상(그 앞 달까지)을 먼저 구하고, 남은 잔액을 그날 다 갚는 계획을 넣는다. 만기 뒤 원금 일부를 먼저 갚는 계획도 함께 본다.
        const before = run([pay("p", d, 1)], { p: 1 }, b).est.filter(([m]) => String(m) < d.slice(0, 6)).reduce((s, [, x]) => s + Number(x), 0), rest = base.balance - before;
        for (const known of [false, true]) {
          const r = run([pay("p", d, rest)], known ? { p: rest } : {}, b), out = r.est.reduce((s, [, x]) => s + Number(x), 0) + rest;
          if (out !== base.balance || r.added.length || r.match[0] !== "p" || r.planned[0] !== "679") wrong.push(`${d} ${known} ${JSON.stringify(r)}`);
        }
      }
      expect(wrong).toEqual([]);
    });
    it("만기 뒤 원금 일부를 먼저 갚고 나머지를 갚는 계획도 마지막 줄을 상환으로 본다", () => {
      const rest = base.balance - M - 3_000_000;
      expect(run([pay("a", "20270110", M), pay("b", "20270210", 3_000_000), pay("p", "20270225", rest - M)], { a: M, b: 3_000_000, p: rest - M }, { ...base, dueState: "완료" as never }))
        .toMatchObject({ est: [["202612", M]], left: rest - M, added: [], match: ["p"], planned: ["679"] });
    });
    it("이자만 내는 계획은 원금으로 빼지 않는다: 그 뒤 달 분할 상환이 끊기지 않음", () => {
      const b = { ...base, balance: M * 2, due: "20280131", dueState: "완료" as never };
      expect(run([pay("i", "20261221", M * 2)], { i: 0 }, b).est).toEqual([["202701", M], ["202702", M]]);
    });
    // 2차 코드 검토(2026-12-28)
    it("만기 상환 예정인데 원금 일부를 만기 뒤에 갚는 계획이면, 만기에는 그 몫을 뺀 나머지만 더한다", () =>
      expect(run([pay("a", "20270215", 50)], { a: 50 }, { ...base, balance: 200, repayments: [] })).toMatchObject({ added: [150], paid: { a: 50 } }));
    it("뒤 달에 한 달 상환액을 갚는 계획은 원전표를 몰라도 남겨 두고 분할 상환을 예상한다", () => {
      const r = run([pay("a", "20270215", M)], {}, { ...base, balance: M * 2, due: "20300921", dueState: "완료" as never });
      expect([r.est, r.paid]).toEqual([[["202612", M]], { a: M }]);
    });
    it("자금계획이 갚는 차입금은 만기일이 아니라 갚는 날의 상환이다(만기가 지났거나 만기를 몰라도)", () => {
      for (const due of ["20270420", "20261101", null]) {
        const b = { ...base, due: due as string, repayments: [], dueState: "완료" as never };
        expect(run([pay("p", "20270115", b.balance)], {}, b)).toMatchObject({ due: "20270115", match: ["p"], added: [], planned: ["679"], paid: { p: b.balance } });
        expect(loanForecastRows([b], [pay("p", "20270115", b.balance)], "20261130").noDue).toEqual([]);
      }
    });
    it("만기 상환 예정: 만기 앞뒤 어느 날의 계획이든 나가는 원금의 합은 잔액이고, 줄마다 센 원금도 그 합과 맞는다", () => {
      const dates = ["20261205", "20270121", "20270131", "20270205", "20270315"], parts = [M / 2, M, base.balance / 2, base.balance - M], wrong: string[] = [];
      for (const d1 of dates) for (const d2 of dates.filter((d) => d > d1)) for (const a of parts) for (const c of parts) for (const known of [{ a, c }, {}] as Record<string, number>[]) {
        if (a + c > base.balance) continue;
        const r = run([pay("a", d1, a), pay("c", d2, c)], known), sum = [...r.est.map(([, x]) => Number(x)), ...Object.values(r.paid), ...r.added].reduce((s, x) => s + x, 0);
        if (sum !== base.balance || (known.a && r.paid.a !== a)) wrong.push(`${d1} ${a} ${d2} ${c} ${!!known.a} → ${sum}`);
      }
      expect(wrong).toEqual([]);
    });
  });
  it("상환이 끊겼으면(두 달 넘게 없음) 추정하지 않음", () => expect(installments(r.loans, [], "20270228", "20270831")).toEqual([]));
});

describe("installments: 1~2월에는 작년 상환도 함께 본다(사용자 2026-12-04 Q8)", () => {
  const prev = [
    L("20261121", "29300", "00679", 1_000_000, 0), L("20261221", "29300", "00679", 1_000_000, 0),
  ];
  const cur = [L("20270121", "29300", "00679", 1_010_000, 0)];
  const open27 = [{ cd_acctit: "29300", mn_amt: 70_000_000, cd_trade: "0000000679", nm_trade: "나캐피탈" }];
  const books = (prevLines: typeof prev, asOf: string) => loanBooks({ lines: cur, prevLines, openingRows: open27, loanRows: [], asOf }).loans;
  it("올해 상환 1회 + 작년 11·12월 상환 → 이어진 세 달로 보고 2월부터 추정", () => {
    expect(installments(books([], "20270131"), [], "20270131", "20270430")).toEqual([]);   // 작년 줄 없이는 못 봄
    const x = installments(books(prev, "20270131"), [], "20270131", "20270430");
    expect(x.map((i) => [i.key, i.amount, i.day, i.count])).toEqual([["679", 1_010_000, 21, 3]]);
    expect(x[0].events.map((e) => e.date)).toEqual(["20270221", "20270321", "20270421"]);
  });
  it("작년 연말 대체(장기차입금 → 유동성장기부채, 같은 날 같은 거래처 같은 금액 대변)는 상환으로 세지 않음", () => {
    const withMove = [...prev, L("20261231", "29300", "00679", 50_000_000, 0), L("20261231", "26400", "00679", 0, 50_000_000)];
    const x = installments(books(withMove, "20270131"), [], "20270131", "20270430");
    expect(x.map((i) => [i.key, i.count])).toEqual([["679", 3]]);
  });
  it.each([2027, 2028, 2030])("한 달에 두 번 갚는 차입금: %i년 1월 첫 상환 뒤에도 남은 상환과 다음 달이 나온다", (y) => {
    const prevLines = ["10", "11", "12"].flatMap((m) => [repay777(`${y - 1}${m}10`, 100), repay777(`${y - 1}${m}20`, 200)]);
    const b = loanBooks({ lines: [repay777(`${y}0110`, 100)], prevLines, openingRows: open777, loanRows: [], asOf: `${y}0112` });
    expect(b.loans[0]).toMatchObject({ repaid: 100, balance: 9_900 });   // 작년 상환은 올해 상환액·잔액에 들어가지 않는다
    expect(installments(b.loans, [], `${y}0112`, `${y}0228`)[0]?.events.map((e) => [e.date, e.amount])).toEqual([[`${y}0120`, 200], [`${y}0220`, 300]]);
  });
});

// 코덱스 검토 계산 M05·M03. 여러 해로 확인.
describe("차입금: 규칙(기준월 − 2)과 계정 대체", () => {
  it.each([2026, 2028, 2030])("8·9·10월 상환, 기준일 %i-12-01 → 12월 상환 예상(기준월 − 2보다 앞일 때만 멈춤)", (y) => {
    const ls = [L(`${y}0815`, "29300", "00679", 1_000_000, 0), L(`${y}0915`, "29300", "00679", 1_000_000, 0), L(`${y}1015`, "29300", "00679", 1_000_000, 0)];
    const open = [{ cd_acctit: "29300", mn_amt: 50_000_000, cd_trade: "0000000679" }];
    const r = loanBooks({ lines: ls, openingRows: open, loanRows: [], asOf: `${y}1201` });
    expect(installments(r.loans, [], `${y}1201`, `${y}1231`)[0]?.events.map((e) => e.date)).toEqual([`${y}1215`]);
    expect(installments(r.loans, [], `${y + 1}0101`, `${y + 1}0131`)).toEqual([]);
  });
  it.each([2027, 2029])("올해 장부의 차입금 계정 대체(장기 → 유동성, 같은 날·거래처·금액)는 차입·상환이 아님(%i)", (y) => {
    const ls = [L(`${y}0630`, "29300", "00679", 10_000_000, 0), L(`${y}0630`, "26400", "00679", 0, 10_000_000)];
    const open = [{ cd_acctit: "29300", mn_amt: 50_000_000, cd_trade: "0000000679" }];
    const b = loanBooks({ lines: ls, openingRows: open, loanRows: [], asOf: `${y}1231` }).loans[0]!;
    expect([b.balance, b.borrowed, b.repaid, b.repayments.length]).toEqual([50_000_000, 0, 0, 0]);
  });
  it.each([2027, 2030])("다른 전표이거나 거래처코드가 없으면 대체로 묶지 않는다(%i)", (y) => {
    const other = [{ ...L(`${y}0630`, "29300", "00679", 10_000_000, 0), voucher: "1" }, { ...L(`${y}0630`, "26400", "00679", 0, 10_000_000), voucher: "2" }];
    expect(loanMoves(other).size).toBe(0);
    const noTrade = [L(`${y}0630`, "29300", "", 10_000_000, 0), L(`${y}0630`, "26400", "", 0, 10_000_000)];
    expect(loanMoves(noTrade).size).toBe(0);
    expect(loanMoves([L(`${y}0630`, "29300", "00679", 10_000_000, 0), L(`${y}0630`, "26400", "00679", 0, 10_000_000)]).size).toBe(2);
  });
});

// PR 351 검토 지적: 은행에 낼 이자까지 원금 상환으로 보면 배당 판단에서 이자가 어디에서도 빠지지 않는다.
describe("자금계획 지급 가운데 차입금 원금 몫", () => {
  const v = (account: string, debit: number, credit: number) => ({ date: "20261210", voucher: "7", account, accountName: "", debit, credit, tradeCode: "9", tradeName: "", remark: "" }) as unknown as JournalLine;
  it("원전표의 차입금 차변만 원금이다", () => {
    expect(planPrincipal(30, [v("93100", 30, 0), v("25300", 0, 30)], "9")).toBe(0);                                          // 이자만
    expect(planPrincipal(130, [v("26000", 100, 0), v("93100", 30, 0), v("25300", 0, 130)], "9")).toBe(100);                  // 원금 + 이자 한 줄
    const two = [v("26000", 100, 0), v("93100", 30, 0), v("25300", 0, 100), v("25300", 0, 30)];
    expect([planPrincipal(100, two, "9"), planPrincipal(30, two, "9")]).toEqual([100, 0]);                                   // 두 줄로 나눔
    expect(planPrincipal(30, [], "9")).toBe(0);                                                                              // 원전표 모름: 출금에 그대로 남긴다
  });
});

describe("차입금 만기는 고친 칸만 저장한다(사용자 2026-12-28 「둘 다 고치기」)", () => {
  const open = async () => { const b = memoryBackend(); await b.set(LOAN_DUE_KEY, { 1: "20270101", 2: "20270202" }); await b.set(LOAN_STATE_KEY, { 1: "예정", 2: "상환" }); return b; };
  it("한 차입처만 고치면 다른 곳에서 넣은 차입처의 만기와 상태가 남는다", async () => {
    const b = await open(), next = { due: { 1: "20270303", 2: "20270202" }, state: { 1: "예정", 2: "상환" } };
    expect(await saveLoanDue(b, { 1: "20270303" }, {})).toEqual(next);
    expect(await b.get(LOAN_DUE_KEY)).toEqual(next.due); expect(await b.get(LOAN_STATE_KEY)).toEqual(next.state);
    expect((await saveLoanDue(b, {}, { 2: null })).state).toEqual({ 1: "예정" });
  });
  it("만기일을 비우면 그 차입처의 상태도 지우고, 만기일 없는 상태는 저장하지 않는다", async () => {
    expect(await saveLoanDue(await open(), { 1: null }, { 3: "상환" })).toEqual({ due: { 2: "20270202" }, state: { 2: "상환" } });
  });
  // 두 PC를 합치면 만기일은 지워지고 상태만 남을 수 있다. 화면에는 「만기에 연장(기본)」으로 보이므로 새 만기일에 옛 상태가 붙으면 안 된다(코드 검토 2026-12-28).
  it("만기일 없이 남은 옛 상태는 새로 넣은 만기일에 붙지 않는다", async () => {
    const b = memoryBackend(); await b.set(LOAN_STATE_KEY, { 1: "상환" });
    expect(await saveLoanDue(b, { 1: "20280101" }, {})).toEqual({ due: { 1: "20280101" }, state: {} });
    expect(await saveLoanDue(b, {}, { 1: "예정" })).toEqual({ due: { 1: "20280101" }, state: { 1: "예정" } });
  });
  it("만기일과 상태를 한 번에 저장한다: 하나만 저장되고 못 했다고 알리지 않게", async () => {
    const b = await open(), calls: string[][] = [];
    await saveLoanDue({ ...b, atomic: async (keys, change) => { calls.push(keys); change(new Map()); } }, { 1: null }, {});
    expect(calls).toEqual([[LOAN_DUE_KEY, LOAN_STATE_KEY]]);
  });
});
