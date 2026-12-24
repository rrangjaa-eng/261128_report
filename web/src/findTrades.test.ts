import { describe, expect, it } from "vitest";
import { tradeFindItems } from "./findTrades";
import { NO_TRADE } from "./calc/keys";
import type { ReportModel } from "./report/model";

const c = (id: string, extra: object = {}) => ({ id, client: `거래처 ${id}`, sales: 0, purchases: 0, ar: 0, arLate: 0, ap: 0, nextIn: null, avgDays: null, ...extra });
const m = {
  trades: { monthLabel: "12월", ytdLabel: "", sales: [{ id: "A", client: "가", month: 10, ytd: 300 }, { id: "B", client: "나", month: 0, ytd: 50 }, { id: "Z", client: NO_TRADE, month: 1, ytd: 1 }],
    purchases: [{ id: "A", client: "가", month: 5, ytd: 70 }] },
  clients: [c("A", { sales: 200, purchases: 60, ar: 40 })],
} as unknown as ReportModel;

// 2026-12-24: 찾기의 「올해 매출」은 넣은 전표 전부, 같은 칸의 미수와 눌러 가는 거래처 표는 기준일까지라 서로 달랐다.
describe("찾기 목록의 거래처", () => {
  const xs = tradeFindItems(m);
  it("눌러 가는 표와 같은 금액: 거래처 표로 가는 줄은 그 표의 매출", () => {
    expect(xs[0]).toMatchObject({ sub: "매출처", hash: "#own/cl-A", ans: "올해 매출 200원" });
    expect(xs[0]!.detail).toEqual([["올해 매출", "200원"], ["12월 매출", "10원"], ["미수", "40원"], ["약속일 지난 미수", "없음"], ["다음 입금 예정", "없음"], ["미지급", "없음"]]);
  });
  it("거래처 표에 없는 매출처와 매입처는 매출·매입 표의 금액", () => {
    expect(xs[1]).toMatchObject({ hash: "#own/sale-B", ans: "올해 매출 50원" });
    expect(xs[2]).toMatchObject({ sub: "매입처", hash: "#own/buy-A", ans: "올해 매입 70원" });
  });
  it("거래처 코드 없는 줄은 빼고, 자료가 없으면 빈 목록", () => {
    expect(xs).toHaveLength(3);
    expect(tradeFindItems(undefined)).toEqual([]);
  });
});
