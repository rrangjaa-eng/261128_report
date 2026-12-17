import { describe, it, expect } from "vitest";
import { receivables, payables, withPriorSettled } from "./receivables";
import { collectionHabits } from "./collection";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const L = (d: string, v: string, acct: string, dr: number, cr: number, trade: string): JournalLine => ({ ...line(d, v, acct, dr, cr), tradeCode: trade, tradeName: `이름${trade}` });

describe("receivables (외상매출금 108, 먼저 난 매출부터 지움)", () => {
  const lines = [
    L("20260110", "1", "10800", 0, 300, "A"),   // A: 작년 것 회수(이번 해 매출보다 많이 들어옴)
    L("20260201", "2", "10800", 1_000, 0, "A"),
    L("20260301", "3", "10800", 500, 0, "A"),
    L("20260310", "4", "10800", 0, 1_200, "A"),  // 2/1 1,000 다 지우고 3/1 에서 200
    L("20261001", "5", "10800", 800, 0, "B"),
    L("20261231", "6", "10800", 9, 0, "B"),       // 기준일 뒤
  ];
  const opening = [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: "1,000" }]; // 거래처 칸 없음
  const r = receivables(lines, opening, "20261130");
  it("거래처별 남은 매출과 경과일", () => {
    const a = r.trades.find((t) => t.tradeCode === "A")!;
    expect(a.balance).toBe(300);
    expect(a.open).toEqual([{ date: "20260301", amount: 300, ageDays: 274, evidence: "jl:20260301-3-10800-500-0" }]);
    const b = r.trades.find((t) => t.tradeCode === "B")!;
    expect(b.open).toEqual([{ date: "20261001", amount: 800, ageDays: 60, evidence: "jl:20261001-5-10800-800-0" }]);
  });
  it("이번 해 매출보다 많이 들어온 돈은 작년 잔액 회수로 보고, 거래처 모르는 작년 잔액에서 뺀다", () => {
    expect(r.lastYearUnknown).toBe(700);
    expect(r.trades.find((t) => t.tradeCode === "A")!.lastYearCollected).toBe(300);
  });
  it("점검 7: 거래처 합 + 작년 잔액(거래처 모름) = 외상매출금 잔액", () => {
    expect(r.accountBalance).toBe(1_000 + 2_300 - 1_500);
    expect(r.check.status).toBe("ok");
  });
  it("초기이월에 거래처 칸이 있으면 거래처별로 작년부터 남은 것으로", () => {
    const r2 = receivables(lines.slice(1), [{ cd_acctit: "10800", cd_trade: "A", nm_trade: "이름A", mn_amt: 400 }], "20261130");
    const a = r2.trades.find((t) => t.tradeCode === "A")!;
    // 작년 400 → 3/10 회수 1,200 이 작년 400 먼저, 그다음 2/1 의 800
    expect(a.open.map((o) => [o.date, o.amount])).toEqual([["20260201", 200], ["20260301", 500]]);
    expect(r2.lastYearUnknown).toBe(0);
  });
  it("초기이월 자료가 없으면 작년 잔액은 null, 점검은 unknown", () => {
    const r3 = receivables(lines, null, "20261130");
    expect(r3.lastYearUnknown).toBeNull();
    expect(r3.check.status).toBe("unknown");
  });
  it("작년 회수가 작년 잔액보다 크면 fail(분류나 자료가 틀림)", () => {
    const r4 = receivables(lines, [{ cd_acctit: "10800", mn_amt: 100 }], "20261130");
    expect(r4.check.status).toBe("fail");
  });
});

describe("payables (외상매입금 251·미지급금 253)", () => {
  it("거래처별 대변 잔액, 0 은 빼고 큰 것부터", () => {
    const r = payables([
      L("20261101", "1", "25100", 0, 500, "X"),
      L("20261102", "2", "25300", 0, 900, "Y"),
      L("20261103", "3", "25100", 500, 0, "X"),
      L("20261104", "4", "25300", 0, 100, "Z"),
    ], null, "20261130");
    expect(r.trades.map((t) => [t.tradeCode, t.balance])).toEqual([["Y", 900], ["Z", 100]]);
    expect(r.total).toBe(1_000);
  });
});

describe("receivables 리뷰 반영", () => {
  it("같은 날 매출과 회수는 매출 먼저", () => {
    const r = receivables([L("20261110", "1", "10800", 0, 1_000, "X"), L("20261110", "2", "10800", 1_000, 0, "X")], [], "20261130");
    expect(r.trades.find((t) => t.tradeCode === "X")).toMatchObject({ balance: 0, lastYearCollected: 0 });
    expect(r.check.status).toBe("ok");
  });
  it("음수 차변(매출 취소)은 회수처럼, 음수 대변은 매출처럼", () => {
    const r = receivables([L("20261101", "1", "10800", 1_000, 0, "X"), L("20261102", "2", "10800", -1_000, 0, "X"), L("20261103", "3", "10800", 0, 500, "X")], [], "20261130");
    const x = r.trades.find((t) => t.tradeCode === "X")!;
    expect(x.balance).toBe(0);
    expect(x.lastYearCollected).toBe(500);
  });
  it("거래처 초기이월이 음수(선수)면 뒤 매출을 지운다", () => {
    const r = receivables([L("20261101", "1", "10800", 300, 0, "B")], [
      { cd_acctit: "10800", cd_trade: "A", mn_amt: 500 }, { cd_acctit: "10800", cd_trade: "B", mn_amt: -200 },
    ], "20261130");
    expect(r.trades.find((t) => t.tradeCode === "B")!.open.map((o) => o.amount)).toEqual([100]);
    expect(r.check.status).toBe("ok");
  });
});

// 연도 넘어갈 때 점검 13번: 1월엔 올해 다 받은 매출이 거의 없어 「지난 1년 입금 습관」이 비었다 → 작년에 다 받은 매출도 함께 잰다.
describe("withPriorSettled: 작년에 다 받은 매출을 입금 습관에 더함", () => {
  const prev = [L("20261001", "1", "10800", 1_000, 0, "7"), L("20261130", "2", "10800", 0, 1_000, "7"), L("20261215", "3", "10800", 500, 0, "7")];
  const cur = [L("20270110", "1", "10800", 0, 500, "7")];
  const open = [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 500, cd_trade: "7", nm_trade: "이름7" }];
  const now = receivables(cur, open, "20270112", prev), prior = receivables(prev, null, "20261231");
  it("작년 10/1 매출 → 11/30 입금(60일)과 올해 1/10 에 받은 12/15 매출(26일)을 함께 센다", () => {
    expect(collectionHabits(now.trades, "20260112").habits).toMatchObject([{ count: 1, avgDays: 26 }]);
    const merged = withPriorSettled(now.trades, prior.trades);
    expect(collectionHabits(merged, "20260112").habits).toMatchObject([{ tradeCode: "7", count: 2, amount: 1_500 }]);
    expect(merged.find((t) => t.tradeCode === "7")!.balance).toBe(0);   // 잔액은 올해 것 그대로
  });
  it("작년에만 있던 거래처도 습관에 들어가고 잔액은 0", () => {
    const merged = withPriorSettled([], prior.trades);
    expect(merged).toMatchObject([{ tradeCode: "7", balance: 0, open: [] }]);
    expect(merged[0]!.settled).toHaveLength(1);
  });
  it("작년 자료가 없으면 그대로", () => {
    expect(withPriorSettled(now.trades, null)).toBe(now.trades);
  });
});
