import { describe, expect, it } from "vitest";
import { clientRows } from "./clients";

const id = (k: string) => k, iso = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
describe("clientRows", () => {
  const rows = clientRows({
    sales: [{ tradeCode: "0010", tradeName: "가", amount: 100 }, { tradeCode: "", tradeName: "코드없음", amount: 5 }],
    purchases: [{ tradeCode: "10", tradeName: "가", amount: 30 }, { tradeCode: "20", tradeName: "나", amount: 70 }],
    ar: [{ tradeCode: "10", tradeName: "가", balance: 40 }, { tradeCode: "30", tradeName: "다", balance: 9 }],
    ap: [{ tradeCode: "20", tradeName: "나", balance: 50 }],
    late: [{ tradeCode: "010", amount: 15 }, { tradeCode: "99", amount: 1 }],
    planIn: [{ tradeCode: "10", date: "20261220", amount: 7 }, { tradeCode: "10", date: "20261210", amount: 3 }],
    habits: [{ tradeCode: "10", avgDays: 61.6 }],
  }, id, iso);
  const by = (c: string) => rows.find((r) => r.client === c)!;
  it("거래처코드(앞 0 뗌)로 매출·매입·미수·미지급을 한 줄에 모은다", () => {
    expect(by("가")).toEqual({ id: "10", client: "가", sales: 100, purchases: 30, ar: 40, arLate: 15, ap: 0, nextIn: { date: "2026-12-10", amount: 3 }, avgDays: 62 });
    expect(by("나")).toMatchObject({ purchases: 70, ap: 50, ar: 0 });
  });
  it("올해 거래가 없어도 미수가 남은 거래처는 줄이 생긴다", () => { expect(by("다")).toMatchObject({ sales: 0, ar: 9 }); });
  it("코드 없는 줄은 이름으로만 묶고, 모르는 코드의 지난 미수는 버리지 않고 잇지도 않는다", () => {
    expect(by("코드없음")).toMatchObject({ sales: 5, ar: 0 });
    expect(rows.length).toBe(4);
  });
  it("합은 넣은 값과 같다", () => {
    expect(rows.reduce((s, r) => s + r.sales, 0)).toBe(105);
    expect(rows.reduce((s, r) => s + r.ar, 0)).toBe(49);
    expect(rows[0]!.client).toBe("가");
  });
});
