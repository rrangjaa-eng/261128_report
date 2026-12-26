import { describe, expect, it } from "vitest";
import type { JournalLine } from "./journal";
import { line } from "./testdata";
import { cardByTeam } from "./cardteam";

let n = 0;
const use = (ym: string, dept: string, acct: string, amt: number, trade = "비씨_1234"): JournalLine[] => {
  const v = String(++n), d = `${ym}10`;
  return [{ ...line(d, v, acct, amt, 0), accountName: `계정${acct}`, deptCode: dept || null, deptName: dept ? `팀${dept}` : "" }, { ...line(d, v, acct === "81200" ? "25300" : "26200", 0, amt), tradeCode: "9", tradeName: trade }];
};

describe("cardByTeam (법인카드 팀별·항목별)", () => {
  it("카드 거래처로 결제한 전표의 비용만 부서 코드로 묶고 지난달과 견준다(1월은 작년 12월과)", () => {
    const c = cardByTeam([...use("202512", "1", "81100", 100), ...use("202701", "1", "81100", 5), ...use("202601", "1", "81100", 150), ...use("202601", "2", "81200", 30), ...use("202601", "1", "81100", 999, "일반거래처")], "2026-01")!;
    expect(c.depts.map((d) => [d.name, d.amount, d.before])).toEqual([["팀1", 150, 100], ["팀2", 30, 0]]);
    expect(c).toMatchObject({ amount: 180, before: 100 });
  });
  it("부서마다 지난달보다 가장 많이 늘어난 항목 하나", () => {
    const c = cardByTeam([...use("202511", "1", "81100", 100), ...use("202512", "1", "81100", 120), ...use("202512", "1", "81200", 90)], "2025-12")!;
    expect(c.depts[0]!.up).toEqual({ name: "계정81200", diff: 90 });
    expect(cardByTeam([...use("202511", "1", "81100", 100), ...use("202512", "1", "81100", 80)], "2025-12")!.depts[0]!.up).toBeNull();
  });
  it("부서 없는 사용은 다른 팀에 넣지 않고 「부서 없음」", () => expect(cardByTeam(use("202601", "", "81100", 10), "2026-01")!.depts[0]!.name).toBe("부서 없음"));
  it("한 전표에 카드와 다른 지급이 섞이면 카드 몫만 센다", () => {
    const d = "20260110", v = "mix";
    const mixed = [{ ...line(d, v, "81100", 1010, 0), accountName: "비용", deptCode: "1", deptName: "팀1" }, { ...line(d, v, "26200", 0, 10), tradeCode: "9", tradeName: "비씨_1234" }, { ...line(d, v, "25300", 0, 1000), tradeCode: "8", tradeName: "외주처" }];
    expect(cardByTeam([...mixed, ...use("202601", "1", "81100", 40)], "2026-01")!.amount).toBe(50);
  });
  it("두 달 모두 카드 전표가 없으면 0원 표를 만들지 않는다", () => expect(cardByTeam([], "2026-01")).toBeNull());
});
