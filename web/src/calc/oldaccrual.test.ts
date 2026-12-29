// 작년부터 그대로인 미지급비용(사용자 카드 2026-12-29 「예상에서 빼고 한 번 묻기」). 손자료(실제 금액·이름 아님).
import { describe, expect, it } from "vitest";
import type { JournalLine, RawRow } from "./journal";
import { howText } from "./how";
import { oldAccruals, OLD_PAY_ANSWERS, type OldPayAnswer } from "./oldaccrual";
import { recurringOutflows } from "./recurring";
import { line } from "./testdata";

const L = (d: string, v: string, acct: string, dr: number, cr: number, trade = "", name = ""): JournalLine => ({ ...line(d, v, acct, dr, cr), tradeCode: trade, tradeName: name });
const owe = (d: string, v: number, t = "A1") => [L(d, `o${d}`, "81100", v, 0), L(d, `o${d}`, "26200", 0, v, t, "가상용역")];
const pay = (d: string, v: number, t = "A1") => [L(d, `p${d}`, "26200", v, 0, t, "가상용역"), L(d, `p${d}`, "10300", 0, v)];
const open = (v: number, t = "A1"): RawRow[] => [{ cd_acctit: "26200", cd_trade: t, nm_trade: "가상용역", mn_amt: v }];
/** 매달 80만 원 세우고 그대로 냄. 이월 50만 원은 한 번도 안 줄어듦. */
const steady = ["08", "09", "10"].flatMap((m) => [...owe(`2026${m}01`, 800_000), ...pay(`2026${m}25`, 800_000)]);
const one = (lines: JournalLine[], o: { asOf?: string; prev?: JournalLine[] | null; open?: RawRow[]; answers?: Record<string, OldPayAnswer> } = {}) =>
  oldAccruals({ lines, prevLines: o.prev ?? null, openingRows: o.open ?? open(500_000), asOf: o.asOf ?? "20261110", answers: o.answers ?? {} }).get("A1")!;
const said = (answer: "pay" | "not", sig: string) => ({ A1: { answer, sig, at: "2026-11-01T00:00:00Z" } });

describe("oldAccruals: 올해 내내 줄지 않은 미지급비용", () => {
  it("올해 잔액이 가장 낮았던 금액이 묵은 몫이다", () => {
    expect(one([...steady, ...owe("20261105", 800_000)])).toMatchObject({ balance: 1_300_000, old: 500_000, left: 800_000, v: { state: "물어볼 것", rule: "old-ask" } });
  });
  it("한 번이라도 다 갚았거나 올해 새로 생긴 미지급은 묵은 몫이 아니다", () => {
    expect(one([...pay("20260110", 500_000), ...steady, ...owe("20261105", 800_000)])).toMatchObject({ old: 0, left: 800_000, v: { rule: "old-none" } });
    expect(one([...steady, ...owe("20261105", 800_000)], { open: [] })).toMatchObject({ old: 0, left: 800_000 });
  });
  it("일부만 갚았으면 남은 만큼만 묵은 몫이다", () => {
    expect(one([...pay("20260110", 200_000), ...steady])).toMatchObject({ balance: 300_000, old: 300_000, left: 0 });
  });
  // 검토 지적(2026-12-29): 잔액이 0이 된 적 없어도 달마다 갚고 새로 쌓이는 거래처는 묵은 것이 아니다.
  it("앞 달 몫을 갚는 날 새 몫이 쌓이면(잔액이 0이 된 적 없음) 묵은 몫이 아니다", () => {
    const months = ["01", "02", "03", "04", "05", "06", "07", "08", "09"].flatMap((m) => [...pay(`2026${m}10`, 3_000_000), ...owe(`2026${m}10`, 3_000_000)]);
    const oct = [...pay("20261010", 3_000_000), ...owe("20261010", 5_000_000)];
    expect(one([...months, ...oct], { open: open(3_000_000) })).toMatchObject({ balance: 5_000_000, old: 0, left: 5_000_000 });
    expect(one([...months, ...oct], { open: open(3_050_000) })).toMatchObject({ old: 3_050_000, v: { rule: "old-ask" } }); // 꼭 같지 않으면 단정하지 않고 묻는다
    // 앞 달 몫을 그날 두 줄로 나눠 갚아도 같다.
    expect(one([...pay("20260110", 1_000_000), ...pay("20260110", 2_000_000), ...owe("20260110", 5_000_000)], { open: open(3_000_000) })).toMatchObject({ balance: 5_000_000, old: 0 });
    // 새 몫이 먼저 쌓이고 며칠 뒤 앞 달 몫을 갚는 거래처도 같다.
    const lag = ["01", "02", "03"].flatMap((m) => [...owe(`2026${m}05`, 3_000_000), ...pay(`2026${m}20`, 3_000_000)]);
    expect(one(lag, { open: open(3_000_000), asOf: "20260430" })).toMatchObject({ balance: 3_000_000, old: 0, left: 3_000_000 });
  });
  it("여러 건을 한 번에 갚아도 그 건들을 갚은 것으로 보고 묵은 몫은 남긴다", () => {
    const two = [...owe("20260801", 400_000), ...owe("20260802", 400_000), ...pay("20260825", 800_000)];
    expect(one(two)).toMatchObject({ balance: 500_000, old: 500_000 });
  });
  // 실제 장부 모양: 세운 날 여러 사람에게 나눠 준다(한 줄 대 여러 줄). 그 지급이 이월 잔액을 갚은 것으로 읽히면 안 된다.
  it("세운 날 여러 번에 나눠 갚는 거래처의 이월 잔액은 묵은 몫으로 남는다", () => {
    const split = ["03", "06", "09"].flatMap((m) => [...pay(`2026${m}13`, 300_000), ...pay(`2026${m}13`, 450_000), ...pay(`2026${m}13`, 50_000), ...owe(`2026${m}13`, 800_000)]);
    expect(one(split)).toMatchObject({ balance: 500_000, old: 500_000, left: 0 });
    expect(one([...split, ...pay("20261013", 120_000)])).toMatchObject({ balance: 380_000, old: 380_000 });
  });
  it("1만 원이 안 되는 끝전은 묻지 않고 그대로 센다", () => {
    expect(one(steady, { open: open(9_999) })).toMatchObject({ old: 0, left: 9_999, v: { rule: "old-none" } });
  });
  it("답: 줄 금액이면 다시 넣고, 아니면 뺀 채 묻지 않는다. 금액이 바뀌면 다시 묻는다", () => {
    expect(one(steady, { answers: said("pay", "500000") })).toMatchObject({ old: 500_000, left: 500_000, v: { state: "끝남", rule: "old-pay" } });
    expect(one(steady, { answers: said("not", "500000") })).toMatchObject({ old: 500_000, left: 0, v: { state: "끝남", rule: "old-not" } });
    expect(one(steady, { answers: said("pay", "400000") })).toMatchObject({ left: 0, v: { rule: "old-ask" } });
  });
  it("새해 석 달 동안은 작년 장부까지 90일을 본다: 12월에 생긴 미지급은 묵은 것이 아니다", () => {
    const prev = [...pay("20261015", 500_000), ...owe("20261230", 500_000)];
    expect(one([], { asOf: "20270105", prev })).toMatchObject({ balance: 500_000, old: 0, left: 500_000 });
    expect(one([], { asOf: "20270105", prev: owe("20260301", 500_000) })).toMatchObject({ old: 500_000, left: 0, v: { rule: "old-ask" } });
  });
  it("새해 초에 작년 장부가 없거나 90일을 못 채우면 묵었다고 하지 않는다", () => {
    for (const prev of [null, owe("20261201", 500_000)]) expect(one([], { asOf: "20270105", prev })).toMatchObject({ old: 0, left: 500_000, v: { state: "판단 못 함", rule: "old-unknown" } });
  });
  it("답 글자", () => { expect(OLD_PAY_ANSWERS).toEqual({ pay: "줄 금액", not: "줄 금액 아님" }); });
});

describe("자금 예상: 작년부터 그대로인 미지급비용은 답하기 전까지 출금 예상에서 뺀다", () => {
  const run = (answers: Record<string, OldPayAnswer> = {}) => recurringOutflows([...steady, ...owe("20261105", 900_000)], [], "20261110", "20261231", [], open(500_000), null, answers);
  const first = (r: ReturnType<typeof run>) => r.events.filter((e) => e.id.includes("acc:A1"));
  it("첫 지급 = 잔액 − 묵은 금액, 계산 근거에 뺀 까닭", () => {
    const r = run();
    expect(first(r).map((e) => e.amount)).toEqual([900_000, 800_000]);
    expect(howText(first(r)[0]!.how)).toContain("− 작년부터 그대로인 금액 500,000원");
    expect(r.old.map((x) => x.tradeCode)).toEqual(["A1"]);
  });
  it("줄 금액이라고 답하면 다시 확정 출금에 들어간다", () => {
    expect(first(run(said("pay", "500000")))[0]!.amount).toBe(1_400_000);
  });
  it("묵은 금액만 남았으면 직전 달 실제로 본다(매주 묵은 금액이 되풀이되지 않게)", () => {
    const r = recurringOutflows(steady, [], "20261110", "20261231", [], open(500_000));
    expect(first(r).map((e) => e.amount)).toEqual([800_000, 800_000]);
  });
  it("예상에 안 들어가는 거래처의 묵은 금액은 묻지 않는다", () => {
    expect(recurringOutflows(steady, [], "20261110", "20261231", [], [...open(500_000), ...open(700_000, "B1")]).old.map((x) => x.tradeCode)).toEqual(["A1"]);
  });
});
