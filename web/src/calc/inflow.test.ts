import { describe, it, expect } from "vitest";
import { howText } from "./how";
import { expectedInflows, latePlanOutflows, openPlan, receivedGap, planSettlement, settledPlanIds, type Book } from "./inflow";
import { parsePlan, forecastWeeks } from "./cashflow";
import { receivables } from "./receivables";
import { linkPlanToJournal } from "./keys";
import { tradeChainOf } from "./openingtrade";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const L = (d: string, v: string, acct: string, dr: number, cr: number, trade: string, name: string): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), tradeCode: trade, tradeName: name });

/** 화면처럼: 받은 계획 전체로 끝난 줄을 한 번 판정해 넘긴다. */
const late = (plan: Parameters<typeof settledPlanIds>[0], asOf: string, book: Book) => latePlanOutflows(plan, asOf, settledPlanIds(plan, book, asOf));

// 기준일 2026-11-30(월). 다음 금요일 12-04.
const ar = receivables([
  L("20261015", "1", "10800", 1_000, 0, "A", "가"),   // +60 = 12-14 → 예상 입금 12-14
  L("20260901", "2", "10800", 500, 0, "B", "나"),     // +60 = 10-31 지남 → 이번 주(12-04) 예상
  L("20261020", "3", "10800", 700, 0, "C", "(주)다"), // 자금계획 입금에 같은 거래처·금액 → 한 번만
  L("20261021", "4", "10800", 900, 0, "0000000005", "사"),   // 자금계획에 같은 거래처(코드 앞 0 다름) 입금이 있는데 금액이 다름
], [{ cd_acctit: "10800", cd_trade: "D", nm_trade: "라", mn_amt: 300 }], "20261130");
const plan = parsePlan([
  { date: "20261210", yn_inout: "입금", nm_trade: "다", cd_trade: "C", mn_fplan: "700" },
  { date: "20261211", yn_inout: "입금", nm_trade: "가", cd_trade: "ZZ", mn_fplan: "1,000" }, // 이름은 같아도 코드가 달라 다른 거래처
  { date: "20261125", yn_inout: "입금", nm_trade: "마", mn_fplan: "400" },
  { date: "20261218", yn_inout: "입금", nm_trade: "사", cd_trade: "5", mn_fplan: "1,000" },   // 예정일 지났는데 안 들어옴
  { date: "20261125", yn_inout: "지급", nm_trade: "바", mn_fplan: "9" },     // 지급은 해당 없음
]).items;

describe("expectedInflows (들어올 돈 예상)", () => {
  const r = expectedInflows({ plan, receivables: ar, asOf: "20261130" });
  it("미수는 매출일 + 60일을 예상 입금일로(입금예정일 자료가 없어 짐작)", () => {
    expect(r.events.find((e) => e.id === "ar:A:0")).toMatchObject({ date: "20261214", amount: 1_000, direction: "in", source: "receivable", dateAssumed: true });
  });
  it("예상일이 지난 미수와 지난 자금계획 입금은 이번 주 금요일 예상 입금으로", () => {
    expect(r.events.find((e) => e.id === "ar:B:0")).toMatchObject({ date: "20261204", amount: 500, lateFrom: "20261031" });
    expect(r.events.find((e) => e.id === "late:plan:2")).toMatchObject({ date: "20261204", amount: 400, source: "plan", lateFrom: "20261125" });
    expect(r.events.map((e) => e.id)).not.toContain("late:plan:3");
  });
  it("자금계획 입금과 같은 거래처코드·같은 금액인 미수는 한 번만(자금계획 쪽을 씀), 이름만 같으면 따로", () => {
    expect(r.events.map((e) => e.id)).not.toContain("ar:C:0");
    expect(r.inPlan).toEqual([{ id: "ar:C:0", planId: "plan:0" }]);
    expect(r.events.map((e) => e.id)).toContain("ar:A:0");
  });
  it("같은 거래처 자금계획 입금이 있는데 금액이 다르면 예상에 넣지 않고 '금액 다름'으로(자금계획 날짜·금액이 확정 일정)", () => {
    expect(r.events.map((e) => e.id)).not.toContain("ar:0000000005:0");
    expect(r.mismatch).toEqual([{ tradeCode: "0000000005", tradeName: "사", open: [900], plan: [{ planId: "plan:3", date: "20261218", amount: 1_000 }] }]);
  });
  it("자금계획에 없는 미수 목록", () => {
    expect(r.notInPlan.sort()).toEqual(["ar:A:0", "ar:B:0"]);
    expect(r.assumedTotal).toBe(1_500);   // 날짜를 짐작한 미수 금액 합(화면에 보임)
  });
  it("날짜를 모르는 작년 미수는 날짜 없음 목록으로", () => {
    expect(r.undated).toEqual([{ tradeName: "라", amount: 300 }]);
  });
  it("4주 전망에 expected 로 넘기면 4주 안의 예상 입금만 남는다(잔액은 report/derive.ts projectFourWeeks 한 곳)", () => {
    const f = forecastWeeks({ asOf: "20261130", expected: r.events });
    expect(f.expected.filter((e) => e.direction === "in").map((e) => e.date).sort()).toEqual(r.events.filter((e) => e.direction === "in" && e.date > "20261130" && e.date <= f.weeks[3]!.to).map((e) => e.date).sort());
    expect(f.weeks[2]).toEqual({ from: "20261214", to: "20261220" }); // 12-14 는 달력 셋째 주(첫 주는 12-01~12-06)
  });
});

describe("미수 ↔ 자금계획 입금: 비고의 원전표(거래처코드·원전표일자·금액)로 먼저 잇기", () => {
  const ar2 = receivables([
    L("20261020", "1", "10800", 700, 0, "0000000256", "가"),
    L("20261022", "2", "10800", 700, 0, "0000000256", "가"),
  ], [], "20261130");
  const p2 = parsePlan([
    { date: "20261215", yn_inout: "입금", nm_trade: "가", cd_trade: "256", mn_fplan: "700", rmk_fplan: "외상매출금 - 0000000256-2026102201-[지급예정일:2026.12.15]" },
  ]).items;
  const r = expectedInflows({ plan: p2, receivables: ar2, asOf: "20261130" });
  it("원전표일자가 같은 미수만 자금계획 건으로 보고, 다른 날 미수는 자금계획에 없음", () => {
    expect(r.inPlan).toEqual([{ id: "ar:0000000256:1", planId: "plan:0" }]);
    expect(r.notInPlan).toEqual(["ar:0000000256:0"]);
    expect(r.mismatch).toEqual([]);
  });
});

describe("원전표 없는 자금계획 입금: 같은 거래처·금액 미수가 둘 이상이면 고르지 않음", () => {
  const ar3 = receivables([
    L("20261020", "1", "10800", 700, 0, "7", "가"),
    L("20261022", "2", "10800", 700, 0, "7", "가"),
  ], [], "20261130");
  const p3 = parsePlan([{ date: "20261215", yn_inout: "입금", nm_trade: "가", cd_trade: "7", mn_fplan: "700" }]).items;
  const r = expectedInflows({ plan: p3, receivables: ar3, asOf: "20261130" });
  it("둘 다 확인 필요(ambiguous), 예상에도 자금계획에 없음에도 넣지 않음", () => {
    expect(r.inPlan).toEqual([]);
    expect(r.ambiguous).toEqual([{ planId: "plan:0", ids: ["ar:7:0", "ar:7:1"] }]);
    expect(r.notInPlan).toEqual([]);
    expect(r.events.filter((e) => e.source === "receivable")).toEqual([]);
  });
});

// 검토 지적(2026-12-29): 첫 화면의 「60일 넘은 미수」도 예상 입금과 같은 짝으로 본다.
describe("미수마다 자금계획에 잡힌 입금 예정일(planned)", () => {
  const ar5 = receivables([L("20260901", "1", "10800", 1_000, 0, "7", "가"), L("20260910", "2", "10800", 500, 0, "7", "가")], [], "20261130");
  const of = (rows: [string, string][]) => { const r = expectedInflows({ plan: parsePlan(rows.map(([date, mn_fplan]) => ({ date, yn_inout: "입금", nm_trade: "가", cd_trade: "7", mn_fplan }))).items, receivables: ar5, asOf: "20261130" }); return ["ar:7:0", "ar:7:1"].map((id) => r.planned.get(id) ?? null); };
  it("금액이 꼭 같은 계획, 나눠 받는 계획, 여러 건을 한 번에 받는 계획", () => {
    expect(of([["20261210", "1000"]])).toEqual(["20261210", null]);
    expect(of([["20261210", "600"], ["20261224", "400"]])).toEqual(["20261224", null]);
    expect(of([["20261218", "1500"]])).toEqual(["20261218", "20261218"]);
  });
  it("계획이 모자라거나 예정일이 지났으면 잡힌 것이 아니다", () => {
    expect(of([["20261210", "600"]])).toEqual([null, null]);
    expect(of([["20261120", "1000"]])).toEqual([null, null]);
  });
});

describe("latePlanOutflows (예정일 지난 자금계획 지급 → 이번 주 예상 출금)", () => {
  const p = parsePlan([
    { date: "20261125", yn_inout: "지급", nm_trade: "바", mn_fplan: "9" },    // 지남
    { date: "20261130", yn_inout: "지급", nm_trade: "아", mn_fplan: "20" },   // 장부일 당일도 지난 것
    { date: "20261201", yn_inout: "지급", nm_trade: "자", mn_fplan: "300" },  // 앞날: 확정 일정 그대로
    { date: "20261120", yn_inout: "입금", nm_trade: "차", mn_fplan: "50" },   // 입금은 해당 없음
  ]).items;
  const late = latePlanOutflows(p, "20261130").events;
  it("설명은 「지급」이라 쓴다(「납부」는 세금에만, 2026-12-07 제안서 20번)", () => {
    expect(howText(late[0]!.how)).toContain("이미 지급한 것으로 확인되지 않음");
    expect(howText(late[0]!.how)).not.toContain("납부");
  });
  it("지난 지급만 이번 주 금요일(12-04)로, 원래 예정일은 lateFrom", () => {
    expect(late.map((e) => [e.id, e.date, e.amount, e.lateFrom])).toEqual([["late:plan:0", "20261204", 9, "20261125"], ["late:plan:1", "20261204", 20, "20261130"]]);
  });
  it("4주 전망의 예상 출금에만 들어감(자금계획 확정 줄은 따로)", () => {
    const f = forecastWeeks({ asOf: "20261130", expected: late });
    expect(f.expected.map((e) => e.id)).toEqual(["late:plan:0", "late:plan:1"]);
    expect(f.expected.every((e) => e.date <= f.weeks[0]!.to)).toBe(true);
  });
  it("지난 지급이 없으면 빈 목록", () => { expect(latePlanOutflows(p, "20261101").events).toEqual([]); });
});

// 손계산. 거래처 9 미지급금: 10/15 매입 1,100(원전표 2026101501) → 11/10 지급 1,100 (잔액 0).
//          거래처 8 미지급금: 10/20 매입 2,200(원전표 2026102001) 아직 안 냄 (잔액 2,200).
//          거래처 7 외상매출금: 10/05 매출 3,300 → 11/12 입금 3,300 (잔액 0).
describe("이미 끝난 자금계획 줄은 다시 세지 않음(원전표 + 거래처 잔액)", () => {
  const J: JournalLine[] = [
    L("20261015", "1", "25300", 0, 1_100, "0000000009", "구"), L("20261110", "2", "25300", 1_100, 0, "9", "구"),
    L("20261020", "3", "25300", 0, 2_200, "8", "팔"),
    L("20261005", "4", "10800", 3_300, 0, "7", "칠"), L("20261112", "5", "10800", 0, 3_300, "7", "칠"),
  ];
  const P = parsePlan([
    { date: "20261110", yn_inout: "지급", cd_trade: "9", nm_trade: "구", mn_fplan: "1,100", rmk_fplan: "매입 - 0000000009-2026101501-[지급예정일:2026.11.10]-" },
    { date: "20261120", yn_inout: "지급", cd_trade: "8", nm_trade: "팔", mn_fplan: "2,200", rmk_fplan: "매입 - 0000000008-2026102001-[지급예정일:2026.11.20]-" },
    { date: "20261112", yn_inout: "입금", cd_trade: "7", nm_trade: "칠", mn_fplan: "3,300", rmk_fplan: "매출 - 0000000007-2026100501-[입금예정일:2026.11.12]-" },
    { date: "20261115", yn_inout: "지급", cd_trade: "6", nm_trade: "육", mn_fplan: "50" }, // 원전표 없음 → 판단 안 함
  ]).items;
  it("장부에 줄 돈이 안 남은 지급은 빼고 paid 에 적음, 남은 것과 판단 못 하는 것은 예상 출금", () => {
    const r = late(P, "20261130", { lines: J, openingRows: [] });
    expect(r.paid).toEqual(["plan:0"]);
    expect(r.events.map((e) => [e.id, e.amount])).toEqual([["late:plan:1", 2_200], ["late:plan:3", 50]]);
  });
  it("초기이월을 모르면(잔액을 모름) 판단하지 않고 모두 예상 출금", () => {
    expect(late(P, "20261130", { lines: J, openingRows: null }).events).toHaveLength(3);
    expect(latePlanOutflows(P, "20261130").events).toHaveLength(3);
  });
  it("이미 들어온 지난 입금도 예상 입금에서 뺌", () => {
    const ar2 = receivables(J, [], "20261130");
    expect(expectedInflows({ plan: P, receivables: ar2, asOf: "20261130" }).events.map((e) => e.amount)).toEqual([3_300]);
    expect(expectedInflows({ plan: P, receivables: ar2, asOf: "20261130", done: settledPlanIds(P, { lines: J, openingRows: [] }, "20261130") }).events).toEqual([]);
  });
  // 4-3(2026-12-29 전수 조사): 계산서 금액을 일부만 받으면 자금계획 줄은 전액으로 남아 있어도 남은 미수까지만 들어올 것으로 본다.
  describe("일부만 받은 입금 예정", () => {
    const rows = (d: string) => parsePlan([{ date: d, yn_inout: "입금", cd_trade: "7", nm_trade: "칠", mn_fplan: "3,300", rmk_fplan: `매출 - 0000000007-2026100501-[입금예정일:${d}]-` }]).items;
    const half = [L("20261005", "4", "10800", 3_300, 0, "7", "칠"), L("20261112", "5", "10800", 0, 1_300, "7", "칠")];
    const same = { lines: half, openingRows: [], bookDay: "20261130", planDay: "20261130" };
    it("앞날 줄도 지난 줄도 남은 미수 2,000 만 센다(같은 날 받은 자료여도)", () => {
      const next = openPlan(rows("20261210"), "20261130", same);
      expect(next.map((p) => [p.amount, p.billed])).toEqual([[2_000, 3_300]]);
      expect(linkPlanToJournal(next, half)[0]!.status).toBe("하나");   // 줄인 뒤에도 원전표를 찾는다
      const late = openPlan(rows("20261120"), "20261130", same), ar2 = receivables(half, [], "20261130");
      const r = expectedInflows({ plan: late, receivables: ar2, asOf: "20261130", done: planSettlement(rows("20261120"), same, "20261130").done });
      expect(r.events.map((e) => e.amount)).toEqual([2_000]);
      expect([r.mismatch, r.notInPlan]).toEqual([[], []]);
    });
    it("다 받은 줄은 앞날 줄이어도 뺀다, 초기이월을 모르면 그대로 둔다", () => {
      const all = [half[0]!, L("20261112", "5", "10800", 0, 3_300, "7", "칠")];
      expect(openPlan(rows("20261210"), "20261130", { ...same, lines: all })).toEqual([]);
      expect(openPlan(rows("20261210"), "20261130", { ...same, openingRows: null })[0]!.amount).toBe(3_300);
    });
    // 검토 지적(2026-12-29): 올해 초 거래처별 잔액을 모르면 「받을 것이 0」이 아니라 「모름」이다.
    it("초기이월이 거래처별로 안 나뉘었거나 아직 이월 전이면 입금 예정을 그대로 둔다", () => {
      const p = parsePlan([{ date: "20270120", yn_inout: "입금", cd_trade: "7", nm_trade: "칠", mn_fplan: "3,300", rmk_fplan: "매출 - 0000000007-2026120501-[입금예정일:2027.01.20]-" }]).items;
      const prevLines = [L("20261205", "4", "10800", 3_300, 0, "7", "칠")], b = { lines: [] as JournalLine[], prevLines, bookDay: "20270105", planDay: "20270105" };
      const row = (cd_trade: string) => [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 3_300, cd_trade, nm_trade: "" }];
      for (const openingRows of [[], row(""), row("7")]) expect(openPlan(p, "20270105", { ...b, openingRows }).map((x) => x.amount), JSON.stringify(openingRows)).toEqual([3_300]);
      expect([...planSettlement(p, { ...b, openingRows: [] }, "20270105").judged]).toEqual([]);
    });
    it("지급도 이월 전이면 잔액 0을 낸 것으로 보지 않는다", () => {
      const p = parsePlan([{ date: "20270104", yn_inout: "지급", cd_trade: "8", nm_trade: "팔", mn_fplan: "2,200", rmk_fplan: "매입 - 0000000008-2026122001-[지급예정일:2027.01.04]-" }]).items;
      expect([...settledPlanIds(p, { lines: [], openingRows: [], prevLines: [L("20261220", "3", "25300", 0, 2_200, "8", "팔")] }, "20270105")]).toEqual([]);
    });
    // 재검토 지적(2026-12-29): 작년에 다 갚아 이월이 0원인 계정이 있으면 그 방향의 끝남 판정이 한 해 내내 꺼졌다.
    it("작년 초 잔액을 작년에 다 갚아 0원으로 넘어온 계정은 이월 전이 아니다(작년 초 잔액을 알 때)", () => {
      const p = parsePlan([{ date: "20270304", yn_inout: "지급", cd_trade: "8", nm_trade: "팔", mn_fplan: "2,200", rmk_fplan: "매입 - 0000000008-2027020101-[지급예정일:2027.03.04]-" }]).items;
      const lines = [L("20270201", "1", "25300", 0, 2_200, "8", "팔"), L("20270228", "2", "25300", 2_200, 0, "8", "팔")], prevLines = [L("20260301", "3", "25100", 5_000, 0, "9", "구")];
      const chain = tradeChainOf({ rows: [{ cd_acctit: "25100", nm_acctit: "외상매입금", mn_amt: 5_000 }], trades: new Map([["25100", [{ cd_trade: "9", nm_trade: "구", mn_tr: 5_000 }]]]) }, false);
      const openingRows = [{ cd_acctit: "25100", nm_acctit: "외상매입금", mn_amt: 0 }], done = (tradeChain?: typeof chain) => [...settledPlanIds(p, { lines, openingRows, prevLines, tradeChain }, "20270310")];
      expect(done(chain)).toEqual([p[0]!.id]);
      expect(done(), "작년 초 잔액을 모르면 그대로 모름").toEqual([]);
      // 작년에 덜 갚았는데 이월이 비었으면 작년 초 잔액을 알아도 아직 이월 전이다.
      expect([...settledPlanIds(p, { lines, openingRows, prevLines: [L("20260301", "3", "25100", 4_000, 0, "9", "구")], tradeChain: chain }, "20270310")]).toEqual([]);
      // 작년 초 잔액이 있는데 거래처별로 모르고 작년 전표도 없으면, 넘어왔어야 할 잔액을 모르는 것이다.
      const blind = tradeChainOf({ rows: [{ cd_acctit: "25100", nm_acctit: "외상매입금", mn_amt: 5_000 }], trades: null }, false);
      expect([...blind.unknown]).toEqual(["25100"]);
      expect([...settledPlanIds(p, { lines, openingRows, prevLines: [], tradeChain: blind }, "20270310")]).toEqual([]);
    });
    it("지급은 일부만 냈어도 그대로 둔다(출금 예정을 작게 보이지 않게)", () => {
      const p = parsePlan([{ date: "20261210", yn_inout: "지급", cd_trade: "8", nm_trade: "팔", mn_fplan: "2,200", rmk_fplan: "매입 - 0000000008-2026102001-[지급예정일:2026.12.10]-" }]).items;
      const lines = [L("20261020", "3", "25300", 0, 2_200, "8", "팔"), L("20261110", "9", "25300", 1_000, 0, "8", "팔")];
      expect(openPlan(p, "20261130", { ...same, lines })[0]!.amount).toBe(2_200);
    });
  });
  it("같은 거래처에 작년 잔액이 남아 있으면 끝났다고 보지 않음", () => {
    const r = late(P, "20261130", { lines: J, openingRows: [{ cd_acctit: "25300", cd_trade: "9", nm_trade: "구", mn_amt: 1_100 }] });
    expect(r.paid).toEqual([]);
  });
});

describe("자금계획에 없는 미수: 거래처 실제 입금 습관으로 예상 입금일", () => {
  const ar4 = receivables([
    L("20261101", "1", "10800", 1_000, 0, "A", "가"),
    L("20260901", "2", "10800", 500, 0, "B", "나"),
    L("20260601", "3", "10800", 300, 0, "D", "라"),
  ], [], "20261130");
  const habits = { byTrade: new Map([["A", { avgDays: 30, maxDays: 40, count: 3 }], ["B", { avgDays: 90, maxDays: 100, count: 1 }]]), companyDays: 45 };
  const r = expectedInflows({ plan: [], receivables: ar4, asOf: "20261130", habits });
  it("기록 2건 이상인 거래처는 그 평균(A: 11-01 + 30일 = 12-01)", () => {
    expect(r.events.find((e) => e.id === "ar:A:0")).toMatchObject({ date: "20261201" });
    expect(r.events.find((e) => e.id === "ar:A:0")!.label).toContain("이 거래처 실제 평균 30일");
  });
  it("기록이 적으면 회사 평균(B: 1건 → 45일, 한도 90일 안 → 이번 주)", () => {
    expect(r.events.find((e) => e.id === "ar:B:0")).toMatchObject({ date: "20261204", lateFrom: "20261016" });
  });
  it("그 거래처가 받아 온 것보다 더 밀린 미수는 예상 입금에 넣지 않고 stale(D: 기록 없음 → 회사 평균 두 배 90일)", () => {
    expect(r.events.map((e) => e.id)).not.toContain("ar:D:0");
    expect(r.stale).toEqual([{ id: "ar:D:0", tradeName: "라", date: "20260601", amount: 300, days: 182, limit: 90 }]);
  });
  it("습관을 주지 않으면 예전처럼 60일, stale 없음", () => {
    const q = expectedInflows({ plan: [], receivables: ar4, asOf: "20261130" });
    expect(q.stale).toEqual([]);
    expect(q.events.find((e) => e.id === "ar:D:0")).toMatchObject({ date: "20261204" });
  });
});

describe("금요일이 공휴일이면 그 전 영업일을 출금일로(실제 자금계획: 2026-12-24·12-31에 지급 줄)", () => {
  it("thisWeekFriday", async () => {
    const { thisWeekFriday } = await import("./inflow");
    expect(thisWeekFriday("20261130")).toBe("20261204");
    expect(thisWeekFriday("20261221")).toBe("20261224");
    expect(thisWeekFriday("20261228")).toBe("20261231");
    expect(thisWeekFriday("20261224")).toBe("20261231");   // 당겨진 날이 기준일이면 다음 주
  });
  it("prevPayFriday: 지금 출금 금요일의 바로 앞 출금일(공휴일이면 당긴 날)", async () => {
    const { prevPayFriday } = await import("./inflow");
    expect(prevPayFriday("20261224")).toBe("20261218");   // 12/25 성탄절로 당긴 주의 앞 주
    expect(prevPayFriday("20261218")).toBe("20261211");
    expect(prevPayFriday("20270108")).toBe("20261231");   // 2027-01-01 신정 → 12/31(목)
  });
  it("지급 주 고르기(사용자 카드 2026-12-17): 고른 출금일의 전날을 기준일로 잡으면 그 출금일이 이번 금요일, 2027~2030 모든 날", async () => {
    const { thisWeekFriday, prevPayFriday } = await import("./inflow");
    const { addDays } = await import("./util");
    for (let d = "20270101"; d <= "20301231"; d = addDays(d, 1)) {
      const cur = thisWeekFriday(d), prev = prevPayFriday(cur);
      expect(prev < cur && prev >= addDays(cur, -10), `${d} ${cur} ${prev}`).toBe(true);
      expect(thisWeekFriday(addDays(prev, -1)), `${d} ${prev}`).toBe(prev);
    }
  });
  it("payDayFrom(지급일 한 규칙, 대량이체·금요일 출금): 그날 포함", async () => {
    const { payDayFrom } = await import("./bizday");
    expect(payDayFrom("20261221")).toBe("20261224");
    expect(payDayFrom("20261224")).toBe("20261224");
    expect(payDayFrom("20261225")).toBe("20261231");
  });
  it("예상 날짜(thisWeekFriday) = 기준일 다음 날의 지급일, 2025~2030 모든 날", async () => {
    const { payDayFrom } = await import("./bizday");
    const { thisWeekFriday } = await import("./inflow");
    const { addDays } = await import("./util");
    for (let d = "20250101"; d <= "20301231"; d = addDays(d, 1)) {
      const p = payDayFrom(d);
      expect(thisWeekFriday(addDays(d, -1)), d).toBe(p);
      expect(p >= d && p <= addDays(d, 10), d).toBe(true);   // 추석처럼 금요일이 쉬고 그 전 영업일이 지났으면 다음 주
    }
  });
});

// 장부와 자금계획을 받은 날이 다르면 겹치는 기간을 맞춘다(2026-12-24 전수 조사). 자금계획 12/17, 장부 12/24.
describe("자금계획이 장부보다 먼저 받은 것일 때", () => {
  const P = parsePlan([
    { date: "20261220", yn_inout: "지급", cd_trade: "9", nm_trade: "구", mn_fplan: "1,100", rmk_fplan: "매입 - 0000000009-2026111501-[지급예정일:2026.12.20]-" },
    { date: "20261231", yn_inout: "입금", cd_trade: "7", nm_trade: "칠", mn_fplan: "3,300", rmk_fplan: "매출 - 0000000007-2026110501-[입금예정일:2026.12.31]-" },
    { date: "20261231", yn_inout: "지급", cd_trade: "8", nm_trade: "팔", mn_fplan: "500", rmk_fplan: "매입 - 0000000008-2026111601-[지급예정일:2026.12.31]-" },
  ]).items;
  const J: JournalLine[] = [
    L("20261115", "1", "25300", 0, 1_100, "9", "구"), L("20261220", "2", "25300", 1_100, 0, "9", "구"),
    L("20261222", "3", "25300", 0, 5_000, "9", "구"),                                                     // 자금계획을 받은 뒤 새 매입
    L("20261105", "4", "10800", 3_300, 0, "7", "칠"), L("20261221", "5", "10800", 0, 3_300, "7", "칠"),   // 12/31 예정이 일찍 들어옴
    L("20261116", "6", "25300", 0, 500, "8", "팔"),
  ];
  const book = { lines: J, openingRows: [], bookDay: "20261224", planDay: "20261217" };
  it("자금계획을 받은 뒤 새로 난 매입은 잔액에서 빼고 보아, 이미 낸 줄을 또 나갈 것으로 세지 않음", () => {
    expect(late(P, "20261224", { lines: J, openingRows: [] }).events).toHaveLength(1);
    const r = late(P, "20261224", book);
    expect(r.events).toEqual([]);
    expect(r.paid).toEqual(["plan:0"]);
  });
  it("앞날 예정 줄도 그 사이 장부에서 끝났으면 뺌, 안 끝난 줄은 그대로", () => {
    expect(openPlan(P, "20261224", book).map((p) => p.id)).toEqual(["plan:0", "plan:2"]);
  });
  it("같은 날이거나 자금계획이 더 늦으면, 또는 받은 날을 모르면 지급은 그대로 두고 장부에서 다 받은 입금만 뺀다", () => {
    for (const o of [{ planDay: "20261224" }, { planDay: "20261225" }, { planDay: null }, { bookDay: null }]) expect(openPlan(P, "20261224", { ...book, ...o }).map((p) => p.id)).toEqual(["plan:0", "plan:2"]);
  });
  // 리뷰(2026-12-24): 확실히 끝난 줄만 뺀다. 애매하면 계획 줄을 그대로 둔다(나갈 금액을 작게 보이지 않게).
  const ids = (lines: JournalLine[]) => openPlan(P, "20261224", { ...book, lines }).map((p) => p.id);
  it("새 매입을 바로 냈거나 같은 거래처 안에서 계정만 옮긴 전표는 안 낸 줄을 지우지 않음", () => {
    const base = [J[0]!, J[3]!, J[5]!];
    const paidNew = [L("20261222", "11", "25300", 0, 5_000, "8", "팔"), L("20261223", "12", "25300", 5_000, 0, "8", "팔")];
    const sameVoucher = [L("20261222", "11", "25300", 0, 5_000, "8", "팔"), L("20261222", "11", "25300", 5_000, 0, "8", "팔")];
    const moved = [L("20261222", "11", "25300", 500, 0, "8", "팔"), L("20261222", "11", "25100", 0, 500, "8", "팔")];
    const newSale = [L("20261222", "13", "10800", 9_000, 0, "7", "칠"), L("20261223", "14", "10800", 0, 9_000, "7", "칠")];
    for (const x of [paidNew, sameVoucher, moved, newSale]) expect(ids([...base, ...x])).toEqual(["plan:0", "plan:1", "plan:2"]);
    // 예정일이 지난 줄(plan:0)도 같은 판정: 새 매입을 바로 낸 것은 옛 매입을 낸 것이 아니다.
    const lateToo = [L("20261222", "11", "25300", 0, 5_000, "9", "구"), L("20261223", "12", "25300", 5_000, 0, "9", "구")];
    expect(late(P, "20261224", { ...book, lines: [...base, ...lateToo] }).paid).toEqual([]);
  });
  it("일부만 낸 앞날 줄은 남긴다, 그 금액을 그대로 낸 전표가 있으면 뺀다", () => {
    const base = [J[0]!, J[3]!, J[5]!];
    expect(ids([...base, L("20261222", "11", "25300", 200, 0, "8", "팔")])).toEqual(["plan:0", "plan:1", "plan:2"]);
    // 계획에 없는 잔액(300)이 따로 남아 있어도 500 을 낸 전표가 있으면 끝난 줄
    expect(ids([...base, L("20261101", "10", "25300", 0, 300, "8", "팔"), L("20261222", "11", "25300", 500, 0, "8", "팔")])).toEqual(["plan:0", "plan:1"]);
  });
  // 자동 검토(2026-12-24): 새 매입 1,000 중 600만 냈으면 잔액 900. 옛 500 을 냈다는 증거가 아니다.
  it("새 매입의 일부만 낸 금액으로 안 낸 옛 줄을 끝난 것으로 보지 않음(앞날 줄·지난 줄 모두)", () => {
    const base = [J[0]!, J[3]!, J[5]!];
    const part = (t: string) => [L("20261222", "11", "25300", 0, 2_000, t, ""), L("20261223", "12", "25300", 1_200, 0, t, "")];
    expect(ids([...base, ...part("8")])).toEqual(["plan:0", "plan:1", "plan:2"]);
    expect(late(P, "20261224", { ...book, lines: [...base, ...part("9")] }).paid).toEqual([]);
  });
  it("같은 금액 줄이 둘인데 한 번만 냈으면 예정일이 이른 줄만 끝난 것으로 봄", () => {
    const two = parsePlan(["20261228", "20261231"].map((date, i) => ({ date, yn_inout: "지급", cd_trade: "8", nm_trade: "팔", mn_fplan: "500", rmk_fplan: `매입 - 0000000008-2026111${i + 5}01-[지급예정일:2026.12.31]-` }))).items;
    const lines = [L("20261115", "1", "25300", 0, 500, "8", "팔"), L("20261116", "2", "25300", 0, 500, "8", "팔"), L("20261222", "11", "25300", 500, 0, "8", "팔")];
    expect(openPlan(two, "20261224", { ...book, lines }).map((p) => p.date)).toEqual(["20261231"]);
  });
  const many = (rows: [string, string, string][]) => parsePlan(rows.map(([date, amt, no]) => ({ date, yn_inout: "지급", cd_trade: "8", nm_trade: "팔", mn_fplan: amt, rmk_fplan: `매입 - 0000000008-20261115${no}-[지급예정일:2026.12.31]-` }))).items;
  const buy = (amts: number[]) => amts.map((a, i) => L("20261115", String(i + 1), "25300", 0, a, "8", "팔"));
  // 새 매입 5,000 이 남아 있어 잔액만으로는 끝난 줄을 알 수 없는 경우
  const fresh = L("20261223", "90", "25300", 0, 5_000, "8", "팔");
  const left = (plan: ReturnType<typeof many>, lines: JournalLine[], openingRows: Parameters<typeof openPlan>[2]["openingRows"] = []) => openPlan(plan, "20261224", { ...book, lines, openingRows }).map((p) => p.amount);
  it("한 전표에서 여러 건을 따로 낸 줄은 건별 금액으로 끝난 줄을 찾음", () => {
    const plan = many([["20261228", "500", "01"], ["20261229", "300", "02"], ["20261230", "200", "03"]]);
    expect(left(plan, [...buy([500, 300, 200]), fresh, L("20261222", "11", "25300", 500, 0, "8", "팔"), L("20261222", "11", "25300", 200, 0, "8", "팔")])).toEqual([300]);
  });
  it("같은 날 여러 줄을 한 금액으로 냈으면 합이 꼭 같은 줄들을 끝난 것으로 봄. 안 맞으면 남김", () => {
    const plan = many([["20261228", "500", "01"], ["20261228", "300", "02"], ["20261230", "200", "03"]]);
    expect(left(plan, [...buy([500, 300, 200]), fresh, L("20261222", "11", "25300", 800, 0, "8", "팔")])).toEqual([200]);
    expect(left(plan, [...buy([500, 300, 200]), fresh, L("20261222", "11", "25300", 750, 0, "8", "팔")])).toEqual([500, 300, 200]);
  });
  it("같은 날·같은 금액 원전표가 여럿이어도(어느 것이든 같은 거래처 채무) 낸 만큼 끝난 것으로 봄", () => {
    const plan = many([["20261228", "500", "01"], ["20261230", "500", "02"]]);
    expect(left(plan, [...buy([500, 500]), fresh, L("20261222", "11", "25300", 500, 0, "8", "팔")])).toEqual([500]);
    expect(openPlan(plan, "20261224", { ...book, lines: [...buy([500, 500]), fresh, L("20261222", "11", "25300", 500, 0, "8", "팔")] })[0]!.date).toBe("20261230");
  });
  // 자동 검토(2026-12-24): 한 지급(500)이 앞날 줄 500 을 끝낸 뒤, 걸러 낸 목록에서 다시 판정하면 지난 줄 300 + 200 도 끝난 것이 됐다.
  it("한 번 낸 금액은 한 번만 쓴다: 앞날 줄을 끝낸 지급으로 지난 줄까지 끝내지 않음", () => {
    const plan = many([["20261218", "300", "01"], ["20261219", "200", "02"], ["20261231", "500", "03"]]);
    const b = { ...book, lines: [...buy([300, 200, 500]), fresh, L("20261222", "11", "25300", 500, 0, "8", "팔")] };
    const open = openPlan(plan, "20261224", b);
    expect(open.map((p) => p.amount)).toEqual([300, 200]);
    expect(latePlanOutflows(open, "20261224", settledPlanIds(plan, b, "20261224")).events.map((e) => e.amount)).toEqual([300, 200]);
  });
  // 자동 검토(2026-12-24): 원전표가 기준일 뒤 날짜로 미리 넣은 매입이면 그날 잔액에는 아직 없다. 잔액 0은 낸 증거가 아니다.
  it("원전표 날짜가 기준일 뒤인 줄은 끝난 것으로 보지 않음(지급·입금)", () => {
    const f = (yn_inout: string, k: string) => parsePlan([{ date: "20270108", yn_inout, cd_trade: "8", nm_trade: "팔", mn_fplan: "500", rmk_fplan: `${k} - 0000000008-2026123101-[예정일:2027.01.08]-` }]).items;
    expect(left(f("지급", "매입"), [L("20261231", "1", "25300", 0, 500, "8", "팔")])).toEqual([500]);
    expect(left(f("입금", "매출"), [L("20261231", "1", "10800", 500, 0, "8", "팔")])).toEqual([500]);
  });
  it("초기이월을 거래처별로 못 나눠 잔액이 음수로 나오는 거래처는 잔액으로 판단하지 않음", () => {
    const plan = many([["20261230", "500", "01"]]), lines = [...buy([500]), L("20260110", "50", "25300", 3_000, 0, "8", "팔")];
    const op = (cd_trade: string) => [{ cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 3_000, cd_trade, nm_trade: "" }];
    expect(left(plan, lines, op(""))).toEqual([500]);
    expect(left(plan, lines, op("8"))).toEqual([500]);
  });
  it("받은 날이 다르면 알림 한 줄, 같거나 모르면 없음", () => {
    expect(receivedGap("20261224", "20261217")).toContain("장부는 12월 24일, 자금계획은 12월 17일");
    expect(receivedGap("20261217", "20261224")).toContain("장부는 12월 17일, 자금계획은 12월 24일");
    expect(receivedGap("20261224", "20261224")).toBeNull();
    expect(receivedGap(null, "20261224")).toBeNull();
  });
});

describe("지난 자금계획 판정(planSettlement): 끝남·안 끝남·판정 못 함", () => {
  const P = parsePlan([
    { date: "20261110", yn_inout: "지급", cd_fitem: "1", nm_fitem: "지급", cd_trade: "0000000301", nm_trade: "가", mn_fplan: 100, rmk_fplan: "매입 - 0000000301-2026100101-[지급예정일:2026.11.10]" },
    { date: "20261111", yn_inout: "지급", cd_fitem: "1", nm_fitem: "지급", cd_trade: "0000000302", nm_trade: "나", mn_fplan: 200, rmk_fplan: "" },
  ]).items;
  const J = [L("20261001", "1", "25300", 0, 100, "0000000301", "가"), L("20261001", "1", "81100", 100, 0, "", "")];
  it("원전표를 못 이은 줄과 초기이월이 없을 때의 모든 줄은 판정 못 함", () => {
    const s = planSettlement(P, { lines: J, openingRows: [] }, "20261130");
    expect([[...s.done], [...s.judged]]).toEqual([[], [P[0]!.id]]);
    expect(planSettlement(P, { lines: J, openingRows: null }, "20261130").judged.size).toBe(0);
  });
});
