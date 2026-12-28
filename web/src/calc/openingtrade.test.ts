import { describe, it, expect } from "vitest";
import { ledgerTrades, openingByTrade, tradeChainOf, tradeStartOf, tradeStartRows, tradeStartCovers } from "./openingtrade";
import { line } from "./testdata";

const T = (d: string, v: string, acct: string, dr: number, cr: number, code: string, name = "") => ({ ...line(d, v, acct, dr, cr), tradeCode: code, tradeName: name });

describe("openingByTrade (거래처 칸 없는 초기이월을 작년 원장으로 거래처별로 나눔)", () => {
  const opening = [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 300 }, { cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }];
  it("작년 순증감 합이 초기이월과 같으면 거래처별 줄로 나눈다(합은 그대로, 0인 거래처는 뺌)", () => {
    const prev = [T("20251101", "1", "10800", 500, 0, "A1", "가"), T("20251201", "2", "10800", 0, 300, "A1", "가"), T("20251210", "3", "10800", 100, 0, "0000B2", "나"), T("20251211", "4", "10800", 50, 0, "C3", "다"), T("20251220", "5", "10800", 0, 50, "C3", "다")];
    const r = openingByTrade(opening, prev);
    expect(r.rows.filter((x) => x.cd_acctit === "10800").map((x) => [x.cd_trade, x.mn_amt])).toEqual([["A1", 200], ["0000B2", 100]]);
    expect(r.rows.find((x) => x.cd_acctit === "10300")).toEqual(opening[1]);   // 작년 장부에 그 계정 줄이 없으면 그대로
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
  it("모든 재무상태표 계정을 나눈다: 예금·선급금·차입금·자본금도(2026-12-28 위하고에서 계정별 거래처 값을 받지 않음)", () => {
    const op = [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 900 }, { cd_acctit: "13100", nm_acctit: "선급금", mn_amt: 100 }, { cd_acctit: "26000", nm_acctit: "단기차입금", mn_amt: 700 }, { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 300 }];
    const prev = [T("20250102", "1", "10300", 1000, 0, "98001", "은행"), T("20250102", "1", "26000", 0, 700, "98001", "은행"), T("20250102", "1", "33100", 0, 300, "00501", "주주"),
      T("20250301", "2", "13100", 100, 0, "00301", "업체"), T("20250301", "2", "10300", 0, 100, "98001", "은행")];
    const r = openingByTrade(op, prev);
    expect(r.rows.map((x) => [x.cd_acctit, x.cd_trade, x.mn_amt])).toEqual([["10300", "98001", 900], ["13100", "00301", 100], ["26000", "98001", 700], ["33100", "00501", 300]]);
    expect(r.kept).toEqual([]);
  });
  it("합이 달라 나누지 않은 계정은 작년 장부 합과 초기이월을 함께 남긴다(점검에서 알림). 거래처코드가 없는 계정은 다른 것이 아니다", () => {
    const op = [{ cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 90 }, { cd_acctit: "20900", nm_acctit: "감가상각누계액", mn_amt: 40 }, { cd_acctit: "13100", nm_acctit: "선급금", mn_amt: 5 }];
    const r = openingByTrade(op, [T("20250301", "1", "25300", 0, 70, "1", "가"), T("20250301", "2", "20900", 0, 40, "", "")]);
    expect(r.rows).toEqual(op);
    expect(r.kept.map((k) => [k.account, k.diff])).toEqual([["25300", { ledger: -70, opening: -90 }], ["20900", undefined], ["13100", { ledger: 0, opening: 5 }]]);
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

describe("작년 초 잔액이 있는 해(둘째 해부터, 연도 넘어갈 때 점검 「가」)", () => {
  // 작년(2026) 초기이월 외상매출금 300 = A 200 + B 100(위하고 계정별 거래처 값). 작년 전표: A 입금 200, C 매출 500 → 올해 초기이월 600.
  const prevOpening = [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 300 }];
  const prevTrades = new Map([["10800", [{ cd_trade: "A", nm_trade: "가", mn_tr: 200 }, { cd_trade: "B", nm_trade: "나", mn_tr: 100 }]]]);
  const opening = [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 600 }];
  const moves = [T("20260310", "1", "10800", 0, 200, "A", "가"), T("20261120", "2", "10800", 500, 0, "C", "다")];
  it("작년 초 거래처별 잔액 + 작년 순증감으로 나눈다", () => {
    const start = tradeStartOf(prevOpening, prevTrades);
    expect([...start.get("10800")!.values()].map((x) => [x.code, x.v])).toEqual([["A", 200], ["B", 100]]);
    const r = openingByTrade(opening, moves, null, start);
    expect(r.rows.map((x) => [x.cd_trade, x.mn_amt])).toEqual([["B", 100], ["C", 500]]);
    expect(r.split[0]).toMatchObject({ account: "10800", amount: 600, from: "작년 분개장" });
  });
  it("작년 초 거래처별 잔액을 모르면 예전처럼 나누지 않는다", () => {
    expect(openingByTrade(opening, moves).rows).toEqual(opening);
  });
  it("부채(미지급금)는 정상 방향 금액이 대변: 잔액은 차변−대변으로 센다", () => {
    const s = tradeStartOf([{ cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 70 }], new Map([["25300", [{ cd_trade: "X", nm_trade: "엑", mn_tr: 70 }]]]));
    expect(s.get("25300")!.get("X")!.v).toBe(-70);
  });
});

describe("ledgerTrades: 장부로 만든 계정별 거래처 값(다음 해로 이어 갈 조각)", () => {
  const opening = [{ cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 300 }, { cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 70 }, { cd_acctit: "13300", nm_acctit: "선급비용", mn_amt: 9 }];
  const prev = [T("20250301", "1", "10800", 300, 0, "A", "가"), T("20250301", "2", "25300", 0, 70, "B", "나"), T("20250301", "3", "13300", 9, 0, "", "")];
  it("위하고 조각과 같은 꼴(cd_trade·nm_trade·mn_tr 정상 방향 금액)로, 나눌 수 있는 계정만", () => {
    expect([...ledgerTrades(opening, prev, null, tradeChainOf(null, false))]).toEqual([["10800", [{ cd_trade: "A", nm_trade: "가", mn_tr: 300 }]], ["25300", [{ cd_trade: "B", nm_trade: "나", mn_tr: 70 }]]]);
  });
  it("합이 맞는 위하고 조각이 있는 계정은 다시 만들지 않고, 합이 안 맞는 조각은 장부 것으로 바꾼다", () => {
    const has = new Map([["10800", [{ cd_trade: "A", nm_trade: "가", mn_tr: 300 }]], ["25300", [{ cd_trade: "Z", mn_tr: 1 }]]]);
    expect([...ledgerTrades(opening, prev, has, tradeChainOf(null, false)).keys()]).toEqual(["25300"]);
  });
});

describe("tradeStartRows: 거래처별 시작 잔액 → 초기이월 줄 꼴", () => {
  it("자산은 차변 잔액 그대로, 부채는 정상 방향(대변) 금액", () => {
    const start = new Map([["10800", new Map([["7", { code: "007", name: "가", v: 300 }]])], ["25100", new Map([["8", { code: "8", name: "나", v: -70 }]])]]);
    expect(tradeStartRows(start)).toEqual([{ cd_acctit: "10800", cd_trade: "007", nm_trade: "가", mn_amt: 300 }, { cd_acctit: "25100", cd_trade: "8", nm_trade: "나", mn_amt: 70 }]);
  });
});

describe("tradeStartCovers: 거래처별 시작 잔액이 그 계정들을 모두 나눴나", () => {
  const rows = [{ cd_acctit: "10800", mn_amt: 300 }, { cd_acctit: "11000", mn_amt: 50 }, { cd_acctit: "12000", mn_amt: 0 }, { cd_acctit: "10300", mn_amt: 9 }];
  const isAr = (a: string) => ["108", "110", "120"].includes(a.slice(0, 3));
  it("0원 아닌 계정이 하나라도 안 나뉘었으면 false(시작 잔액 0으로 보고 작년 매출을 잘못 지우지 않게)", () => {
    const start = new Map([["10800", new Map([["7", { code: "7", name: "가", v: 300 }]])]]);
    expect(tradeStartCovers(rows, start, isAr)).toBe(false);
  });
  it("0원 아닌 계정이 모두 나뉘었으면 true(0원 계정·다른 계정은 보지 않음)", () => {
    const start = new Map([["10800", new Map([["7", { code: "7", name: "가", v: 300 }]])], ["11000", new Map([["8", { code: "8", name: "나", v: 50 }]])]]);
    expect(tradeStartCovers(rows, start, isAr)).toBe(true);
  });
});

describe("openingTradeBalances(중복 계산 묶음 8)", () => {
  it("거래처별 잔액(차변−대변): 앞 0이 다른 코드는 한 거래처, 거래처 칸 없는 줄은 unknown, 못 읽는 금액·편 모르는 계정은 뺀다", async () => {
    const { openingTradeBalances } = await import("./openingtrade");
    const rows = [
      { cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 1000, cd_trade: "00256", nm_trade: "가상" },
      { cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 500, cd_trade: "256", nm_trade: "가상" },
      { cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 200, cd_trade: "", nm_trade: "" },
      { cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: "1,00", cd_trade: "300", nm_trade: "가상2" },
      { cd_acctit: "10800", nm_acctit: "외상매출금", mn_amt: 700, cd_trade: "400", nm_trade: "가상3" },
    ];
    const o = openingTradeBalances(rows, (c) => c.startsWith("253"));
    expect(o.byTrade.get("256")?.bal).toBe(-1500);
    expect(o.byTrade.has("300")).toBe(false);
    expect(o.unknown).toBe(-200);
    expect(o.total).toBe(-1700);
    expect(openingTradeBalances(rows, (c) => c.startsWith("108")).byTrade.get("400")?.bal).toBe(700);
  });
});

describe("합계 0원 계정(2026-12-28 검토)", () => {
  it("부채 계정의 금액이 0원이어도 거래처 금액의 부호는 정상 방향(대변 +)이다", () => {
    const r = openingByTrade([{ cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 0 }], [T("20251101", "1", "25300", 50, 0, "1", "가"), T("20251101", "2", "25300", 0, 50, "2", "나")]);
    expect(r.rows.map((x) => [x.cd_trade, x.mn_amt])).toEqual([["1", -50], ["2", 50]]);
  });
});
