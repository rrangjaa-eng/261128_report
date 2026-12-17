// 회계·세법 나란히(사용자 2026-12-17): 세무조정 항목마다 장부 금액·세법 인정 금액·차이·다음 해로 넘어가는 금액을 한 모델로 센다.
// 법인세 계산(estimateTax 의 「+ 세무조정」)도 같은 값을 쓴다 — 화면과 세금이 어긋날 수 없게.
import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { taxAdjustments, estimateTax, sideTotal, carryRows, type Adjustment } from "./corptax";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님).
const L = (date: string, v: string, account: string, d: number, c: number, accountName = "", remark = ""): JournalLine =>
  ({ ...line(date, v, account, d, c), accountName, remark });
const base = [
  L("20260105", "1", "10800", 1_000_000_000, 0), L("20260105", "1", "40100", 0, 1_000_000_000, "용역매출"),
  L("20260110", "2", "81300", 60_000_000, 0, "접대비"), L("20260110", "2", "10300", 0, 60_000_000),
  L("20260111", "3", "81700", 200_000, 0, "세금과공과", "주정차 과태료"), L("20260111", "3", "10300", 0, 200_000),
  L("20260112", "4", "93300", 1_000_000, 0, "기부금"), L("20260112", "4", "10300", 0, 1_000_000),
  L("20260105", "7", "20800", 120_000_000, 0, "차량운반구"), L("20260105", "7", "10300", 0, 120_000_000),
];
const st = statementsFrom([], base, "20261231");
const year = (adj: Adjustment[], id: string) => adj.find((a) => a.id === id)!;
const car = { dep: 24_000_000, months: [12], kind: "승용차" as const, log: "예" as const, assets: [{ cost: 120_000_000, acquired: "20251001", life: 5 }] };

describe("항목마다 장부·세법·차이", () => {
  const adj = taxAdjustments(st, base, { car }, { yearEnd: true });
  it("접대비: 장부 금액, 세법이 인정하는 한도, 넘는 몫", () => {
    const s = year(adj, "entertain").side[0]!;
    expect(s).toMatchObject({ book: 60_000_000, tax: 36_000_000 + 3_000_000, diff: 21_000_000, nature: "올해로 끝" });
  });
  it("벌금·과태료: 세법은 0원 인정", () => {
    expect(year(adj, "penalty").side[0]).toMatchObject({ book: 200_000, tax: 0, diff: 200_000, nature: "올해로 끝" });
  });
  it("기부금은 한도를 못 정해 세법 금액·차이가 비고 「한도 넘으면 넘어감」", () => {
    expect(year(adj, "donation").side[0]).toMatchObject({ book: 1_000_000, tax: null, diff: null, nature: "다음 해로 넘어감" });
  });
  it("넣은 항목은 나란히 줄의 차이 합이 세무조정 금액과 같고, 법인세 「+ 세무조정」 줄과도 같다", () => {
    for (const a of adj.filter((x) => x.include)) expect(a.side.reduce((n, s) => n + (s.diff ?? 0), 0)).toBe(a.amount);
    expect(sideTotal(adj)).toBe(estimateTax(st, adj, { yearEnd: true }).added);
  });
});

describe("업무용 승용차 감가상각비: 한도 넘은 몫이 해마다 쌓이고 상각이 끝나면 돌아온다", () => {
  const a = year(taxAdjustments(st, base, { car }, { yearEnd: true }), "car");
  const dep = a.side.find((s) => s.key === "car-dep")!;
  it("올해: 장부 24,000,000 · 한도 8,000,000 · 넘음 16,000,000, 작년에 넘어온 4,000,000(대장으로 계산)", () => {
    expect(dep).toMatchObject({ book: 24_000_000, tax: 8_000_000, diff: 16_000_000, nature: "다음 해로 넘어감" });
    expect(dep.carry).toMatchObject({ open: 4_000_000, add: 16_000_000, use: 0, close: 20_000_000 });
    expect(dep.carry!.openFrom).toContain("고정자산");
  });
  it("해마다 남은 금액: 2025(3달) → 2030 상각 끝 → 해마다 8,000,000씩 돌아와 2040년에 0", () => {
    const ys = dep.carry!.years!;
    expect(ys[0]).toMatchObject({ year: 2025, when: "지난 해", book: 6_000_000, limit: 2_000_000, add: 4_000_000, close: 4_000_000 });
    expect(ys.find((y) => y.year === 2026)).toMatchObject({ when: "올해", close: 20_000_000 });
    expect(ys.find((y) => y.year === 2030)).toMatchObject({ when: "예상", book: 18_000_000, add: 10_000_000, close: 78_000_000 });
    expect(ys.find((y) => y.year === 2031)).toMatchObject({ book: 0, use: 8_000_000, close: 70_000_000 });
    expect(ys.at(-1)).toMatchObject({ year: 2040, use: 6_000_000, close: 0 });
  });
  it("작년 신고서의 넘은 금액이 있으면 그것을 먼저 쓴다", () => {
    const b = year(taxAdjustments(st, base, { car: { ...car, carryIn: 5_000_000 } }, { yearEnd: true }), "car");
    expect(b.side.find((s) => s.key === "car-dep")!.carry).toMatchObject({ open: 5_000_000, close: 21_000_000 });
    expect(b.side.find((s) => s.key === "car-dep")!.carry!.openFrom).toContain("작년 신고서");
  });
  it("그 밖 차 비용: 운행기록부가 없으면 한도까지만 세법 인정", () => {
    const n = year(taxAdjustments(st, base, { car: { ...car, dep: 30_000_000, log: "아니오" } }, { yearEnd: true }), "car");
    const cost = n.side.find((s) => s.key === "car-cost")!;
    expect(cost).toMatchObject({ book: 30_000_000, tax: 15_000_000, diff: 15_000_000, nature: "올해로 끝" });
    expect(n.side.reduce((x, s) => x + (s.diff ?? 0), 0)).toBe(n.amount);
  });
});

describe("감가상각비(승용차 말고 다른 자산)", () => {
  const asset = { name: "비품", cost: 10_000_000, acquired: "20250101", life: 5, before: 2_000_000 };
  it("장부 상각비가 세법 한도(취득가 ÷ 내용연수)와 같으면 차이 0", () => {
    const a = year(taxAdjustments(st, base, { dep: { assets: [{ ...asset, annual: 2_000_000 }] } }, { yearEnd: true }), "depreciation");
    expect(a.side[0]).toMatchObject({ book: 2_000_000, tax: 2_000_000, diff: 0, nature: "다음 해로 넘어감" });
    expect(a.amount).toBe(0);
  });
  it("한도보다 많이 상각하면 넘는 몫을 더하고 다음 해로 넘긴다", () => {
    const a = year(taxAdjustments(st, base, { dep: { assets: [{ ...asset, annual: 3_000_000 }] } }, { yearEnd: true }), "depreciation");
    expect(a.side[0]).toMatchObject({ book: 3_000_000, tax: 2_000_000, diff: 1_000_000 });
    expect(a.side[0]!.carry).toMatchObject({ open: 0, add: 1_000_000, use: 0, close: 1_000_000 });
    expect(a.amount).toBe(1_000_000);
    // 상각 방법(정액·정률)을 장부에서 알 수 없어 넘는 몫은 법인세 예상에 넣지 않고 확인 필요(정률이면 한도가 더 큼, 시행령 26조).
    expect(a).toMatchObject({ include: false, status: "확인 필요" });
  });
  it("넘는 몫이 없으면 그대로 넣음", () => {
    const a = year(taxAdjustments(st, base, { dep: { assets: [{ ...asset, annual: 2_000_000 }] } }, { yearEnd: true }), "depreciation");
    expect(a).toMatchObject({ include: true, status: "넣음" });
  });
  it("다른 자산이 없으면 줄을 만들지 않는다", () => {
    expect(taxAdjustments(st, base, {}, { yearEnd: true }).some((x) => x.id === "depreciation")).toBe(false);
  });
});

describe("대손충당금", () => {
  it("쌓는 금액이 한도 안이면 차이 0, 남은 금액 0", () => {
    const a = year(taxAdjustments(st, base, { badDebt: { set: 3_000_000, allowance: 2_000_000, limit: 5_000_000 } }, { yearEnd: true }), "baddebt");
    expect(a.side[0]).toMatchObject({ book: 5_000_000, tax: 5_000_000, diff: 0, nature: "다음 해로 넘어감" });
    expect(a.amount).toBe(0);
  });
  it("이미 쌓인 충당금이 한도를 넘으면 세무사 확인으로 남기고 합계에 넣지 않는다", () => {
    const a = year(taxAdjustments(st, base, { badDebt: { set: 0, allowance: 8_000_000, limit: 5_000_000 } }, { yearEnd: true }), "baddebt");
    expect(a).toMatchObject({ include: false, status: "확인 필요" });
    expect(a.side[0]).toMatchObject({ book: 8_000_000, tax: 5_000_000 });
  });
});

describe("이월결손금·세액공제 이월", () => {
  it("넘어온 결손금 중 올해 쓴 것과 남은 것", () => {
    const small = statementsFrom([], [L("20261231", "1", "10800", 30_000_000, 0), L("20261231", "1", "40100", 0, 30_000_000, "용역매출")], "20261231");
    const e = estimateTax(small, [], { carryLoss: 50_000_000 });
    const r = carryRows(e).find((x) => x.key === "carry-loss")!;
    expect(r.carry).toMatchObject({ open: 50_000_000, use: 30_000_000, close: 20_000_000 });
    expect(r.diff).toBe(-30_000_000);
  });
  it("넘어온 공제 중 쓴 것과 다음 해로 넘어가는 것", () => {
    const big = statementsFrom([], [L("20261231", "1", "10800", 300_000_000, 0), L("20261231", "1", "40100", 0, 300_000_000, "용역매출")], "20261231");
    const e = estimateTax(big, [], { credits: [{ id: "carry", name: "넘어온 공제", amount: 100_000_000, minTax: true }] });
    const r = carryRows(e).find((x) => x.key === "carry-credit")!;
    expect(r.carry!.open).toBe(100_000_000);
    expect(r.carry!.use + r.carry!.close).toBe(100_000_000);
    expect(r.carry!.close).toBe(e.carryNext);
  });
});

describe("작년 신고서로 확인 안 된 승용차 이월분", () => {
  it("대장으로 센 이월분은 남은 금액에만 보이고, 올해 비용으로 돌리는 몫은 법인세 예상에 넣지 않는다(나머지 조정은 그대로 넣음)", () => {
    const a = year(taxAdjustments(st, base, { car: { ...car, dep: 0 } }, { yearEnd: true }), "car");
    expect(a.side[0]!.carry!.open).toBeGreaterThan(0);
    expect(a.side[0]!.carry!.use).toBe(0);
    expect(a.side[0]!.diff).toBe(0);
    expect(a).toMatchObject({ include: true, status: "넣음", amount: 0 });
    expect(a.why).toContain("작년 신고서로 확인되면");
  });
  it("운행기록부가 없으면 한도 넘은 차 비용은 확인 안 된 이월분과 상관없이 넣는다", () => {
    const a = year(taxAdjustments(st, base, { car: { ...car, dep: 0, log: "아니오" } }, { yearEnd: true }), "car");
    const cost = a.side.find((s) => s.key === "car-cost")!;
    expect(a.include).toBe(true);
    expect(a.amount).toBe(cost.diff);
  });
  it("작년 신고서 값이 있으면 넣음", () => {
    const a = year(taxAdjustments(st, base, { car: { ...car, dep: 0, carryIn: 4_000_000 } }, { yearEnd: true }), "car");
    expect(a.side[0]!.carry).toMatchObject({ open: 4_000_000, use: 4_000_000 });
    expect(a).toMatchObject({ include: true, status: "넣음" });
  });
});

describe("승용차 여러 대: 한도와 이월은 차마다", () => {
  it("한 대만 넘었으면 상각이 끝난 뒤에도 그 차 한도(1대 8,000,000)만큼만 돌아온다", () => {
    const two = { ...car, dep: 28_000_000, months: [12, 12], assets: [{ cost: 120_000_000, acquired: "20250101", life: 5 }, { cost: 20_000_000, acquired: "20250101", life: 5 }] };
    const ys = year(taxAdjustments(st, base, { car: two }, { yearEnd: true }), "car").side.find((s) => s.key === "car-dep")!.carry!.years!;
    const after = ys.filter((y) => y.year > 2029 && y.book === 0);
    expect(after.length).toBeGreaterThan(0);
    expect(after.every((y) => y.use <= 8_000_000)).toBe(true);
    // 2025: 큰 차 24,000,000 − 8,000,000 = 16,000,000 넘음. 작은 차 남는 한도(4,000,000)로 큰 차 몫을 쓰지 않는다.
    expect(ys[0]).toMatchObject({ year: 2025, add: 16_000_000, use: 0, close: 16_000_000 });
  });
});
