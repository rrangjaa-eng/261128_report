// 보고서 안 다시 빼기 묶음(중복 계산 조사 2026-12-17): 모델·원래 파일에 한 번 둔 셈이 맞는지.
import { describe, it, expect } from "vitest";
import { opProfit } from "../calc/profit";
import { gapTotals, gapSummary } from "../calc/profitgap";
import { editValueText } from "./edits";

describe("한 번 둔 셈", () => {
  it("영업이익 = 매출 − 원가 − 판관비", () => {
    expect(opProfit({ revenue: 10, cost: 3, sga: 2 })).toBe(5);
  });
  it("프로젝트 차이 합: 수·차이 있는 수·인트라넷·장부 이익·차이", () => {
    const rows = [{ iProfit: 10, bProfit: 7, diff: -3 }, { iProfit: 5, bProfit: 5, diff: 0 }];
    expect(gapTotals(rows)).toEqual({ n: 2, diffN: 1, iProfit: 15, bProfit: 12, diff: -3 });
  });
  it("원인별 합은 줄 목록으로도(팀장 보고처럼 일부 프로젝트만)", () => {
    const rows = [{ parts: [{ key: "cost_more" as const, amount: 4 }, { key: "paid_not_booked" as const, amount: 1 }] }, { parts: [{ key: "cost_more" as const, amount: 2 }] }];
    const got = gapSummary(rows).map((c) => [c.key, c.n, c.amount]);
    expect(got).toHaveLength(2);
    expect(got).toEqual(expect.arrayContaining([["paid_not_booked", 1, 1], ["cost_more", 2, 6]]));
  });
  it("고친 값 보이기는 한 함수(금액 꼴만 화면이 고름)", () => {
    const m = { projects: [{ id: "p1", name: "행사" }], teams: [{ id: "t1", name: "1팀" }] } as unknown as Parameters<typeof editValueText>[0];
    const won = (v: number) => `${v}원`;
    expect(editValueText(m, "proj", "planRevenue", 1000, won)).toBe("1000원");
    expect(editValueText(m, "proj", "done", true, won)).toBe("예");
    expect(editValueText(m, "pay", "project", "p1", won)).toBe("행사");
    expect(editValueText(m, "proj", "teamId", "t9", won)).toBe("t9");
    expect(editValueText(m, "proj", "name", "", won)).toBe("없음");
    expect(editValueText(m, "proj", "name", "<b>", won)).toBe("&lt;b&gt;");
  });
});
