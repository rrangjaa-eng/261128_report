import { describe, expect, it } from "vitest";
import type { JournalLine } from "./journal";
import { line } from "./testdata";
import { clientChange } from "./clientchange";

const S = (d: string, trade: string, amount: number, name = `거래처${trade}`): JournalLine => ({ ...line(d, d + trade, "40100", 0, amount), tradeCode: trade, tradeName: name });
const prev = [S("20250301", "0000000001", 100), S("20250401", "2", 300)];

describe("clientChange (작년과 올해 매출 거래처)", () => {
  it("거래처 코드로 신규·계속·올해 거래 없음을 가른다(이름이 바뀌어도 같은 곳)", () => {
    const c = clientChange(prev, [S("20260301", "1", 200, "바뀐이름"), S("20260401", "3", 50)], "2026", "20261231")!;
    expect(c.added).toMatchObject({ n: 1, now: 50, before: 0, names: ["거래처3"] });
    expect(c.kept).toMatchObject({ n: 1, now: 200, before: 100, names: ["바뀐이름"] });
    expect(c.gone).toMatchObject({ n: 1, now: 0, before: 300, names: ["거래처2"] });
    expect(c).toMatchObject({ now: 250, before: 400 });
  });
  it("코드 없는 매출은 신규로 세지 않고 따로 남긴다", () => {
    const c = clientChange(prev, [S("20260301", "", 70), S("20260401", "1", 10)], "2026", "20261231")!;
    expect(c.added.n).toBe(0);
    expect(c.rest).toMatchObject({ now: 70, before: 0 });
    expect(c.now).toBe(80);
  });
  it("작년 분개장이 없으면 모두 신규라고 하지 않고 계산하지 않는다", () => expect(clientChange(null, [S("20260301", "1", 1)], "2026", "20261231")).toBeNull());
  it("기간 뒤 매출과 취소돼 0원이 된 거래처는 세지 않는다", () => {
    const c = clientChange(prev, [S("20260301", "3", 50), S("20260302", "3", -50), S("20261201", "4", 9)], "2026", "20261130")!;
    expect(c.added.n).toBe(0);
  });
  it("재작년 분개장도 있으면 묶음은 그대로 두고 재작년 매출만 더하고, 재작년에만 있던 곳은 따로 남긴다", () => {
    const now = [S("20260301", "1", 200), S("20260401", "3", 50)], prev2 = [S("20240301", "1", 10), S("20240401", "3", 20), S("20240501", "9", 40), S("20240601", "", 5)];
    const a = clientChange(prev, now, "2026", "20261231")!, c = clientChange(prev, now, "2026", "20261231", prev2)!;
    expect([c.kept.before2, c.added.before2, c.gone.before2, c.before2]).toEqual([10, 20, 0, 75]);
    expect(c.old).toMatchObject({ n: 1, now: 0, before: 0, before2: 40, names: ["거래처9"] });
    expect(c.rest).toMatchObject({ now: 0, before: 0, before2: 5 });
    expect([c.added.n, c.kept.n, c.gone.n, c.now, c.before]).toEqual([a.added.n, a.kept.n, a.gone.n, a.now, a.before]);
    expect(a.old).toBeUndefined();
  });
  it("묶음마다 거래처별 줄을, 가르지 못한 매출도 줄로 함께 준다, 줄 합 = 묶음 합계", () => {
    const now = [S("20260301", "1", 200), S("20260401", "3", 50), S("20260501", "", 7), S("20260601", "5", -4)], c = clientChange([...prev, S("20250601", "5", 9)], now, "2026", "20261231", [S("20240301", "1", 10), S("20240601", "", 5)])!;
    expect(c.kept.rows).toEqual([{ code: "1", name: "거래처1", now: 200, before: 100, before2: 10 }]);
    for (const g of [c.added, c.kept, c.gone, c.old!]) expect([g.rows.length, g.rows.reduce((s, r) => s + r.now, 0), g.rows.reduce((s, r) => s + r.before, 0), g.rows.reduce((s, r) => s + r.before2!, 0)]).toEqual([g.n, g.now, g.before, g.before2]);
    expect(["now", "before", "before2"].map((k) => c.rest.rows.reduce((s, r) => s + (r[k as "now"] ?? 0), 0))).toEqual([c.rest.now, c.rest.before, c.rest.before2]);
  });
});
