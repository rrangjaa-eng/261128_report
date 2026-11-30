// 시험용 손자료 도우미. 실제 회사 금액은 쓰지 않는다.
import type { JournalLine } from "./journal";

export const line = (date: string, voucher: string, account: string, debit: number, credit: number): JournalLine => ({
  date, voucher, seq: null, account, accountName: "", debit, credit,
  tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null, wehagoProject: null, dept: "", deptCode: null, deptName: "",
});
