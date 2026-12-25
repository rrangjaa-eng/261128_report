import { describe, it, expect } from "vitest";
import { judgePrepaid, prepaidAsks, prepayments, PREPAID_DAYS } from "./prepaid";
import { parseProjects, projectResults } from "./projects";
import { budgetOutlook } from "./budget";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

// 실제 장부 꼴(2026-12-17 버킷 자료로 확인):
//  선급금 전표 = 선급금(131) 차변(프로젝트 코드) + 부가세대급금(135) 차변 + 미지급금(253·262) 대변 → 미지급금을 자금계획대로 갚음.
//  대체 전표 = 원가(6xx) 차변(프로젝트 코드) + 선급금 대변(프로젝트 코드 없음이 대부분) — 137건 중 134건.
//  가끔(3건) 증빙이 원가·미지급금으로 먼저 들어오고, 뒤에 미지급금 차변 + 선급금 대변으로 대체.
//  그 사이엔 증빙 원가가 선급금 것인지(잔금 계산서와) 확실한 열쇠가 없어 잇지 않는다: 대체 전표가 들어올 때까지 선급금은 열려 있다.
const C = (n: string) => (n === "가" ? "0000000007" : "0000000008");
const L = (d: string, v: string, acct: string, dr: number, cr: number, code: string | null, trade = "가"): JournalLine =>
  ({ ...line(d, v, acct, dr, cr), projectCode: code, tradeName: trade, tradeCode: C(trade) });

const ASOF = "20261130";
const NONE = { openingRows: [], prevLines: null };
const prepay = (d = "20261101", v = "1", amt = 1_000, code: string | null = "P1", trade = "가") =>
  [L(d, v, "13100", amt, 0, code, trade), L(d, v, "13500", amt / 10, 0, null, trade), L(d, v, "25300", 0, amt * 1.1, null, trade)];

describe("prepayments (선급금: 아직 원가로 대체 안 된 것 · 증빙만 먼저 들어온 것)", () => {
  it("선급금 차변만 있으면 열린 선급금(프로젝트 원가에 아직 없음)", () => {
    const r = prepayments(prepay(), ASOF);
    expect(r.open.map((x) => x.line.debit)).toEqual([1_000]);
  });
  it("원가로 대체되면(선급금 대변, 코드 없어도 거래처·금액으로) 닫힘", () => {
    const r = prepayments([...prepay(), L("20261120", "2", "64300", 1_000, 0, "P1"), L("20261120", "2", "13100", 0, 1_000, null)], ASOF);
    expect(r.open).toEqual([]);
    expect(r.items[0]!.left).toBe(0);
  });
  it("선급금 여러 건을 대체 한 번(합계 금액)에 닫아도 닫힘(실제 장부: 36곳 중 28곳이 이 꼴)", () => {
    const r = prepayments([...prepay("20261101", "1", 1_000), ...prepay("20261102", "3", 2_000), L("20261120", "2", "13100", 0, 3_000, null)], ASOF);
    expect(r.open).toEqual([]);
  });
  it("대체가 선급금보다 적으면 남은 몫만 열림(오래된 선급금부터 닫음)", () => {
    const r = prepayments([...prepay("20261101", "1", 1_000), ...prepay("20261102", "3", 2_000), L("20261120", "2", "13100", 0, 1_500, null)], ASOF);
    expect(r.open.map((x) => [x.line.voucher, x.left])).toEqual([["3", 1_500]]);
  });
  it("대체 전표의 원가 줄에 프로젝트 코드가 있으면 그 프로젝트 선급금부터 닫는다", () => {
    const r = prepayments([...prepay("20261101", "1", 1_000, "P1"), ...prepay("20261102", "3", 1_000, "P2"),
      L("20261120", "2", "64300", 1_000, 0, "P2"), L("20261120", "2", "13100", 0, 1_000, null)], ASOF);
    expect(r.open.map((x) => x.line.projectCode)).toEqual(["P1"]);
  });
  it("선급금 대변 자신에 프로젝트 코드가 있으면 그 프로젝트 선급금을 닫는다", () => {
    const r = prepayments([...prepay("20261101", "1", 1_000, "P1"), ...prepay("20261102", "3", 1_000, "P2"), L("20261120", "2", "13100", 0, 1_000, "P2")], ASOF);
    expect(r.open.map((x) => x.line.projectCode)).toEqual(["P1"]);
  });
  it("다른 거래처의 선급금 대변은 닫지 않는다", () => {
    const r = prepayments([...prepay(), L("20261120", "2", "13100", 0, 1_000, null, "나")], ASOF);
    expect(r.open).toHaveLength(1);
  });
  it("선급금 날보다 앞선 대변(작년 이월분 대체)은 그 뒤 선급금을 닫지 않는다", () => {
    const r = prepayments([L("20261020", "2", "13100", 0, 1_000, null), ...prepay()], ASOF);
    expect(r.open).toHaveLength(1);
  });
  it("음수로 취소한 선급금은 열린 것으로 남지 않는다(같은 금액, 같은 프로젝트 먼저)", () => {
    const no = L("20261103", "4", "13100", -1_000, 0, "P2");
    const r = prepayments([...prepay("20261101", "1", 1_000, "P1"), ...prepay("20261102", "3", 1_000, "P2"), no], ASOF);
    expect(r.open.map((x) => x.line.projectCode)).toEqual(["P1"]);
    // 취소한 것을 빼고 나서 대체를 맞춘다: 대체가 취소된 선급금을 닫고 진짜 선급금이 열려 남지 않게.
    expect(prepayments([...prepay("20261101", "1", 1_000), L("20261101", "1", "13100", -1_000, 0, "P1"), ...prepay("20261102", "3", 2_000), L("20261120", "2", "13100", 0, 2_000, null)], ASOF).open).toEqual([]);
    // 다른 거래처·앞선 날의 취소는 지우지 않고, 금액이 다른 취소는 그만큼만 줄인다.
    expect(prepayments([...prepay(), L("20261103", "4", "13100", -1_000, 0, "P1", "나")], ASOF).open).toHaveLength(1);
    expect(prepayments([...prepay(), L("20261103", "4", "13100", -400, 0, "P1")], ASOF).open.map((x) => x.left)).toEqual([600]);
  });
  it("음수로 되돌린 대체는 선급금을 다시 연다", () => {
    const r = prepayments([...prepay(), L("20261110", "2", "13100", 0, 1_000, null), L("20261111", "3", "13100", 0, -1_000, null)], ASOF);
    expect(r.open.map((x) => x.left)).toEqual([1_000]);
  });
  it("낸 것보다 많이 대체한 몫은 거래처별로 남긴다(말없이 버리지 않음)", () => {
    const r = prepayments([...prepay(), L("20261120", "2", "13100", 0, 1_500, null), L("20261121", "3", "13100", 0, 200, null, "나")], ASOF);
    expect(r.over.map((x) => [x.tradeName, x.amount])).toEqual([["가", 500], ["나", 200]]);
  });
  it("열린 금액 − 더 대체한 금액 = 장부 선급금 증감", () => {
    const ls = [...prepay("20261101", "1", 1_000), L("20261102", "2", "13100", -300, 0, "P1"), ...prepay("20261103", "3", 700, "P2"), L("20261104", "4", "13100", 0, 2_000, null), L("20261105", "5", "13100", 0, -100, null)];
    const r = prepayments(ls, ASOF), net = ls.filter((l) => l.account === "13100").reduce((s, l) => s + l.debit - l.credit, 0);
    expect(r.open.reduce((s, x) => s + x.left, 0) - r.over.reduce((s, x) => s + x.amount, 0)).toBe(net);
  });
  it("기준일 뒤 전표는 보지 않는다", () => {
    expect(prepayments(prepay("20261201"), ASOF).items).toEqual([]);
    expect(prepayments([...prepay(), L("20261201", "2", "13100", 0, 1_000, null)], ASOF).open).toHaveLength(1);
  });
  it("증빙이 원가·미지급금으로 먼저 들어와도 대체 전표 전에는 선급금이 열려 있다(잔금 계산서와 가를 확실한 열쇠가 없음)", () => {
    const inv = [L("20261115", "5", "64300", 1_000, 0, "P1"), L("20261115", "5", "13500", 100, 0, null), L("20261115", "5", "25300", 0, 1_100, null)];
    expect(prepayments([...prepay(), ...inv], ASOF).open).toHaveLength(1);
    const later = [L("20261120", "6", "25300", 1_000, 0, null), L("20261120", "6", "13100", 0, 1_000, null)];
    expect(prepayments([...prepay(), ...inv, ...later], ASOF).open).toEqual([]);
  });
  it("계약금·잔금이 같은 금액이어도 잔금 계산서가 계약금 선급금을 닫지 않는다", () => {
    const bal = [L("20261115", "5", "64300", 1_000, 0, "P1"), L("20261115", "5", "13500", 100, 0, null), L("20261115", "5", "25300", 0, 1_100, null)];
    expect(prepayments([...prepay(), ...bal], ASOF).open.map((x) => x.left)).toEqual([1_000]);
  });
  it("코드 없는 대체가 열린 선급금 하나와 금액이 꼭 같으면 오래된 것보다 그것을 닫는다", () => {
    const r = prepayments([...prepay("20261101", "1", 700, "P1"), ...prepay("20261102", "3", 1_000, "P2"), L("20261120", "2", "13100", 0, 1_000, null)], ASOF);
    expect(r.open.map((x) => [x.line.projectCode, x.left])).toEqual([["P1", 700]]);
  });
});

describe("요청↔장부 맞추기와 남은 예산: 같은 지출은 한 번만", () => {
  const projects = parseProjects([{ 행사명: "[P1]진행", 행사일: "2026-12-15", 실행가: "5,000" }]).items;
  const req = (extra: Record<string, string> = {}) => [{ 번호: "1", 행사명: "[P1]진행", 파트너: "가", 금액: "1,100원", ...extra }];
  const at = (ls: JournalLine[], pays = req()) => {
    const res = projectResults(ls, projects, pays, ASOF);
    return { res, b: budgetOutlook(res, projects, ASOF).projects.find((p) => p.code === "P1")! };
  };
  it("대표 승인 끝난 요청이 선급금으로 나갔으면 장부에 있음(「출금됐는데 장부에 없음」 아님), 남은 예산에서 선급금으로 한 번 뺌", () => {
    const { res, b } = at(prepay(), req({ 사장님승인: "수락완료" }));
    expect(res.stalePayments).toEqual([]);
    expect(res.matched.map((m) => m.payId)).toEqual(["pay:n1"]);
    expect(b).toMatchObject({ spent: 1_000, requested: 0, remain: 4_000 });
  });
  it("승인 전 요청도 선급금 줄과 이어지면 요청으로 또 빼지 않는다", () => {
    const { res, b } = at(prepay());
    expect(res.projects.find((p) => p.code === "P1")!.pending.ids).toEqual([]);
    expect(b).toMatchObject({ spent: 1_000, requested: 0, remain: 4_000 });
  });
  it("원가로 대체된 뒤에는 원가로만 한 번(선급금은 더하지 않음)", () => {
    const { b } = at([...prepay(), L("20261120", "2", "64300", 1_000, 0, "P1"), L("20261120", "2", "13100", 0, 1_000, null)]);
    expect(b).toMatchObject({ spent: 1_000, requested: 0, remain: 4_000 });
  });
  it("증빙이 먼저 들어와 대체 전이면 원가와 선급금을 함께 센다(어느 쪽인지 확실한 열쇠가 없어 출금을 덜 잡지 않는 쪽), 대체되면 한 번", () => {
    const inv = [L("20261115", "5", "64300", 1_000, 0, "P1"), L("20261115", "5", "25300", 0, 1_100, null)];
    expect(at([...prepay(), ...inv]).b).toMatchObject({ spent: 2_000 });
    const later = [L("20261120", "6", "25300", 1_000, 0, null), L("20261120", "6", "13100", 0, 1_000, null)];
    expect(at([...prepay(), ...inv, ...later]).b).toMatchObject({ spent: 1_000, requested: 0, remain: 4_000 });
  });
  it("선급금과 다른 지출(다른 금액) 요청은 따로 뺀다(200만 + 300만 = 500만)", () => {
    const { b } = at(prepay(), [{ 번호: "2", 행사명: "[P1]진행", 파트너: "가", 금액: "2,200원" }]);
    expect(b).toMatchObject({ spent: 1_000, requested: 2_000, remain: 2_000 });
  });
  it("일부만 대체된 선급금은 남은 몫만 쓴 금액에 더한다(대체된 몫은 원가로 이미 셈)", () => {
    const { b } = at([...prepay("20261101", "1", 1_000), L("20261120", "2", "64300", 400, 0, "P1"), L("20261120", "2", "13100", 0, 400, null)], []);
    expect(b).toMatchObject({ spent: 1_000, remain: 4_000 });
  });
  it("프로젝트 원가·수익률은 장부 원가 그대로(선급금은 넣지 않음)", () => {
    const p = projectResults(prepay(), projects, [], ASOF).projects.find((x) => x.code === "P1")!;
    expect(p.cost).toBe(0);
    expect(p.prepaid.amount).toBe(1_000);
  });
});

describe("오래 남은 선급금 묻기(사용자 카드 2026-12-25 「60일 지나면」)", () => {
  const f = (days: number, o: object = {}) => ({ days, code: "P1", end: "20261001", asOf: "20261231", ...o });
  const st = (x: Parameters<typeof judgePrepaid>[0]) => { const v = judgePrepaid(x); return [v.rule, v.state]; };
  it("60일까지는 지켜보고 넘으면 묻는다. 행사가 안 끝난 프로젝트 것은 지켜본다", () => {
    expect(PREPAID_DAYS).toBe(60);
    expect(st(f(60))).toEqual(["prepaid-young", "지켜보는 중"]);
    expect(st(f(61))).toEqual(["prepaid-old", "물어볼 것"]);
    expect(st(f(61, { end: "20261231" }))).toEqual(["prepaid-event", "지켜보는 중"]);
    expect(st(f(61, { end: "20261230" }))).toEqual(["prepaid-old", "물어볼 것"]);
  });
  it("프로젝트 코드가 없거나 행사일을 모르면 60일만 보고 묻는다", () => {
    expect(st(f(61, { code: null, end: null }))).toEqual(["prepaid-old", "물어볼 것"]);
    expect(judgePrepaid(f(61, { code: null, end: null })).why).not.toContain("행사일을 알 수 없");   // 코드가 없으면 행사도 없다
    expect(st(f(61, { end: null }))).toEqual(["prepaid-old", "물어볼 것"]);
    expect(judgePrepaid(f(61, { end: null })).why).toContain("행사일을 알 수 없");
  });
  it("같은 전표·거래처·프로젝트의 줄은 한 건으로 묻고, 남은 금액이 바뀌면 확인함이 풀린다. 더 대체한 것은 판단 못 함", () => {
    const ls = [...prepay("20260801", "1", 1_000), L("20260801", "1", "13100", 500, 0, "P1"), L("20260901", "2", "13100", 0, 200, null, "나")];
    const r = prepaidAsks(prepayments(ls, "20261101"), "20261101", () => "20260810", {}, NONE);
    expect(r.map((x) => [x.amount, x.v.rule, x.v.state])).toEqual([[1_500, "prepaid-old", "물어볼 것"], [200, "prepaid-over", "판단 못 함"]]);
    const seen = { [r[0]!.key]: { sig: "1500" } };
    expect(prepaidAsks(prepayments(ls, "20261101"), "20261101", () => "20260810", seen, NONE)[0]!.v).toMatchObject({ rule: "prepaid-old", state: "끝남" });
    expect(prepaidAsks(prepayments([...ls, L("20261001", "9", "13100", 0, 300, null)], "20261101"), "20261101", () => "20260810", seen, NONE)[0]!.v.state).toBe("물어볼 것");
    expect(new Set(r.map((x) => x.key)).size).toBe(2);
  });
  it("취소 전표는 이미 대체된 옛 전표가 아니라 가장 가까운 앞 전표를 지운다(같은 전표 → 같은 프로젝트 → 거래처)", () => {
    const paid = [...prepay("20260601", "1", 1_000), L("20260701", "2", "13100", 0, 1_000, null)];
    const again = [...paid, ...prepay("20261101", "3", 1_000), L("20261102", "4", "13100", -1_000, 0, "P1")];
    expect(prepayments(again, ASOF)).toMatchObject({ open: [], over: [] });
    // 프로젝트 둘이 다 대체된 뒤 나중 대체만 취소하면 나중 것이 다시 열린다.
    const two = [...prepay("20260601", "1", 1_000, "P1"), ...prepay("20260602", "2", 1_000, "P2"), L("20260701", "3", "13100", 0, 1_000, "P1"), L("20260702", "4", "13100", 0, 1_000, "P2"), L("20260703", "5", "13100", 0, -1_000, null)];
    expect(prepayments(two, ASOF).open.map((x) => x.line.projectCode)).toEqual(["P2"]);
    // 같은 전표 안의 취소가 먼저다.
    const same = [...prepay("20261101", "1", 1_000, "P2"), L("20261101", "1", "13100", -1_000, 0, "P1"), ...prepay("20261101", "0", 1_000, "P1")];
    expect(prepayments(same, ASOF).open.map((x) => x.line.voucher)).toEqual(["0"]);
  });
  it("작년보다 앞선 해에서 넘어온 선급금이 전표로 설명되지 않으면 말없이 빼지 않고 판단 못 함으로 남긴다", () => {
    const op = (amt: unknown) => [{ cd_acctit: "13100", nm_acctit: "선급금", mn_amt: amt }];
    const cash = { cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 5 };
    for (const y of [2027, 2028]) {
      const asOf = `${y}0301`, ask = (lines: JournalLine[], openingRows: Record<string, unknown>[] | null, prevLines: JournalLine[] | null) =>
        prepaidAsks(prepayments([...(prevLines ?? []), ...lines], asOf), asOf, () => null, {}, { openingRows, prevLines }).filter((x) => x.key === "prepaid-carried").map((x) => [x.amount, x.v.rule, x.v.state]);
      const prev = prepay(`${y - 1}1101`, "1", 1_000);
      expect(ask([], [...op(1_000), cash], prev)).toEqual([]);   // 작년 전표로 다 설명됨
      expect(ask([], op(3_500), prev)).toEqual([[2_500, "prepaid-carried", "판단 못 함"]]);   // 더 앞선 해 몫
      expect(ask([], op(3_500), null)).toEqual([[3_500, "prepaid-carried", "판단 못 함"]]);   // 작년 분개장 없음
      expect(ask([L(`${y}0110`, "9", "13100", 0, 2_500, null, "나")], op(3_500), prev)).toEqual([]);   // 앞선 해 몫을 올해 다 대체(더 대체한 거래처로 이미 남음)
      expect(ask([], op(0), prev)).toEqual([[1_000, "prepaid-carried", "판단 못 함"]]);   // 아직 이월 전
      expect(ask([], null, prev).map((x) => x[1])).toEqual(["prepaid-carried"]);
      expect(ask([], op("모름"), prev).map((x) => x[1])).toEqual(["prepaid-carried"]);
      expect(ask([], [cash], null)).toEqual([]);
    }
  });
});
