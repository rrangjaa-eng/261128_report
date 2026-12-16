// 코덱스 검토 보고 H06(2026-12-16): 같은 원전표에서 나뉜 출금 계획 줄은 고치기 열쇠가 겹치지 않아야 한다.
import { describe, expect, it } from "vitest";
import { planEditKeys } from "./fromCalc";
import { applyEdits, editId } from "./edits";
import type { ReportModel } from "./model";
import { makeSample } from "../mock/sample";

describe("나뉜 출금 계획의 고치기 열쇠", () => {
  it("원전표가 하나뿐이면 예전 열쇠(plan:원전표) 그대로", () => {
    expect(planEditKeys([{ ref: "A", amount: 30 }, { ref: "B", amount: 70 }, { ref: null, amount: 5 }])).toEqual(["plan:A", "plan:B", null]);
  });
  it("같은 원전표가 여럿이면 금액·차례로 가른다", () => {
    expect(planEditKeys([{ ref: "A", amount: 30 }, { ref: "A", amount: 70 }, { ref: "A", amount: 30 }])).toEqual(["plan:A|30|1", "plan:A|70|1", "plan:A|30|2"]);
  });
  it.each([2027, 2030])("한 줄만 고치면 그 줄만 바뀐다(%i년)", (y) => {
    const keys = planEditKeys([{ ref: "A", amount: 30 }, { ref: "A", amount: 70 }]);
    const m = { ...makeSample(), payouts: [30, 70].map((amount, i) => ({ id: `p${i}`, client: "가", amount, key: keys[i], pick: "", request: null, checked: true, item: "", itemName: "" })) } as ReportModel;
    const k = keys[0]!;
    const out = applyEdits({ ...m, asOf: `${y}-01-08` } as ReportModel, { [editId("pay", k, "amount")]: { kind: "pay", key: k, field: "amount", value: 40, orig: 30, at: `${y}-01-08T00:00:00Z` } } as never);
    expect(out.payouts.reduce((s, p) => s + p.amount, 0)).toBe(110);
  });
});
