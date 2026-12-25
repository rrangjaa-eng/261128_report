// 마이너스로 남은 채무(판단 구조 4단계 후속, 사용자 카드 2026-12-25 「30일 넘으면 물어봄」): 거래처별 미지급금·미지급비용·예수금.
import { describe, expect, it } from "vitest";
import { line } from "./testdata";
import type { JournalLine, RawRow } from "./journal";
import { minusBalances, MINUS_DAYS } from "./minusbalance";

const L = (d: string, acct: string, dr: number, cr: number, t = "7"): JournalLine => ({ ...line(d, "1", acct, dr, cr), tradeCode: t, tradeName: t ? `거래처${t}` : "" });
const op = (acct: string, amt: number, t = ""): RawRow => ({ cd_acctit: acct, nm_acctit: "", mn_amt: amt, cd_trade: t, nm_trade: t ? `거래처${t}` : "" });
const run = (lines: JournalLine[], asOf: string, o: { opening?: RawRow[] | null; prev?: JournalLine[] | null; seen?: Record<string, { sig?: string }> } = {}) =>
  minusBalances({ lines, prevLines: o.prev ?? null, openingRows: o.opening === undefined ? [op("25300", 0)] : o.opening, asOf, seen: o.seen ?? {} });
const st = (r: ReturnType<typeof run>) => r.map((x) => [x.account, x.tradeCode, x.amount, x.since, x.v.rule, x.v.state]);

describe("마이너스로 남은 채무", () => {
  it("30일까지는 지켜보고 넘으면 묻는다", () => {
    expect(MINUS_DAYS).toBe(30);
    const ls = [L("20261101", "25300", 5_000, 0)];
    expect(st(run(ls, "20261201"))).toEqual([["미지급금", "7", 5_000, "20261101", "minus-young", "지켜보는 중"]]);
    expect(st(run(ls, "20261202"))).toEqual([["미지급금", "7", 5_000, "20261101", "minus-old", "물어볼 것"]]);
  });
  it("1,000원 미만은 끝냄. 끝전이 오래됐어도 1,000원 이상이 된 날부터 센다", () => {
    expect(st(run([L("20260101", "25300", 999, 0)], "20261202"))).toEqual([["미지급금", "7", 999, "", "minus-small", "끝남"]]);
    expect(st(run([L("20260101", "25300", 500, 0), L("20261125", "25300", 500, 0)], "20261202"))).toEqual([["미지급금", "7", 1_000, "20261125", "minus-young", "지켜보는 중"]]);
  });
  it("중간에 풀렸다가 다시 마이너스가 되면 다시 센다. 하루 안의 전표 순서는 보지 않는다", () => {
    expect(st(run([L("20260901", "26200", 5_000, 0), L("20261110", "26200", 0, 5_000), L("20261120", "26200", 3_000, 0)], "20261202"))).toEqual([["미지급비용", "7", 3_000, "20261120", "minus-young", "지켜보는 중"]]);
    expect(run([L("20260901", "25300", 5_000, 0), L("20260901", "25300", 0, 5_000)], "20261202")).toEqual([]);
  });
  it("외상매입금과 미지급금은 한 묶음(장부 미지급 잔액과 같게), 예수금·미지급비용은 따로", () => {
    expect(run([L("20260901", "25100", 0, 5_000), L("20260901", "25300", 5_000, 0)], "20261202")).toEqual([]);
    expect(st(run([L("20260901", "26200", 0, 5_000), L("20260901", "25400", 5_000, 0)], "20261202"))).toEqual([["예수금", "7", 5_000, "20260901", "minus-old", "물어볼 것"]]);
  });
  it("기준일 뒤 전표와 플러스 잔액은 보지 않는다", () => {
    expect(run([L("20261210", "25300", 5_000, 0), L("20260901", "25300", 0, 1_000)], "20261202")).toEqual([]);
  });
  it("거래처별 이월을 모르는 계정이나 초기이월이 없으면, 거래처코드가 없으면 판단 못 함", () => {
    const ls = [L("20260901", "25300", 5_000, 0)];
    expect(st(run(ls, "20261202", { opening: [op("25300", 9_000)] }))[0]!.slice(4)).toEqual(["minus-opening", "판단 못 함"]);
    expect(st(run(ls, "20261202", { opening: null }))[0]!.slice(4)).toEqual(["minus-opening", "판단 못 함"]);
    // 모르는 이월은 그 계정 묶음에만 걸린다.
    expect(st(run([L("20260901", "26200", 5_000, 0)], "20261202", { opening: [op("25300", 9_000)] }))[0]!.slice(4)).toEqual(["minus-old", "물어볼 것"]);
    expect(st(run([L("20260901", "25300", 5_000, 0, "")], "20261202"))[0]!.slice(4)).toEqual(["minus-no-code", "판단 못 함"]);
  });
  it("작년 잔액이 아직 안 넘어온 1월이나 이월 금액을 못 읽은 계정은 판단 못 함: 작년 미지급을 갚은 것을 더 냈다고 묻지 않는다", () => {
    for (const y of [2027, 2028]) {
      const prev = [L(`${y - 1}1210`, "25300", 0, 5_000)], paid = [L(`${y}0105`, "25300", 5_000, 0)], asOf = `${y}0210`;
      const rule = (opening: RawRow[], p: JournalLine[] = prev, ls = paid) => st(run(ls, asOf, { opening, prev: p })).map((x) => x[4]);
      expect(rule([op("25300", 0)])).toEqual(["minus-opening"]);
      expect(rule([op("10300", 9_000)])).toEqual(["minus-opening"]);
      expect(rule([op("25300", 5_000, "7")])).toEqual([]);   // 넘어왔으면 갚아서 0
      // 한 묶음의 다른 계정은 넘어왔어도 이 계정이 안 넘어왔으면 모른다.
      expect(rule([op("25100", 300, "8"), op("25300", 0)], [...prev, L(`${y - 1}1201`, "25100", 0, 300, "8")])).toEqual(["minus-opening"]);
      // 작년에 다 갚아 0으로 끝난 계정은 넘어올 것이 없다.
      expect(rule([op("25300", 0)], [...prev, L(`${y - 1}1220`, "25300", 5_000, 0)])).toEqual(["minus-old"]);
    }
    const ls = [L("20260901", "25300", 5_000, 0)], rule = (opening: RawRow[]) => st(run(ls, "20261202", { opening }))[0]![4];
    expect(rule([{ ...op("25300", 0), mn_amt: "모름" }])).toBe("minus-opening");
    expect(rule([op("25100", 700), op("25300", -700)])).toBe("minus-opening");   // 모르는 몫끼리 상쇄돼도 모르는 것
  });
  it("거래처별로 안 나뉜 이월이 마이너스면 전표가 하나도 없어도 판단 못 함으로 남긴다(말없이 빼지 않음)", () => {
    const r = (opening: RawRow[]) => run([], "20270105", { opening }).map((x) => [x.account, x.amount, x.v.rule, x.v.state]);
    expect(r([op("25300", -5_000)])).toEqual([["미지급금", 5_000, "minus-opening", "판단 못 함"]]);
    expect(r([op("25100", 9_000), op("25300", -5_000)])).toEqual([["미지급금", 5_000, "minus-opening", "판단 못 함"]]);
    expect(r([op("25300", 5_000), op("26200", 0)])).toEqual([]);
  });
  it("작년부터 마이너스였으면 작년 전표에서 시작한 날을 찾는다(해가 바뀌어도 날수가 0부터 다시 시작하지 않음)", () => {
    for (const y of [2027, 2028, 2030]) {
      const o = { opening: [op("25300", -5_000, "7")] }, asOf = `${y}0105`;
      expect(st(run([], asOf, { ...o, prev: [L(`${y - 1}1110`, "25300", 5_000, 0)] }))).toEqual([["미지급금", "7", 5_000, `${y - 1}1110`, "minus-old", "물어볼 것"]]);
      expect(st(run([], asOf, { ...o, prev: [L(`${y - 1}1220`, "25300", 5_000, 0)] }))[0]!.slice(3)).toEqual([`${y - 1}1220`, "minus-young", "지켜보는 중"]);
      // 작년 초에 이미 마이너스였으면 작년 첫날부터, 작년 분개장이 없으면 올해 첫날부터(적어도 그만큼).
      expect(run([], asOf, { ...o, prev: [L(`${y - 1}0301`, "25300", 100, 100)] })[0]!.since).toBe(`${y - 1}0101`);
      expect(run([], asOf, o)[0]!.since).toBe(`${y}0101`);
    }
  });
  it("확인함은 금액과 시작한 날이 그대로인 동안만 맞다", () => {
    const ls = [L("20260901", "25300", 5_000, 0)], { key: k, sig } = run(ls, "20261202")[0]!;
    expect(run(ls, "20261202", { seen: { [k]: { sig } } })[0]!.v).toMatchObject({ rule: "minus-old", state: "끝남" });
    expect(run([...ls, L("20261130", "25300", 1_000, 0)], "20261202", { seen: { [k]: { sig } } })[0]!.v.state).toBe("물어볼 것");
    // 풀렸다가 같은 금액으로 다시 마이너스가 되면 새 일이다.
    expect(run([...ls, L("20260910", "25300", 0, 5_000), L("20261001", "25300", 5_000, 0)], "20261202", { seen: { [k]: { sig } } })[0]!.v.state).toBe("물어볼 것");
  });
});
