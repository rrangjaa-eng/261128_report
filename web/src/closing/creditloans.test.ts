import { describe, it, expect } from "vitest";
import { loansAt, movedToCurrent } from "./creditloans";
import type { JournalLine, RawRow } from "../calc/journal";
import { loanBooks } from "../calc/loans";

// 손숫자: 실제 회사·차입처 아님
const l = (date: string, account: string, tradeCode: string, debit: number, credit: number): JournalLine =>
  ({ date, voucher: date, seq: null, account, accountName: "", debit, credit, tradeCode, tradeName: "", remark: "", project: "", projectCode: null }) as unknown as JournalLine;
const row = (cd_trade: string, da_expire: string, ty_refund2: string, mn_janac: number, nm_trade = "가은행") => ({ cd_trade, da_expire, ty_refund2, mn_janac, nm_trade });
const open: RawRow[] = [{ cd_acctit: "29300", cd_trade: "0000000011", mn_amt: 200 }, { cd_acctit: "29300", cd_trade: "0000000012", mn_amt: 120 }];
// 차입금 계산은 loanBooks 한 곳 → loansAt 은 그 결과로 1년 안 몫만 가린다.
const at = (rows: RawRow[], ls: JournalLine[], opening: RawRow[] | null, asOf: string, year: number, due: Record<string, string> | null = null) =>
  loansAt(loanBooks({ lines: ls, openingRows: opening ?? [], loanRows: rows, asOf, dueInput: due }), asOf, year);
const lines = [
  l("20260511", "29300", "00013", 0, 300),                       // 새 차입
  l("20261025", "29300", "00012", 2, 0), l("20261125", "29300", "00012", 3, 0), // 분할 상환
  l("20260301", "26000", "00014", 0, 50),                        // 단기차입금
  l("20261215", "29300", "00013", 300, 0),                       // 기준일 뒤 줄은 세지 않는다
];
const rows = [row("0000000011", "20260417", "일시", 200), row("0000000012", "20300921", "분할(원리금)", 999), row("0000000013", "20270421", "일시", 300), row("0000000014", "20270301", "일시", 50)];

describe("차입금별 잔액과 1년 안에 갚을 금액", () => {
  const out = at(rows, lines, open, "20261130", 2026);
  const by = (t: string) => out.find((x) => x.trade === t)!;
  it("잔액은 장부(거래처별 초기이월 + 분개장)를 거래처 코드로, 차입금현황 잔액과 달라도 장부 값", () => {
    expect(by("12")).toMatchObject({ balance: 115, balanceFrom: "장부", long: 115 });
  });
  it("만기가 기준일 전인데 잔액이 남으면 만기 지남(전액)", () => { expect(by("11")).toMatchObject({ status: "만기 지남", within: 200 }); });
  it("결산일부터 1년 안 만기는 전액", () => { expect(by("13")).toMatchObject({ status: "1년 안", within: 300, balance: 300 }); });
  it("분할 상환은 최근 한 달 상환 원금 × 12", () => { expect(by("12")).toMatchObject({ status: "분할 일부", within: 36 }); });
  it("1월에는 작년 상환까지 보고 한 달 상환액을 정한다(두 번 갚는 달의 첫 번만 보고 반으로 세지 않게)", () => {
    const prevLines = ["11", "12"].flatMap((m) => [l(`2026${m}10`, "29300", "00012", 1, 0), l(`2026${m}20`, "29300", "00012", 2, 0)]);
    const books = (ls: JournalLine[]) => loansAt(loanBooks({ lines: ls, prevLines, openingRows: open, loanRows: rows, asOf: "20270112" }), "20270112", 2027).find((x) => x.trade === "12");
    expect(books([l("20270110", "29300", "00012", 1, 0)])).toMatchObject({ status: "분할 일부", within: 36 });
    expect(books([])).toMatchObject({ status: "분할 일부", within: 36 });
  });
  it("올해 장부에 없고 작년 상환만 있는 차입처는 그대로 차입금현황 잔액으로 센다", () => {
    const prevLines = [l("20261210", "29300", "00099", 10, 0)];
    const lb = loanBooks({ lines: [], prevLines, openingRows: [], loanRows: [row("0000000099", "20270601", "일시", 1_000)], asOf: "20270112" });
    expect(lb.onlyListed.map((x) => x.key)).toEqual(["99"]);
    expect(loansAt(lb, "20270112", 2027)).toMatchObject([{ trade: "99", balance: 1_000, balanceFrom: "차입금현황", within: 1_000 }]);
  });
  it("단기차입금은 유동부채로 옮기지 않는다(장기 잔액 0)", () => {
    expect(by("14")).toMatchObject({ long: 0, within: 50 });
    expect(movedToCurrent(out)).toBe(200 + 300 + 36);
  });
  it("만기 순으로", () => { expect(out.map((x) => x.trade)).toEqual(["11", "14", "13", "12"]); });
  it("차입금현황에 없는 장부 잔액은 만기 모름, 장부에 없는 차입금은 차입금현황 잔액", () => {
    const x = at([row("0000000099", "20280101", "일시", 70)], [l("20260301", "29300", "00015", 0, 40)], null, "20261130", 2026);
    expect(x.find((v) => v.trade === "15")).toMatchObject({ status: "만기 모름", within: 0, due: null });
    expect(x.find((v) => v.trade === "99")).toMatchObject({ balance: 70, balanceFrom: "차입금현황", status: "1년 넘음" });
  });
  it("다 갚은 차입금은 빼고", () => {
    expect(at([row("0000000011", "20270101", "일시", 0)], [l("20260601", "29300", "00011", 200, 0)], open, "20261130", 2026).some((v) => v.trade === "11")).toBe(false);
  });
});

describe("직접 넣은 만기일", () => {
  it("차입금현황 만기일보다 먼저 쓰고, 차입금현황에 없는 장부 차입금에도 쓴다", () => {
    const j = (date: string, account: string, tradeCode: string, credit: number): JournalLine =>
      ({ date, voucher: "1", seq: null, account, accountName: "", debit: 0, credit, tradeCode, tradeName: "", remark: "", project: "", projectCode: null }) as unknown as JournalLine;
    const ls = [j("20260110", "29300", "00256", 200), j("20260110", "29300", "00900", 50)];
    const rows = [{ cd_trade: "0000000256", da_expire: "20260417", mn_janac: 200, nm_trade: "가", ty_refund2: "일시" }];
    const out = at(rows, ls, null, "20261130", 2026, { "256": "20280417", "900": "20270301" });
    expect(out.find((l) => l.trade === "256")).toMatchObject({ due: "20280417", status: "1년 넘음", within: 0 });
    expect(out.find((l) => l.trade === "900")).toMatchObject({ due: "20270301", status: "1년 안", within: 50 });
    expect(at(rows, ls, null, "20261130", 2026).find((l) => l.trade === "256")!.status).toBe("만기 지남");
  });
});

describe("한 곳에서 센 값", () => {
  it("연말 장기 → 유동성 대체는 상환이 아니라 분할 1년 몫에 넣지 않는다", () => {
    const j = (date: string, voucher: string, account: string, debit: number, credit: number): JournalLine =>
      ({ date, voucher, seq: null, account, accountName: "", debit, credit, tradeCode: "00021", tradeName: "", remark: "", project: "", projectCode: null }) as unknown as JournalLine;
    const ls = [j("20260105", "1", "29300", 0, 1200), j("20261025", "2", "29300", 10, 0), j("20261130", "3", "29300", 500, 0), j("20261130", "3", "26400", 0, 500)];
    const out = at([row("0000000021", "20300101", "분할(원금)", 999)], ls, null, "20261130", 2026);
    expect(out[0]).toMatchObject({ balance: 1190, long: 690, status: "분할 일부", within: 120 });
  });
  it("한 거래처에 차입금현황 줄이 여럿이면 줄별 잔액·만기", () => {
    const out = at([row("0000000031", "20270101", "일시", 30), row("0000000031", "20290101", "일시", 70)], [l("20260301", "29300", "00031", 0, 100)], null, "20261130", 2026);
    expect(out.map((x) => [x.balance, x.status, x.balanceFrom])).toEqual([[30, "1년 안", "차입금현황"], [70, "1년 넘음", "차입금현황"]]);
  });
});

describe("장부에 없는 차입금의 직접 넣은 만기", () => {
  it("차입금현황 만기보다 먼저 쓴다", () => {
    const out = at([row("0000000005", "20260630", "일시", 100)], [], null, "20261217", 2026, { "5": "20291231" });
    expect(out[0]).toMatchObject({ due: "20291231", status: "1년 넘음", within: 0, balanceFrom: "차입금현황" });
  });
  it("장부에서 다 갚은 한 줄 차입금은 차입금현황 잔액이 남아 있어도 뺀다", () => {
    const out = at([row("0000000006", "20280101", "일시", 100)], [l("20260301", "29300", "00006", 0, 100), l("20260601", "29300", "00006", 100, 0)], null, "20261217", 2026);
    expect(out).toEqual([]);
  });
});
