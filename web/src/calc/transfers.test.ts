import { describe, expect, it } from "vitest";
import type { JournalLine } from "./journal";
import { bankTransfers, isBankTransfer, transferRoutes } from "./transfers";

const L = (p: Partial<JournalLine>): JournalLine => ({
  date: "20261215", voucher: "00001", seq: null, account: "10300", accountName: "보통예금", debit: 0, credit: 0,
  tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null, wehagoProject: null, dept: "", deptCode: null, deptName: "", ...p,
});
const A = { tradeCode: "0098001", tradeName: "가은행" }, B = { tradeCode: "98002", tradeName: "나은행" };

describe("통장 간 이체(공통 규칙 한 곳)", () => {
  it("통장 줄만 있는 전표만 이체다", () => {
    expect(isBankTransfer([L({ ...A, credit: 100 }), L({ ...B, debit: 100 })])).toBe(true);
    expect(isBankTransfer([L({ ...A, credit: 100 }), L({ account: "25300", debit: 100 })])).toBe(false);
    // 정기예금으로 옮긴 것은 통장 간 이체가 아니다(따로 센다)
    expect(isBankTransfer([L({ ...A, credit: 100 }), L({ account: "10500", debit: 100 })])).toBe(false);
    expect(isBankTransfer([L({ ...A, credit: 100 })])).toBe(false);
  });

  it("대변 통장 = 보낸 통장, 차변 통장 = 받는 통장. 거래처코드로 가르고 같은 통장 줄은 합친다", () => {
    const ls = [
      L({ ...A, credit: 300 }), L({ ...B, tradeCode: "0098002", debit: 100 }), L({ ...B, debit: 200 }),
      L({ voucher: "00002", ...B, credit: 50 }), L({ voucher: "00002", ...A, debit: 50 }),
      L({ voucher: "00003", ...A, credit: 70 }), L({ voucher: "00003", account: "83100", debit: 70 }),   // 이체 아님
      L({ date: "20261201", voucher: "00009", ...A, credit: 9 }), L({ date: "20261201", voucher: "00009", ...B, debit: 9 }), // 기간 밖
    ];
    const t = bankTransfers(ls, "20261211", "20261217");
    expect(t.map((x) => [x.from.key, x.to.key, x.amount])).toEqual([["98001", "98002", 300], ["98002", "98001", 50]]);
    expect(t[0]!.from.name).toBe("가은행");
    expect(t[0]!.ids).toHaveLength(1);   // 근거 = 보낸 쪽 줄
  });

  it("방향별로 묶는다(건수·금액), 금액 큰 순", () => {
    const ls = [
      L({ ...A, credit: 10 }), L({ ...B, debit: 10 }),
      L({ voucher: "2", ...A, credit: 30 }), L({ voucher: "2", ...B, debit: 30 }),
      L({ voucher: "3", ...B, credit: 5 }), L({ voucher: "3", ...A, debit: 5 }),
    ];
    const r = transferRoutes(bankTransfers(ls, "20261211", "20261217"));
    expect(r.map((x) => [x.from, x.to, x.count, x.amount, x.ids.length])).toEqual([["가은행", "나은행", 2, 40, 2], ["나은행", "가은행", 1, 5, 1]]);
  });

  it("통장 이름의 긴 숫자(계좌번호)는 끝 4자리만", () => {
    const ls = [L({ tradeCode: "3", tradeName: "다대출_보증_1234567890", credit: 1 }), L({ ...A, debit: 1 })];
    expect(transferRoutes(bankTransfers(ls, "20261211", "20261217"))[0]!.from).toBe("다대출_보증_…7890");
  });
});
