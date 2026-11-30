import { describe, it, expect } from "vitest";
import { recurringOutflows } from "./recurring";
import { line } from "./testdata";
import type { JournalLine } from "./journal";
import type { PlanItem } from "./cashflow";

const L = (d: string, v: string, acct: string, dr: number, cr: number, trade = "", name = "", an = ""): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), tradeCode: trade, tradeName: name, accountName: an });
const P = (id: string, date: string, amount: number, trade = "", remark = ""): PlanItem =>
  ({ id, date, direction: "out", amount, source: "plan", label: id, itemCode: "", itemName: "", tradeCode: trade, tradeName: "", remark });

// 손자료(실제 금액 아님). 8~10월 매달:
//  급여 25일: 급여 1,000,000 차변 / 예수금 100,000 대변 / 예금 900,000 대변 → 급여로 나간 돈 900,000
//  임차료 5일: 임차료(거래처 R1) 500,000 / 예금
//  카드: 말일에 미지급금 세움(판관비 300,000 + 원가 100,000 → 원가 몫 25%), 다음 달 15일에 예금에서 400,000 지급
//  외주(원가) 지급·외상매입금 지급·예수금 납부·차입금 상환·비품 구입은 세지 않음
const month = (m: string): JournalLine[] => [
  L(`2026${m}25`, "s", "80100", 1_000_000, 0, "", "", "급여"), L(`2026${m}25`, "s", "25400", 0, 100_000), L(`2026${m}25`, "s", "10300", 0, 900_000),
  L(`2026${m}05`, "r", "81900", 500_000, 0, "R1", "건물주", "임차료"), L(`2026${m}05`, "r", "10300", 0, 500_000),
  L(`2026${m}28`, "c", "81100", 300_000, 0, "", "", "복리후생비"), L(`2026${m}28`, "c", "45100", 100_000, 0), L(`2026${m}28`, "c", "25300", 0, 400_000, "K1", "가상카드_1111"),
  L(`2026${m}15`, "p", "25300", 400_000, 0, "K1", "가상카드_1111"), L(`2026${m}15`, "p", "10300", 0, 400_000),
  L(`2026${m}10`, "x", "45100", 2_000_000, 0, "V1"), L(`2026${m}10`, "x", "10300", 0, 2_000_000),
  L(`2026${m}11`, "y", "25100", 700_000, 0, "V2"), L(`2026${m}11`, "y", "10300", 0, 700_000),
  L(`2026${m}10`, "t", "25400", 100_000, 0), L(`2026${m}10`, "t", "10300", 0, 100_000),
  L(`2026${m}20`, "l", "26000", 300_000, 0, "B1"), L(`2026${m}20`, "l", "10300", 0, 300_000),
];
const lines = ["07", "08", "09", "10"].flatMap(month);

describe("recurringOutflows (자금계획에 없는 매달 꼭 나갈 돈)", () => {
  const r = recurringOutflows(lines, [], "20261110", "20270430");
  const item = (k: string) => r.items.find((i) => i.key === k);
  it("현금이 실제로 나간 전표만, 차변 비율로 나눔: 급여는 예수금을 뺀 실지급액", () => {
    expect(item("sga:801")).toMatchObject({ average: 900_000, usualDay: 25, costShare: 0, trades: [] });
    expect(item("sga:819:R1")).toMatchObject({ average: 500_000, usualDay: 5, trades: ["R1"] });
  });
  it("카드 대금은 원가 몫(프로젝트 남은 예산과 겹침)을 뺀다", () => {
    expect(item("card:가상카드")).toMatchObject({ average: 300_000, costShare: 0.25, usualDay: 15 });
  });
  it("원가·외상매입금·예수금·차입금 지급은 세지 않음(다른 규칙이 셈)", () => {
    expect(r.items.map((i) => i.key).sort()).toEqual(["card:가상카드", "sga:801", "sga:819:R1"]);
  });
  it("이번 달: 보통 나가던 날이 지났는데 안 나갔으면 이번 주 금요일, 아직 안 왔으면 그날. 다음 달부터는 보통 나가던 날", () => {
    const ev = (id: string) => r.events.find((e) => e.id === id)!;
    expect(ev("rec:sga:819:R1:202611")).toMatchObject({ date: "20261113", amount: 500_000, source: "recurring", direction: "out", dateAssumed: true });
    expect(ev("rec:sga:801:202611").date).toBe("20261125");
    expect(ev("rec:sga:801:202612").date).toBe("20261225");
    expect(r.events.filter((e) => e.id.startsWith("rec:sga:801:")).map((e) => e.id.slice(-6))).toEqual(["202611", "202612", "202701", "202702", "202703", "202704"]);
  });
  it("이번 달 몫이 이미 나갔으면 넣지 않음", () => {
    const paid = [...lines, L("20261105", "r", "81900", 500_000, 0, "R1", "건물주", "임차료"), L("20261105", "r", "10300", 0, 500_000)];
    const q = recurringOutflows(paid, [], "20261110", "20261231");
    expect(q.events.filter((e) => e.id.startsWith("rec:sga:819:R1:")).map((e) => e.date)).toEqual(["20261205"]);
  });
  it("자금계획에 같은 거래처코드 지급이 그달에 있으면 넣지 않음(inPlan), 다른 달은 넣음", () => {
    const q = recurringOutflows(lines, [P("plan:1", "20261207", 480_000, "R1")], "20261110", "20261231");
    expect(q.skipped).toEqual([{ key: "sga:819:R1", label: "임차료 건물주", month: "202612", amount: 500_000, reason: "inPlan", planIds: ["plan:1"] }]);
    expect(q.events.some((e) => e.id === "rec:sga:819:R1:202611")).toBe(true);
    expect(q.events.some((e) => e.id === "rec:sga:819:R1:202612")).toBe(false);
  });
  it("거래처코드 없는 돈(급여): 그달 자금계획에 원전표·거래처 없는 비슷한 금액 지급이 있으면 넣지 않고 확인 필요", () => {
    const q = recurringOutflows(lines, [P("plan:1", "20261125", 950_000), P("plan:2", "20261224", 5_000_000)], "20261110", "20261231");
    expect(q.skipped).toEqual([{ key: "sga:801", label: "급여", month: "202611", amount: 900_000, reason: "check", planIds: ["plan:1"] }]);
    expect(q.events.some((e) => e.id === "rec:sga:801:202612")).toBe(true);
  });
  it("석 달 중 한 달이라도 없으면 매달 나가는 돈으로 보지 않음. 평균 10만 원 미만도 뺌", () => {
    const q = recurringOutflows(lines.filter((l) => !(l.voucher === "r" && l.date.startsWith("202609"))), [], "20261110", "20261231");
    expect(q.items.some((i) => i.key === "sga:819:R1")).toBe(false);
    const small = ["08", "09", "10"].flatMap((m) => [L(`2026${m}03`, "z", "81400", 50_000, 0, "", "", "통신비"), L(`2026${m}03`, "z", "10300", 0, 50_000)]);
    expect(recurringOutflows(small, [], "20261110", "20261231").items).toEqual([]);
  });
  it("달 마지막 날 기준이면 그달까지가 앞 석 달, 다음 달부터 넣음. 1월엔 작년 분개장으로 앞 석 달을 채움", () => {
    const q = recurringOutflows(lines, [], "20261031", "20261231");
    expect(q.events.filter((e) => e.id.startsWith("rec:sga:801:")).map((e) => e.date)).toEqual(["20261125", "20261225"]);
    const hist = ["10", "11", "12"].flatMap(month);
    const w = recurringOutflows([], [], "20270110", "20270228", hist);
    expect(w.events.filter((e) => e.id.startsWith("rec:sga:801:")).map((e) => e.date)).toEqual(["20270125", "20270225"]);
  });
});
