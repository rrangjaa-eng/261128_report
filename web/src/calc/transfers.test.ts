import { describe, expect, it } from "vitest";
import type { JournalLine } from "./journal";
import { bankTransfers, cashBanks, isBankTransfer, transferState, voucherCash } from "./transfers";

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

  it("전표 하나로 들고 난 금액: 이체는 0, 정기예금에 넣고 뺀 몫은 따로, 나머지만 입출금", () => {
    expect(voucherCash([L({ ...A, credit: 100 }), L({ ...B, debit: 100 })])).toEqual({ moved: 0, deposit: 0 });
    expect(voucherCash([L({ ...A, credit: 130 }), L({ account: "25300", debit: 130 })])).toEqual({ moved: -130, deposit: 0 });
    // 정기예금 가입만, 가입하면서 함께 낸 30, 만기 해지와 이자 5
    expect(voucherCash([L({ ...A, credit: 100 }), L({ account: "10500", debit: 100 })])).toEqual({ moved: 0, deposit: 100 });
    expect(voucherCash([L({ ...A, credit: 130 }), L({ account: "10500", debit: 100 }), L({ account: "25300", debit: 30 })])).toEqual({ moved: -30, deposit: 100 });
    expect(voucherCash([L({ ...A, debit: 105 }), L({ account: "10500", credit: 100 }), L({ account: "90100", credit: 5 })])).toEqual({ moved: 5, deposit: -100 });
    // 통장 줄이 없으면 입출금이 아니다
    expect(voucherCash([L({ account: "10500", debit: 5 }), L({ account: "90100", credit: 5 })])).toEqual({ moved: 0, deposit: 0 });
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

  it("통장 목록: 통장 줄의 거래처(은행)마다 하나, 계좌번호는 끝 4자리만", () => {
    const ls = [L({ ...A, credit: 1 }), L({ ...B, tradeCode: "0098002", debit: 1 }), L({ ...B, debit: 3 }),
      L({ tradeCode: "3", tradeName: "다대출_보증_1234567890", credit: 2 }), L({ account: "83100", tradeCode: "9", tradeName: "식당", debit: 2 })];
    expect(cashBanks(ls)).toEqual([{ key: "98001", name: "가은행" }, { key: "98002", name: "나은행" }, { key: "3", name: "다대출_보증_…7890" }]);
  });

  it("예정 이체: 같은 보낸·받는 통장·금액 이체가 예정일 앞뒤 3일 안에 장부에 있으면 실행, 없고 날짜 지났으면 지남", () => {
    const ls = [L({ date: "20261219", ...A, credit: 100 }), L({ date: "20261219", ...B, debit: 100 })];
    const ts = bankTransfers(ls, "20260101", "20261231");
    const p = (date: string, amount = 100, from = "98001", to = "98002") => ({ date, amount, from: { key: from, name: "" }, to: { key: to, name: "" } });
    expect(transferState(p("20261216"), ts, "20261217")).toBe("done");     // 3일 뒤 실행
    expect(transferState(p("20261215"), ts, "20261217")).toBe("past");     // 4일 차이 → 다른 건, 날짜 지남
    expect(transferState(p("20261218", 99), ts, "20261217")).toBe("todo"); // 금액 다름
    expect(transferState(p("20261218", 100, "98002", "98001"), ts, "20261217")).toBe("todo"); // 방향 다름
    expect(transferState(p("20261217"), [], "20261217")).toBe("todo");     // 오늘은 아직 지남 아님
  });
});
