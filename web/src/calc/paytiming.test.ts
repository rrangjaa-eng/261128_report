import { describe, it, expect } from "vitest";
import { requestPayTiming, liabStartOf } from "./paytiming";
import { line } from "./testdata";

const T = (d: string, v: string, acct: string, dr: number, cr: number, code = "") => ({ ...line(d, v, acct, dr, cr), tradeCode: code });

describe("requestPayTiming (지급 요청 등록일 → 장부에서 실제로 나간 날)", () => {
  it("원가 전표의 미지급금을 그 거래처 지급으로 먼저 생긴 것부터 지워 다 지워진 날이 지급일. 파트너 2건 이상이면 중앙값", () => {
    const cost1 = T("20261001", "1", "45100", 100, 0, "X1"), cost2 = T("20261010", "2", "45100", 200, 0, "X1");
    const lines = [cost1, T("20261001", "1", "25300", 0, 100, "X1"), cost2, T("20261010", "2", "25300", 0, 200, "X1"),
      T("20261031", "3", "25300", 100, 0, "X1"), T("20261031", "3", "10300", 0, 100), T("20261120", "4", "25300", 200, 0, "X1"), T("20261120", "4", "10300", 0, 200)];
    const r = requestPayTiming([{ payId: "pay:1", partner: "가", reg: "20261001", line: cost1 }, { payId: "pay:2", partner: "가", reg: "20261011", line: cost2 }], lines);
    expect(r.byPartner.get("가")).toEqual({ days: 35, count: 2 });   // 30일, 40일 → 두 가운데 평균 35(사용자 카드 2026-12-17)
    expect(r.company).toBeNull();   // 5건 미만이면 회사 값은 쓰지 않음
  });
  it("전표에 예금 대변이 바로 있으면 전표일. 아직 안 갚은 요청·등록일 없는 요청은 표본에서 뺀다", () => {
    const cash = T("20261005", "1", "45100", 100, 0, "X2"), open = T("20261101", "2", "45100", 50, 0, "X3");
    const lines = [cash, T("20261005", "1", "10300", 0, 100), open, T("20261101", "2", "25300", 0, 50, "X3")];
    const ms = [1, 2, 3, 4, 5].map((i) => ({ payId: `pay:${i}`, partner: `p${i}`, reg: "20261001", line: cash }));
    const r = requestPayTiming([...ms, { payId: "pay:9", partner: "p9", reg: "20261001", line: open }, { payId: "pay:8", partner: "p8", reg: null, line: cash }], lines);
    expect(r.company).toEqual({ days: 4, count: 5 });
    expect(r.byPartner.size).toBe(0);
  });
});

// 연도 넘어갈 때 점검 19번: 줄의 첫 해 초에 이미 있던 미지급(작년 말 잔액)이 먼저 지워져야 한다. 모르면 첫 지급이 그해 세운 것을 지운 것으로 잡혀 지급일이 앞당겨진다.
describe("시작 잔액(liabStartOf): 줄 첫날 앞에 있던 거래처별 미지급을 먼저 지운다", () => {
  const cost = T("20260201", "1", "45100", 100, 0, "X1");
  const lines = [cost, T("20260201", "1", "25300", 0, 100, "X1"),
    T("20260215", "2", "25300", 100, 0, "X1"), T("20260215", "2", "10300", 0, 100),   // 2/15: 작년 말 잔액 100 갚음
    T("20260310", "3", "25300", 100, 0, "X1"), T("20260310", "3", "10300", 0, 100)];
  const ms = [1, 2, 3, 4, 5].map((i) => ({ payId: `pay:${i}`, partner: "가", reg: "20260201", line: cost }));
  it("시작 잔액을 모르면 2/1 원가가 2/15에 다 갚은 것으로 잡힘(14일)", () => {
    expect(requestPayTiming(ms, lines).company).toEqual({ days: 14, count: 5 });
  });
  it("시작 잔액 100을 먼저 지우면 3/10(37일)", () => {
    const start = liabStartOf([{ cd_acctit: "25300", mn_amt: 100, cd_trade: "X1" }, { cd_acctit: "10800", mn_amt: 999, cd_trade: "X1" }]);
    expect([...start!]).toEqual([["X1", 100]]);
    expect(requestPayTiming(ms, lines, start).company).toEqual({ days: 37, count: 5 });
  });
});

// 2026-12-24 실제 자료: 프리랜서(거래처 「사업소득」 한 곳) 요청의 예상 지급일이 약 다섯 달 늦었다. 지급이 세운 전표보다 먼저 들어오면 그 지급을 버려서
// 뒤에 세운 미지급이 안 지워진 채 남고, 그 뒤 건이 모두 그 몫만큼 밀렸다. 취소(음수) 전표를 안 보고, 지급 적요가 가리키는 전표도 안 봤다.
describe("세운 전표 ↔ 지급 짝: 안 지워진 옛 미지급이 뒤 건을 밀지 않는다", () => {
  const NONE = liabStartOf([]);   // 시작 잔액을 아는데 0
  const cost = T("20260601", "9", "45100", 70, 0, "X1"), owed = T("20260601", "9", "26200", 0, 70, "X1");
  const pay = (d: string, v: string, amt: number, remark = "") => ({ ...T(d, v, "26200", amt, 0, "X1"), remark });
  const days = (lines: Parameters<typeof requestPayTiming>[1], start: Parameters<typeof requestPayTiming>[2] = NONE) =>
    requestPayTiming([1, 2, 3, 4, 5].map((i) => ({ payId: `pay:${i}`, partner: "", reg: "20260601", line: cost })), lines, start).company?.days ?? null;
  it("지급 전표가 세운 전표보다 먼저 있으면 그 지급이 뒤에 세운 미지급을 지운다", () => {
    expect(days([pay("20260110", "1", 100), T("20260131", "2", "26200", 0, 100, "X1"), cost, owed, pay("20260605", "3", 70), pay("20260901", "4", 100)])).toBe(4);
  });
  it("시작 잔액을 모르면 남는 지급은 옛 미지급을 갚은 것일 수 있어 뒤 건에 쓰지 않는다", () => {
    expect(days([pay("20260110", "1", 70), cost, owed, pay("20260611", "3", 70)], null)).toBe(10);
  });
  it("취소(음수) 전표는 같은 금액의 세운 줄을 없앤다(지급으로 세지 않음)", () => {
    expect(days([T("20260301", "1", "26200", 0, 50, "X1"), T("20260302", "2", "26200", 0, -50, "X1"), cost, owed, pay("20260605", "3", 70), pay("20260901", "4", 50)])).toBe(4);
  });
  it("취소된 줄 자체는 지급일이 없다", () => {
    expect(days([cost, owed, T("20260602", "2", "26200", 0, -70, "X1"), pay("20260901", "4", 70)])).toBeNull();
  });
  it("지급 적요에 원전표 날짜가 적혀 있으면 그 전표를 지운다(더 오래된 미지급이 남아 있어도)", () => {
    expect(days([T("20260301", "1", "26200", 0, 90, "X1"), cost, owed, pay("20260611", "3", 70, "지급 - 00000000012026060103-[지급예정일:2026.06.11]"), pay("20260901", "4", 90)])).toBe(10);
  });
  it("나중 지급이 적요로 가리키는 전표는 그 앞의 다른 지급이 먼저 지우지 않는다", () => {
    expect(days([T("20260301", "1", "26200", 0, 90, "X1"), cost, owed, pay("20260603", "2", 160), pay("20260611", "3", 70, "지급 - 00000000012026060103-[지급예정일:2026.06.11]")])).toBe(10);
  });
  it("적요의 날짜·금액에 맞는 전표가 둘이면 어느 것인지 몰라 미리 짝짓지 않고 날짜순으로 지운다", () => {
    const twin = T("20260601", "10", "26200", 0, 70, "X1");   // cost 와 같은 날·같은 금액의 다른 전표
    const ref = "지급 - 00000000012026060104-[지급예정일:2026.06.20]";
    expect(days([cost, owed, twin, pay("20260602", "2", 70), pay("20260620", "3", 70, ref)])).toBe(1);
  });
  it("그 전표들을 가리키는 지급이 전표 수만큼 있으면 그 지급들로 다 지운다(더 오래된 미지급이 남아 있어도)", () => {
    const twin = T("20260601", "10", "26200", 0, 70, "X1");
    const ref = "지급 - 00000000012026060103-[지급예정일:2026.06.11]";
    expect(days([T("20260301", "1", "26200", 0, 90, "X1"), cost, owed, twin, pay("20260611", "3", 70, ref), pay("20260611", "4", 70, ref)])).toBe(10);
  });
  it("같은 날 세운 합계와 지급 합계가 꼭 같으면 그날 세워 그날 낸 것이다(더 오래된 미지급이 남아 있어도)", () => {
    expect(days([T("20260301", "1", "26200", 0, 90, "X1"), cost, owed, pay("20260601", "3", 40), pay("20260601", "4", 30), pay("20260901", "5", 90)])).toBe(0);
  });
  it("지급을 되돌린 전표(음수 차변)는 지급 하나를 없앤다(먼저 낸 것으로 남지 않게)", () => {
    expect(days([T("20260301", "1", "26200", 0, 70, "X1"), pay("20260305", "2", 70), pay("20260306", "3", -70), pay("20260320", "4", 70), cost, owed, pay("20260611", "5", 70)])).toBe(10);
  });
  it("일부 내고 나머지를 취소했으면 마지막으로 낸 날이 지급일", () => {
    expect(days([cost, owed, pay("20260610", "2", 40), T("20260615", "3", "26200", 0, -30, "X1")])).toBe(9);
  });
  it("여러 번에 나눠 취소한 전표도 지급으로 세지 않는다", () => {
    expect(days([cost, owed, T("20260602", "2", "26200", 0, -30, "X1"), T("20260603", "3", "26200", 0, -40, "X1")])).toBeNull();
    expect(days([cost, owed, T("20260602", "2", "26200", 0, -30, "X1"), pay("20260611", "3", 40)])).toBe(10);
  });
  it("다달이 같은 금액이면 같은 날 세운 것과 같아도 먼저 생긴 것을 지운다(월말에 지난달 것을 내는 거래처)", () => {
    expect(days([T("20260501", "1", "26200", 0, 70, "X1"), cost, owed, pay("20260601", "3", 70), pay("20260701", "4", 70)])).toBe(30);
  });
  it("같은 날이라도 합계가 다르면 먼저 생긴 것부터 지운다", () => {
    expect(days([T("20260301", "1", "26200", 0, 90, "X1"), cost, owed, pay("20260601", "3", 90), pay("20260620", "5", 70)])).toBe(19);
  });
});

// 실제 자료는 작년 초기이월을 받지 못해 작년 초 잔액을 「모름」으로 두고 있었다. 올해 초기이월에서 작년 전표 증감을 빼면 거꾸로 구해진다(미수 datedOpening 과 같은 셈).
describe("liabStartOf: 작년 줄이 있으면 작년 초 잔액 = 올해 초기이월 − 작년 증감", () => {
  const open = (amt: number, code = "X1") => ({ cd_acctit: "26200", mn_amt: amt, cd_trade: code });
  const prev = [T("20250301", "1", "26200", 0, 300, "X1"), T("20250401", "2", "26200", 120, 0, "X1"), T("20250401", "2", "10300", 0, 120)];
  it("거꾸로 구한다(남는 몫이 작년 초 잔액)", () => {
    expect(Object.fromEntries(liabStartOf([open(180)], prev)!)).toEqual({ X1: 0 });
    expect(Object.fromEntries(liabStartOf([open(250), open(40, "X2")], prev)!)).toEqual({ X1: 70, X2: 40 });
  });
  it("올해 초기이월에 거래처를 모르는 미지급이 있거나 초기이월이 없으면 모름(null)", () => {
    expect(liabStartOf([open(180), open(50, "")], prev)).toBeNull();
    expect(liabStartOf(null, prev)).toBeNull();
  });
  it("작년 미지급이 남았는데 올해 초기이월이 0원뿐이면(위하고 이월 전) 모름(null)", () => {
    expect(liabStartOf([open(0, "")], prev)).toBeNull();
    expect(liabStartOf([open(0, "")], [...prev, T("20251231", "9", "26200", 180, 0, "X1")])).toEqual(new Map([["X1", 0]]));
  });
  it("올해 초기이월로 못 구하면 작년 초기이월을 쓴다(거래처별로 다 나뉜 때만)", () => {
    const byTrade = new Map([["26200", new Map([["X1", { code: "X1", name: "", v: -100 }]])]]);
    const rows = [{ cd_acctit: "26200", mn_amt: 100 }];
    expect(liabStartOf(null, prev, { rows, byTrade })).toEqual(new Map([["X1", 100]]));
    expect(liabStartOf([open(180), open(50, "")], prev, { rows, byTrade })).toEqual(new Map([["X1", 100]]));
    expect(liabStartOf(null, prev, { rows: [...rows, { cd_acctit: "25300", mn_amt: 5 }], byTrade })).toBeNull();   // 거래처별로 안 나뉜 미지급이 있음
    expect(liabStartOf(null, prev, { rows: [], byTrade: new Map() })).toBeNull();   // 작년 초기이월을 못 받음
    expect(liabStartOf(null, null, { rows, byTrade })).toBeNull();   // 작년 분개장이 없으면 줄은 올해부터라 작년 초 잔액은 쓰지 못한다
  });
});
