import { describe, it, expect } from "vitest";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";
import { bookedDepreciation, chooseDepreciation, journalAssets, ledgerAssets, straightIn } from "./fixedassets";

// 손자료(실제 금액 아님). 차를 10월 1일에 사고 9월에 취득세를 따로 냄.
const L = (date: string, v: string, account: string, d: number, c: number, remark = ""): JournalLine => ({ ...line(date, v, account, d, c), remark });
const prev = [
  L("20250919", "1", "20800", 5_000_000, 0, "취득세"), L("20250919", "1", "10300", 0, 5_000_000),
  L("20251001", "2", "20800", 115_000_000, 0, "차량대금"), L("20251001", "2", "25300", 0, 115_000_000),
  L("20251231", "3", "81800", 6_000_000, 0), L("20251231", "3", "20900", 0, 6_000_000),
  L("20251231", "4", "40000", 6_000_000, 0), L("20251231", "4", "81800", 0, 6_000_000), // 손익대체(대변)는 세지 않음
];

describe("감가상각비 한 해 금액", () => {
  it("부대비용은 큰 줄에 붙여 자산 하나로, 취득한 달부터 정액 5년", () => {
    const { assets, checks } = journalAssets(prev, 2026);
    expect(assets).toHaveLength(1);
    expect(assets[0]).toMatchObject({ account: "20800", acquired: "20251001", cost: 120_000_000, prevAnnual: 6_000_000, annual: 24_000_000 });
    expect(checks[0]).toContain("자산 1개");
  });
  it("장부로 계산한 작년 값이 작년 장부와 같으면 방법이 맞다고 남긴다", () => {
    const c = chooseDepreciation({ year: 2026, lines: [], prevLines: prev });
    expect(c).toMatchObject({ annual: 24_000_000, car: 24_000_000, source: "장부로 계산" });
    expect(c.checks.join()).toContain("같아");
  });
  it("고르는 순서: 직접 입력 > 대장 > 장부 계산 > 작년 장부", () => {
    const ledger = [{ cd_fixast: "000001", da_acquire: "20251001", mn_base: 120_000_000, mn_new: 0, mn_ctdepre1: 23_000_000 }, { cd_fixast: null, mn_ctdepre1: 23_000_000 }];
    expect(chooseDepreciation({ year: 2026, manual: 1, lines: [], prevLines: prev, ledgerRows: ledger }).source).toBe("직접 입력");
    const l = chooseDepreciation({ year: 2026, lines: [], prevLines: prev, ledgerRows: ledger });
    expect(l).toMatchObject({ source: "고정자산관리대장", annual: 23_000_000 });
    const onlyPrev = [L("20251231", "3", "81800", 6_000_000, 0)];
    expect(chooseDepreciation({ year: 2026, lines: [], prevLines: onlyPrev })).toMatchObject({ source: "작년 장부", annual: 6_000_000, car: null });
    expect(chooseDepreciation({ year: 2026, lines: [], prevLines: null })).toMatchObject({ source: "없음", annual: null });
  });
  // 중복 계산 묶음 4(M9): 장부 감가상각비는 결산 법인세(depreciationInput)와 같은 한 곳(bookedDepreciation) — 고친 전표(대변)는 뺀 순액.
  it("작년 장부 감가상각비는 대변(취소·고침)을 뺀 순액이다", () => {
    const prevFix = [L("20251231", "3", "81800", 6_000_000, 0), L("20251231", "4", "81800", 0, 1_000_000)];
    expect(bookedDepreciation(prevFix)).toBe(5_000_000);
    expect(chooseDepreciation({ year: 2026, lines: [], prevLines: prevFix })).toMatchObject({ source: "작년 장부", annual: 5_000_000 });
  });
  it("대장 줄의 계정: cd_acctit 가 없으면 장부에서 같은 취득일·같은 금액 줄로(이름으로 맞추지 않음)", () => {
    const a = ledgerAssets([{ cd_fixast: "1", nm_acctit: "차량운반구", da_acquire: "20251001", mn_base: 115_000_000, mn_ctdepre1: 1 }], prev, 2026);
    expect(a[0]!.account).toBe("20800");
    expect(ledgerAssets([{ cd_fixast: "1", da_acquire: "20250102", mn_base: 9, mn_ctdepre1: 1 }], prev, 2026)[0]!.account).toBeNull();
  });
  it("해가 바뀌어도: 2025년에 산 차를 2027년 결산에서 작년(2026) 감가상각누계액으로 이어 센다", () => {
    const prev2026 = [L("20261231", "9", "81800", 24_000_000, 0), L("20261231", "9", "20900", 0, 24_000_000)];
    const c = chooseDepreciation({ year: 2027, lines: [], prevLines: prev2026 });
    expect(c).toMatchObject({ annual: 24_000_000, car: 24_000_000, source: "장부로 계산" });
    expect(c.assets[0]).toMatchObject({ name: "작년 전에 산 차량운반구", account: "208" });
    expect(c.checks.join()).toContain("작년 전에 산 자산");
  });
  it("해가 바뀌어도: 작년에 새로 산 비품은 장부로 세고, 그 전 차는 누계액에서 그 몫을 뺀 만큼", () => {
    const prev2026 = [
      L("20260701", "1", "21200", 6_000_000, 0, "복합기"), L("20260701", "1", "10300", 0, 6_000_000),
      L("20261231", "9", "81800", 24_600_000, 0), L("20261231", "9", "20900", 0, 24_000_000), L("20261231", "9", "21300", 0, 600_000),
    ];
    const c = chooseDepreciation({ year: 2027, lines: [], prevLines: prev2026 });
    expect(c.assets.map((a) => [a.account, a.annual])).toEqual([["21200", 1_200_000], ["208", 24_000_000]]);
    expect(c).toMatchObject({ annual: 25_200_000, car: 24_000_000 });
  });
});

describe("자산마다 내용연수·올해 전까지 상각한 금액(세법 한도 계산에 씀)", () => {
  it("장부로 셀 때: 내용연수 5년, 올해 전 누계 = 작년까지 정액 상각 합", () => {
    const { assets } = journalAssets(prev, 2027);
    expect(assets[0]).toMatchObject({ life: 5, before: 30_000_000, annual: 24_000_000 });
  });
  it("대장으로 셀 때: 내용연수는 대장 칸(ty_conts), 올해 전 누계는 취득일부터 정액으로", () => {
    const rows = [{ cd_fixast: "1", cd_acctit: "21200", da_acquire: "20240701", mn_base: 10_000_000, mn_new: 0, mn_ctdepre1: 2_000_000, ty_conts: "5" }];
    expect(ledgerAssets(rows, [], 2026)[0]).toMatchObject({ life: 5, before: 3_000_000 });
  });
  it("작년 전에 산 자산(원가 모름)은 내용연수·누계도 모름", () => {
    const { assets } = journalAssets([], 2026);
    expect(assets).toEqual([]);
  });
});

describe("정액 상각 한 해 몫 한 곳", () => {
  it("원가 ÷ 내용연수 × 가진 달/12, 원 아래 버림, 남은 장부가액까지", () => {
    expect(straightIn(10_000_001, 5, "20251001", 2025, 0)).toBe(500_000);
    expect(straightIn(10_000_001, 5, "20251001", 2026, 0)).toBe(2_000_000);
    expect(straightIn(10_000_001, 5, "20251001", 2030, 9_000_000)).toBe(1_000_001);
    expect(straightIn(10_000_001, 5, "20251001", 2031, 10_000_001)).toBe(0);
  });
});


describe("내용연수를 넘긴 자산", () => {
  it("작년 몫은 음수가 아니라 0, 올해 0, 올해 전 누계는 원가까지", () => {
    const buy = [L("20180101", "1", "20800", 10_000_000, 0, "오래된 차"), L("20180101", "1", "25300", 0, 10_000_000)];
    const a = journalAssets(buy, 2026).assets[0]!;
    expect(a).toMatchObject({ prevAnnual: 0, annual: 0, before: 10_000_000 });
  });
});
