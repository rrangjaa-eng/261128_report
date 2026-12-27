// 위하고 결산 화면 ↔ 장부 대조. 금액·이름은 모두 가짜.
import { describe, it, expect } from "vitest";
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import type { YearSurplus } from "./surplusbook";
import { compareCloseScreens, readSurplusStatement, readBalanceSheet } from "./wehagoclose";
import { closeChecksHtml } from "./surplusview";

const L = (date: string, voucher: string, account: string, debit: number, credit: number): JournalLine =>
  ({ date, voucher, seq: null, account, accountName: "", debit, credit, tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null } as unknown as JournalLine);
const opening: OpeningEntry[] = [
  { account: "10300", name: "보통예금", amount: 1000 },
  { account: "25100", name: "외상매입금", amount: 300 },
  { account: "33100", name: "자본금", amount: 500 },
  { account: "37500", name: "이월이익잉여금", amount: 200 },
];
// 2026년: 매출 400, 비용 100 → 손익 300(결산 전).
const lines = [L("20260110", "1", "10300", 400, 0), L("20260110", "1", "40100", 0, 400), L("20260120", "2", "81100", 100, 0), L("20260120", "2", "10300", 0, 100)];
const bsRows = (pay: number) => [
  { cd_acctit: "", nm_acctit: "유동자산", mn_bungae_left: 1300 },
  { cd_acctit: "10300", nm_acctit: "보통예금", mn_bungae_left: 1300, mn_bungae_right: 0 },
  { cd_acctit: "25100", nm_acctit: "외상매입금", mn_bungae_left: pay },
  { cd_acctit: "33100", nm_acctit: "자본금", mn_bungae_left: 500 },
  { cd_acctit: "37500", nm_acctit: "미처분이익잉여금", mn_bungae_left: 500 },
  { cd_acctit: "", nm_acctit: "자 산 총 계", mn_bungae_left: 1300 },
  { cd_acctit: "", nm_acctit: "부채총계", mn_bungae_left: pay },
  { cd_acctit: "", nm_acctit: "자본총계", mn_bungae_left: 1000 },
];
const cap = (source: string, parts: Record<string, unknown[]>) => ({ [source]: { label: source, parts: Object.fromEntries(Object.entries(parts).map(([k, rows]) => [k, { at: "2026-12-01T00:00:00Z", rows, info: {} }])) } });

describe("위하고 재무상태표 ↔ 장부", () => {
  it("같으면 모두 같음, 이익잉여금에는 그해 손익을 더해 견준다", () => {
    const [c] = compareCloseScreens({ c: cap("wehago_bs", { "year=2026": bsRows(300) }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [] });
    expect(c!.kind).toBe("재무상태표");
    expect(c!.diff).toBe(0);
    expect(c!.lines.find((l) => l.label.startsWith("375"))).toMatchObject({ wehago: 500, ledger: 500, same: true });
    expect(c!.lines.map((l) => l.label)).toEqual(expect.arrayContaining(["자산총계", "부채총계", "자본총계"]));
  });
  it("다른 줄은 차이와 함께 먼저 보인다", () => {
    const [c] = compareCloseScreens({ c: cap("wehago_bs", { "year=2026": bsRows(350) }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [] });
    expect(c!.lines[0]).toMatchObject({ wehago: 350, ledger: 300, diff: 50, same: false });
    expect(c!.diff).toBe(2); // 외상매입금, 부채총계
  });
  it("작년 재무상태표는 올해 초기이월(= 작년 말 잔액)과 견준다", () => {
    const prev = [
      { cd_acctit: "10300", nm_acctit: "보통예금", mn_bungae_left: 1000 },
      { cd_acctit: "25100", nm_acctit: "외상매입금", mn_bungae_left: 300 },
      { cd_acctit: "33100", nm_acctit: "자본금", mn_bungae_left: 500 },
      { cd_acctit: "37500", nm_acctit: "미처분이익잉여금", mn_bungae_left: 200 },
    ];
    const [c] = compareCloseScreens({ c: cap("wehago_bs", { "year=2025": prev }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [] });
    expect(c!.year).toBe(2025);
    expect(c!.diff).toBe(0);
    expect(c!.basis).toContain("초기이월");
  });
  it("왼쪽 금액이 없으면 오른쪽, 진단 조각은 건너뛴다", () => {
    expect(readBalanceSheet([{ cd_acctit: "10300", nm_acctit: "보통예금", mn_bungae_right: 70 }]).groups.get("103")?.amount).toBe(70);
    // 왼쪽 칸이 0이고 오른쪽에 금액이 있으면 오른쪽(예전 대조와 같음)
    expect(readBalanceSheet([{ cd_acctit: "10300", nm_acctit: "보통예금", mn_bungae_left: 0, mn_bungae_right: 1300 }]).groups.get("103")?.amount).toBe(1300);
    expect(readBalanceSheet([{ cd_acctit: "10300", nm_acctit: "보통예금", mn_bungae_left: 0, mn_bungae_right: 0 }]).groups.get("103")?.amount).toBe(0);
    expect(readBalanceSheet([{ cd_acctit: "20900", nm_acctit: "감가상각누계액", mn_bungae_left: 0, mn_bungae_right: 500 }]).groups.get("209")?.amount).toBe(0);
    expect(compareCloseScreens({ c: cap("wehago_bs", { "year=2026": [{ 진단: 1, 칸: "x" }] }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [] })).toEqual([]);
  });
});

const surplusRows = [
  { nm_sq: "Ⅰ. 미처분이익잉여금", mn_cal: 300, da_tdatey: "20260320" },
  { nm_sq: "1. 전기이월미처분이익잉여금", mn_sq: 100 },
  { nm_sq: "2. 당기순이익", mn_sq: 200 },
  { nm_sq: "Ⅱ. 임의적립금 등의 이입액", mn_cal: 0 },
  { nm_sq: "Ⅲ. 이익잉여금처분액", mn_cal: 110 },
  { nm_sq: "1. 이익준비금", mn_sq: 10 },
  { nm_sq: "2. 배당금", mn_sq: 0 },
  { nm_sq: "가. 현금배당", mn_sq: 100 },
  { nm_sq: "Ⅳ. 차기이월미처분이익잉여금", mn_cal: 190 },
];
const book2025: YearSurplus = {
  year: 2025, carried: 100, carriedWhy: "가짜", interim: 0, netIncome: 200, state: "확정", netWhy: "", reserve: 10, dividend: 100, voluntary: 0, transfer: 0,
  decided: true, dispWhy: "", unappropriated: 300, appropriated: 110, next: 190, vouchers: [],
};

describe("위하고 이익잉여금처분계산서 ↔ 장부", () => {
  it("서식 줄을 이름으로 읽는다", () => {
    expect(readSurplusStatement(surplusRows)).toMatchObject({ date: "20260320", carried: 100, netIncome: 200, unappropriated: 300, transfer: 0, appropriated: 110, reserve: 10, dividend: 100, next: 190, other: [] });
  });
  it("장부로 계산한 처분계산서와 줄마다 같다", () => {
    const [c] = compareCloseScreens({ c: cap("wehago_surplus", { "year=2025": surplusRows }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [book2025] });
    expect(c!.kind).toBe("이익잉여금처분계산서");
    expect(c!.diff).toBe(0);
    expect(c!.basis).toContain("2026-03-20");
  });
  it("현금배당이 다르면 다름", () => {
    const rows = surplusRows.map((r) => (r.nm_sq === "가. 현금배당" ? { ...r, mn_sq: 90 } : r));
    const [c] = compareCloseScreens({ c: cap("wehago_surplus", { "year=2025": rows }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [book2025] });
    expect(c!.lines[0]).toMatchObject({ label: "현금배당", wehago: 90, ledger: 100, diff: -10, same: false });
  });
  it("결산 전 해는 장부 손익(지금까지)과 견준다", () => {
    const cur: YearSurplus = { ...book2025, year: 2026, carried: 190, netIncome: 999, state: "예상", reserve: 0, dividend: 0, appropriated: 0, decided: false, unappropriated: 1189, next: 1189 };
    const rows = [{ nm_sq: "Ⅰ. 미처분이익잉여금", mn_cal: 490 }, { nm_sq: "1. 전기이월미처분이익잉여금", mn_sq: 190 }, { nm_sq: "2. 당기순이익", mn_sq: 300 }, { nm_sq: "Ⅳ. 차기이월미처분이익잉여금", mn_cal: 490 }];
    const [c] = compareCloseScreens({ c: cap("wehago_surplus", { "year=2026": rows }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [cur] });
    expect(c!.lines.find((l) => l.label === "당기순이익")).toMatchObject({ ledger: 300, same: true });
    expect(c!.diff).toBe(0);
  });
});

describe("보관한 재작년 조각(확장 0.11.37)", () => {
  it("1월에 작년 결산을 볼 때 새해 조각은 대조하지 않는다", () => {
    const c = cap("wehago_surplus", { "year=2027": surplusRows });
    expect(compareCloseScreens({ c: c as never, year: 2026, opening, allLines: lines, prevAllLines: [], books: [book2025] })).toEqual([]);
  });
  it("견줄 장부가 없는 재작년 결산 화면은 대조하지 않는다(0원과 견주지 않음)", () => {
    const c = { ...cap("wehago_bs", { "year=2024": bsRows(300) }), ...cap("wehago_surplus", { "year=2024": surplusRows }) };
    expect(compareCloseScreens({ c: c as never, year: 2026, opening, allLines: lines, prevAllLines: [], books: [book2025] })).toEqual([]);
  });
});

describe("결산 전 위하고 처분계산서가 작년 값을 보일 때(2026-12-07 제안서 19번)", () => {
  const cur: YearSurplus = { ...book2025, year: 2026, carried: 190, netIncome: 999, state: "예상", reserve: 0, dividend: 0, appropriated: 0, decided: false, unappropriated: 1189, next: 1189 };
  it("올해 조각의 줄이 작년 장부와 모두 같으면 작년 대조로 내고 까닭을 적는다", () => {
    const list = compareCloseScreens({ c: cap("wehago_surplus", { "year=2026": surplusRows }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [book2025, cur] });
    expect(list).toHaveLength(1);
    expect(list[0]!.year).toBe(2025);
    expect(list[0]!.diff).toBe(0);
    expect(list[0]!.basis).toContain("위하고 2026년 화면이 결산 전이라 2025년 값을 보임");
  });
  it("작년 조각도 받았으면 같은 대조를 두 번 내지 않는다", () => {
    const list = compareCloseScreens({ c: cap("wehago_surplus", { "year=2026": surplusRows, "year=2025": surplusRows }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [book2025, cur] });
    expect(list.map((x) => x.year)).toEqual([2025]);
  });
  it("작년 장부에 견줄 값이 없어(전기이월 모름) 당기순이익·차기이월이 같다고 확인되지 않으면 올해 대조 그대로", () => {
    const unknown = { ...book2025, carried: null } as unknown as YearSurplus;
    const list = compareCloseScreens({ c: cap("wehago_surplus", { "year=2026": surplusRows }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [unknown, cur] });
    expect(list[0]!.year).toBe(2026);
  });
  it("작년 장부와도 다르면 올해 대조 그대로(다름을 숨기지 않음)", () => {
    const rows = surplusRows.map((r) => (r.nm_sq === "가. 현금배당" ? { ...r, mn_sq: 90 } : r));
    const list = compareCloseScreens({ c: cap("wehago_surplus", { "year=2026": rows }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [book2025, cur] });
    expect(list[0]!.year).toBe(2026);
    expect(list[0]!.diff).toBeGreaterThan(0);
  });
});

describe("화면", () => {
  it("받은 것이 없으면 보류와 확장 안내", () => {
    const h = closeChecksHtml([]);
    expect(h).toContain('data-sec="위하고 대조"');
    expect(h).toContain("0.10.1");
  });
  it("다른 줄은 표로, 같은 줄은 접어 둔다", () => {
    const list = compareCloseScreens({ c: cap("wehago_bs", { "year=2026": bsRows(350) }) as never, year: 2026, opening, allLines: lines, prevAllLines: null, books: [] });
    const h = closeChecksHtml(list);
    expect(h).toContain("다른 행 2개");
    expect(h).toContain("+50원");
    expect(h).toMatch(/<details class="lines" data-key="wehago-close-bs-2026"><summary>같은 행 \d+개/);
  });
});

describe("위하고에 없는 계정 줄", () => {
  it("장부 계정명을 붙인다", () => {
    const rows = bsRows(300).filter((r) => r.cd_acctit !== "25100");
    const named = opening.map((o) => o);
    const [c] = compareCloseScreens({ c: cap("wehago_bs", { "year=2026": rows }) as never, year: 2026, opening: named, allLines: lines, prevAllLines: null, books: [] });
    expect(c!.lines.find((l) => l.label.startsWith("251"))).toMatchObject({ label: "251 외상매입금", wehago: 0, ledger: 300, note: "위하고 재무상태표에 없는 계정" });
  });
});
