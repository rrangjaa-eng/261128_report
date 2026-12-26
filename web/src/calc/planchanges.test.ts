import { describe, it, expect } from "vitest";
import { classifyGone, logTimeOf, mondayOf, nowPlan, planChanges, planLineKey, stepNote, type PlanLog } from "./planchanges";
import type { JournalLine } from "./journal";

const jl = (o: Partial<JournalLine>): JournalLine => ({ date: "20261201", voucher: "1", seq: null, account: "10300", accountName: "보통예금", debit: 0, credit: 0, tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null, wehagoProject: null, dept: "", deptCode: null, deptName: "", ...o });
const rmk = (t: string, o: string) => `매입 - ${t.padStart(10, "0")}-${o}-[지급예정일:x]`;
const T0 = "2026-11-30T00:00:00.000Z", T1 = "2026-12-02T00:00:00.000Z", T2 = "2026-12-04T00:00:00.000Z";
const caps = (rows: Record<string, unknown>[], at = T2) => ({
  wehago_plan: { label: "", parts: { "gisu=2&date=202612": { at, rows: [{ cd_fitem: "102", yn_inout: "지급" }] } } },
  wehago_plan_detail: { label: "", parts: { "gisu=2&date=202612&cd_fitem=102": { at, rows } } },
} as never);

describe("자금계획 줄 열쇠·지금 줄", () => {
  it("원전표 열쇠, 0원 줄 빼기, 계획월+일로 예정일", () => {
    expect(planLineKey({ cd_trade: "0000000101", rmk_fplan: rmk("101", "2026110103") })).toBe("101-2026110103");
    const n = nowPlan(caps([{ cd_trade: "101", nm_trade: "가", cd_fitem: "102", da_fplan: "26", mn_fplan: "1,000", rmk_fplan: rmk("101", "2026110101") }, { cd_trade: "102", cd_fitem: "102", da_fplan: "26", mn_fplan: "0", rmk_fplan: rmk("102", "2026110101") }]));
    expect(n.at).toBe(T2);
    expect(n.lines).toEqual({ "101-2026110101": { t: "101", tn: "가", f: "102", io: "지급", d: "20261226", a: 1000 } });
  });
});

describe("처음 값 ↔ 지금", () => {
  const log: PlanLog = { version: 1, from: T0, at: T2, last: "", lines: {
    "101-2026110101": { t: "101", tn: "가", f: "102", io: "지급", h: [[T0, "20261226", 1000], [T1, "20270130", 1000]] },
    "102-2026110201": { t: "102", tn: "나", f: "102", io: "지급", h: [[T0, "20261211", 500]] },
    "103-2026110301": { t: "103", tn: "다", f: "102", io: "지급", h: [[T0, "20261204", 300]], x: T1 },
    "104-2026120101": { t: "104", tn: "라", f: "102", io: "지급", h: [[T1, "20261218", 700]] },
  } };
  const now = nowPlan(caps([
    { cd_trade: "101", nm_trade: "가", cd_fitem: "102", da_fplan: "30", date: "20270130", mn_fplan: 1000, rmk_fplan: rmk("101", "2026110101") },
    { cd_trade: "102", nm_trade: "나", cd_fitem: "102", da_fplan: "11", mn_fplan: 450, rmk_fplan: rmk("102", "2026110201") },
    { cd_trade: "104", nm_trade: "라", cd_fitem: "102", da_fplan: "18", mn_fplan: 700, rmk_fplan: rmk("104", "2026120101") },
  ]));
  const journal = [jl({ date: "20261203", voucher: "9", account: "25300", debit: 300, tradeCode: "103" }), jl({ date: "20261203", voucher: "9", account: "10300", accountName: "보통예금", credit: 300 })];
  const rows = planChanges(log, now, journal);
  const by = (k: string) => rows.find((r) => r.key === k)!;
  it("일자 바뀜: 처음 예정일과 지금, 바뀐 횟수·마지막 바뀐 날", () => {
    expect(by("101-2026110101")).toMatchObject({ kind: "일자 바뀜", firstDate: "20261226", nowDate: "20270130", times: 1, lastDay: "20261202", note: "35일 미뤄짐" });
  });
  it("금액 바뀜: 기록이 지금 자료보다 늦게 채워져도 지금 값을 끝에 더함", () => {
    expect(by("102-2026110201")).toMatchObject({ kind: "금액 바뀜", firstAmt: 500, nowAmt: 450, note: "−50", times: 1 });
  });
  it("없어짐: 같은 거래처코드·같은 금액이 예금과 함께 반제되면 입출금됨", () => {
    expect(by("103-2026110301")).toMatchObject({ kind: "없어짐", gone: "입출금됨", note: "12/03 보통예금 출금 300", lastDay: "20261202" });
  });
  it("새로 생김: 기록 시작 뒤 처음 본 줄", () => {
    expect(by("104-2026120101")).toMatchObject({ kind: "새로 생김", firstDate: null, nowAmt: 700 });
  });
  it("since: 그때의 예정일·금액과 지금을 견준다(그 전에 바뀐 것은 세지 않고, 그 뒤 처음 본 줄은 새로 생김)", () => {
    const r = planChanges(log, now, journal, { since: T1 }), of = (k: string) => r.find((x) => x.key === k);
    expect(of("101-2026110101")).toBeUndefined();   // T1 에 이미 바뀜
    expect(of("102-2026110201")).toMatchObject({ kind: "금액 바뀜", firstAmt: 500, nowAmt: 450, times: 1 });
    expect(of("103-2026110301")).toBeUndefined();   // T1 에 이미 없어짐
    expect(of("104-2026120101")).toBeUndefined();
    const early = planChanges(log, now, journal, { since: T0 });
    expect(early.find((x) => x.key === "104-2026120101")).toMatchObject({ kind: "새로 생김" });
    expect(early.find((x) => x.key === "103-2026110301")).toMatchObject({ kind: "없어짐", gone: "입출금됨", goneOn: "20261203" });
  });
  it("keep: 그대로인 줄도 고른 것은 남긴다", () => {
    const r = planChanges(log, now, journal, { since: T1, keep: (x) => x.d === "20261218" });
    expect(r.find((x) => x.key === "104-2026120101")).toMatchObject({ kind: "그대로", firstDate: "20261218", nowDate: "20261218", times: 0 });
  });
  it("logTimeOf: 저장해 둔 일정과 날짜·금액이 가장 잘 맞는 기록 시각(같으면 늦은 것)", () => {
    const out = (d: string, a: number) => ({ dir: "out" as const, d, a });
    expect(logTimeOf(log, [out("20261226", 1000), out("20261211", 500), out("20261204", 300)], "20261130", "20261231")).toBe(T0);
    expect(logTimeOf(log, [out("20261211", 500), out("20261218", 700)], "20261130", "20261231")).toBe(T1);
    expect(logTimeOf({ ...log, lines: {} }, [], "20261130", "20261231")).toBeNull();
  });
  it("logTimeOf: 맞는 정도가 같으면 보고를 저장한 때를 넘지 않는 가장 늦은 기록", () => {
    const x = [{ dir: "out" as const, d: "20261211", a: 500 }];
    const two: PlanLog = { ...log, lines: { "102-2026110201": log.lines["102-2026110201"]!, "9-2026110201": { t: "9", tn: "", f: "102", io: "지급", h: [[T1, "20270501", 1], [T2, "20270601", 1]] } } };
    expect(logTimeOf(two, x, "20261130", "20261231", "2026-12-02T09:00:00.000Z")).toBe(T1);
    expect(logTimeOf(two, x, "20261130", "20261231", "2026-12-09T00:00:00.000Z")).toBe(T2);
    expect(logTimeOf(two, x, "20261130", "20261231", "2026-01-01T00:00:00.000Z")).toBe(T0);   // 저장한 때보다 앞선 기록이 없으면 가장 이른 것
  });
  it("지금 자료보다 늦게 받은 기록은 쓰지 않는다(지금 조회하는 기준)", () => {
    const old = nowPlan(caps([{ cd_trade: "101", cd_fitem: "102", date: "20261226", mn_fplan: 1000, rmk_fplan: rmk("101", "2026110101") }], T0));
    const r = planChanges(log, old, []);
    expect(r.find((x) => x.key === "101-2026110101")).toBeUndefined();
    expect(r.find((x) => x.key === "104-2026120101")).toBeUndefined();
  });
});

describe("없어진 줄 구분", () => {
  const p = { tradeCode: "103", dir: "out" as const, amount: 300, origin: "20261101" };
  it("원전표만 있고 반제 없음 → 아직 안 나감, 원전표 없음 → 취소 추정, 분개장이 더 늦게 시작 → 모름", () => {
    const origin = jl({ date: "20261101", voucher: "3", account: "25300", credit: 300, tradeCode: "103" });
    expect(classifyGone(p, [origin], new Set()).kind).toBe("아직 안 나감");
    expect(classifyGone(p, [jl({ date: "20261001", tradeCode: "9" })], new Set()).kind).toBe("취소 추정");
    expect(classifyGone(p, [jl({ date: "20261201", tradeCode: "9" })], new Set()).kind).toBe("모름");
  });
  it("같은 반제 전표는 한 줄에만", () => {
    const j = [jl({ date: "20261203", voucher: "9", account: "25300", debit: 300, tradeCode: "103" }), jl({ date: "20261203", voucher: "9", account: "10300", credit: 300 })];
    const used = new Set<string>();
    expect(classifyGone(p, j, used).kind).toBe("입출금됨");
    expect(classifyGone(p, j, used).kind).not.toBe("입출금됨");
  });
});

describe("도우미", () => {
  it("바뀐 것 설명·월요일", () => {
    expect(stepNote({ d: "20261128", a: 5500 }, { d: "20261218", a: 4950 })).toBe("−550 · 20일 미뤄짐");
    expect(stepNote(null, { d: "20261128", a: 1 })).toBe("처음 본 날");
    expect(mondayOf("20261204")).toBe("20261130");
  });
});

describe("방향 모르는 계획 줄(중복 계산 묶음 7)", () => {
  it("방향이 없으면 지급으로 짐작하지 않고 「모름」", () => {
    const p = { tradeCode: "103", dir: null, amount: 300, origin: "20261101" };
    expect(classifyGone(p, [], new Set()).kind).toBe("모름");
  });
});

describe("없어진 줄 ↔ 지급 전표: 적요에 적힌 원전표가 먼저(지급까지 걸린 날과 같은 짝, 2026-12-25)", () => {
  const paid = (date: string, voucher: string, from: string) => [jl({ date, voucher, account: "25300", debit: 300, tradeCode: "103", remark: `0000000103${from}01-[지급]` }), jl({ date, voucher, account: "10300", credit: 300 })];
  const made = (date: string) => jl({ date, voucher: "1", account: "25300", credit: 300, tradeCode: "103" });
  const j = [made("20261001"), made("20261010"), ...paid("20261105", "7", "20261010"), ...paid("20261120", "8", "20261001")];
  const gone = (origin: string) => ({ tradeCode: "103", dir: "out" as const, amount: 300, origin });
  it("같은 거래처·같은 금액이 둘이어도 적요의 원전표 날짜대로 잇는다", () => {
    const used = new Set<string>();
    expect(classifyGone(gone("20261001"), j, used).note).toMatch(/^11\/20/);
    expect(classifyGone(gone("20261010"), j, used).note).toMatch(/^11\/05/);
  });
  it("미지급 두 줄로 나눠 적은 한 지급은 통장 줄 금액으로 잇는다", () => {
    const split = [made("20261001"), jl({ date: "20261105", voucher: "7", seq: "1", account: "25300", debit: 200, tradeCode: "103" }), jl({ date: "20261105", voucher: "7", seq: "2", account: "25100", debit: 100, tradeCode: "103" }), jl({ date: "20261105", voucher: "7", seq: "3", account: "10300", credit: 300, tradeCode: "103" })];
    expect(classifyGone(gone("20261001"), split, new Set()).kind).toBe("입출금됨");
  });
  it("나눠 적은 한 지급을 통장 줄로 이었으면 그 안의 채무 줄은 다른 계획에 쓰지 않는다(거꾸로도)", () => {
    const split = [made("20261001"), jl({ date: "20261105", voucher: "7", seq: "1", account: "25300", debit: 200, tradeCode: "103" }), jl({ date: "20261105", voucher: "7", seq: "2", account: "25100", debit: 100, tradeCode: "103" }), jl({ date: "20261105", voucher: "7", seq: "3", account: "10300", credit: 300, tradeCode: "103" })];
    const whole = gone("20261001"), part = { ...whole, amount: 100 };
    const a = new Set<string>(), b = new Set<string>();
    expect([classifyGone(whole, split, a).kind, classifyGone(part, split, a).kind]).toEqual(["입출금됨", "아직 안 나감"]);
    expect([classifyGone(part, split, b).kind, classifyGone(whole, split, b).kind]).toEqual(["입출금됨", "아직 안 나감"]);
  });
  it("다른 원전표를 낸 지급은 이 줄의 지급이 아니다", () => {
    expect(classifyGone(gone("20261001"), j.slice(0, 4), new Set()).kind).toBe("아직 안 나감");
  });
  it("한 전표로 같은 금액 두 건을 냈으면 두 줄 모두 나간 것", () => {
    const one = [made("20261001"), made("20261010"), jl({ date: "20261105", voucher: "7", seq: "1", account: "25300", debit: 300, tradeCode: "103" }), jl({ date: "20261105", voucher: "7", seq: "2", account: "25300", debit: 300, tradeCode: "103" }), jl({ date: "20261105", voucher: "7", seq: "3", account: "10300", credit: 600 })];
    const used = new Set<string>();
    expect([classifyGone(gone("20261001"), one, used).kind, classifyGone(gone("20261010"), one, used).kind, classifyGone(gone("20261010"), one, used).kind]).toEqual(["입출금됨", "입출금됨", "아직 안 나감"]);
  });
});
