import { describe, it, expect } from "vitest";
import { requestsVsPlan, requestsVsJournal, pastPlan, reconcileCheck, cashMoves } from "./reconcile";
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

describe("남아 있는 지난 자금계획(pastPlan)", () => {
  it("장부에서 끝났는지는 예상 출금과 같은 판정(settledPlanIds)만 읽고, 기준일 뒤 줄은 보지 않는다", () => {
    const r = pastPlan(plan, { done: new Set(["plan:0"]), judged: new Set(["plan:0", "plan:1"]) }, "20261130");
    expect(r.items.map((p) => p.id)).toEqual(["plan:0", "plan:1", "plan:2"]);
    expect(r.open.map((p) => p.id)).toEqual(["plan:1"]);
    expect(r.unknown.map((p) => p.id)).toEqual(["plan:2"]);   // 원전표나 초기이월이 없어 판정할 수 없는 줄은 「못 찾음」이 아니다
  });
  it("점검 8: 대조 안 된 건이 있으면 fail, 건수를 적음", () => {
    const c = reconcileCheck(requestsVsPlan(payments, plan, lines), requestsVsJournal(payments, lines, "20261130"), pastPlan(plan, { done: new Set(["plan:0", "plan:1"]), judged: new Set(["plan:0", "plan:1", "plan:2"]) }, "20261130"));
    expect(c.status).toBe("fail");
    expect(c.detail).toMatch(/자금계획에 없는 지급 요청 1건/);
    expect(c.detail).toMatch(/실제 입출금을 못 찾은 계획 1건/);
  });
  it("점검 8: 판정할 수 없는 지난 계획만 남았으면 어긋남이 아니라 「판단 못 함」", () => {
    const c = reconcileCheck({ matched: [], requestsNotInPlan: [], ambiguous: [], planNotInRequests: [], candidates: {}, amountDiff: {} }, { unpaid: [] }, { items: plan.slice(0, 1), open: [], unknown: plan.slice(0, 1) });
    expect(c.status).toBe("unknown");
    expect(c.detail).toMatch(/끝났는지 판정할 수 없는 계획 1건/);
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
  it("지난 계획 줄이 하나도 없으면 견주지 않고 그렇게 적는다", () => {
    const r = pastPlan(plan.filter((p) => p.date > "20261130"), { done: new Set(), judged: new Set() }, "20261130");
    expect(r).toEqual({ items: [], open: [], unknown: [] });
    const c = reconcileCheck({ matched: [], requestsNotInPlan: [], ambiguous: [], planNotInRequests: [], candidates: {}, amountDiff: {} }, { unpaid: [] }, r);
    expect(c.status).toBe("ok");
    expect(c.detail).toMatch(/입출금이 완료된 행을 목록에/);
    expect(c.detail).not.toMatch(/계획에 없던/);
  });
});

describe("reconcile 리뷰 반영", () => {
  it("회사 계좌끼리 옮긴 돈은 입출금으로 세지 않는다", () => {
    expect(cashMoves([L("20261115", "9", "10300", 5_000, 0), L("20261115", "9", "10301", 0, 5_000)], "20261101", "20261130")).toEqual([]);
  });
  it("정기예금에 넣은 금액은 출금이 아니다: 함께 낸 금액만, 정기예금 은행은 상대 거래처가 아니다", () => {
    const dep = [L("20261115", "9", "10300", 0, 5_000), L("20261115", "9", "10500", 5_000, 0)];
    expect(cashMoves(dep, "20261101", "20261130")).toEqual([]);
    const both = [L("20261115", "9", "10300", 0, 5_300), { ...L("20261115", "9", "10500", 5_000, 0), tradeCode: "B9" }, { ...L("20261115", "9", "25300", 300, 0), tradeCode: "V1" }];
    expect(cashMoves(both, "20261101", "20261130")).toMatchObject([{ direction: "out", amount: 300, trades: ["V1"] }]);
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
      { items: [], open: [], unknown: [] });
    expect(c.detail).toMatch(/출금 전표 후보가 여럿인 요청 1건/);
  });
});

describe("거래처는 코드로 맞춤(이름은 코드를 찾는 데만)", () => {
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
