import { describe, it, expect } from "vitest";
import { statementsFrom, lastYearEnd } from "./statements";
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

describe("작년 12월 31일 장부(lastYearEnd, 연도 넘어갈 때 점검 「가」)", () => {
  // 작년(2026) 초 잔액: 예금 1000 / 자본금 1000. 작년 전표: 매출 500 외상. 올해(2027) 초기이월 = 예금 1000·외상매출금 500 / 자본금 1000·이월이익 500.
  const prevOpening = [{ account: "10300", name: "보통예금", amount: 1000 }, { account: "33100", name: "자본금", amount: 1000 }];
  const prevPl = [line("20260310", "1", "10800", 500, 0), line("20260310", "1", "40100", 0, 500)];
  const opening = [{ account: "10300", name: "보통예금", amount: 1000 }, { account: "10800", name: "외상매출금", amount: 500 }, { account: "33100", name: "자본금", amount: 1000 }, { account: "37500", name: "이월이익잉여금", amount: 500 }];
  it("작년 초 잔액 + 작년 전표가 올해 초기이월과 같으면 쓴다(둘째 해부터)", () => {
    const st = lastYearEnd(prevOpening, prevPl, opening, 2027);
    expect(st?.asOf).toBe("20261231");
    expect(st?.totalAssets).toBe(1500);
  });
  it("작년 초 잔액을 모르면(작년 전표만으로는 올해 초기이월과 다르면) 쓰지 않는다", () => {
    expect(lastYearEnd([], prevPl, opening, 2027)).toBeNull();
  });
  it("작년이 첫 해(작년 초 잔액 없음)면 작년 전표만으로 맞으면 쓴다", () => {
    const first = [line("20260101", "1", "10300", 1000, 0), line("20260101", "1", "33100", 0, 1000), ...prevPl];
    expect(lastYearEnd([], first, opening, 2027)?.totalAssets).toBe(1500);
  });
});

import { trailingYear } from "./statements";
describe("최근 1년 손익(trailingYear)", () => {
  const l = (date: string, account: string, accountName: string, debit: number, credit: number) => ({ date, voucher: "1", account, accountName, debit, credit, remark: "", projectCode: null, tradeCode: null }) as never;
  for (const [asOf, from] of [["20270115", "20260116"], ["20280229", "20270301"], ["20291231", "20290101"], ["20300131", "20290201"]] as const) {
    it(`${asOf} → ${from}부터 센다`, () => {
      const lines = [l(`${Number(from.slice(0, 4))}0101`, "40100", "용역매출", 0, 7), l(from, "40100", "용역매출", 0, 100), l(asOf, "40100", "용역매출", 0, 10), l(asOf, "10800", "외상매출금", 110, 0)];
      const base = statementsFrom([], lines.filter((x: { date: string }) => x.date >= `${asOf.slice(0, 4)}0101`), asOf);
      const t = trailingYear(base, lines);
      expect(t.from).toBe(from);
      expect(t.revenue).toBe(from.endsWith("0101") ? 117 : 110);
      expect(t.elapsed).toBe(12);
      expect(t.balances).toBe(base.balances);   // 잔액은 기준일 그대로
    });
  }
});
