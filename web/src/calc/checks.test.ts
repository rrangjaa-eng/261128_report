import { describe, it, expect } from "vitest";
import { trialBalanceMatch, voucherBalanced, countMatch, freshness, businessDaysBetween } from "./checks";
import { line } from "./testdata";

const opening = [{ account: "10100", name: "현금", amount: 1000 }, { account: "33100", name: "자본금", amount: 1000 }];
const lines = [
  line("20260110", "1", "10100", 500, 0), line("20260110", "1", "40100", 0, 500),   // 매출 현금 500
  line("20260120", "2", "81100", 200, 0), line("20260120", "2", "10100", 0, 200),   // 비용 200
  line("20260205", "3", "81100", 100, 0), line("20260205", "3", "10100", 0, 100),   // 기준일 뒤
];
// 1/31 기준 정답: 현금 1300 차변, 자본금 1000 대변, 매출 500 대변, 비용 200 차변.
const trialOk = [
  { cd_acctit: "1", llp: "1,300", rrp: "0" },                    // 묶음 줄 — 무시
  { cd_acctit: "10100", llp: "1,300", rrp: "0" },
  { cd_acctit: "33100", llp: "0", rrp: "1,000" },
  { cd_acctit: "40100", llp: "0", rrp: "500" },
  { cd_acctit: "81100", llp: "200", rrp: "0" },
  { cd_acctit: "합계", llp: "1,500", rrp: "1,500" },
];

describe("trialBalanceMatch", () => {
  it("기준일까지 계정마다 같으면 ok(기준일 뒤 줄은 뺀다)", () => {
    const r = trialBalanceMatch(opening, lines, trialOk, "20260131");
    expect(r.status).toBe("ok");
    expect(r.id).toBe("trial-balance");
  });
  it("1원이라도 다르면 fail, 어긋난 계정 목록", () => {
    const trial = trialOk.map((t) => (t.cd_acctit === "81100" ? { ...t, llp: "201" } : t));
    const r = trialBalanceMatch(opening, lines, trial, "20260131");
    expect(r.status).toBe("fail");
    expect(r.rows).toEqual([{ account: "81100", computed: 200, trial: 201, diff: -1 }]);
  });
  it("한쪽에만 있는 계정도 어긋남", () => {
    const trial = [...trialOk.filter((t) => t.cd_acctit !== "40100"), { cd_acctit: "12000", llp: "10", rrp: "0" }];
    const r = trialBalanceMatch(opening, lines, trial, "20260131");
    expect(r.status).toBe("fail");
    expect(r.rows).toEqual([
      { account: "12000", computed: 0, trial: 10, diff: -10 },
      { account: "40100", computed: -500, trial: null, diff: null },
    ]);
  });
  it("양쪽 다 0이면 시산표에 없어도 괜찮다", () => {
    const ls = [...lines, line("20260115", "9", "13000", 50, 0), line("20260116", "9", "13000", 0, 50)];
    expect(trialBalanceMatch(opening, ls, trialOk, "20260131").status).toBe("ok");
  });
  it("시산표 금액을 못 읽으면 그 계정은 unknown(0으로 보지 않음)", () => {
    const trial = trialOk.map((t) => (t.cd_acctit === "33100" ? { ...t, rrp: "?" } : t));
    const r = trialBalanceMatch(opening, lines, trial, "20260131");
    expect(r.status).toBe("unknown");
    expect(r.rows).toEqual([{ account: "33100", computed: -1000, trial: null, diff: null }]);
  });
  it("세목(64301 등)은 시산표의 상위 계정(64300)에 합쳐 맞춘다", () => {
    const ls = [...lines, line("20260115", "8", "64301", 70, 0), line("20260115", "8", "64300", 30, 0), line("20260115", "8", "10100", 0, 100)];
    const trial = trialOk.map((t) => (t.cd_acctit === "10100" ? { ...t, llp: "1,200" } : t)).concat([{ cd_acctit: "64300", llp: "100", rrp: "0" }]);
    const r = trialBalanceMatch(opening, ls, trial, "20260131");
    expect(r.status).toBe("ok");
  });
  it("묶음끼리 다르면 상위 코드로 알린다", () => {
    const ls = [...lines, line("20260115", "8", "64301", 70, 0), line("20260115", "8", "10100", 0, 70)];
    const trial = trialOk.map((t) => (t.cd_acctit === "10100" ? { ...t, llp: "1,230" } : t)).concat([{ cd_acctit: "64300", llp: "100", rrp: "0" }]);
    const r = trialBalanceMatch(opening, ls, trial, "20260131");
    expect(r.status).toBe("fail");
    expect(r.rows).toEqual([{ account: "64300", computed: 70, trial: 100, diff: -30 }]);
  });
  it("초기이월이나 시산표가 없으면 unknown", () => {
    expect(trialBalanceMatch(null, lines, trialOk, "20260131").status).toBe("unknown");
    expect(trialBalanceMatch(opening, lines, null, "20260131").status).toBe("unknown");
    expect(trialBalanceMatch(opening, lines, [], "20260131").status).toBe("unknown");
  });
});

describe("voucherBalanced", () => {
  it("전표마다 차변합=대변합이면 ok", () => expect(voucherBalanced(lines).status).toBe("ok"));
  it("어긋난 전표를 보인다(날짜가 다르면 다른 전표)", () => {
    const r = voucherBalanced([...lines, line("20260111", "1", "10100", 10, 0)]);
    expect(r.status).toBe("fail");
    expect(r.rows).toEqual([{ date: "20260111", voucher: "1", debit: 10, credit: 0, diff: 10 }]);
  });
  it("줄이 없으면 unknown", () => expect(voucherBalanced([]).status).toBe("unknown"));
});

describe("countMatch", () => {
  it("같으면 ok, 다르면 fail, 모르면 unknown", () => {
    expect(countMatch(10, 10).status).toBe("ok");
    expect(countMatch(9, 10).status).toBe("fail");
    expect(countMatch(10).status).toBe("unknown");
    expect(countMatch(10, null).status).toBe("unknown");
  });
});

describe("freshness", () => {
  // 2026-11-30 은 월요일.
  it("영업일 수(주말 제외, 끝날 포함·시작날 제외)", () => {
    expect(businessDaysBetween("20261127", "20261130")).toBe(1);  // 금 → 월
    expect(businessDaysBetween("20261126", "20261130")).toBe(2);  // 목 → 월
    expect(businessDaysBetween("20261125", "20261130")).toBe(3);
    expect(businessDaysBetween("20261130", "20261130")).toBe(0);
    expect(businessDaysBetween("20261130", "20261127")).toBe(0);
  });
  it("2영업일까지는 ok, 넘으면 fail", () => {
    expect(freshness([line("20261126", "1", "10100", 1, 0)], "20261130").status).toBe("ok");
    const r = freshness([line("20261125", "1", "10100", 1, 0), line("20261101", "1", "10100", 1, 0)], "20261130");
    expect(r.status).toBe("fail");
    expect(r.detail).toContain("2026-11-25");
  });
  it("쉬는 날을 주면 빼고 센다", () => {
    expect(freshness([line("20261126", "1", "10100", 1, 0)], "20261130", ["20261127"]).status).toBe("ok");
    expect(businessDaysBetween("20261125", "20261130", ["20261126"])).toBe(2);
    // 공휴일은 따로 주지 않아도 뺀다(연도 넘어갈 때 점검 라): 12/25 금 공휴일·주말 → 월요일 하루
    expect(businessDaysBetween("20261224", "20261228")).toBe(1);
    expect(businessDaysBetween("20261231", "20270104")).toBe(1);   // 1/1 금 공휴일
  });
  it("줄이 없으면 unknown", () => expect(freshness([], "20261130").status).toBe("unknown"));
  it("받은 날 뒤 날짜로 미리 넣은 전표는 뺀다(오래전에 받은 장부가 최신으로 보이지 않게)", () => {
    const ls = [line("20261215", "1", "10300", 1, 0), line("20261228", "2", "10300", 1, 0)];
    expect(freshness(ls, "20261229").status).toBe("ok");
    const r = freshness(ls, "20261229", [], "20261215");
    expect(r.status).toBe("fail");
    expect(r.detail).toContain("2026-12-15");
  });
});
