import { describe, it, expect } from "vitest";
import { emptyWorklog, type Entry, type Todo, type Worklog } from "./model";
import { fillFresh, fillWorklog } from "./fill";

const e = (id: string, text: string, more: Partial<Entry> = {}) => ({ id, date: "2026-12-01", text, qty: [], createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", ...more }) as unknown as Entry;
const t = (id: string, more: Partial<Todo> = {}) => ({ id, text: id, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", ...more }) as unknown as Todo;
const wl = (more: Partial<Worklog>): Worklog => ({ ...emptyWorklog(), ...more });

describe("백업의 업무일지로 채우기(사용자 카드 2026-12-29)", () => {
  it("없는 일지만 더하고, 지금 있는 글은 백업 쪽 시각이 더 늦어도 바꾸지 않는다", () => {
    const now = wl({ entries: [e("a", "지금 글")] });
    const r = fillWorklog(now, wl({ entries: [e("a", "백업 글", { updatedAt: "2027-01-01T00:00:00Z" }), e("b", "빠졌던 일지")], todos: [t("할 일")] }));
    expect(r.wl.entries.map((x) => [x.id, x.text])).toEqual([["a", "지금 글"], ["b", "빠졌던 일지"]]);
    expect(r.wl.todos.map((x) => x.id)).toEqual(["할 일"]);
    expect(r.added).toBe(2);
  });
  it("본인이 지운 일지는 되살리지 않고, 백업에서 지워져 있던 것은 세지 않는다", () => {
    const r = fillWorklog(wl({ entries: [e("a", "x", { deleted: true })] }), wl({ entries: [e("a", "x"), e("c", "y", { deleted: true })] }));
    expect(r.wl.entries.find((x) => x.id === "a")!.deleted).toBe(true);
    expect(r.added).toBe(0);
  });
  it("작성·수신 이름, 결산 소요일, 고친 분야는 비어 있을 때만 채운다", () => {
    const paper = (name: string) => ({ from: { name, at: "2026-12-01T00:00:00Z" } }) as unknown as Worklog["paper"];
    const back = wl({ paper: paper("옛 이름"), months: { "2026-10": { closeDays: 5, updatedAt: "2027-01-01T00:00:00Z" }, "2026-11": { closeDays: 7, updatedAt: "2026-12-01T00:00:00Z" } } });
    const r = fillWorklog(wl({ paper: paper("지금 이름"), months: { "2026-10": { closeDays: 3, updatedAt: "2026-11-01T00:00:00Z" } } }), back);
    expect(r.wl.paper).toEqual(paper("지금 이름"));
    expect([r.wl.months!["2026-10"]!.closeDays, r.wl.months!["2026-11"]!.closeDays]).toEqual([3, 7]);
    expect(fillWorklog(emptyWorklog(), back).wl.paper).toEqual(paper("옛 이름"));
  });
  it("본인이 비운 결산 소요일은 되살리지 않고, 일지 밖의 값만 채웠으면 그렇다고 알린다", () => {
    const months = (closeDays?: number) => ({ "2026-11": { ...(closeDays === undefined ? {} : { closeDays }), updatedAt: "2026-12-01T00:00:00Z" } });
    expect(fillWorklog(wl({ months: months() }), wl({ months: months(7) })).wl.months!["2026-11"]!.closeDays).toBeUndefined();
    expect(fillWorklog(emptyWorklog(), wl({ months: months(7) }))).toMatchObject({ added: 0, rest: true });
    expect(fillWorklog(emptyWorklog(), wl({ entries: [e("a", "x")] }))).toMatchObject({ added: 1, rest: false });
  });
  it("채울 것이 없으면 같은 일지를 그대로 돌려준다(저장하지 않게)", () => {
    const now = wl({ entries: [e("a", "x")] });
    expect(fillWorklog(now, wl({ entries: [e("a", "y")] })).wl).toBe(now);
  });
  it("되돌리는 때 서버의 일지를 새로 받지 못하면(예전에 읽은 적이 있어도) 옛 사본에 채워 저장하지 않는다", async () => {
    const saved: Worklog[] = [], back = wl({ entries: [e("a", "백업 글")] });
    const run = (fresh: boolean, now: Worklog) => fillFresh(back, { pull: async () => ({ wl: now, fresh }), save: async (w) => { saved.push(w); }, show: () => undefined, behind: () => false });
    expect(await run(false, emptyWorklog())).toBeNull(); expect(saved).toEqual([]);
    expect(await run(true, emptyWorklog())).toEqual({ added: 1, rest: false, sent: true }); expect(saved).toHaveLength(1);
    expect(await run(true, wl({ entries: [e("a", "다른 PC 글")] }))).toMatchObject({ added: 0 }); expect(saved).toHaveLength(1);
  });
});
