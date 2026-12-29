// 「이번 보고에서 빼기」는 뺀 그 보고(주간 = 그 지급 주, 월간·연간 = 그 보고 달)에서만 빠진다(2026-12-29, 다음 보고에서도 말없이 빠지던 문제).
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { applyEdits, editStatus, liveEdits, readEdits, setRow, type Edits } from "./edits";
import { editsBox } from "./editsBox";
import { editForm } from "./reportPage";

const now = new Date("2026-11-30T10:00:00Z");
const model = () => {
  const m = makeSample();
  m.payouts.forEach((p, i) => (p.key = `plan:000000010${i}-202611300${i}`));
  m.overdue.forEach((r, i) => (r.key = `ar:10${i}:jl:${i}`));
  return m;
};
type M = ReturnType<typeof model>;
const nextWeek = (m: M): M => ({ ...m, fourWeeks: { ...m.fourWeeks, payDate: "2027-01-08" } });
const nextMonth = (m: M): M => ({ ...m, lastMonth: { ...m.lastMonth, month: "2099-01" } });
const m = model(), ar = m.overdue[0]!.key!, inv = m.monthSales.invoicesDue[0]!.id, pay = m.payouts[0]!.key!;
const dropped = ([["ar", ar], ["inv", inv], ["pay", pay]] as const).reduce<Edits>((e, [k, key]) => setRow(m, e, k, key, { drop: true }, now), {});
const gone = (x: M, doc: "week" | "month") => { const r = applyEdits(x, dropped, doc);
  return [!r.overdue.some((o) => o.key === ar), !r.monthSales.invoicesDue.some((v) => v.id === inv), r.payouts[0]!.dropped === true]; };

describe("이번 보고에서 빼기", () => {
  it("뺀 주의 주간 보고에서는 빠지고 다음 주에는 다시 들어온다", () => {
    expect(gone(m, "week")).toEqual([true, true, true]);
    expect(gone(nextWeek(m), "week")).toEqual([false, false, false]);
  });
  it("월간 보고는 주가 바뀌어도 그 달 보고에서 빠지고, 다음 달 보고에는 다시 들어온다", () => {
    expect(gone(nextWeek(m), "month")).toEqual([true, true, true]);
    expect(gone(nextMonth(m), "month")).toEqual([false, false, false]);
  });
  it("지난 보고에서 뺀 것은 고친 곳에 세지 않고 따로 보이며, 고치는 창에도 체크가 풀려 있다", () => {
    const n = nextWeek(m), st = editStatus(n, dropped, undefined, "week");
    expect(st.map((x) => x.state)).toEqual(["지난 보고", "지난 보고", "지난 보고"]);
    expect(liveEdits(st)).toEqual([]);
    expect(editsBox(n, st, "")).toContain("지난 보고에서만 뺀 것");
    expect(editForm(n, dropped, "ar", ar, "week")).not.toMatch(/name="drop" checked/);
    expect(editForm(m, dropped, "ar", ar, "week")).toMatch(/name="drop" checked/);
  });
  it("다음 보고에서 다시 빼면 그 보고 기간으로 바뀐다", () => {
    const n = nextWeek(m), again = setRow(n, dropped, "ar", ar, { drop: true }, now);
    expect(gone(n, "month")[0], "한 주 지난 뒤 다른 칸만 저장해도 월간에서 뺀 것은 남는다").toBe(true);
    expect(applyEdits(n, setRow(n, dropped, "ar", ar, { amount: 7, drop: false }, now), "month").overdue.some((o) => o.key === ar)).toBe(false);
    expect(applyEdits(n, again, "week").overdue.some((o) => o.key === ar)).toBe(false);
  });
  it("저장했다 읽어도 기간이 남고, 빼기가 아닌 고친 값은 다음 보고에도 쓴다", () => {
    expect(readEdits(JSON.parse(JSON.stringify(dropped)))).toEqual(dropped);
    const e = setRow(m, {}, "ar", ar, { amount: 5 }, now);
    expect(applyEdits(nextWeek(nextMonth(m)), e, "week").overdue.find((o) => o.key === ar)!.amount).toBe(5);
  });
});
