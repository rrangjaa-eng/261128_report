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
  it("작년에서 넘어온 선납세금은 새해에 낸 세금으로 세지 않는다(작년 신고에서 뺄 몫)", () => {
    const op = [...opening, { account: "13600", name: "선납세금", amount: 100 }];
    const held = [line("20270210", "1", "13600", 10, 0), line("20270210", "1", "90100", 0, 10)];
    const against = [line("20270331", "2", "26100", 100, 0), line("20270331", "2", "13600", 0, 100)];   // 작년 미지급세금과 상계
    const booked = [line("20270331", "3", "99800", 100, 0), line("20270331", "3", "13600", 0, 100)];   // 작년 법인세로 정리
    const wrong = [line("20270401", "4", "10300", 4, 0), line("20270401", "4", "13600", 0, 4)];   // 상계한 뒤 올해 몫을 고친 것
    const p = (ls: ReturnType<typeof line>[], day = "20271231") => statementsFrom(op, ls, day).prepaidTax;
    expect(p([], "20270131")).toBe(0);
    expect(p(held)).toBe(10);
    expect(p([...held, ...against])).toBe(10);
    expect(p([...held, ...booked])).toBe(10);
    expect(p([...held, ...against, ...wrong])).toBe(6);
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

// 검토 지적(2026-12-29): 넘어온 선납세금이 남아 있을 때 올해 전표를 취소하고 다시 넣으면 두 번 셌다.
describe("올해 선납세금: 취소·재입력과 모르는 앞 해 몫", () => {
  const T = (date: string, no: string, d: number, c: number, trade = "7") => ({ ...line(date, no, "13600", d, c), tradeCode: trade });
  const op = [...opening, { account: "13600", name: "선납세금", amount: 100 }];
  const p = (o: typeof op, ls: ReturnType<typeof line>[]) => statementsFrom(o, ls, "20271231").prepaidTax;
  it("같은 거래처·금액을 되돌린 것은 올해 몫에서 먼저 뺀다", () => {
    expect(p(op, [T("20270831", "1", 50, 0), T("20270901", "2", 0, 50), T("20270901", "3", 50, 0)])).toBe(50);
    expect(p(op, [T("20270831", "1", 50, 0), T("20270901", "2", 0, 50)])).toBe(0);
  });
  it("앞 해 몫을 신고에 쓴 것(3월 대체)은 올해 몫에서 빼지 않는다", () => {
    expect(p(op, [T("20270331", "1", 0, 100), T("20270831", "2", 50, 0)])).toBe(50);
  });
  it("초기이월을 몰라도 3월 대체가 8월에 낸 중간예납을 깎지 않는다", () => {
    expect(p([], [T("20270331", "1", 0, 100), T("20270831", "2", 50, 0)])).toBe(50);
  });
  it("결산분개를 두 전표로 나눠도 결산분개 전 잔액", () => {
    expect(p([], [T("20270831", "1", 50, 0), line("20271231", "8", "99800", 80, 0), line("20271231", "8", "26100", 0, 80), line("20271231", "9", "26100", 50, 0), T("20271231", "9", 0, 50)])).toBe(50);
  });
  // 다시 검토 지적(2026-12-29)
  it("중간예납과 같은 거래처·금액이라도 미지급세금과 맞댄 전표는 앞 해 신고에 쓴 것이라 취소로 보지 않는다", () => {
    const o100 = [...opening, { account: "13600", name: "선납세금", amount: 50 }];
    const feb = T("20270210", "1", 50, 0), mar = [line("20270331", "2", "26100", 50, 0), T("20270331", "2", 0, 50)], fix = T("20270401", "3", 0, 4);
    expect(p(o100, [feb, ...mar])).toBe(50);
    expect(p(o100, [feb, ...mar, fix])).toBe(46);   // 넘어온 몫은 3월에 다 썼으므로 고친 것은 올해 몫에서
    expect(p([], [feb, ...mar])).toBe(50);          // 초기이월을 몰라도 같다
  });
  it("법인세로 정리한 전표도 넘어온 몫을 쓴 것이다", () => {
    const mar = [line("20270331", "2", "99800", 100, 0), T("20270331", "2", 0, 100)];
    expect(p(op, [T("20270210", "1", 10, 0), ...mar, T("20270401", "3", 0, 4, "8")])).toBe(6);
  });
  it("음수로 되돌린 줄은 되돌린 줄과 함께 지운다", () => {
    const o1 = [...opening, { account: "13600", name: "선납세금", amount: 0 }];
    expect(p(o1, [T("20270831", "1", 1000, 0), T("20270901", "2", 0, 300), T("20270902", "3", 0, -300)])).toBe(1000);
    expect(p(op, [T("20270831", "1", 1000, 0), T("20270901", "2", 0, 300), T("20270902", "3", 0, -300)])).toBe(1000);
    expect(p(op, [T("20270831", "1", 50, 0), T("20270901", "2", -50, 0), T("20270902", "3", 60, 0)])).toBe(60);
  });
  it("같은 날 취소 전표가 장부에 먼저 적혀 있어도, 취소 줄에 거래처가 비어 있어도 짝을 찾는다", () => {
    expect(p(op, [T("20270831", "1", 0, 50), T("20270831", "2", 50, 0)])).toBe(0);
    expect(p(op, [T("20270831", "1", 50, 0), T("20270901", "2", 0, 50, "")])).toBe(0);
  });
  // 고친 부분 검토(2026-12-29): 결산 전표를 되돌리면 되돌린 몫까지 새로 낸 세금으로 셌다.
  const pay = T("20270831", "1", 1000, 0), settle = (no: string, n: number, day = "20271231") => [line(day, no, "99800", n, 0), T(day, no, 0, n)];
  const undo = (no: string, n: number, day = "20271231") => [T(day, no, n, 0), line(day, no, "99800", 0, n)];
  it.each([[[]], [op]])("결산 전표를 같은 날 음수로 되돌리거나 일부만 고쳐도 낸 세금은 그대로(초기이월 %#)", (o) => {
    expect(p(o as typeof op, [pay, ...settle("7", 1000), ...settle("8", -1000)])).toBe(1000);
    expect(p(o as typeof op, [pay, ...settle("7", 1000), ...settle("8", -1000), ...settle("9", 1000)])).toBe(1000);
    expect(p(o as typeof op, [pay, ...settle("7", 1000), ...settle("8", -400)])).toBe(1000);
  });
  it.each([[[]], [op]])("반대 분개로 되돌려도 낸 세금은 그대로(초기이월 %#)", (o) => {
    expect(p(o as typeof op, [pay, ...settle("7", 1000), ...undo("8", 1000)])).toBe(1000);
    expect(p(o as typeof op, [pay, ...settle("7", 1000), ...undo("8", 1000), ...settle("9", 1000)])).toBe(1000);
  });
  it("비용으로 넣었던 세금을 선납세금으로 옮긴 것은 올해 낸 것이다", () => {
    expect(p([], [...undo("3", 30, "20270901")])).toBe(30);
    const spent = [line("20270831", "2", "99800", 30, 0), line("20270831", "2", "10300", 0, 30)];   // 통장에서 비용으로 낸 것
    expect(p(op, [...settle("1", 100, "20270331"), ...spent, ...undo("3", 30, "20270901")])).toBe(30);
    expect(p([], [...settle("1", 100, "20270331"), ...spent, ...undo("3", 30, "20270901")])).toBe(30);
  });
  it("미지급세금으로 세운 중간예납은 낸 것으로 세고, 그대로 취소하면 뺀다", () => {
    const accrue = [T("20270831", "1", 50, 0), line("20270831", "1", "26100", 0, 50)], back = (day: string) => [line(day, "2", "26100", 50, 0), T(day, "2", 0, 50)];
    expect(p([], accrue)).toBe(50);
    expect(p([], [...accrue, ...back("20270901")])).toBe(0);
    expect(p([], [...accrue, ...back("20270831")])).toBe(0);
  });
  it("미지급세금으로 세운 중간예납을 실제로 낸 뒤의 「미지급세금 / 선납세금」은 결산 정리다", () => {
    const ls = [T("20270831", "1", 50, 0), line("20270831", "1", "26100", 0, 50), line("20270831", "2", "26100", 50, 0), line("20270831", "2", "10300", 0, 50)];
    expect(p([], [...ls, line("20271231", "8", "99800", 80, 0), line("20271231", "8", "26100", 0, 80), line("20271231", "9", "26100", 50, 0), T("20271231", "9", 0, 50)])).toBe(50);
  });
  // 마지막 부분 검토(2026-12-29): 정리·납부를 줄마다 따로 견줘, 여러 줄로 나눠 적은 전표를 새로 낸 세금으로 셌다.
  const owe = (day: string, no: string, d: number, c: number, trade = "") => ({ ...line(day, no, "26100", d, c), tradeCode: trade });
  it.each(["26100", "99800"])("여러 줄로 정리하고 한 줄로 되돌리거나 그 반대여도 새로 낸 것이 아니다(상대 %s)", (acc) => {
    const o300 = [...opening, { account: "13600", name: "선납세금", amount: 300 }];
    const two = (day: string, no: string, back = false) => back ? [T(day, no, 200, 0), T(day, no, 100, 0, "8"), line(day, no, acc, 0, 300)] : [line(day, no, acc, 300, 0), T(day, no, 0, 200), T(day, no, 0, 100, "8")];
    const one = (day: string, no: string, back = false) => back ? [T(day, no, 300, 0), line(day, no, acc, 0, 300)] : [line(day, no, acc, 300, 0), T(day, no, 0, 300)];
    for (const o of [o300, opening]) {
      expect(p(o, [...two("20270331", "1"), ...one("20270401", "2", true)])).toBe(0);
      expect(p(o, [...one("20270331", "1"), ...two("20270401", "2", true)])).toBe(0);
      expect(p(o, [...two("20270331", "1"), ...two("20270401", "2", true)])).toBe(0);
    }
  });
  it("비용으로 정리한 것을 일부만 반대로 적어 되돌려도 새로 낸 것이 아니다", () => {
    const o300 = [...opening, { account: "13600", name: "선납세금", amount: 300 }];
    expect(p(o300, [...settle("1", 300, "20270331"), ...undo("2", 120, "20270401")])).toBe(0);
  });
  // 코덱스 검토(2026-12-29): 미지급세금과 맞댄 정리를 일부만 되돌리면 그 금액을 새로 낸 세금으로 셌다.
  it.each([[[]], [op]])("미지급세금으로 정리한 것을 일부만 되돌려도 새로 낸 것이 아니고, 중간예납 때(8~10월) 세운 것은 낸 것이다(초기이월 %#)", (o) => {
    const mar = [owe("20270331", "1", 100, 0), T("20270331", "1", 0, 100)], back = (day: string, no: string, n: number) => [T(day, no, n, 0), owe(day, no, 0, n)];
    expect(p(o as typeof op, [...mar, ...back("20270401", "2", 40)])).toBe(0);
    expect(p(o as typeof op, [...mar, ...back("20270401", "2", 40), ...back("20270402", "3", 60)])).toBe(0);
    expect(p(o as typeof op, [...mar, ...back("20271130", "2", 40)])).toBe(0);
    expect(p(o as typeof op, [...mar, ...back("20270831", "2", 40)])).toBe(40);
    expect(p(o as typeof op, [...mar, ...back("20270401", "2", 40), ...back("20270831", "3", 50)])).toBe(50);
    expect(p(o as typeof op, [...mar, ...back("20270401", "2", 130)])).toBe(30);   // 덜어낸 것보다 많은 몫은 낸 것
  });
  it("미지급세금으로 세운 중간예납을 나눠 내거나 다른 세금과 함께 내도 낸 것이고, 다른 납부처에 낸 것은 이 납부가 아니다", () => {
    const accrue = [T("20270831", "1", 50, 0), owe("20270831", "1", 0, 50, "7")];
    const close = [line("20271231", "8", "99800", 80, 0), owe("20271231", "8", 0, 80, "7"), owe("20271231", "9", 50, 0, "7"), T("20271231", "9", 0, 50)];
    const cash = (day: string, no: string, n: number) => line(day, no, "10300", 0, n);
    expect(p([], [...accrue, owe("20270831", "2", 25, 0, "7"), cash("20270831", "2", 25), owe("20271031", "3", 25, 0, "7"), cash("20271031", "3", 25), ...close])).toBe(50);
    expect(p([], [...accrue, owe("20270831", "2", 50, 0, "7"), T("20270831", "2", 5, 0, "9"), cash("20270831", "2", 55), ...close])).toBe(55);
    expect(p([], [...accrue, owe("20270901", "2", 60, 0, "8"), cash("20270901", "2", 60), owe("20270910", "3", 50, 0, "7"), T("20270910", "3", 0, 50)])).toBe(0);
  });
  it("여러 줄로 세운 중간예납을 한 줄로 취소하거나, 한 줄만 취소해도 그만큼만 뺀다", () => {
    const two = [T("20270831", "1", 200, 0), T("20270831", "1", 100, 0, "8"), owe("20270831", "1", 0, 300)];
    expect(p([], [...two, owe("20270901", "2", 300, 0), T("20270901", "2", 0, 300)])).toBe(0);
    expect(p([], [T("20270831", "1", 300, 0), T("20270901", "2", 0, 200), T("20270901", "2", 0, 100, "8")])).toBe(0);
    expect(p([...opening, { account: "13600", name: "선납세금", amount: 50 }], [T("20270831", "1", 50, 0), T("20270901", "2", 0, 50, "8")])).toBe(50);   // 거래처가 다르면 넘어온 몫부터
    expect(p([], [...two, owe("20270901", "2", 100, 0), T("20270901", "2", 0, 100, "8")])).toBe(200);
  });
  it("차변에 음수로 적은 줄은 같은 거래처의 올해 납부, 넘어온 몫, 남은 올해 납부 차례로 뺀다", () => {
    expect(p(op, [T("20270831", "1", 50, 0), T("20270930", "2", -100, 0, "9")])).toBe(50);
    expect(p(op, [T("20270831", "1", 50, 0), T("20270930", "2", -20, 0)])).toBe(30);
  });
  it("미지급세금과 선납세금을 함께 통장에서 낸 전표는 낸 것이다", () => {
    expect(p([], [line("20270331", "1", "26100", 100, 0), T("20270331", "1", 200, 0), line("20270331", "1", "10300", 0, 300)])).toBe(200);
  });
  it("낸 세금은 0보다 작아지지 않고, 이미 쓴 납부를 두 번 취소하지 않는다", () => {
    expect(p([], [T("20270110", "1", 50, 0), T("20270331", "2", 0, 200), T("20270401", "3", 0, 50)])).toBe(0);
    expect(p([], [T("20270110", "1", 50, 0), T("20270331", "2", 0, 200), T("20270831", "3", 30, 0), T("20270901", "4", 0, 50)])).toBe(0);
  });
});
