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
    const [c] = compareCloseScreens({ c: cap("wehago_bs", { "year=2026": bsRows(300) }) as never, year: 2026, opening, allLines: lines, books: [] });
    expect(c!.kind).toBe("재무상태표");
    expect(c!.diff).toBe(0);
    expect(c!.lines.find((l) => l.label.startsWith("375"))).toMatchObject({ wehago: 500, ledger: 500, same: true });
    expect(c!.lines.map((l) => l.label)).toEqual(expect.arrayContaining(["자산총계", "부채총계", "자본총계"]));
  });
  it("다른 줄은 차이와 함께 먼저 보인다", () => {
    const [c] = compareCloseScreens({ c: cap("wehago_bs", { "year=2026": bsRows(350) }) as never, year: 2026, opening, allLines: lines, books: [] });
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
    const [c] = compareCloseScreens({ c: cap("wehago_bs", { "year=2025": prev }) as never, year: 2026, opening, allLines: lines, books: [] });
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
    expect(compareCloseScreens({ c: cap("wehago_bs", { "year=2026": [{ 진단: 1, 칸: "x" }] }) as never, year: 2026, opening, allLines: lines, books: [] })).toEqual([]);
  });
});

// 처분계산서 응답은 한 화면에 두 해가 나란히 온다(2026-12-28 실제 자료): 당기 = mn_sqc·mn_calc, 전기 = mn_sq·mn_cal. da_tdatey 는 전기 연도다(처분확정일이 아님).
const STATEMENT: [string, "sq" | "cal", number][] = [
  ["Ⅰ. 미처분이익잉여금", "cal", 300], ["1. 전기이월미처분이익잉여금", "sq", 100], ["2. 당기순이익", "sq", 200], ["Ⅱ. 임의적립금 등의 이입액", "cal", 0],
  ["Ⅲ. 이익잉여금처분액", "cal", 110], ["1. 이익준비금", "sq", 10], ["2. 배당금", "sq", 0], ["가. 현금배당", "sq", 100], ["Ⅳ. 차기이월미처분이익잉여금", "cal", 190],
];
/** 화면 줄: 당기·전기 칸 값을 고친 것(over)과 함께 만든다. 안 준 칸은 다른 값(7)이라 칸을 잘못 읽으면 드러난다. */
const screenRows = (o: { cur?: Record<string, number> | true; prev?: Record<string, number> | true; year: number }) => STATEMENT.map(([nm, k, v]) => {
  const val = (x: Record<string, number> | true | undefined) => (x === undefined ? 7 : x === true ? v : x[nm] ?? v);
  return { nm_sq: nm, mn_sq: "0", mn_cal: "0", mn_sqc: "0", mn_calc: "0", [`mn_${k}`]: String(val(o.prev)), [`mn_${k}c`]: String(val(o.cur)), da_tdatey: String(o.year - 1), gisu: o.year - 2021 };
});
const book2025: YearSurplus = {
  year: 2025, carried: 100, carriedWhy: "가짜", interim: 0, netIncome: 200, state: "확정", netWhy: "", reserve: 10, dividend: 100, voluntary: 0, transfer: 0,
  decided: true, dispWhy: "", unappropriated: 300, appropriated: 110, next: 190, vouchers: [],
};
const book2026: YearSurplus = { ...book2025, year: 2026, carried: 190, netIncome: 999, state: "예상", reserve: 0, dividend: 0, appropriated: 0, decided: false, unappropriated: 1189, next: 1189 };
const compare = (parts: Record<string, unknown[]>, books: YearSurplus[], year = 2026) => compareCloseScreens({ c: cap("wehago_surplus", parts) as never, year, opening, allLines: lines, books });

describe("위하고 이익잉여금처분계산서 ↔ 장부", () => {
  it("당기 칸과 전기 칸을 따로 읽는다", () => {
    const rows = screenRows({ year: 2026, cur: { "2. 당기순이익": 555 }, prev: true });
    expect(readSurplusStatement(rows, "전기")).toMatchObject({ carried: 100, netIncome: 200, unappropriated: 300, transfer: 0, appropriated: 110, reserve: 10, dividend: 100, next: 190, other: [] });
    expect(readSurplusStatement(rows, "당기").netIncome).toBe(555);
  });
  it("작년 화면은 당기 칸을 작년 장부와 견준다", () => {
    const list = compare({ "year=2025": screenRows({ year: 2025, cur: true }) }, [book2025, book2026]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: "이익잉여금처분계산서", year: 2025, diff: 0 });
    expect(list[0]!.basis).toContain("위하고 2025년 화면의 당기 칸");
  });
  it("작년 화면을 못 받았으면 올해 화면의 전기 칸으로 작년을 견준다", () => {
    const list = compare({ "year=2026": screenRows({ year: 2026, prev: true }) }, [book2025, book2026]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ year: 2025, diff: 0 });
    expect(list[0]!.basis).toContain("위하고 2026년 화면의 전기 칸");
  });
  it("전기 칸이 작년 장부와 다르면 작년의 다름으로 보인다", () => {
    const [c] = compare({ "year=2026": screenRows({ year: 2026, prev: { "가. 현금배당": 90 } }) }, [book2025, book2026]);
    expect(c!.year).toBe(2025);
    expect(c!.lines[0]).toMatchObject({ label: "현금배당", wehago: 90, ledger: 100, diff: -10, same: false });
  });
  it("두 해를 다 받았으면 작년은 작년 화면으로 한 번만", () => {
    const list = compare({ "year=2026": screenRows({ year: 2026, prev: true }), "year=2025": screenRows({ year: 2025, cur: true }) }, [book2025, book2026]);
    expect(list.map((x) => x.year)).toEqual([2025]);
    expect(list[0]!.basis).toContain("2025년 화면");
  });
  it("올해도 결산 전표가 있으면 당기 칸을 견준다(결산 전에는 위하고 당기순이익에 원가가 빠져 있어 견주지 않음)", () => {
    const closed: YearSurplus = { ...book2025, year: 2026 };
    expect(compare({ "year=2026": screenRows({ year: 2026, cur: true, prev: true }) }, [book2025, closed]).map((x) => [x.year, x.diff])).toEqual([[2026, 0], [2025, 0]]);
  });
  it("1월에 작년 결산을 볼 때: 작년 화면이 없으면 새해 화면의 전기 칸, 새해 당기 칸은 견주지 않는다", () => {
    const list = compare({ "year=2027": screenRows({ year: 2027, cur: true, prev: true }) }, [book2025, { ...book2025, year: 2026 }]);
    expect(list.map((x) => [x.year, x.diff])).toEqual([[2026, 0]]);
  });
  it("견줄 장부가 없는 재작년 화면은 대조하지 않는다(0원과 견주지 않음)", () => {
    const c = { ...cap("wehago_bs", { "year=2024": bsRows(300) }), ...cap("wehago_surplus", { "year=2024": screenRows({ year: 2024, cur: true }) }) };
    expect(compareCloseScreens({ c: c as never, year: 2026, opening, allLines: lines, books: [book2025] })).toEqual([]);
  });
});

describe("화면", () => {
  it("받은 것이 없으면 보류와 확장 안내", () => {
    const h = closeChecksHtml([]);
    expect(h).toContain('data-sec="위하고 대조"');
    expect(h).toContain("0.10.1");
  });
  it("다른 줄은 표로, 같은 줄은 접어 둔다", () => {
    const list = compareCloseScreens({ c: cap("wehago_bs", { "year=2026": bsRows(350) }) as never, year: 2026, opening, allLines: lines, books: [] });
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
    const [c] = compareCloseScreens({ c: cap("wehago_bs", { "year=2026": rows }) as never, year: 2026, opening: named, allLines: lines, books: [] });
    expect(c!.lines.find((l) => l.label.startsWith("251"))).toMatchObject({ label: "251 외상매입금", wehago: 0, ledger: 300, note: "위하고 재무상태표에 없는 계정" });
  });
});
