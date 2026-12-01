import { describe, it, expect } from "vitest";
import { openingByTrade } from "./openingtrade";
import { line } from "./testdata";

const T = (d: string, v: string, acct: string, dr: number, cr: number, code: string, name = "") => ({ ...line(d, v, acct, dr, cr), tradeCode: code, tradeName: name });

describe("openingByTrade (거래처 칸 없는 초기이월을 작년 원장으로 거래처별로 나눔)", () => {
  const opening = [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 300 }, { cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }];
  it("작년 순증감 합이 초기이월과 같으면 거래처별 줄로 나눈다(합은 그대로, 0인 거래처는 뺌)", () => {
    const prev = [T("20251101", "1", "10800", 500, 0, "A1", "가"), T("20251201", "2", "10800", 0, 300, "A1", "가"), T("20251210", "3", "10800", 100, 0, "0000B2", "나"), T("20251211", "4", "10800", 50, 0, "C3", "다"), T("20251220", "5", "10800", 0, 50, "C3", "다")];
    const r = openingByTrade(opening, prev);
    expect(r.rows.filter((x) => x.cd_acctit === "10800").map((x) => [x.cd_trade, x.mn_amt])).toEqual([["A1", 200], ["0000B2", 100]]);
    expect(r.rows.find((x) => x.cd_acctit === "10300")).toEqual(opening[1]);   // 나눌 계정이 아니면 그대로
    expect(r.split).toEqual([{ account: "10800", trades: 2, amount: 300, from: "작년 분개장" }]);
  });
  it("합이 다르거나 거래처코드 없는 작년 줄이 있으면 나누지 않고 까닭을 남긴다(이름으로 잇지 않음)", () => {
    const diff = openingByTrade(opening, [T("20251101", "1", "10800", 250, 0, "A1", "가")]);
    expect(diff.rows).toEqual(opening);
    expect(diff.kept[0]!.reason).toContain("다름");
    const noCode = openingByTrade(opening, [T("20251101", "1", "10800", 200, 0, "A1", "가"), T("20251102", "2", "10800", 100, 0, "", "이름만")]);
    expect(noCode.rows).toEqual(opening);
    expect(noCode.kept[0]!.reason).toContain("거래처코드 없는");
  });
  it("작년 분개장이 없거나 초기이월에 이미 거래처가 있으면 그대로", () => {
    expect(openingByTrade(opening, null).rows).toBe(opening);
    const has = [{ cd_acctit: "10800", mn_amt: 300, cd_trade: "A1" }];
    expect(openingByTrade(has, [T("20251101", "1", "10800", 300, 0, "A1")]).rows).toEqual(has);
  });
});

describe("위하고 계정별 거래처 값(확장 0.9.7)이 있으면 그것을 먼저 쓴다", () => {
  const opening = [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 300 }, { cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 90 }];
  it("합이 초기이월과 같은 금액 칸으로 나눈다(작년 분개장 없이도)", () => {
    const w = new Map([["10800", [{ cd_trade: "00101", nm_trade: "가", mn_forw: 200 }, { cd_trade: "00102", nm_trade: "나", mn_forw: 100 }, { cd_trade: "00103", nm_trade: "다", mn_forw: 0 }, { nm_trade: "합계", mn_forw: 300 }]]]);
    const r = openingByTrade(opening, null, w);
    expect(r.rows.filter((x) => x.cd_acctit === "10800").map((x) => [x.cd_trade, x.mn_amt])).toEqual([["00101", 200], ["00102", 100]]);
    expect(r.rows.find((x) => x.cd_acctit === "25300")).toEqual(opening[1]);
    expect(r.split).toEqual([{ account: "10800", trades: 2, amount: 300, from: "위하고" }]);
  });
  it("실제 칸 mn_tr(0.9.9)", () => {
    const w = new Map([["25300", [{ cd_trade: "00201", nm_trade: "라", key_forw: 210, mn_tr: 60 }, { cd_trade: "00202", nm_trade: "마", key_forw: 210, mn_tr: 30 }]]]);
    expect(openingByTrade(opening, null, w).rows.filter((x) => x.cd_acctit === "25300").map((x) => [x.cd_trade, x.mn_amt])).toEqual([["00201", 60], ["00202", 30]]);
  });
  it("합이 다르면 쓰지 않고 작년 분개장으로 넘어간다", () => {
    const w = new Map([["10800", [{ cd_trade: "00101", mn_amt: 250 }]]]);
    const prev = [T("20251101", "1", "10800", 300, 0, "A1", "가")];
    const r = openingByTrade(opening, prev, w);
    expect(r.kept[0]!.reason).toContain("위하고");
    expect(r.split).toEqual([{ account: "10800", trades: 1, amount: 300, from: "작년 분개장" }]);
  });
});
