// 코덱스 검토 보고 H06(2026-12-16): 같은 원전표에서 나뉜 출금 계획 줄은 고치기 열쇠가 겹치지 않아야 한다.
// 열쇠는 그 줄의 예정일·금액으로 정해 주마다·줄이 빠져도 같고, 원전표가 하나뿐이면 예전 열쇠로도 찾는다.
import { describe, expect, it } from "vitest";
import { planEditKeys } from "./fromCalc";
import { applyEdits, editId } from "./edits";
import type { ReportModel } from "./model";
import { makeSample } from "../mock/sample";

const K = (ref: string | null, date: string, amount: number) => ({ ref, date, amount });
describe("나뉜 출금 계획의 고치기 열쇠", () => {
  it("원전표가 하나뿐이면 예전 열쇠(plan:원전표), 나뉜 열쇠도 함께 찾음", () => {
    expect(planEditKeys([K("A", "20270108", 30), K("B", "20270108", 70), K(null, "20270108", 5)])).toEqual([
      { key: "plan:A", alt: "plan:A|20270108|30" }, { key: "plan:B", alt: "plan:B|20270108|70" }, { key: null, alt: null }]);
  });
  it("같은 원전표가 여럿이면 예정일·금액으로 가른다(목록 순서와 무관)", () => {
    const a = planEditKeys([K("A", "20270108", 30), K("A", "20270115", 70), K("A", "20270108", 30)]).map((x) => x.key);
    expect(a).toEqual(["plan:A|20270108|30", "plan:A|20270115|70", "plan:A|20270108|30|2"]);
    expect(a[0]!.includes("|")).toBe(true);
    expect(planEditKeys([K("A", "20270115", 70), K("A", "20270108", 30)]).map((x) => x.key)).toEqual(["plan:A|20270115|70", "plan:A|20270108|30"]);
    expect(planEditKeys([K("A", "20270108", 30), K("A", "20270108", 70)]).every((x) => x.alt === null)).toBe(true);   // 옛 열쇠로 모든 줄을 바꾸지 않음
  });
  it("남은 미수까지 줄인 입금 줄도 원래 금액의 열쇠를 쓴다(일부가 들어와도 고친 값이 남는다)", () => {
    const rows = (amount: number, billed?: number) => planEditKeys([{ ...K("A", "20270108", amount), billed }, K("A", "20270115", 70)]);
    expect(rows(20, 30)).toEqual(rows(30));
  });
  it("다른 주에 나뉜 같은 원전표는 주마다 다른 열쇠", () => {
    const w1 = planEditKeys([K("A", "20270108", 30)]), w2 = planEditKeys([K("A", "20270115", 70)]);
    expect(w1[0]!.alt).not.toBe(w2[0]!.alt);
  });
  const model = (rows: { key: string | null; keyAlt: string | null; amount: number }[], y: number) =>
    ({ ...makeSample(), asOf: `${y}-01-08`, payouts: rows.map((r, i) => ({ id: `p${i}`, client: "가", amount: r.amount, key: r.key, keyAlt: r.keyAlt, pick: "", request: null, checked: true, item: "", itemName: "" })) }) as ReportModel;
  const ed = (k: string, v: number, y: number) => ({ [editId("pay", k, "amount")]: { kind: "pay", key: k, field: "amount", value: v, orig: 30, at: `${y}-01-08T00:00:00Z` } }) as never;
  it.each([2027, 2030])("한 줄만 고치면 그 줄만 바뀐다(%i년)", (y) => {
    const ks = planEditKeys([K("A", `${y}0108`, 30), K("A", `${y}0108`, 70)]);
    const out = applyEdits(model(ks.map((k, i) => ({ key: k.key, keyAlt: k.alt, amount: [30, 70][i]! })), y), ed(ks[0]!.key!, 40, y));
    expect(out.payouts.reduce((s, p) => s + p.amount, 0)).toBe(110);
  });
  it.each([2027, 2030])("나뉜 줄 하나가 빠져 하나만 남아도 고친 값이 따라온다(%i년)", (y) => {
    const before = planEditKeys([K("A", `${y}0108`, 30), K("A", `${y}0108`, 70)]);
    const after = planEditKeys([K("A", `${y}0108`, 30)]);
    const out = applyEdits(model([{ key: after[0]!.key, keyAlt: after[0]!.alt, amount: 30 }], y), ed(before[0]!.key!, 40, y));
    expect(out.payouts[0]!.amount).toBe(40);
  });
});

describe("고친 값 상태", () => {
  it("다른 열쇠로 고친 값도 「자료에 없음」이 아니다, 옛 열쇠만 남은 나뉜 줄은 「자료에 없음」으로 알린다", async () => {
    const { editStatus } = await import("./edits");
    const ks = planEditKeys([{ ref: "A", date: "20270108", amount: 30 }]);
    const m = { ...makeSample(), payouts: [{ id: "p0", client: "가", amount: 30, key: ks[0]!.key, keyAlt: ks[0]!.alt, pick: "", request: null, checked: true, item: "", itemName: "" }] } as ReportModel;
    const e = (k: string) => ({ [editId("pay", k, "amount")]: { kind: "pay", key: k, field: "amount", value: 40, orig: 30, at: "" } }) as never;
    expect(editStatus(m, e("plan:A|20270108|30"))[0]!.state).toBe("적용");
    const split = planEditKeys([{ ref: "A", date: "20270108", amount: 30 }, { ref: "A", date: "20270115", amount: 70 }]);
    const m2 = { ...m, payouts: split.map((k, i) => ({ ...m.payouts[0]!, id: `p${i}`, key: k.key, keyAlt: k.alt })) } as ReportModel;
    expect(editStatus(m2, e("plan:A"))[0]!.state).toBe("자료에 없음");
  });
});
