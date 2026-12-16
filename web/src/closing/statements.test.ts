import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { line } from "../calc/testdata";

// 손자료: 실제 회사 금액 아님
const opening = [
  { account: "10300", name: "보통예금", amount: 1000 },
  { account: "33100", name: "자본금", amount: 1000 },
];
const lines = [
  line("20260110", "1", "10800", 1100, 0), line("20260110", "1", "40100", 0, 1000), line("20260110", "1", "25500", 0, 100),
  line("20260120", "2", "81300", 300, 0), line("20260120", "2", "10300", 0, 300),
  line("20260131", "3", "93100", 10, 0), line("20260131", "3", "10300", 0, 10),
  line("20260201", "4", "90100", 0, 5), line("20260201", "4", "10300", 5, 0),
  line("20260205", "5", "10300", 200, 0), line("20260205", "5", "26000", 0, 200),
  line("20260210", "6", "99800", 50, 0), line("20260210", "6", "10300", 0, 50),
  line("20260301", "7", "40100", 0, 999), line("20260301", "7", "10800", 999, 0),
  line("20251231", "0", "40100", 0, 777), line("20251231", "0", "10800", 777, 0),
];

describe("손익·재무상태 어림", () => {
  const s = statementsFrom(opening, lines, "20260228");
  it("올해 1월 1일부터 기준일까지만 손익에 넣는다", () => {
    expect(s.revenue).toBe(1000);
    expect(s.sga).toBe(300);
    expect(s.operating).toBe(700);
    expect(s.nonOpIn).toBe(5);
    expect(s.nonOpOut).toBe(10);
    expect(s.interest).toBe(10);
  });
  it("세전이익은 법인세 계정을 빼고 센다", () => {
    expect(s.pretax).toBe(695);
    expect(s.taxBooked).toBe(50);
  });
  it("기준 달 수", () => { expect(s.months).toBe(2); expect(s.year).toBe(2026); });
  it("재무상태: 자본 = 자산 − 부채, 차입금, 받을 돈", () => {
    expect(s.receivables).toBe(1100 + 777);
    expect(s.borrowings).toBe(200);
    expect(s.totalLiab).toBe(300);
    expect(s.totalAssets).toBe(1000 + 1100 + 777 - 300 - 10 + 5 + 200 - 50);
    expect(s.equity).toBe(s.totalAssets - s.totalLiab);
  });
  it("묶음을 모르는 계정은 따로 알린다", () => {
    const t = statementsFrom(opening, [line("20260105", "9", "00100", 1, 0)], "20260131");
    expect(t.unknownAccounts).toEqual(["00100"]);
  });
  // 결산분개(차 법인세비용 / 대 선납세금·미지급세금)로 136이 0이 되어도 선납액은 결산분개 전 잔액(코덱스 검토 결산 H03).
  it.each([2027, 2029])("결산분개 뒤에도 선납세금은 결산분개 전 잔액(%i년)", (y) => {
    const ls = [
      line(`${y}0831`, "1", "13600", 100, 0), line(`${y}0831`, "1", "10300", 0, 100),
      line(`${y}1231`, "9", "99800", 300, 0), line(`${y}1231`, "9", "13600", 0, 100), line(`${y}1231`, "9", "26100", 0, 200),
    ];
    expect(statementsFrom([], ls, `${y}1231`).prepaidTax).toBe(100);
    expect(statementsFrom([], ls, `${y}0930`).prepaidTax).toBe(100);
  });
});
