// 중복 의심 전표를 카드사 승인 내역으로 확인(판단 구조 4단계, 사용자 카드 2026-12-25 「시스템이 끝냄」): 같은 거래처·날짜·금액 승인이 전표 수만큼 있으면 끝냄.
import { describe, expect, it } from "vitest";
import { duplicateLines, duplicateVouchers, dupKey } from "./dupvouchers";
import type { CardUse } from "./recurring";
import { line } from "./testdata";
import { REOPENED } from "./judge";

const V = (no: string, o: { date?: string; amt?: number; project?: string; by?: string; card?: string } = {}) => { const amt = o.amt ?? 100, date = o.date ?? "20261105", project = o.project ?? "";
  return [{ ...line(date, no, "83100", amt, 0), tradeCode: "0007", tradeName: "가게", project }, { ...line(date, no, o.by ?? "26200", 0, amt), tradeCode: o.card ?? "900", tradeName: "카드", project }]; };
const use = (o: Partial<CardUse> = {}): CardUse => ({ date: "20261105", card: "900", shop: "7", shopName: "가게", acct: "83100", acctName: "", state: "4", amount: 100, cost: false, ...o });
const run = (ls: ReturnType<typeof V>, cards: CardUse[] | null, seen = {}) => duplicateVouchers(ls, "20260101", "20261130", seen, cards);
const rules = (ls: ReturnType<typeof V>, cards: CardUse[] | null, seen = {}) => run(ls, cards, seen).all.map((g) => [g.v.rule, g.v.state]);
const two = [...V("1"), ...V("2")];

describe("중복 의심 전표와 카드 승인", () => {
  it("승인이 전표 수만큼 있으면 끝내고 까닭을 남긴다. 프로젝트 차이의 중복 단서에서도 빠진다", () => {
    expect(rules(two, [use(), use()])).toEqual([["dup-card", "끝남"]]);
    const r = run(two, [use(), use()]);
    expect(r.groups).toEqual([]); expect(r.check.status).toBe("ok"); expect(r.all[0]!.v.why).toContain("승인 2건");
    expect(duplicateLines(two, {}, [use(), use()]).size).toBe(0);
  });
  it("승인이 모자라거나 자료가 없으면 지금처럼 묻는다", () => {
    for (const c of [null, [], [use()], [use(), use({ date: "20261104" })], [use(), use({ amount: 99 })], [use(), use({ shop: "8" })], [use(), use({ shop: "" })]]) {
      expect(rules(two, c)).toEqual([["dup", "물어볼 것"]]); expect(duplicateLines(two, {}, c).size).toBe(2); }
  });
  it("그 전표의 카드로 쓴 것이고 장부에 반영된 승인만 센다", () => {
    for (const o of [{ card: "901" }, { card: "" }, { state: "1" }, { state: "5" }, { state: "3" }, { state: "6" }]) expect(rules(two, [use(), use(o)])).toEqual([["dup", "물어볼 것"]]);
    expect(rules(two, [use(), use({ state: "2" })])).toEqual([["dup-card", "끝남"]]);
  });
  it("취소는 전표상태와 상관없이 빼고, 가맹점 코드가 빈 취소도 뺀다. 다른 카드의 취소는 상관없다", () => {
    for (const o of [{ state: "3" }, { state: "6" }, { state: "1" }, { shop: "" }]) expect(rules(two, [use(), use(), use({ date: "20261110", amount: -100, ...o })])).toEqual([["dup", "물어볼 것"]]);
    expect(rules(two, [use(), use(), use({ date: "20261110", amount: -100, card: "901" })])).toEqual([["dup-card", "끝남"]]);
  });
  it("다른 카드로 낸 같은 날·금액 전표는 이 카드의 승인을 쓰지 않는다", () => {
    const other = [...two, ...V("3", { project: "[W][P2] 행사", card: "901" })];
    expect(rules(other, [use(), use()])).toEqual([["dup-card", "끝남"]]);
  });
  it("취소된 승인은 그만큼 뺀다(뒤에 취소돼도, 취소보다 먼저 쓴 것만)", () => {
    expect(rules(two, [use(), use(), use({ date: "20261110", amount: -100 })])).toEqual([["dup", "물어볼 것"]]);
    expect(rules(two, [use(), use(), use({ date: "20261101", amount: -100 })])).toEqual([["dup-card", "끝남"]]);
  });
  it("같은 날·거래처·금액의 다른 전표(다른 프로젝트)가 쓰는 승인은 나눠 쓰지 않는다", () => {
    const other = [...two, ...V("3", { project: "[W][P2] 행사" })];
    expect(rules(other, [use(), use()])).toEqual([["dup", "물어볼 것"]]);
    expect(rules(other, [use(), use(), use()])).toEqual([["dup-card", "끝남"]]);
  });
  it("카드로 낸 전표가 아니면 카드 승인으로 끝내지 않는다", () => {
    expect(rules([...V("1", { by: "25300" }), ...V("2", { by: "25300" })], [use(), use()])).toEqual([["dup", "물어볼 것"]]);
  });
  it("일부만 카드로 낸 전표는 승인 금액과 견줄 수 없어 묻는다. 카드 대금 줄이 나뉘어도 합이 전표 금액이면 끝낸다", () => {
    const split = (no: string, second: string) => { const [cost, pay] = V(no) as [ReturnType<typeof V>[0], ReturnType<typeof V>[0]]; return [cost, { ...pay, credit: 50 }, { ...pay, account: second, credit: 50 }]; };
    expect(rules([...split("1", "10300"), ...split("2", "10300")], [use(), use()])).toEqual([["dup", "물어볼 것"]]);
    expect(rules([...split("1", "26200"), ...split("2", "26200")], [use(), use()])).toEqual([["dup-card", "끝남"]]);
  });
  it("본인이 다시 연 묶음은 묻고, 확인함은 그대로 끝난 것이다", () => {
    const key = dupKey({ date: "20261105", vouchers: ["1", "2"] });
    expect(rules(two, [use(), use()], { [key]: { at: "x", sig: REOPENED } })).toEqual([["dup-reopened", "물어볼 것"]]);
    expect(rules(two, null, { [key]: { at: "x", sig: "100" } })).toEqual([["dup-seen", "끝남"]]);
  });
});
