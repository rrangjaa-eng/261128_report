import { describe, it, expect } from "vitest";
import { howText, misadds } from "./how";
import { cardUses, CARD_USED, recurringOutflows, UNEVEN_CAT } from "./recurring";
import { line } from "./testdata";
import type { JournalLine } from "./journal";
import { onBizDays, type PlanItem } from "./cashflow";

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
  // 검토 지적(2026-12-29): 2026-10-31은 토요일이라 말일 지급이 11-02로 밀린다. 밀린 지급은 앞 달 것이다.
  describe("말일이 쉬는 날이라 다음 달 첫 영업일에 낸 지출", () => {
    const rent = (d: string) => [L(d, "m" + d, "81900", 500_000, 0, "R2", "건물주", "임차료"), L(d, "m" + d, "10300", 0, 500_000)];
    const ids = (ls: JournalLine[], asOf: string) => recurringOutflows([...lines, ...ls], [], asOf, "20261231").events.filter((e) => e.id.startsWith("rec:sga:819:R2:")).map((e) => [e.id.slice(-6), e.date]);
    const until = ["20260731", "20260831", "20260930"].flatMap(rent);
    it("앞 달 것으로 세어 석 달 연속이 끊기지 않고, 이번 달 몫을 이미 낸 것으로 보지 않는다", () => {
      expect(ids([...until, ...rent("20261102")], "20261110")).toEqual([["202611", "20261130"], ["202612", "20261231"]]);
      expect(ids([...until, ...rent("20261102"), ...rent("20261130")], "20261201")).toEqual([["202612", "20261231"]]);
    });
    it("밀린 날이 아직 안 왔으면 앞 달 몫이 남은 것으로 넣는다", () => {
      expect(ids(until, "20261031")).toEqual([["202610", "20261102"], ["202611", "20261130"], ["202612", "20261231"]]);
      expect(ids(until, "20261101")).toEqual([["202610", "20261102"], ["202611", "20261130"], ["202612", "20261231"]]);
    });
    // 재검토 지적(2026-12-29): 두 달 연속 밀리면(1월분 02-01, 2월분 03-02) 고정 지출이 통째로 빠졌다.
    const winter = ["20261031", "20261130", "20261231"].flatMap(rent), at = (ls: JournalLine[], asOf: string, plan: PlanItem[] = []) =>
      recurringOutflows(ls, plan, asOf, "20270430").events.filter((e) => e.id.startsWith("rec:sga:819:R2:")).map((e) => [e.id.slice(-6), e.date]);
    it("두 달 연속 밀려도 달마다 한 번씩 낸 것으로 센다", () => {
      const both = [...winter, ...rent("20270201"), ...rent("20270302")];
      expect(at(both, "20270310").map(([m]) => m)).toEqual(["202703", "202704"]);
      expect(at([...both, ...rent("20270331")], "20270405").map(([m]) => m)).toEqual(["202704"]);
    });
    it("해가 바뀌며 밀려도 앞 해 12월 몫이다", () => {
      expect(recurringOutflows(["20220930", "20221031", "20221130", "20230102"].flatMap(rent), [], "20230110", "20230228").events.map((e) => e.id.slice(-6))).toEqual(["202301", "202302"]);
    });
    it("밀린 날이 됐는데 아직 안 냈으면 이번 주 금요일로 남기고, 7일이 지나면 그 달 몫을 더 기다리지 않는다", () => {
      expect(at(winter, "20270201")[0]).toEqual(["202701", "20270205"]);
      expect(at(winter, "20270202").map(([m]) => m)).toEqual(["202701", "202702", "202703", "202704"]);
      expect(at(winter, "20270208")[0]).toEqual(["202701", "20270212"]);
      expect(at(winter, "20270209").map(([m]) => m)).toEqual(["202702", "202703", "202704"]);
    });
    it("밀린 날보다 며칠 늦게 내도 앞 달 몫이다(두 번 세지 않는다)", () => {
      expect(at([...winter, ...rent("20270203")], "20270204").map(([m]) => m)).toEqual(["202702", "202703", "202704"]);
    });
    it("밀린 날에 잡힌 자금계획은 앞 달 몫이다: 앞 달 예상과 겹치지 않고 그달 예상을 지우지 않는다", () => {
      for (const asOf of ["20270131", "20270201"]) expect(at(winter, asOf, [P("plan:1", "20270201", 500_000, "R2")]).map(([m]) => m)).toEqual(["202702", "202703", "202704"]);
      expect(at(winter, "20270110", [P("plan:1", "20270201", 500_000, "R2")]).map(([m]) => m), "아직 안 온 달").toEqual(["202702", "202703", "202704"]);
      expect(at([...winter, ...rent("20270201")], "20270202", [P("plan:1", "20270205", 500_000, "R2")]).map(([m]) => m), "앞 달 몫을 이미 냈으면 그달 것").toEqual(["202703", "202704"]);
    });
    it("본디 달 초에 내는 지출은 그 달 것이다", () => {
      expect(ids(["20260803", "20260901", "20261001", "20261102"].flatMap(rent), "20261110").map(([m]) => m)).toEqual(["202612"]);
    });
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
  it("거래처코드 없는 돈(급여): 자금계획 줄과 금액으로 짝짓지 않는다 — 예상에 넣고, 거래처 없는 자금계획 줄은 따로 알린다(땜빵 조사 묶음 2)", () => {
    const q = recurringOutflows(lines, [P("plan:1", "20261125", 950_000), P("plan:2", "20261224", 5_000_000), P("plan:3", "20261207", 480_000, "R1")], "20261110", "20261231");
    expect(q.skipped.map((x) => x.reason)).toEqual(["inPlan"]);
    expect(q.events.some((e) => e.id === "rec:sga:801:202611")).toBe(true);
    expect(q.events.some((e) => e.id === "rec:sga:801:202612")).toBe(true);
    expect(q.unkeyedPlan).toEqual(["plan:1", "plan:2"]);
  });
  it("거래처 없는 자금계획 줄은 거래처 없는 고정 출금을 넣은 달의 것만 알린다(지난 달·예상 밖 달은 세지 않음)", () => {
    const q = recurringOutflows(lines, [P("plan:0", "20261020", 300_000), P("plan:1", "20261125", 950_000), P("plan:9", "20270920", 70_000)], "20261110", "20261231");
    expect(q.unkeyedPlan).toEqual(["plan:1"]);
  });
  it("석 달 중 한 달이라도 없으면 매달 나가는 돈으로 보지 않음. 평균 10만 원 미만도 뺌", () => {
    const q = recurringOutflows(lines.filter((l) => !(l.voucher === "r" && l.date.startsWith("202609"))), [], "20261110", "20261231");
    expect(q.items.some((i) => i.key === "sga:819:R1")).toBe(false);
    const small = ["08", "09", "10"].flatMap((m) => [L(`2026${m}03`, "z", "81400", 50_000, 0, "", "", "통신비"), L(`2026${m}03`, "z", "10300", 0, 50_000)]);
    expect(recurringOutflows(small, [], "20261110", "20261231").items).toEqual([]);
  });
  // 2026-12-24 전수 조사: 월초엔 지난달 출금 전표가 덜 들어와(실제 3/1~3/2) 급여 등이 「매달 나가는 돈」에서 통째로 빠졌다.
  it("지난달 출금 전표가 평소의 절반도 안 들어왔으면 그 앞 석 달로 본다. 절반 넘게 들어왔으면 지난달까지", () => {
    const at = (nov: JournalLine[]) => recurringOutflows([...lines, ...nov], [], "20261202", "20261231");
    const N = month("11"), some = N.filter((l) => l.voucher === "r");
    const w = at(some);
    expect(w.items.find((i) => i.key.startsWith("sga:801"))?.paid.map((p) => p.month)).toEqual(["202608", "202609", "202610"]);
    expect(w.events.find((e) => e.id.startsWith("rec:sga:801"))).toMatchObject({ date: "20261225", amount: 900_000 });
    const most = at(N.filter((l) => l.voucher !== "l" && l.voucher !== "x"));
    expect(most.items.find((i) => i.key.startsWith("sga:801"))!.paid.map((p) => p.month)).toEqual(["202609", "202610", "202611"]);
  });
  it("달 마지막 날 기준이면 그달까지가 앞 석 달, 다음 달부터 넣음. 1월엔 작년 분개장으로 앞 석 달을 채움", () => {
    const q = recurringOutflows(lines, [], "20261031", "20261231");
    expect(q.events.filter((e) => e.id.startsWith("rec:sga:801:")).map((e) => e.date)).toEqual(["20261125", "20261225"]);
    const hist = ["10", "11", "12"].flatMap(month);
    const w = recurringOutflows([], [], "20270110", "20270228", hist);
    expect(w.events.filter((e) => e.id.startsWith("rec:sga:801:")).map((e) => e.date)).toEqual(["20270125", "20270225"]);
  });

  it("급여·임차료·보험료·이자는 직전 달 실제 지급액(평균 아님)", () => {
    const raise = lines.map((l) => (l.voucher === "s" && l.date.startsWith("202610") ? { ...l, debit: l.debit ? 1_300_000 : 0, credit: l.account === "10300" ? 1_200_000 : l.credit } : l));
    const q = recurringOutflows(raise, [], "20261110", "20261231");
    expect(q.items.find((i) => i.key === "sga:801")).toMatchObject({ average: 1_000_000, lastMonth: 1_200_000 });
    const ev = q.events.find((e) => e.id === "rec:sga:801:202612")!;
    expect(ev).toMatchObject({ amount: 1_200_000 });
    expect(ev.label).toContain("직전 달 실제");
  });
  // 4-4(2026-12-29 전수 조사): 한 달만 크게 나간 거래처의 석 달 평균은 확정 출금이 아니라 어림이다.
  it("석 달 금액이 크게 다른 지출은 「들쭉날쭉한 지출」로 가르고, 이번 달에 이미 냈으면 평균과의 차이를 또 넣지 않는다", () => {
    const pay = (d: string, v: number, t: string) => [L(d, `z${t}`, "83100", v, 0, t, "용역사", "지급수수료"), L(d, `z${t}`, "10300", 0, v)];
    const wild = [...lines, ...pay("20260812", 300_000, "Z1"), ...pay("20260912", 3_000_000, "Z1"), ...pay("20261012", 300_000, "Z1"),
      ...pay("20260812", 300_000, "Z2"), ...pay("20260912", 360_000, "Z2"), ...pay("20261012", 300_000, "Z2")];
    const q = recurringOutflows(wild, [], "20261110", "20261231"), cat = (t: string) => [...new Set(q.events.filter((e) => e.id.startsWith("rec:sga:") && e.id.includes(`:${t}:`)).map((e) => e.cat))];
    expect(cat("Z1")).toEqual([UNEVEN_CAT]);
    expect(cat("Z2")).toEqual(["고정 지출"]);
    const paidOnce = recurringOutflows([...wild, ...pay("20261105", 300_000, "Z1")], [], "20261110", "20261231");
    expect(paidOnce.events.filter((e) => e.id.includes(":Z1:")).map((e) => e.date.slice(0, 6))).toEqual(["202612"]);
  });
  it("수도광열비·전력비·세금과공과도 직전 달 실제(작년 같은 달을 쓰지 않음, 2026-11-30 실제 자료로 오차가 더 작았음)", () => {
    const util = (y: string, m: string, v: number) => [L(`${y}${m}20`, `u${y}${m}`, "81600", v, 0, "E1", "전력", "전력비"), L(`${y}${m}20`, `u${y}${m}`, "10300", 0, v)];
    const cur = ["08", "09", "10"].flatMap((m) => util("2026", m, 200_000));
    const hist = [...util("2025", "11", 150_000), ...util("2025", "12", 400_000)];
    const q = recurringOutflows(cur, [], "20261110", "20270131", hist);
    const at = (m: string) => q.events.find((e) => e.id === `rec:sga:816:E1:${m}`);
    expect(at("202611")!.amount).toBe(200_000);
    expect(at("202612")!.amount).toBe(200_000);
    expect(at("202612")!.label).toContain("직전 달 실제");
    expect(howText(at("202612")!.how)).toContain("직전 달");
    expect(at("202701")!.amount).toBe(200_000);
    // 작년 자료가 아예 없으면 직전 달
    expect(recurringOutflows(cur, [], "20261110", "20261231").events.find((e) => e.id === "rec:sga:816:E1:202612")!.amount).toBe(200_000);
  });
  it("카드 대금: 다음 결제는 장부에 들어온 앞 달까지의 안 낸 카드 미지급금(원가도 장부에 들었으므로 빼지 않음), 그다음은 장부 몫과 평균 중 큰 것 + 장부에 든 원가", () => {
    // 10/28 에 세운 400,000 이 11/15 에 나갈 차례, 11/05 에 세운 600,000 은 12월 결제. 7/15 지급분(6월 몫)은 초기이월 400,000.
    const opening = [{ cd_acctit: "25300", cd_trade: "K1", nm_trade: "가상카드_1111", mn_amt: 400_000 }];
    const more = [...lines, L("20261105", "c2", "81100", 450_000, 0), L("20261105", "c2", "45100", 150_000, 0), L("20261105", "c2", "25300", 0, 600_000, "K1", "가상카드_1111")];
    const q = recurringOutflows(more, [], "20261110", "20270131", [], opening);
    expect(q.items.find((i) => i.key === "card:가상카드")).toMatchObject({ average: 300_000, cardUnpaid: 1_000_000 });
    const ev = q.events.filter((e) => e.id.startsWith("rec:card:"));
    expect(ev.map((e) => [e.date, e.amount])).toEqual([["20261115", 400_000], ["20261215", 600_000], ["20270115", 300_000]]);
    expect(ev[0]!.label).toContain("안 낸 카드 대금");
    // 초기이월이 없으면 평균
    expect(recurringOutflows(more, [], "20261110", "20261231").events.filter((e) => e.id.startsWith("rec:card:")).map((e) => e.amount)).toEqual([300_000, 300_000]);
  });
  // 땜빵 조사 묶음 5: 장부보다 미리 낸 돈은 0으로 지우지 않고 다음 두 결제에서 뺀다(카드 목록 방식과 같은 규칙).
  it("카드 대금(장부 방식): 장부보다 미리 낸 돈은 다음 두 결제에서 뺀다", () => {
    const opening = [{ cd_acctit: "25300", cd_trade: "K1", nm_trade: "가상카드_1111", mn_amt: 400_000 }];
    // 11/05 에 1,200,000 을 미리 냄 → 잔액 400,000 − 1,200,000 = −800,000(미리 낸 돈 800,000)
    const pre = [...lines, L("20261105", "pp", "25300", 1_200_000, 0, "K1", "가상카드_1111"), L("20261105", "pp", "10300", 0, 1_200_000)];
    const q = recurringOutflows(pre, [], "20261110", "20270228", [], opening);
    const ev = q.events.filter((e) => e.id.startsWith("rec:card:"));
    // 평균 300,000: 12월 0(300,000 뺌), 1월 0(남은 500,000 중 300,000 뺌), 2월은 두 결제가 지나 평균 그대로
    expect(ev.map((e) => [e.date, e.amount])).toEqual([["20270215", 300_000]]);
  });
  it("카드 전표가 미지급비용(262)에 있어도 카드사로 묶고 안 낸 금액을 셈", () => {
    const to262 = (l: JournalLine) => (l.account === "25300" ? { ...l, account: "26200" } : l);
    const opening = [{ cd_acctit: "26200", cd_trade: "K1", nm_trade: "가상카드_1111", mn_amt: 400_000 }];
    const more = [...lines, L("20261105", "c2", "81100", 450_000, 0), L("20261105", "c2", "45100", 150_000, 0), L("20261105", "c2", "25300", 0, 600_000, "K1", "가상카드_1111")].map(to262);
    const q = recurringOutflows(more, [], "20261110", "20261231", [], opening);
    expect(q.items.map((i) => i.key)).toContain("card:가상카드");
    expect(q.events.filter((e) => e.id.startsWith("rec:card:")).map((e) => e.amount)).toEqual([400_000, 600_000]);
  });
  describe("위하고 카드 목록이 있으면 카드사별 '끝난 달 사용 + 그 앞 달 사용 중 그 달 안에 안 낸 것(전표상태 1·2·4·5) − 끝난 달 1일부터 낸 돈'", () => {
    // 7~10월 말 카드 사용 400,000(판관비 300,000 + 원가 100,000)은 장부 반영(2). 다음 달 15일에 400,000씩 냄(7/15 는 6월 몫, 목록 앞이라 안 셈).
    const C = (d: string, st: number, amt: number, trade = "K1", dr = "81100") => ({ da_sbook: d, ty_jungstat: st, mn_total: amt, cd_ctrade: trade, cd_acctit_cha: dr, cd_acctit_dae: "26200" });
    const booked = ["07", "08", "09", "10"].flatMap((m) => [C(`2026${m}28`, 2, 300_000), C(`2026${m}28`, 2, 100_000, "K1", "45100")]);
    const nov = [
      C("20261105", 1, 500_000), C("20261108", 5, 100_000), C("20261109", 2, 200_000, "K1", "45100"),
      C("20261106", 3, -999_000), C("20261106", 6, 999_000), // 확정제외·삭제는 뺌
      C("20261107", 1, 70_000, "Z9"),                         // 장부의 카드 거래처가 아님
      C("20261201", 1, 80_000),                               // 기준일 뒤
    ];
    const pay = (d: string, v: string, amt: number, trade = "K1", name = "가상카드_1111") => [L(d, v, "25300", amt, 0, trade, name), L(d, v, "10300", 0, amt)];
    const base = [...lines, ...pay("20261115", "p11", 400_000)];
    const card = (ls: JournalLine[], to = "20270131") => recurringOutflows(ls, [], "20261130", to, [], null, cardUses([...booked, ...nov], CARD_USED, "20261130"));
    const ev = (q: ReturnType<typeof card>) => q.events.filter((e) => e.id.startsWith("rec:card:")).map((e) => [e.date, e.amount]);
    it("장부에 든 원가는 빼지 않는다: 끝난 달 몫은 그대로, 안 끝난 달은 평균과 견줘 큰 것", () => {
      // 10·11월 사용 1,200,000 − 11월에 낸 돈 400,000 = 800,000. 원가 줄은 모두 장부에 들어 남은 예산에서 이미 빠졌으므로 그대로 나갈 금액
      const q = card(base);
      expect(ev(q)).toEqual([["20261215", 800_000], ["20270115", 300_000]]);
      expect(q.events.find((e) => e.id === "rec:card:가상카드:202612")!.label).toContain("카드 목록 사용");
      expect(q.items.find((i) => i.key === "card:가상카드")).toMatchObject({ cardUnpaid: 800_000, cardGross: 800_000 });
      expect(q.cardPending).toMatchObject({ unlinked: { count: 1, amount: 70_000 }, costExcluded: 0 });
    });
    it("장부에 아직 없는 카드 사용(전표상태 1·5)을 건별로 모은다: 최근 것부터, 기준일 뒤·확정·제외·삭제는 뺌(2026-12-07 제안서 3번)", () => {
      const rows = card(base).cardPending!.rows;
      expect(rows.map((r) => [r.date, r.state, r.amount, r.card])).toEqual([
        ["20261108", "미추천", 100_000, "가상카드"], ["20261107", "확정 가능", 70_000, ""], ["20261105", "확정 가능", 500_000, "가상카드"]]);
      // 건별 합 = 카드사에 이은 것(byCard) + 못 이은 것 + 원가라 뺀 것
      const q = card(base).cardPending!;
      const linked = [...q.byCard.values()].flatMap((m) => [...m.values()]).reduce((a, v) => a + v, 0);
      expect(rows.reduce((a, r) => a + r.amount, 0)).toBe(linked + q.unlinked.amount + q.costExcluded);
    });
    // 해 넘김(문제 분석 1-1, 2026-12-29): 카드 목록은 예전 해 조각도 한 자리에 남는다.
    it("장부 줄이 없는 앞 달 카드 사용은 밀린 것으로 세지 않는다(4월부터 작년 분개장을 넘기지 않을 때 결과가 달라지지 않게)", () => {
      // 달마다 앞 달 사용보다 많이 내 앞 달 몫을 가르는 계산이 돈다. 6월 앞은 장부 줄이 없다.
      const extra = ["01", "02", "03", "04", "05"].map((m) => C(`2026${m}28`, 2, 700_000));
      const ls = [...base, ...["08", "09", "10", "11"].flatMap((m) => pay(`2026${m}20`, `pre${m}`, 150_000))];
      const run = (more: ReturnType<typeof C>[]) => ev(recurringOutflows(ls, [], "20261130", "20270131", [], null, cardUses([...more, ...booked, ...nov], CARD_USED, "20261130")));
      expect(run(extra)).toEqual(run([]));
    });
    it("1월: 작년 12월 카드 사용이 다음 카드 대금과 확정 대기에 들어간다", () => {
      const dec = [C("20261210", 1, 500_000)];
      const q = recurringOutflows([], [], "20270110", "20270131", [...base, ...pay("20261215", "p12", 400_000)], null, cardUses([...booked, ...nov, ...dec], CARD_USED, "20270110"));
      expect(q.items.find((i) => i.key === "card:가상카드")!.cardGross).toBeGreaterThanOrEqual(500_000);
      expect(q.cardPending!.rows.map((r) => r.date)).toContain("20261210");
    });
    it("확정 대기는 4월부터 올해 것만(작년 목록은 3월까지만 다시 받아, 그 뒤엔 전표상태가 멈춘 채 남음)", () => {
      const at = (asOf: string) => recurringOutflows(lines, [], asOf, asOf, [], null, cardUses([C("20261105", 1, 500_000), C("20270105", 1, 10_000)], CARD_USED, asOf)).cardPending!.rows.map((r) => r.date);
      expect(at("20270331")).toEqual(["20270105", "20261105"]);
      expect(at("20270401")).toEqual(["20270105"]);
    });
    it("미리 낸 돈은 다음 결제들에서 뺀다", () => {
      // 11/27 에 1,000,000 을 미리 냄 → 사용보다 200,000 더 냄. 12월 결제 0, 1월 결제 = 평균 550,000 − 200,000
      const q = card([...base, ...pay("20261127", "pp", 1_000_000)]);
      expect(ev(q)).toEqual([["20270115", 350_000]]);
    });
    it("장부에만 있는 카드 대금(카드 목록에 없는 카드 거래처, 실제 7972·하이패스)은 카드 목록 셈에 넣지 않고 그 코드로 낸 석 달 평균을 결제마다 더한다", () => {
      const k2 = ["20260920", "20261020", "20261120"].flatMap((d, i) => pay(d, `k2${i}`, 150_000, "K2", "가상카드_2222"));
      const q = card([...base, ...k2]);
      expect(ev(q)).toEqual([["20261220", 950_000], ["20270120", 412_500]]);
    });
    it("더 낸 카드에 목록 밖 카드가 있어도 「계산 방법」 표의 줄을 더하면 결과가 된다", () => {
      const k2 = ["20260920", "20261020", "20261120"].flatMap((d, i) => pay(d, `k2${i}`, 150_000, "K2", "가상카드_2222"));
      const es = card([...base, ...k2, ...pay("20261127", "pp", 1_000_000)]).events.filter((e) => e.id.startsWith("rec:card:"));
      expect(es.map((e) => howText(e.how)).join()).toContain("+ 더 낸 금액");
      expect(es.flatMap((e) => misadds(e.how!))).toEqual([]);
    });
    it("카드 한 장씩 세고, 두 달 사용의 두 배·100만 원 넘게 더 낸 카드(선결제)는 0으로 두고 다른 카드에서 빼지 않는다", () => {
      const k3 = pay("20261110", "k3p", 5_000_000, "K3", "가상카드_3333");
      const q = recurringOutflows([...base, ...k3], [], "20261130", "20261231", [], null, cardUses([...booked, ...nov, C("20261010", 2, 100_000, "K3")], CARD_USED, "20261130"));
      expect(q.items.find((i) => i.key === "card:가상카드")).toMatchObject({ cardGross: 800_000, cardIrregular: ["K3"] });
      expect(ev(q)).toEqual([["20261215", 800_000]]);
    });
    it("오래전 사용과 결제가 어긋나도(오래전 달) 다음 결제에 남지 않는다", () => {
      const old = [C("20260315", 2, 8_000_000)]; // 3월 사용, 장부엔 결제 없음
      const q = recurringOutflows(base, [], "20261130", "20261231", [], null, cardUses([...booked, ...nov, ...old], CARD_USED, "20261130"));
      expect(ev(q)).toEqual([["20261215", 800_000]]);
    });
    // 2026-12-24 전수 조사: 앞 달 안에 이미 낸 금액(바로 결제)이 많은 카드에서 다음 결제가 그만큼 부풀었다.
    const gross = (ls: JournalLine[], more: ReturnType<typeof C>[] = []) => recurringOutflows(ls, [], "20261130", "20261231", [], null, cardUses([...booked, ...nov, ...more], CARD_USED, "20261130")).items.find((i) => i.key === "card:가상카드")!.cardGross;
    it("앞 달 사용을 그 달 안에 이미 낸 금액은 다음 결제에 다시 넣지 않는다", () => {
      expect(gross([...lines, ...pay("20261030", "same", 300_000), ...pay("20261115", "p11", 100_000)])).toBe(800_000);   // 10월 사용 40만 중 30만을 10/30 에, 나머지를 11/15 에 냄 → 11월 사용 80만만 남음
    });
    // 밀린 대금을 나중에 낸 것을 「미리 냄」으로 보면 다음 결제가 그만큼 작아진다(검토 지적).
    it("밀렸던 앞 몫을 나중에 함께 낸 금액은 미리 낸 것이 아니다", () => {
      const none = lines.filter((l) => l.voucher !== "p");
      const late = [...none, ...pay("20260815", "a8", 400_000), ...pay("20260915", "a9", 100_000), ...pay("20261015", "a10", 700_000), ...pay("20261115", "a11", 400_000)];
      expect(gross(late)).toBe(800_000);
      const half = [...none, ...pay("20260815", "a8", 400_000), ...pay("20260915", "a9", 400_000), ...pay("20261015", "a10", 600_000), ...pay("20261115", "a11", 400_000)];
      expect(gross(half)).toBe(800_000);   // 10월에 더 냈어도(연회비 등) 11월에 10월 사용 그대로 냈으면 미리 낸 것이 아님
    });
    it("앞 달 사용이 취소로 음수면 그만큼 다음 결제에서 뺀다", () => {
      expect(gross(base, [C("20261020", 2, -500_000)])).toBe(300_000);
    });
    // 문제 분석 4-1(사용자 카드 2026-12-29 「장부에 든 것만 넣기」)
    const unbooked = (rows: ReturnType<typeof C>[]) => rows.map((r) => (r.cd_acctit_cha === "45100" ? { ...r, ty_jungstat: 1 } : r));
    const listRun = (rows: ReturnType<typeof C>[], asOf = "20261130", ls = base) => recurringOutflows(ls, [], asOf, "20270131", [], null, cardUses(rows, CARD_USED, asOf));
    it("원가 줄은 장부에 아직 없는 것만 뺀다(남은 예산에 아직 들어 있는 몫)", () => {
      const q = listRun([...booked, ...nov, C("20261112", 1, 300_000, "K1", "45100"), C("20261113", 4, 50_000, "K1", "45100")]);
      // 11월에 낸 40만은 10월 사용 그대로. 남은 115만 가운데 장부에 없는 원가 30만의 안 낸 비율만큼 뺌: 1,150,000 × (1 − 300,000 ÷ 1,550,000)
      expect(ev(q)[0]).toEqual(["20261215", 927_419]);
      expect(howText(q.events.find((e) => e.id === "rec:card:가상카드:202612")!.how)).toContain("장부에 없는 원가");
      expect(q.events.flatMap((e) => misadds(e.how!))).toEqual([]);
    });
    it("진행 중인 달: 장부에 든 원가는 한 달 치로 늘리지 않고 그대로 더한다", () => {
      // 12월 20일까지 일반 60만(한 달 치 93만) + 장부에 든 원가 20만 + 장부에 없는 원가 10만(뺌)
      const rows = [...booked, ...nov.slice(0, -1), C("20261210", 2, 600_000), C("20261211", 2, 200_000, "K1", "45100"), C("20261212", 1, 100_000, "K1", "45100")];
      const q = listRun(rows, "20261220");
      expect(ev(q).at(-1)).toEqual(["20270115", 1_130_000]);
      // 일반 사용이 평균보다 작으면 평균 + 장부에 든 원가
      const small = listRun([...booked, ...nov.slice(0, -1), C("20261211", 2, 200_000, "K1", "45100")], "20261220");
      expect(ev(small).at(-1)).toEqual(["20270115", small.items.find((i) => i.key === "card:가상카드")!.average + 200_000]);
      expect([...q.events, ...small.events].flatMap((e) => misadds(e.how!))).toEqual([]);
    });
    it("장부에 없는 원가: 음수인 앞 달의 취소가 원가 줄이면 원가 몫에서도 그만큼 뺀다", () => {
      // 10월 사용 −10만(전부 원가 취소), 11월 사용 80만 중 원가 20만, 11월에 40만 냄: 남은 30만 × (1 − 10만/70만)
      const more = [C("20261020", 2, -300_000), C("20261020", 2, -200_000, "K1", "45100")];
      const q = recurringOutflows(base, [], "20261130", "20261231", [], null, cardUses(unbooked([...booked, ...nov, ...more]), CARD_USED, "20261130"));
      expect(ev(q)).toEqual([["20261215", 257_143]]);
    });
    it("장부에 없는 원가: 원가 취소가 원가 사용보다 크면 원가 몫은 0으로 본다(다음 결제가 남은 금액보다 커지지 않는다)", () => {
      const q = recurringOutflows(base, [], "20261130", "20261231", [], null, cardUses(unbooked([...booked, ...nov, C("20261020", 2, -500_000, "K1", "45100")]), CARD_USED, "20261130"));
      expect(ev(q)).toEqual([["20261215", 300_000]]);
    });
    it("장부에 없는 원가: 앞 달 합계가 0이어도(일반 사용과 원가 취소가 같은 금액) 원가 취소는 원가 몫에서 뺀다", () => {
      // 10월 = 일반 10만 + 원가 취소 −10만, 11월 사용 80만 중 원가 20만, 11월에 40만 냄: 남은 40만 × (1 − 10만/80만)
      const more = [C("20261020", 2, -200_000), C("20261020", 2, -200_000, "K1", "45100")];
      const q = recurringOutflows(base, [], "20261130", "20261231", [], null, cardUses(unbooked([...booked, ...nov, ...more]), CARD_USED, "20261130"));
      expect(ev(q)).toEqual([["20261215", 350_000]]);
    });
    it("진행 중인 달도 원가 취소가 더 많으면 원가 몫은 0: 그달 사용 합계보다 많이 나간다고 보지 않는다", () => {
      const dec = [C("20261210", 2, 3_000_000), C("20261211", 2, -1_000_000, "K1", "45100")];
      const q = recurringOutflows(base, [], "20261220", "20270131", [], null, cardUses([...booked, ...nov.filter((r) => r !== nov[nov.length - 1]), ...dec], CARD_USED, "20261220"));
      expect(ev(q).at(-1)).toEqual(["20270115", 3_100_000]);   // 200만 × 31일 ÷ 20일
    });
    it("목록 중간에 처음 쓴 카드는 앞 달 몫이 없으므로 그 달 결제를 모두 바로 낸 것으로 본다", () => {
      expect(gross([...base, ...pay("20261025", "k4", 600_000, "K4", "가상카드_4444")], [C("20261010", 2, 1_000_000, "K4")])).toBe(1_200_000);
    });
    it("목록 첫 달 앞 몫을 늦게 낸 금액은, 앞 달 사용 그대로 낸 달이 오면 더 끌고 가지 않는다", () => {
      expect(gross([...base, ...pay("20260820", "old", 200_000)])).toBe(800_000);
    });
    it("장부에만 있는, 카드가 아닌 미지급비용 대변(가상 카드)은 카드 대금에 넣지 않는다", () => {
      const other = [L("20261127", "o1", "81100", 12_000_000, 0), L("20261127", "o1", "26200", 0, 12_000_000, "K1", "가상카드_1111")];
      expect(ev(card([...base, ...other]))[0]).toEqual(["20261215", 800_000]); // 1월은 평균(원가 몫 비율만 달라짐)
    });
  });
  it("카드 결제일은 예전 프로그램 카드결제일(신한 15·롯데 14·비씨 25, 토·일이면 다음 월요일)", () => {
    const shin = lines.map((l) => (l.tradeName === "가상카드_1111" ? { ...l, tradeName: "신한_1111" } : l));
    const ev = onBizDays(recurringOutflows(shin, [], "20261110", "20270228").events.filter((e) => e.id.startsWith("rec:card:")));
    // 2026-11-15 일요일 → 11/16, 12/15 화, 2027-01-15 금, 2027-02-15 월
    expect(ev.map((e) => e.date)).toEqual(["20261116", "20261215", "20270115", "20270215"]);
  });
  it("카드 결제일이 공휴일이면 다음 영업일(비씨 25일: 2026-12-25 성탄절 → 12-28 월)", () => {
    const bc = lines.map((l) => (l.tradeName === "가상카드_1111" ? { ...l, tradeName: "비씨_1111" } : l));
    const ev = onBizDays(recurringOutflows(bc, [], "20261110", "20270228").events.filter((e) => e.id.startsWith("rec:card:")));
    expect(ev.map((e) => e.date)).toEqual(["20261125", "20261228", "20270125", "20270225"]);
    expect(howText(ev[1]!.how)).toContain("쉬는 날이라 다음 영업일");
  });
});


describe("미지급비용 잔액 설명 글의 거래처 이름", () => {
  it("설명 글은 표시 글자를 다시 자르지 않고 거래처 이름을 그대로 쓴다", () => {
    const pay = (m: string): JournalLine[] => [
      L(`2026${m}25`, `a${m}`, "26200", 800_000, 0, "A1", "가상용역 미지급비용 지급"), L(`2026${m}25`, `a${m}`, "10300", 0, 800_000),
    ];
    const ls = [...["08", "09", "10"].flatMap(pay), L("20261031", "z", "81100", 900_000, 0), L("20261031", "z", "26200", 0, 900_000, "A1", "가상용역 미지급비용 지급")];
    const opening = [{ cd_acctit: "26200", cd_trade: "A1", nm_trade: "가상용역 미지급비용 지급", mn_amt: 2_400_000 }];
    const r = recurringOutflows(ls, [], "20261110", "20261231", [], opening);
    const ev = r.events.find((e) => e.id.includes("acc:A1"))!;
    expect(howText(ev.how)).toContain("장부 미지급비용(262) 잔액 900,000원 가상용역 미지급비용 지급 장부일 잔액");
  });
});

describe("cardUses: 위하고 카드 목록 줄 읽기 한 곳(예상 카드 대금·경영 살핌 반복 결제가 함께 씀)", () => {
  it("전표상태로 고르고, 날짜 8자리·금액 읽힘·기준일까지만. 카드·가맹점 거래처코드는 앞 0 뺀 열쇠, 원가 차변 표시", () => {
    const rows = [
      { da_sbook: "2026-11-05", ty_jungstat: 1, mn_total: "1,000", cd_ctrade: "0012", cd_trade: "0000345", nm_trade: " 가맹점가 ", cd_acctit_cha: "81100", nm_acctit_cha: "복리후생비" },
      { da_sbook: "20261106", ty_jungstat: "2", mn_total: 500, cd_ctrade: "12", cd_trade: "", nm_trade: "나", cd_acctit_cha: "45100", nm_acctit_cha: "원재료비" },
      { da_sbook: "20261107", ty_jungstat: 3, mn_total: 9, cd_ctrade: "12" },
      { da_sbook: "20261201", ty_jungstat: 1, mn_total: 9, cd_ctrade: "12" },
      { da_sbook: "202611", ty_jungstat: 1, mn_total: 9, cd_ctrade: "12" },
      { da_sbook: "20261108", ty_jungstat: 1, mn_total: "가", cd_ctrade: "12" },
    ];
    expect(cardUses(rows, CARD_USED, "20261130")).toEqual([
      { date: "20261105", card: "12", shop: "345", shopName: "가맹점가", acct: "81100", acctName: "복리후생비", state: "1", amount: 1000, cost: false },
      { date: "20261106", card: "12", shop: "", shopName: "나", acct: "45100", acctName: "원재료비", state: "2", amount: 500, cost: true },
    ]);
  });
});

describe("정기예금 가입은 출금이 아니다", () => {
  it("정기예금과 함께 적은 전표에서는 실제로 낸 금액만 매달 지출로 센다", () => {
    const withDep = lines.map((l) => l.voucher === "r" && l.account === "10300" ? { ...l, credit: 1_500_000 } : l)
      .concat(["07", "08", "09", "10"].map((m) => L(`2026${m}05`, "r", "10500", 1_000_000, 0, "B9", "가은행")));
    expect(recurringOutflows(withDep, [], "20261110", "20270430").items.find((i) => i.key === "sga:819:R1")).toMatchObject({ average: 500_000 });
    expect(recurringOutflows(withDep, [], "20261110", "20270430").items).toEqual(recurringOutflows(lines, [], "20261110", "20270430").items);
  });
  it("해지한 정기예금으로 낸 금액도 지출이다(통장은 늘었어도)", () => {
    const fromDep = lines.map((l) => l.voucher === "r" && l.account === "10300" ? { ...l, credit: 0, debit: 700_000 } : l)
      .concat(["07", "08", "09", "10"].map((m) => L(`2026${m}05`, "r", "10500", 0, 1_200_000, "B9", "가은행")));
    expect(recurringOutflows(fromDep, [], "20261110", "20270430").items.find((i) => i.key === "sga:819:R1")).toMatchObject({ average: 500_000 });
  });
});
