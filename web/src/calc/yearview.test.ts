import { describe, it, expect } from "vitest";
import { yearView, carryForward, betterJournalPart } from "./yearview";
import { tradeChainOf } from "./openingtrade";
import type { Captures } from "../localstore";

// 분개장 원문 한 줄(위하고 칸 이름).
const jr = (d: string, no: string, acct: string, dr: number, cr: number, trade = "", name = "") =>
  ({ da_date: d, no_acct: no, cd_acctit: acct, nm_acctit: acct, mn_bungae1: dr, mn_bungae2: cr, cd_trade: trade, nm_trade: name, sq_acttax2: `${d}-${no}-${acct}` });
const jkey = (y: number, g: number) => `start_date=${y}0101&end_date=${y}1231&gisu=${g}`;
const part = (at: string, rows: unknown[], info?: Record<string, string | number>) => ({ at, rows: rows as Record<string, unknown>[], ...(info ? { info } : {}) });

// 2025(1기)·2026(2기)·2027(3기). 2026 초기이월: 예금 1000, 외상매출금 300(거래처 A 200, B 100).
const op26 = [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000, gisu: "2" }, { cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 300, gisu: "2" }, { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 1300, gisu: "2" }];
const ot26 = { "10800": part("2026-03-01T00:00:00Z", [{ cd_trade: "A", nm_trade: "가", mn_tr: 200 }, { cd_trade: "B", nm_trade: "나", mn_tr: 100 }]) };
const j26 = [
  jr("20260310", "1", "10300", 200, 0), jr("20260310", "1", "10800", 0, 200, "A", "가"),        // A 입금 200
  jr("20261120", "2", "10800", 500, 0, "C", "다"), jr("20261120", "2", "41100", 0, 500),          // C 매출 500
  jr("20261215", "3", "81100", 50, 0), jr("20261215", "3", "10300", 0, 50),                      // 비용 50
];
const j25 = [jr("20250105", "1", "10300", 10, 0), jr("20250105", "1", "41100", 0, 10)];
const j27 = [jr("20270105", "1", "10300", 0, 30), jr("20270105", "1", "81100", 30, 0)];

const base = (): Captures => ({
  wehago_journal: { label: "위하고 분개장", parts: { [jkey(2026, 2)]: part("2026-12-30T00:00:00Z", j26), [jkey(2027, 3)]: part("2027-01-06T00:00:00Z", j27) } },
  wehago_journal_prev: { label: "위하고 작년 분개장", parts: { [jkey(2025, 1)]: part("2026-02-01T00:00:00Z", j25) } },
  wehago_trial_balance: { label: "위하고 합계잔액시산표", parts: { "ac_start_date=20270101&search_date=20270106": part("2027-01-06T00:00:00Z", [{ cd_acctit: "10300", nm_acctitpr: "보통예금", llp: 0, rrp: 30 }], { 기준일: "2027-01-06" }) } },
  wehago_opening: { label: "위하고 거래처별초기이월", parts: { "bsflist_01&gisu=2": part("2026-03-01T00:00:00Z", op26) } },
  wehago_opening_trade: { label: "계정별 거래처", parts: ot26 },
  wehago_plan: { label: "자금계획", parts: { "gisu=3&date=202701": part("2027-01-06T00:00:00Z", []) } },
});

describe("yearView: 해별로 가른 자료", () => {
  it("12월에는 받은 그대로(올해 분개장·작년 분개장·초기이월)", () => {
    const c = base();
    delete c.wehago_journal!.parts[jkey(2027, 3)];
    c.wehago_trial_balance = { label: "시산표", parts: { "ac_start_date=20260101&search_date=20261217": part("2026-12-17T00:00:00Z", [], { 기준일: "2026-12-17" }) } };
    const { captures: v, book } = yearView(c, "20261217");
    expect(book).toEqual({ year: "2026", todayYear: "2026", selfCarried: false, note: "" });
    expect(Object.keys(v.wehago_journal!.parts)).toEqual([jkey(2026, 2)]);
    expect(Object.keys(v.wehago_journal_prev!.parts)).toEqual([jkey(2025, 1)]);
    expect(v.wehago_opening).toBe(c.wehago_opening === v.wehago_opening ? c.wehago_opening : v.wehago_opening);
    expect(Object.keys(v.wehago_opening!.parts)).toEqual(["bsflist_01&gisu=2"]);
    expect(v.wehago_opening_trade!.parts).toBe(ot26);
    expect(Object.keys(v.wehago_trial_balance!.parts)).toEqual(["ac_start_date=20260101&search_date=20261217"]);
  });

  it("다른 해 조각이 섞여 있어도 올해 분개장에는 올해 조각만, 작년 분개장에는 바로 앞 해만(2025는 빠짐)", () => {
    const { captures: v, book } = yearView(base(), "20270110");
    expect(book.year).toBe("2027");
    expect(Object.keys(v.wehago_journal!.parts)).toEqual([jkey(2027, 3)]);
    expect(Object.keys(v.wehago_journal_prev!.parts)).toEqual([jkey(2026, 2)]);
  });

  // 사용자 2026-12-27: 「2027년이 되면 2025년 항목을 못 보는거잖아」 → 재작년(과 1~5월에 작년을 다시 셀 때 쓰는 3년 전)도 이름을 나눠 넘긴다.
  it("앞 해들도 한 해씩 이름을 나눠 넘긴다: 재작년·3년 전 분개장과 12/31 시산표", () => {
    for (const y of [2027, 2028, 2029]) {
      const at = (n: number) => `${y - n}-12-31T00:00:00Z`, rows = (n: number) => [jr(`${y - n}0105`, "1", "10300", 10, 0), jr(`${y - n}0105`, "1", "41100", 0, 10)];
      const c: Captures = {
        wehago_journal: { label: "위하고 분개장", parts: { [jkey(y, 9)]: part(`${y}-01-06T00:00:00Z`, rows(0)) } },
        wehago_journal_prev: { label: "위하고 작년 분개장", parts: Object.fromEntries([1, 2, 3].map((n) => [jkey(y - n, 9 - n), part(at(n), rows(n))])) },
        wehago_trial_balance_prev: { label: "위하고 작년 말 시산표", parts: Object.fromEntries([1, 2, 3].map((n) => [`search_date=${y - n}1231`, part(at(n), [], { 기준일: `${y - n}-12-31` })])) },
      };
      const { captures: v } = yearView(c, `${y}0110`);
      expect(["wehago_journal_prev", "wehago_journal_prev2", "wehago_journal_prev3"].map((s) => Object.keys(v[s]!.parts))).toEqual([1, 2, 3].map((n) => [jkey(y - n, 9 - n)]));
      expect(["wehago_trial_balance_prev", "wehago_trial_balance_prev2", "wehago_trial_balance_prev3"].map((s) => Object.keys(v[s]!.parts))).toEqual([1, 2, 3].map((n) => [`search_date=${y - n}1231`]));
    }
  });
  it("재작년 자료를 받은 적이 없으면 이름도 없다(0원 칸이 생기지 않게)", () => {
    const { captures: v } = yearView(base(), "20261230");
    expect(Object.keys(v).filter((s) => /prev[23]$/.test(s))).toEqual([]);
  });

  it("1월 첫 전표 전: 작년 말 기준으로 계산한다(화면이 사라지지 않게)", () => {
    const c = base();
    delete c.wehago_journal!.parts[jkey(2027, 3)];
    c.wehago_journal!.parts["start_date=20270101&end_date=20271231&gisu=3"] = part("2027-01-02T00:00:00Z", []);
    const { captures: v, book } = yearView(c, "20270102");
    expect(book.year).toBe("2026");
    expect(book.note).toContain("2027년 분개장에 아직 전표가 없어 2026년 말 기준");
    expect(Object.keys(v.wehago_journal!.parts)).toEqual([jkey(2026, 2)]);
    expect(Object.keys(v.wehago_journal_prev!.parts)).toEqual([jkey(2025, 1)]);
    // 2027 시산표는 계산할 해(2026) 것이 아니라 쓰지 않는다.
    expect(v.wehago_trial_balance).toBeUndefined();
  });

  it("1월에 받은 날 뒤 날짜로 미리 넣은 전표만 있으면, 그 날짜가 지나도 다시 받기 전에는 작년 말 기준(빈 화면이 되지 않게)", () => {
    for (const y of [2027, 2028, 2029, 2030, 2031]) {
      const c = base();
      c.wehago_journal!.parts = { [jkey(y - 1, 2)]: part(`${y - 1}-12-31T00:00:00Z`, j26.map((r) => ({ ...(r as object), da_date: String((r as { da_date: string }).da_date).replace("2026", `${y - 1}`) }))),
        [jkey(y, 3)]: part(`${y}-01-04T00:00:00Z`, [{ ...(j27[0] as object), da_date: `${y}0131` }]) };
      for (const d of ["0104", "0131", "0201"]) expect(yearView(c, `${y}${d}`).book.year, `${y}${d}`).toBe(`${y - 1}`);
    }
  });

  it("위하고가 아직 이월하지 않았으면 작년 말 잔액으로 초기이월·시산표를 사이트가 센다", () => {
    const { captures: v, book } = yearView(base(), "20270110");
    expect(book.selfCarried).toBe(true);
    expect(book.note).toContain("이월하지 않아");
    const rows = Object.values(v.wehago_opening!.parts)[0]!.rows;
    // 예금 1000+200−50 = 1150, 외상매출금 A 0·B 100·C 500(거래처별), 자본금 1300, 손익 450 → 이월이익잉여금
    expect(rows.filter((r) => r.cd_acctit === "10300").map((r) => r.mn_amt)).toEqual([1150]);
    expect(rows.filter((r) => r.cd_acctit === "10800").map((r) => [r.cd_trade, r.mn_amt])).toEqual([["B", 100], ["C", 500]]);
    expect(rows.find((r) => r.cd_acctit === "37500")?.mn_amt).toBe(450);
    expect(v.wehago_opening_trade!.parts["10800"]!.rows).toEqual([{ cd_trade: "B", nm_trade: "나", mn_tr: 100 }, { cd_trade: "C", nm_trade: "다", mn_tr: 500 }]);
    // 작년 초기이월은 따로 남는다.
    expect(Object.keys(v.wehago_opening_prev!.parts)).toEqual(["bsflist_01&gisu=2"]);
    // 시산표 = 작년 말 잔액 + 올해 전표(예금 1150 − 30 = 1120), 기준일 = 올해 마지막 전표일.
    const tb = Object.values(v.wehago_trial_balance!.parts)[0]!;
    expect(tb.info?.기준일).toBe("2027-01-05");
    expect(tb.rows.find((r) => r.cd_acctit === "10300")).toMatchObject({ llp: 1120, rrp: 0 });
  });

  it("위하고가 이월했으면(그해 초기이월에 금액이 있음) 받은 초기이월·시산표를 그대로 쓴다", () => {
    const c = base();
    c.wehago_opening!.parts["bsflist_01&gisu=3"] = part("2027-01-08T00:00:00Z", [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1150, gisu: "3" }]);
    const { captures: v, book } = yearView(c, "20270110");
    expect(book.selfCarried).toBe(false);
    expect(Object.keys(v.wehago_opening!.parts)).toEqual(["bsflist_01&gisu=3"]);
    expect(Object.keys(v.wehago_opening_prev!.parts)).toEqual(["bsflist_01&gisu=2"]);
    expect(Object.keys(v.wehago_trial_balance!.parts)).toEqual(["ac_start_date=20270101&search_date=20270106"]);
    // 계정별 거래처 값은 가장 늦은 초기이월(2027)과 같이 받은 것으로 본다.
    expect(v.wehago_opening_trade!.parts).toBe(ot26);
  });

  it("작년 말 시산표는 두 이름 어디에 있든 앞 해 12/31 것만", () => {
    const c = base();
    c.wehago_trial_balance!.parts["ac_start_date=20260101&search_date=20261231"] = part("2027-01-03T00:00:00Z", [], { 기준일: "2026-12-31" });
    c.wehago_trial_balance_prev = { label: "작년 말 시산표", parts: { "ac_start_date=20250101&search_date=20251231": part("2026-02-01T00:00:00Z", [], { 기준일: "2025-12-31" }) } };
    const { captures: v } = yearView(c, "20270110");
    expect(Object.keys(v.wehago_trial_balance_prev!.parts)).toEqual(["ac_start_date=20260101&search_date=20261231"]);
  });

  it("받은 자료는 바꾸지 않는다", () => {
    const c = base(), before = JSON.stringify(c);
    yearView(c, "20270110");
    expect(JSON.stringify(c)).toBe(before);
  });
});

describe("carryForward", () => {
  it("작년 초기이월이 거래처로 안 나뉜 계정은 나누지 않는다(거래처 모름)", () => {
    const r = carryForward([{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 300 }], [jr("20260310", "1", "10800", 100, 0, "A"), jr("20260310", "1", "41100", 0, 100)], tradeChainOf(null, false));
    expect(r.opening.filter((x) => x.cd_acctit === "10800")).toEqual([{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 400 }]);
    expect(r.trades.size).toBe(0);
  });
});

// 확장 0.11.21 이 1월 첫 받기 뒤 남기는 모양: 올해 자리는 새해(3기) 것, 작년 자리에 옮겨 둔 2026(2기) 것.
const janStore = (): Captures => ({
  wehago_journal: { label: "위하고 분개장", parts: { [jkey(2027, 3)]: part("2027-01-02T00:00:00Z", []) } },
  wehago_journal_prev: { label: "위하고 작년 분개장", parts: { [jkey(2025, 1)]: part("2026-02-01T00:00:00Z", j25), [jkey(2026, 2)]: part("2026-12-30T00:00:00Z", j26) } },
  wehago_trial_balance: { label: "시산표", parts: { "ac_start_date=20270101&search_date=20270102": part("2027-01-02T00:00:00Z", [], { 기준일: "2027-01-02" }) } },
  wehago_trial_balance_prev: { label: "작년 말 시산표", parts: {
    "ac_start_date=20250101&search_date=20251231": part("2026-02-01T00:00:00Z", [], { 기준일: "2025-12-31" }),
    "ac_start_date=20260101&search_date=20261230": part("2026-12-30T00:00:00Z", [], { 기준일: "2026-12-30" }),
  } },
  wehago_opening: { label: "초기이월", parts: { "bsflist_01&gisu=3": part("2027-01-02T00:00:00Z", op26.map((r) => ({ ...r, mn_amt: 0, gisu: "3" }))) } },
  wehago_opening_prev: { label: "작년 초기이월", parts: { "bsflist_01&gisu=2": part("2026-03-01T00:00:00Z", op26) } },
  wehago_opening_trade_prev: { label: "작년 계정별 거래처", parts: ot26 },
  wehago_plan: { label: "자금계획", parts: { "gisu=3&date=202701": part("2027-01-02T00:00:00Z", []) } },
});

describe("yearView: 확장이 작년 자리로 옮겨 둔 자료(0.11.21)", () => {
  it("새해 전표 전: 작년 자리의 2026 분개장·시산표·초기이월·거래처 값으로 2026년 말 기준", () => {
    const { captures: v, book } = yearView(janStore(), "20270102");
    expect(book.year).toBe("2026");
    expect(Object.keys(v.wehago_journal!.parts)).toEqual([jkey(2026, 2)]);
    expect(Object.keys(v.wehago_journal_prev!.parts)).toEqual([jkey(2025, 1)]);
    expect(Object.keys(v.wehago_trial_balance!.parts)).toEqual(["ac_start_date=20260101&search_date=20261230"]);
    expect(Object.keys(v.wehago_trial_balance_prev!.parts)).toEqual(["ac_start_date=20250101&search_date=20251231"]);
    expect(Object.keys(v.wehago_opening!.parts)).toEqual(["bsflist_01&gisu=2"]);
    expect(v.wehago_opening_trade!.parts["10800"]).toBe(ot26["10800"]);
    expect(v.wehago_opening_prev).toBeUndefined();
  });

  it("새해 첫 전표 뒤 위하고 이월 전: 작년 자리 초기이월 + 2026 전표로 2027 초기이월을 센다", () => {
    const c = janStore();
    c.wehago_journal!.parts[jkey(2027, 3)] = part("2027-01-06T00:00:00Z", j27);
    const { captures: v, book } = yearView(c, "20270110");
    expect(book).toMatchObject({ year: "2027", selfCarried: true });
    const op = Object.values(v.wehago_opening!.parts)[0].rows as Record<string, unknown>[];
    expect(op.find((r) => r.cd_acctit === "10300")?.mn_amt).toBe(1150);
    // 거래처별로 나뉜 것은 10800 하나. 장부에 줄이 없는데 초기이월 금액이 있는 계정은 「거래처 없음」 표시(거래처 없는 0원 줄)만 남는다.
    const trades = Object.entries(v.wehago_opening_trade!.parts), withTrade = ([, p]: (typeof trades)[number]) => p.rows.some((r) => (r as Record<string, unknown>).cd_trade);
    expect(trades.filter(withTrade).map(([k]) => k)).toEqual(["10800"]);
    for (const [, p] of trades.filter((x) => !withTrade(x))) expect(p.rows).toEqual([{ cd_trade: "", nm_trade: "", mn_tr: 0 }]);
  });
});

describe("yearView: 이월 전 시산표 기준일은 분개장을 받은 날까지", () => {
  it("1/6에 받은 장부에 1/31 날짜로 미리 넣은 전표가 있어도, 2/2에 1/31까지 받은 것으로 보지 않는다", () => {
    const c = base();
    c.wehago_journal!.parts[jkey(2027, 3)] = part("2027-01-06T00:00:00Z", [...j27, jr("20270131", "9", "10300", 0, 7), jr("20270131", "9", "81100", 7, 0)]);
    const { captures: v } = yearView(c, "20270202");
    expect(Object.values(v.wehago_trial_balance!.parts)[0]!.info?.기준일).toBe("2027-01-05");
  });
});

describe("yearView: 자료가 모자랄 때 알림(코드 검토 2026-12-17)", () => {
  it("새해에 받은 작년 분개장이 작년 안에 받은 것이면(12/31까지 다 받은 표시도 없음) 빠진 전표가 있을 수 있다고 알린다", () => {
    const { book } = yearView(base(), "20270106");
    expect(book.note).toContain("2026년 분개장은 12월 30일에 받은 것이라");
  });
  it("새해에 다시 받았거나 12/31까지 받은 표시가 있으면 알리지 않는다", () => {
    const c = base();
    c.wehago_journal!.parts[jkey(2026, 2)] = part("2027-01-02T00:00:00Z", j26);
    expect(yearView(c, "20270106").book.note).not.toContain("받은 것이라");
    const d = base();
    d.wehago_journal!.parts[jkey(2026, 2)] = part("2026-12-30T00:00:00Z", j26, { 지문기준일: "2026-12-31" });
    expect(yearView(d, "20270106").book.note).not.toContain("받은 것이라");
  });
  it("위하고 이월 전인데 작년 초기이월·작년 분개장이 없어 스스로 이월하지 못하면 잔액이 0부터라고 알린다", () => {
    const c = base();
    c.wehago_opening = { label: "초기이월", parts: { "bsflist_01&gisu=3": part("2027-01-06T00:00:00Z", op26.map((r) => ({ ...r, mn_amt: 0, gisu: "3" }))) } };
    const { book } = yearView(c, "20270106");
    expect(book.selfCarried).toBe(false);
    expect(book.note).toContain("2027년 초기이월이 비어");
  });
});

// 조각의 해·기수 읽기는 확장(작년 자리로 옮기기)과 화면(해 가르기)이 같은 함수(중복 계산 묶음 11). 손으로 만든 값.
import { journalPartYear, trialPartYear, openingPartGisu } from "./yearview";
// @ts-expect-error 확장은 JS(타입 없음)
import { yearSave } from "../../../extension/src/auto-lib.js";
describe("조각의 해·기수: 확장과 화면이 한 규칙", () => {
  it("분개장: 열쇠의 시작일, 없으면 줄 날짜에 가장 많은 해", () => {
    expect(journalPartYear("start_date=20250101&end_date=20251231", { rows: [] })).toBe("2025");
    expect(journalPartYear("x=1", { rows: [{ da_date: "20250301" }, { da_date: "20250302" }, { da_date: "20260101" }] })).toBe("2025");
  });
  it("시산표: 기준일, 없으면 열쇠의 search_date", () => {
    expect(trialPartYear("search_date=20251231", { rows: [] })).toBe("2025");
    expect(trialPartYear("search_date=20251231", { rows: [], info: { 기준일: "2026-01-31" } })).toBe("2026");
  });
  it("초기이월 기수: 열쇠, 없으면 줄이 모두 같을 때만", () => {
    expect(openingPartGisu("bsflist_01&gisu=7", { rows: [] })).toBe("7");
    expect(openingPartGisu("bsflist_01", { rows: [{ gisu: "6" }, { gisu: "6" }] })).toBe("6");
    expect(openingPartGisu("bsflist_01", { rows: [{ gisu: "6" }, { gisu: "7" }] })).toBe(null);
  });
  it("확장 작년 자리 옮기기: 열쇠에 시작일 없는 작년 분개장도 줄 날짜로 옮긴다", () => {
    const all = { wehago_journal: { parts: { old: { at: "2025-12-31T00:00:00Z", rows: [{ da_date: "20251230" }] } } } };
    const r = yearSave(all, "wehago_journal", { "start_date=20260101": { at: "2026-01-02T00:00:00Z", rows: [] } });
    expect(r.changed).toBe(true);
    expect(Object.keys(r.save.wehago_journal_prev)).toEqual(["old"]);
  });
});

describe("확장은 앞 세 해까지 남긴다(1월에 작년 보고를 낼 때의 재작년 = 3년 전, 사용자 2026-12-27)", () => {
  const p = (y: number) => ({ at: `${y}-12-31T00:00:00Z`, rows: [{ da_date: `${y}1230` }] }), k = (y: number) => `start_date=${y}0101`;
  const years = (r: Record<string, unknown>) => Object.keys(r).map((x) => +x.slice(11, 15)).sort();
  it("새해 첫 받기와 작년 다시 받기 모두", () => {
    const all = { wehago_journal: { parts: { [k(2027)]: p(2027) } }, wehago_journal_prev: { parts: { [k(2026)]: p(2026), [k(2025)]: p(2025), [k(2024)]: p(2024) } } };
    expect(years(yearSave(all, "wehago_journal", { [k(2028)]: p(2028) }).save.wehago_journal_prev)).toEqual([2025, 2026, 2027]);
    expect(years(yearSave({ wehago_journal_prev: all.wehago_journal_prev }, "wehago_journal_prev", { [k(2027)]: p(2027) }).save.wehago_journal_prev)).toEqual([2025, 2026, 2027]);
  });
});

describe("분개장 조각은 기간으로 고른다(전수 조사 A1, 2026-12-23)", () => {
  const k = (s: string, e: string) => `start_date=${s}&end_date=${e}&gisu=2`;
  const pick = (parts: Record<string, ReturnType<typeof part>>) => Object.keys(yearView({ ...base(), wehago_journal: { label: "위하고 분개장", parts } }, "20261223").captures.wehago_journal!.parts);
  it("평소에 한 달만 조회해 늦게 받은 조각이 있어도 1월 1일부터 받은 조각을 그해 장부로 쓴다", () => {
    expect(pick({ [k("20260101", "20261231")]: part("2026-12-02T00:00:00Z", j26), [k("20261201", "20261231")]: part("2026-12-23T00:00:00Z", [j26[4], j26[5]]) })).toEqual([k("20260101", "20261231")]);
  });
  it("1월 1일부터인 조각끼리는 더 늦은 날까지 담긴 것(끝 날과 받은 날 중 이른 날)", () => {
    expect(pick({ [k("20260101", "20261223")]: part("2026-12-20T00:00:00Z", j26), [k("20260101", "20260331")]: part("2026-12-23T00:00:00Z", [j26[0], j26[1]]) })).toEqual([k("20260101", "20261223")]);
    expect(pick({ [k("20260101", "20261231")]: part("2026-12-02T00:00:00Z", j26), [k("20260101", "20261231") + "&x=1"]: part("2026-12-23T00:00:00Z", j26) })).toEqual([k("20260101", "20261231") + "&x=1"]);
  });
});

describe("betterJournalPart: 확장과 화면이 한 규칙(전수 조사 A1 리뷰)", () => {
  const e = (key: string, at: string, rows: unknown[]) => ({ key, part: part(at, rows) });
  it("줄이 없는 1월 1일부터 조각(지금 모으기로 받은 새해 빈 조각)은 줄이 있는 늦은 조각을 이기지 않는다", () => {
    const empty = e("start_date=20270101&end_date=20271231&gisu=3", "2027-01-02T00:00:00Z", []);
    const some = e("start_date=20270105&end_date=20270110&gisu=3", "2027-01-10T00:00:00Z", j27);
    expect(betterJournalPart(some, empty, "2027")).toBe(true);
    expect(betterJournalPart(empty, some, "2027")).toBe(false);
  });
  it("받은 때를 못 읽어도 멈추지 않는다", () => {
    expect(() => betterJournalPart(e("start_date=20260101&end_date=20261231", "", j26), e("start_date=20260101&end_date=20261231", "x", j26), "2026")).not.toThrow();
  });
});
