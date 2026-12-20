import { describe, it, expect } from "vitest";
import { requestsVsPlan, requestsVsJournal, planVsActual, reconcileCheck } from "./reconcile";
import { parsePlan } from "./cashflow";
import { line } from "./testdata";
import type { JournalLine } from "./journal";
import { normTradeName } from "./trades";

// 시험용 거래처코드: 정규화한 이름 앞에 C. 실제로는 위하고 cd_trade.
const C = (name: string) => (name ? `C${normTradeName(name)}` : "");
const L = (d: string, v: string, acct: string, dr: number, cr: number, trade = "", code = C(trade)): JournalLine => ({ ...line(d, v, acct, dr, cr), tradeName: trade, tradeCode: code });

const plan = parsePlan([
  { date: "20261105", yn_inout: "지급", nm_trade: "(주)가", cd_trade: C("(주)가"), mn_fplan: "1,100" },
  { date: "20261110", yn_inout: "입금", nm_trade: "나", cd_trade: C("나"), mn_fplan: "5,000" },
  { date: "20261120", yn_inout: "지급", nm_trade: "다", cd_trade: C("다"), mn_fplan: "300" },
  { date: "20261201", yn_inout: "지급", nm_trade: "라", cd_trade: C("라"), mn_fplan: "50" },
]).items;
const payments = [
  { 번호: "1", 행사명: "[P1]a", 파트너: "가", 금액: "1,100원", 지급요청일: "2026-11-05" },
  { 번호: "2", 행사명: "[P2]b", 파트너: "마", 금액: "700원", 지급요청일: "2026-11-21" },
];

describe("requestsVsPlan", () => {
  it("거래처 이름·금액이 같으면 같은 건. 자금계획에 없는 요청은 목록으로", () => {
    const r = requestsVsPlan(payments, plan, lines);
    expect(r.matched).toEqual([{ payId: "pay:n1", planId: "plan:0" }]);
    expect(r.requestsNotInPlan).toEqual([{ payId: "pay:n2", partner: "마", amount: 700, date: "20261121", projectCode: "P2" }]);
    expect(r.planNotInRequests).toEqual(["plan:2", "plan:3"]);
  });
});

describe("요청서 금액과 원장 금액이 다를 때", () => {
  // 원전표(매입, 프로젝트 P1): 비용 1,000 + 부가세대급금 100 / 미지급금 1,100. 자금계획 1,100(비고에 원전표 열쇠). 요청서 1,000.
  const code = "0000000123";
  const PJ = (l: JournalLine, pj: string) => ({ ...l, projectCode: pj });
  const buy = (pj: string) => [L("20261101", "5", "45500", 1_000, 0, "사", code), L("20261101", "5", "13500", 100, 0, "사", code), L("20261101", "5", "25300", 0, 1_100, "사", code)].map((l) => PJ(l, pj));
  const pl = parsePlan([{ date: "20261204", yn_inout: "지급", nm_trade: "사", cd_trade: code, mn_fplan: "1,100", rmk_fplan: `매입 - ${code}-2026110101-[지급예정일:2026.12.04]` }]).items;
  const req = (no: string) => ({ 번호: no, 행사명: "[P1]a", 파트너: "사", 금액: "1,000", 지급요청일: "2026-12-04" });
  it("같은 거래처코드·같은 프로젝트 코드면 같은 건으로 보이되, 맞다고 정하지 않고 금액 다름으로 알린다", () => {
    const r = requestsVsPlan([req("9")], pl, buy("P1"));
    expect(r.matched).toEqual([{ payId: "pay:n9", planId: "plan:0" }]);
    expect(r.amountDiff).toEqual({ "pay:n9": { planId: "plan:0", requestAmount: 1_000, planAmount: 1_100, vat: 100 } });
    expect(r.requestsNotInPlan).toEqual([]);
  });
  it("프로젝트 코드가 다르거나 같은 요청이 둘이면 잇지 않는다", () => {
    expect(requestsVsPlan([req("9")], pl, buy("P2"))).toMatchObject({ matched: [], amountDiff: {} });
    expect(requestsVsPlan([req("9"), req("10")], pl, buy("P1"))).toMatchObject({ matched: [], amountDiff: {} });
  });
  it("금액이 같아도 원전표의 프로젝트 코드가 요청과 다르면 잇지 않는다(2026-12-02 실측 4건). 원전표를 못 찾으면 거래처코드·금액으로 잇는다", () => {
    const same = { ...req("9"), 금액: "1,100" };
    expect(requestsVsPlan([same], pl, buy("P1")).matched).toEqual([{ payId: "pay:n9", planId: "plan:0" }]);
    const other = requestsVsPlan([same], pl, buy("P2"));
    expect(other.matched).toEqual([]);
    expect(other.requestsNotInPlan.map((q) => q.payId)).toEqual(["pay:n9"]);
    expect(other.planNotInRequests).toEqual(["plan:0"]);
    expect(requestsVsPlan([same], pl, [L("20261001", "1", "25300", 0, 5, "사", code)]).matched).toEqual([{ payId: "pay:n9", planId: "plan:0" }]);
  });
});

const lines = [
  L("20261106", "1", "25300", 1_100, 0, "(주)가"), L("20261106", "1", "10300", 0, 1_100),   // 가 지급
  L("20261112", "2", "10300", 4_800, 0), L("20261112", "2", "10800", 0, 4_800, "나"),       // 나 입금(금액 다름)
  L("20261115", "3", "10300", 0, 90), L("20261115", "3", "81100", 90, 0, "바"),              // 계획에 없던 출금
  L("20261201", "4", "10300", 0, 50), L("20261201", "4", "25300", 50, 0, "라"),             // 기간 밖
];

describe("requestsVsJournal", () => {
  it("현금 출금 전표에 같은 거래처·금액이 있으면 나간 것", () => {
    const r = requestsVsJournal(payments, lines, "20261130");
    expect(r.paid).toEqual([{ payId: "pay:n1", date: "20261106", voucher: "1" }]);
    expect(r.unpaid).toEqual(["pay:n2"]);
  });
});

describe("planVsActual (예상과 실제)", () => {
  const r = planVsActual(plan, lines, "20261101", "20261130");
  it("지난 계획마다 실제 전표를 찾는다(±7일, 거래처 같음, 금액 달라도 찾고 차이 표시)", () => {
    expect(r.items).toEqual([
      { planId: "plan:0", direction: "out", planned: 1_100, actual: 1_100, actualDate: "20261106", daysOff: 1 },
      { planId: "plan:1", direction: "in", planned: 5_000, actual: 4_800, actualDate: "20261112", daysOff: 2 },
      { planId: "plan:2", direction: "out", planned: 300, actual: null, actualDate: null, daysOff: null },
    ]);
  });
  it("기간 순현금흐름: 계획 대 실제(분개장 현금 줄 전부)", () => {
    expect(r.planned).toEqual({ inflow: 5_000, outflow: 1_400, net: 3_600 });
    expect(r.actual).toEqual({ inflow: 4_800, outflow: 1_190, net: 3_610 });
    expect(r.unplanned.map((u) => [u.date, u.direction, u.amount])).toEqual([["20261115", "out", 90]]);
  });
  it("점검 8: 대조 안 된 건이 있으면 fail, 건수를 적음", () => {
    const c = reconcileCheck(requestsVsPlan(payments, plan, lines), requestsVsJournal(payments, lines, "20261130"), r);
    expect(c.status).toBe("fail");
    expect(c.detail).toMatch(/자금계획에 없는 지급 요청 1건/);
    expect(c.detail).toMatch(/실제 출금을 못 찾은 계획 1건/);
  });
});

describe("맞추기 규칙 점검(2026-12-02)", () => {
  it("요청을 등록하기 전에 나간 출금 전표는 그 요청의 지급으로 보지 않는다", () => {
    const ls = [L("20261006", "1", "25300", 500, 0, "가"), L("20261006", "1", "10300", 0, 500)];
    const q = { 번호: "7", 행사명: "[P1]a", 파트너: "가", 금액: "500", 지급요청일: "2026-11-25" };
    expect(requestsVsJournal([{ ...q, 등록일: "2026-11-20 09:00:00" }], ls, "20261130")).toMatchObject({ paid: [], unpaid: ["pay:n7"] });
    expect(requestsVsJournal([{ ...q, 등록일: "2026-10-01 09:00:00" }], ls, "20261130").paid).toEqual([{ payId: "pay:n7", date: "20261006", voucher: "1" }]);
    expect(requestsVsJournal([q], ls, "20261130").paid).toHaveLength(1);   // 등록일을 모르면 예전처럼
  });
  it("계획 대비 실제: 지난 계획 줄이 남아 있는 날부터만 「계획에 없던 입출금」을 센다", () => {
    const r = planVsActual(plan.filter((p) => p.date >= "20261120"), lines, "20261101", "20261130");
    expect(r.coveredFrom).toBe("20261120");
    expect(r.unplanned).toEqual([]);                       // 11/15 출금은 견줄 계획이 없던 기간
    expect(r.actual).toEqual({ inflow: 0, outflow: 0, net: 0 });
  });
  it("지난 계획 줄이 하나도 없으면 견주지 않고 그렇게 적는다", () => {
    const r = planVsActual(plan.filter((p) => p.date > "20261130"), lines, "20261101", "20261130");
    expect(r).toMatchObject({ coveredFrom: null, unplanned: [], items: [] });
    const c = reconcileCheck({ matched: [], requestsNotInPlan: [], ambiguous: [], planNotInRequests: [], candidates: {}, amountDiff: {} }, { unpaid: [] }, r);
    expect(c.status).toBe("ok");
    expect(c.detail).toMatch(/입출금이 완료된 행을 목록에/);
  });
  it("이미 끝난 입출금은 「계획에 없던 것」으로 알리지 않는다(자금계획은 끝난 줄을 지움)", () => {
    const r = planVsActual(plan, lines, "20261101", "20261130");
    expect(r.unplanned).toHaveLength(1);
    const c = reconcileCheck({ matched: [], requestsNotInPlan: [], ambiguous: [], planNotInRequests: [], candidates: {}, amountDiff: {} }, { unpaid: [] }, { ...r, items: [] });
    expect(c.status).toBe("ok");
    expect(c.detail).not.toMatch(/계획에 없던/);
  });
});

describe("reconcile 리뷰 반영", () => {
  it("회사 계좌끼리 옮긴 돈은 입출금으로 세지 않는다", () => {
    const r = planVsActual([], [L("20261115", "9", "10300", 5_000, 0), L("20261115", "9", "10301", 0, 5_000)], "20261101", "20261130");
    expect(r.actual).toEqual({ inflow: 0, outflow: 0, net: 0 });
    expect(r.unplanned).toEqual([]);
  });
});

describe("후보가 여럿이면 맞추지 않음", () => {
  it("자금계획에 같은 거래처·금액이 둘이면 요청은 ambiguous", () => {
    const p2 = parsePlan([
      { date: "20261105", yn_inout: "지급", nm_trade: "가", cd_trade: C("가"), mn_fplan: "1,100" },
      { date: "20261112", yn_inout: "지급", nm_trade: "가", cd_trade: C("가"), mn_fplan: "1,100" },
    ]).items;
    const r = requestsVsPlan([payments[0]!], p2);
    expect(r.matched).toEqual([]);
    expect(r.ambiguous).toEqual(["pay:n1"]);
    expect(r.requestsNotInPlan).toEqual([]);
  });
  it("출금 전표가 둘이면 나간 것으로 정하지 않음", () => {
    const two = [...lines.slice(0, 2), L("20261108", "8", "25300", 1_100, 0, "가"), L("20261108", "8", "10300", 0, 1_100)];
    const r = requestsVsJournal([payments[0]!], two, "20261130");
    expect(r.paid).toEqual([]);
    expect(r.ambiguous).toEqual(["pay:n1"]);
  });
  // 본인 결정(2026-12-01): 후보가 여럿이어도 전표 날짜가 지급요청일과 같은 것이 딱 하나면 그것으로 정한다.
  const V = (d: string, v: string) => [L(d, v, "25300", 1_100, 0, "가"), L(d, v, "10300", 0, 1_100)];
  const P = (no: string, date: string) => ({ 번호: no, 행사명: "[P1]a", 파트너: "가", 금액: "1,100원", 지급요청일: date });
  it("출금 전표가 여럿이어도 지급요청일과 날짜가 같은 전표가 하나면 그것으로 정하고, 후보는 남긴다", () => {
    const r = requestsVsJournal([P("1", "2026-11-08")], [...V("20261106", "1"), ...V("20261108", "8")], "20261130");
    expect(r.paid).toEqual([{ payId: "pay:n1", date: "20261108", voucher: "8" }]);
    expect(r.byDate).toEqual(["pay:n1"]);
    expect(r.ambiguous).toEqual([]);
    expect(r.candidates["pay:n1"]!.map((c) => c.key)).toEqual(["20261106-1", "20261108-8"]);
  });
  it("같은 날짜 전표가 둘이거나, 날짜가 없거나, 두 요청이 같은 전표를 원하면 정하지 않는다", () => {
    const three = [...V("20261106", "1"), ...V("20261108", "8"), ...V("20261108", "9")];
    expect(requestsVsJournal([P("1", "2026-11-08")], three, "20261130")).toMatchObject({ paid: [], byDate: [], ambiguous: ["pay:n1"] });
    expect(requestsVsJournal([P("1", "")], three, "20261130")).toMatchObject({ paid: [], byDate: [], ambiguous: ["pay:n1"] });
    const two = [...V("20261106", "1"), ...V("20261108", "8")];
    expect(requestsVsJournal([P("1", "2026-11-08"), P("2", "2026-11-08")], two, "20261130")).toMatchObject({ paid: [], byDate: [], ambiguous: ["pay:n1", "pay:n2"] });
  });
  it("프로젝트 코드가 같은 전표가 하나면 날짜보다 먼저 그것으로 정한다. 둘 다 같은 코드면 정하지 않는다", () => {
    const VP = (d: string, v: string, pj: string) => V(d, v).map((l, i) => (i === 0 ? { ...l, projectCode: pj } : l));
    const r = requestsVsJournal([P("1", "2026-11-08")], [...VP("20261106", "1", "P1"), ...V("20261108", "8")], "20261130");
    expect(r.paid).toEqual([{ payId: "pay:n1", date: "20261106", voucher: "1" }]);
    expect(r).toMatchObject({ byProject: ["pay:n1"], byDate: [], ambiguous: [] });
    // 프로젝트 코드가 다른 전표는 같은 거래처·같은 금액이어도 이 요청의 지급이 아니다(2026-12-02 실측 8건).
    const other = requestsVsJournal([P("1", "2026-11-08")], VP("20261108", "8", "P2"), "20261130");
    expect(other).toMatchObject({ paid: [], unpaid: ["pay:n1"], ambiguous: [] });
    const one = requestsVsJournal([P("1", "2026-11-08")], [...VP("20261106", "1", "P1"), ...VP("20261108", "8", "P2")], "20261130");
    expect(one.paid).toEqual([{ payId: "pay:n1", date: "20261106", voucher: "1" }]);
    const both = requestsVsJournal([P("1", "")], [...VP("20261106", "1", "P1"), ...VP("20261108", "8", "P1")], "20261130");
    expect(both).toMatchObject({ paid: [], byProject: [], ambiguous: ["pay:n1"] });
  });
  it("본인이 고른 전표가 날짜 규칙보다 먼저다", () => {
    const two = [...V("20261106", "1"), ...V("20261108", "8")];
    const r = requestsVsJournal([P("1", "2026-11-08")], two, "20261130", { pairs: { "pay:n1": { key: "20261106-1" } } });
    expect(r.paid).toEqual([{ payId: "pay:n1", date: "20261106", voucher: "1" }]);
    expect(r.byDate).toEqual([]);
  });
});

describe("후보 여럿 — 겹침 처리", () => {
  it("정하지 못한 요청의 후보는 '요청 없는 계획'으로 또 알리지 않고, 같은 요청이 또 오면 그것도 확인 필요", () => {
    const p2 = parsePlan([
      { date: "20261105", yn_inout: "지급", nm_trade: "가", cd_trade: C("가"), mn_fplan: "1,100" },
      { date: "20261112", yn_inout: "지급", nm_trade: "가", cd_trade: C("가"), mn_fplan: "1,100" },
    ]).items;
    const r = requestsVsPlan([payments[0]!, { ...payments[0]!, 번호: "9" }], p2);
    expect(r.ambiguous).toEqual(["pay:n1", "pay:n9"]);
    expect(r.planNotInRequests).toEqual([]);
  });
  it("점검 8 요약에 출금 전표 후보 여럿도 적는다", () => {
    const c = reconcileCheck({ matched: [], requestsNotInPlan: [], ambiguous: [], planNotInRequests: [], candidates: {}, amountDiff: {} }, { unpaid: [], ambiguous: ["pay:n1"] },
      { items: [], planned: { inflow: 0, outflow: 0, net: 0 }, actual: { inflow: 0, outflow: 0, net: 0 }, unplanned: [], coveredFrom: "20261101" });
    expect(c.detail).toMatch(/출금 전표 후보가 여럿인 요청 1건/);
  });
});

describe("거래처는 코드로 맞춤(이름은 코드를 찾는 데만)", () => {
  it("자금계획 ↔ 실제 입출금: 이름이 달라도 cd_trade 가 같으면 같은 거래처", () => {
    const p = parsePlan([{ date: "20261105", yn_inout: "지급", nm_trade: "가 상사", cd_trade: "X1", mn_fplan: "100" }]).items;
    const r = planVsActual(p, [L("20261106", "1", "25300", 100, 0, "다른 이름", "X1"), L("20261106", "1", "10300", 0, 100)], "20261101", "20261130");
    expect(r.items[0]!.actual).toBe(100);
  });
  it("자금계획 ↔ 실제 입출금: 이름이 같아도 코드가 다르면 다른 거래처", () => {
    const p = parsePlan([{ date: "20261105", yn_inout: "지급", nm_trade: "가", cd_trade: "X1", mn_fplan: "100" }]).items;
    const r = planVsActual(p, [L("20261106", "1", "25300", 100, 0, "가", "X2"), L("20261106", "1", "10300", 0, 100)], "20261101", "20261130");
    expect(r.items[0]!.actual).toBeNull();
  });
  it("지급 요청: 파트너 이름 → 장부의 코드 → 자금계획 cd_trade 로 맞춤", () => {
    const p = parsePlan([{ date: "20261105", yn_inout: "지급", nm_trade: "가 상사", cd_trade: "X1", mn_fplan: "100" }]).items;
    const r = requestsVsPlan([{ 번호: "1", 파트너: "(주)가", 금액: "100" }], p, [L("20261001", "9", "25300", 0, 1, "가", "X1")]);
    expect(r.matched).toEqual([{ payId: "pay:n1", planId: "plan:0" }]);
  });
  it("지급 요청: 이름에 코드가 여럿이면 확인 필요, 표에 없으면 자금계획에 없는 요청", () => {
    const p = parsePlan([{ date: "20261105", yn_inout: "지급", nm_trade: "가", cd_trade: "X1", mn_fplan: "100" }]).items;
    const ls = [L("20261001", "9", "25300", 0, 1, "가", "X1"), L("20261001", "9", "25300", 0, 1, "가", "X2")];
    expect(requestsVsPlan([{ 번호: "1", 파트너: "가", 금액: "100" }], p, ls).ambiguous).toEqual(["pay:n1"]);
    expect(requestsVsPlan([{ 번호: "2", 파트너: "없는곳", 금액: "100" }], p, ls).requestsNotInPlan.map((q) => q.payId)).toEqual(["pay:n2"]);
    expect(requestsVsJournal([{ 번호: "1", 파트너: "가", 금액: "100" }], ls, "20261130").ambiguous).toEqual(["pay:n1"]);
  });
});

describe("지급 요청의 프로젝트는 pro_num 먼저", () => {
  it("자금계획에 없는 요청에 pro_num 프로젝트 코드, 행사명과 다르면 코드 없음 + projectConflict", () => {
    const ps = [{ code: "P7", proNum: "107" }, { code: "P8", proNum: "108" }];
    const r = requestsVsPlan([{ 번호: "1", 행사명: "", pro_num: "107", 파트너: "없는곳", 금액: "5" }, { 번호: "2", 행사명: "[P7]a", pro_num: "108", 파트너: "없는곳", 금액: "6" }], [], [], ps);
    expect(r.requestsNotInPlan.map((q) => [q.payId, q.projectCode, q.projectConflict ?? false])).toEqual([["pay:n1", "P7", false], ["pay:n2", null, true]]);
  });
});

it("분할 전표의 예전 선택은 보류하고 새 선택은 순서가 바뀌어도 한 지급에만 적용한다", async () => {
  const a = { ...plan[0]!, ref: "123-2026110101", itemCode: "A" };
  const b = { ...a, id: "plan:b", itemCode: "B" };
  const result = (key: string, rows = [a,b]) => requestsVsPlan([payments[0]!], rows, [], [], { pairs: { "pay:n1": { key } } });
  expect(result("ref:" + a.ref)).toMatchObject({ matched: [], ambiguous: ["pay:n1"] });
  expect(result("ref:" + a.ref, [b]).matched[0]?.planId).toBe(b.id);
  const { planPairIndex } = await import("../payouts/keys");
  const key = planPairIndex([a,b]).byId.get(b.id)!;
  expect(result(key, [b,a]).matched[0]?.planId).toBe(b.id);
  expect(result(key, [b]).matched[0]?.planId).toBe(b.id);
  expect(result(key, [a]).matched).toEqual([]);
  expect(planPairIndex([a,{...a,id:b.id}]).byId.size).toBe(0);
});
