import { describe, it, expect } from "vitest";
import { yearSave, storedPrevJournal } from "../src/auto-lib.js";

// 가상 자료: 해가 바뀌는 첫 받기에서 예전 해 조각을 잃지 않는지(2026-12-17 연도 넘어갈 때 점검 「가」).
const jk = (y, g) => `start_date=${y}0101&end_date=${y}1231&gisu=${g}`;
const part = (at, rows = [{ da_date: "x" }], info) => ({ at, rows, ...(info ? { info } : {}) });

describe("분개장: 새해 것으로 바꿀 때", () => {
  it("올해 자리에 있던 작년 분개장을 작년 자리로 옮기고, 그 앞 해 것은 남긴다", () => {
    const all = {
      wehago_journal: { parts: { [jk(2026, 2)]: part("2026-12-30T01:00:00Z") } },
      wehago_journal_prev: { parts: { [jk(2025, 1)]: part("2026-12-02T01:00:00Z") } },
    };
    const out = yearSave(all, "wehago_journal", { [jk(2027, 3)]: { rows: [] } });
    expect(Object.keys(out.save.wehago_journal)).toEqual([jk(2027, 3)]);
    expect(Object.keys(out.save.wehago_journal_prev).sort()).toEqual([jk(2025, 1), jk(2026, 2)].sort());
    expect(out.save.wehago_journal_prev[jk(2026, 2)].at).toBe("2026-12-30T01:00:00Z");   // 받은 때를 지킨다
    expect(out.changed).toBe(true);
  });
  it("같은 해를 다시 받으면 작년 자리는 건드리지 않는다", () => {
    const all = { wehago_journal: { parts: { [jk(2026, 2)]: part("a") } }, wehago_journal_prev: { parts: { [jk(2025, 1)]: part("b") } } };
    const out = yearSave(all, "wehago_journal", { [jk(2026, 2)]: { rows: [] } });
    expect(Object.keys(out.save)).toEqual(["wehago_journal"]);
    expect(out.changed).toBe(false);
  });
  it("앞 세 해(작년·재작년·3년 전)를 남기고 네 해 앞 것은 버린다", () => {
    const all = {
      wehago_journal: { parts: { [jk(2028, 4)]: part("d") } },
      wehago_journal_prev: { parts: { [jk(2025, 1)]: part("a"), [jk(2026, 2)]: part("b"), [jk(2027, 3)]: part("c") } },
    };
    const out = yearSave(all, "wehago_journal", { [jk(2029, 5)]: { rows: [] } });
    expect(Object.keys(out.save.wehago_journal_prev).sort()).toEqual([jk(2026, 2), jk(2027, 3), jk(2028, 4)].sort());
  });
});

describe("작년 자리에 이미 더 나은 작년 것이 있을 때(1월에 작년 것을 먼저 받음)", () => {
  it("올해 자리의 12월 옛것이 1월에 받은 작년 분개장·시산표를 덮지 않는다", () => {
    const tb = (y) => `ac_start_date=${y}0101&search_date=${y}1231&ym_insa=${y}`;
    const all = {
      wehago_journal: { parts: { [jk(2026, 2)]: part("2026-12-28T00:00:00Z") } }, wehago_journal_prev: { parts: { [jk(2026, 2)]: part("2027-01-04T00:00:00Z") } },
      wehago_trial_balance: { parts: { [tb(2026)]: part("2026-12-31T00:00:00Z") } }, wehago_trial_balance_prev: { parts: { [tb(2026)]: part("2027-01-04T00:00:00Z") } },
    };
    expect(yearSave(all, "wehago_journal", { [jk(2027, 3)]: { rows: [] } }).save.wehago_journal_prev[jk(2026, 2)].at).toBe("2027-01-04T00:00:00Z");
    expect(yearSave(all, "wehago_trial_balance", { [tb(2027)]: { rows: [] } }).save.wehago_trial_balance_prev[tb(2026)].at).toBe("2027-01-04T00:00:00Z");
  });
  it("작년 자리 것이 0줄이거나 더 옛것이면 올해 자리 것으로 바꾼다", () => {
    const all = { wehago_journal: { parts: { [jk(2026, 2)]: part("2026-12-28T00:00:00Z") } }, wehago_journal_prev: { parts: { [jk(2026, 2)]: part("2027-01-04T00:00:00Z", []) } } };
    expect(yearSave(all, "wehago_journal", { [jk(2027, 3)]: { rows: [] } }).save.wehago_journal_prev[jk(2026, 2)].rows).toHaveLength(1);
  });
});

describe("작년 분개장을 새로 받을 때", () => {
  it("그 앞 해 조각은 남기고 같은 해는 새것으로", () => {
    const all = { wehago_journal_prev: { parts: { [jk(2025, 1)]: part("a"), [jk(2026, 2)]: part("b") } } };
    const out = yearSave(all, "wehago_journal_prev", { [jk(2026, 2)]: { rows: [1] } });
    expect(out.save.wehago_journal_prev[jk(2026, 2)].rows).toEqual([1]);
    expect(out.save.wehago_journal_prev[jk(2025, 1)].at).toBe("a");
  });
  it("보관한 작년 분개장은 그해 조각을 고른다(여러 해가 있어도)", () => {
    const all = { wehago_journal_prev: { parts: { [jk(2025, 1)]: part("a"), [jk(2026, 2)]: part("b") } } };
    expect(storedPrevJournal(all, 2026).at).toBe("b");
    expect(storedPrevJournal(all, 2024)).toBe(null);
  });
  it("같은 해 조각이 여럿이면 화면 계산과 같은 규칙: 늦게 받은 한 달 조각보다 1월 1일부터인 조각(전수 조사 A1)", () => {
    const all = { wehago_journal_prev: { parts: { [jk(2026, 2)]: part("2026-12-02T00:00:00Z"), "start_date=20261201&end_date=20261231&gisu=2": part("2026-12-23T00:00:00Z") } } };
    expect(storedPrevJournal(all, 2026).at).toBe("2026-12-02T00:00:00Z");
  });
});

describe("시산표: 새해 기준일로 바꿀 때", () => {
  const tk = (y, d) => `ac_start_date=${y}0101&search_date=${y}${d}&ym_insa=${y}`;
  it("작년 기준일 시산표를 작년 말 시산표 자리에 더한다", () => {
    const all = {
      wehago_trial_balance: { parts: { [tk(2026, "1230")]: part("x", [], { 기준일: "2026-12-30" }) } },
      wehago_trial_balance_prev: { parts: { [tk(2025, "1231")]: part("y", [], { 기준일: "2025-12-31" }) } },
    };
    const out = yearSave(all, "wehago_trial_balance", { [tk(2027, "0105")]: { rows: [], info: { 기준일: "2027-01-05" } } });
    expect(Object.keys(out.save.wehago_trial_balance_prev).sort()).toEqual([tk(2025, "1231"), tk(2026, "1230")].sort());
  });
});

describe("초기이월: 기수가 바뀔 때", () => {
  it("예전 기수 초기이월·계정별 거래처 값을 작년 자리로 옮기고 changed", () => {
    const all = {
      wehago_opening: { parts: { "bsflist_01&gisu=2": part("o"), "bsflist_02&gisu=2": part("o2") } },
      wehago_opening_trade: { parts: { 10800: part("t"), 진단: part("d") } },
    };
    const out = yearSave(all, "wehago_opening", { "bsflist_01&gisu=3": { rows: [] } });
    expect(Object.keys(out.save.wehago_opening_prev).sort()).toEqual(["bsflist_01&gisu=2", "bsflist_02&gisu=2"]);
    expect(Object.keys(out.save.wehago_opening_trade_prev)).toEqual(["10800"]);
    expect(out.save.wehago_opening_trade).toEqual({});   // 작년 값이 새해 자리에 남지 않게
    expect(out.changed).toBe(true);
  });
  it("작년 자리로 옮길 때 없는 계정별 거래처 값은 장부로 채워 이어 간다(위하고에서 따로 받지 않음)", () => {
    const jr = (acct, dr, cr, t) => ({ da_date: "20260301", no_acct: "1", cd_acctit: acct, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: "가", sq_acttax2: `${acct}${t}` });
    const all = {
      wehago_journal: { parts: { "start_date=20280101&end_date=20281231&gisu=4": part("n", []) } },
      wehago_journal_prev: { parts: { "start_date=20260101&end_date=20261231&gisu=2": part("j", [jr("10800", 50, 0, "7"), jr("41100", 0, 50, "")]), "start_date=20270101&end_date=20271231&gisu=3": part("k", []) } },
      wehago_opening: { parts: { "bsflist_01&gisu=3": part("o", [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 150 }]) } },
      wehago_opening_prev: { parts: { "bsflist_01&gisu=2": part("p", [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 100 }]) } },
      wehago_opening_trade_prev: { parts: { 10800: part("q", [{ cd_trade: "8", nm_trade: "나", mn_tr: 100 }]) } },
    };
    const out = yearSave(all, "wehago_opening", { "bsflist_01&gisu=4": { rows: [] } });
    expect(out.save.wehago_opening_trade_prev["10800"].rows).toEqual([{ cd_trade: "8", nm_trade: "나", mn_tr: 100 }, { cd_trade: "7", nm_trade: "가", mn_tr: 50 }]);
  });
  it("열쇠에 기수가 없으면 줄의 기수(gisu)로 알아본다(옛 초기이월을 덮어쓰지 않게)", () => {
    const all = { wehago_opening: { parts: { bsflist_01: { at: "2026-03-01T00:00:00Z", rows: [{ cd_acctit: "10300", mn_amt: 5, gisu: "2" }] } } } };
    const out = yearSave(all, "wehago_opening", { bsflist_01: { rows: [{ cd_acctit: "10300", mn_amt: 0, gisu: "3" }] } });
    expect(Object.keys(out.save.wehago_opening_prev)).toEqual(["bsflist_01"]);
    expect(out.changed).toBe(true);
  });
  it("같은 기수면 그대로", () => {
    const all = { wehago_opening: { parts: { "bsflist_01&gisu=3": part("o") } } };
    const out = yearSave(all, "wehago_opening", { "bsflist_01&gisu=3": { rows: [] } });
    expect(Object.keys(out.save)).toEqual(["wehago_opening"]);
    expect(out.changed).toBe(false);
  });
  it("기수가 작아지면(예전 해를 연 것) 옮기지 않는다", () => {
    const all = { wehago_opening: { parts: { "bsflist_01&gisu=3": part("o") } } };
    expect(yearSave(all, "wehago_opening", { "bsflist_01&gisu=2": { rows: [] } }).changed).toBe(false);
  });
});
