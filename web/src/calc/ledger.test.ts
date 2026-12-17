import { describe, it, expect } from "vitest";
import { accountBalances, normalizeOpening } from "./ledger";
import { line } from "./testdata";

describe("normalizeOpening", () => {
  it("계정·금액을 읽고 못 읽는 줄은 따로", () => {
    const bad = { cd_acctit: "10100", nm_acctit: "현금", mn_amt: "모름" };
    const r = normalizeOpening([{ cd_acctit: "10100", nm_acctit: "현금", mn_amt: "5,000" }, bad, { cd_acctit: "", mn_amt: "1" }]);
    expect(r.entries).toEqual([{ account: "10100", name: "현금", amount: 5000 }]);
    expect(r.unreadable.map((u) => u.row)).toEqual([bad, { cd_acctit: "", mn_amt: "1" }]);
  });
  it("종류를 모르는 계정은 해석 못 함으로", () => {
    const r = normalizeOpening([{ cd_acctit: "01000", mn_amt: "10" }]);
    expect(r.entries).toEqual([]);
    expect(r.unreadable[0]!.reason).toMatch(/종류 미확인/);
  });
});

describe("accountBalances", () => {
  // 손으로 만든 자료: 현금 초기 1,000 · 차입금(부채) 초기 1,000.
  // 1/10 차입 500(현금↑ 차입금↑), 1/20 비용 200 현금 지급.
  const opening = [{ account: "10100", name: "현금", amount: 1000 }, { account: "26000", name: "차입금", amount: 1000 }];
  const lines = [
    line("20260110", "1", "10100", 500, 0), line("20260110", "1", "26000", 0, 500),
    line("20260120", "2", "81100", 200, 0), line("20260120", "2", "10100", 0, 200),
  ];
  it("잔액 = 초기이월(차변−대변) + 차변 − 대변", () => {
    const m = accountBalances(opening, lines);
    expect(m.get("10100")).toEqual({ name: "현금", opening: 1000, debit: 500, credit: 200, balance: 1300 });
    expect(m.get("26000")).toEqual({ name: "차입금", opening: -1000, debit: 0, credit: 500, balance: -1500 });
    expect(m.get("81100")).toEqual({ name: "", opening: 0, debit: 200, credit: 0, balance: 200 });
  });
  it("계정 이름: 초기이월 이름 먼저, 없으면 분개장의 처음 비지 않은 이름", () => {
    const named = (d: string, a: string, n: string) => ({ ...line(d, "9", a, 1, 0), accountName: n });
    const m = accountBalances(opening, [named("20260101", "10100", "보통"), named("20260102", "81100", ""), named("20260103", "81100", "복리후생비"), named("20260104", "81100", "다른 이름")]);
    expect(m.get("10100")!.name).toBe("현금");
    expect(m.get("81100")!.name).toBe("복리후생비");
  });
  it("upTo 날짜(포함)까지만 더한다", () => {
    const m = accountBalances(opening, lines, "20260115");
    expect(m.get("10100")!.balance).toBe(1500);
    expect(m.has("81100")).toBe(false);
  });
  it("초기이월만 있는 계정도 나온다, 같은 계정 초기이월은 더한다", () => {
    const m = accountBalances([...opening, { account: "10100", name: "현금", amount: 50 }], []);
    expect(m.get("10100")!.balance).toBe(1050);
  });
  it("전체 차변잔액 합 = 0 (복식부기)", () => {
    const m = accountBalances([{ account: "10100", name: "", amount: 1000 }, { account: "33100", name: "", amount: 1000 }], lines);
    expect([...m.values()].reduce((s, v) => s + v.balance, 0)).toBe(0);
  });
});
