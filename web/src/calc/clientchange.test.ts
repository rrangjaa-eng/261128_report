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
    expect(c.rest).toEqual({ now: 70, before: 0 });
    expect(c.now).toBe(80);
  });
  it("작년 분개장이 없으면 모두 신규라고 하지 않고 계산하지 않는다", () => expect(clientChange(null, [S("20260301", "1", 1)], "2026", "20261231")).toBeNull());
  it("기간 뒤 매출과 취소돼 0원이 된 거래처는 세지 않는다", () => {
    const c = clientChange(prev, [S("20260301", "3", 50), S("20260302", "3", -50), S("20261201", "4", 9)], "2026", "20261130")!;
    expect(c.added.n).toBe(0);
  });
});
