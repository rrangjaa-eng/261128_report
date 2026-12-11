import { describe, expect, it } from "vitest";
import { emptyWorklog, type Case, type Entry, type Worklog } from "./model";
import { importWorklog, IMPORT_MAX } from "./importFile";

const e = (id: string, o: Partial<Entry> = {}): Entry => ({ id, date: "2026-03-02", area: "기타", text: id, qty: [], caseId: null, createdAt: "t1", updatedAt: "t1", ...o });
const c = (id: string): Case => ({ id, title: id, area: "기타", createdAt: "t1", updatedAt: "t1" });

describe("업무일지 파일 가져오기(테스트 자료)", () => {
  it("새 id만 더하고 이미 있는 항목은 덮어쓰지 않는다(나중 시각이어도)", () => {
    const cur: Worklog = { ...emptyWorklog(), entries: [e("a", { text: "내 것" })], cases: [c("k")] };
    const inc = { ...emptyWorklog(), entries: [e("a", { text: "가져온 것", updatedAt: "t9" }), e("imp26-1", { caseId: "imp26-c1" })], cases: [c("k"), c("imp26-c1")] };
    const r = importWorklog(cur, inc, "2026-12-11");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.wl.entries.find((x) => x.id === "a")!.text).toBe("내 것");
    expect(r.wl.entries.map((x) => x.id).sort()).toEqual(["a", "imp26-1"]);
    expect(r.wl.cases.map((x) => x.id).sort()).toEqual(["imp26-c1", "k"]);
    expect(r.added).toEqual({ entries: 1, cases: 1, todos: 0 });
    expect(r.skipped).toBe(2);
  });
  it("지운 표시가 남은 같은 id도 되살리지 않는다", () => {
    const cur: Worklog = { ...emptyWorklog(), entries: [e("imp26-1", { deleted: true })] };
    const r = importWorklog(cur, { ...emptyWorklog(), entries: [e("imp26-1")] }, "2026-12-11");
    expect(r.ok && r.wl.entries[0]!.deleted).toBe(true);
  });
  it("일지 모양이 아니면 아무것도 넣지 않는다", () => {
    expect(importWorklog(emptyWorklog(), { entries: [] }, "2026-12-11").ok).toBe(false);
  });
  it("칸 검사에 걸린 일지와 없는 사안을 가리키는 일지는 빼고 까닭을 센다", () => {
    const inc = { ...emptyWorklog(), entries: [e("x1", { text: " " }), e("x2", { caseId: "없는 사안" }), e("x3")] };
    const r = importWorklog(emptyWorklog(), inc, "2026-12-11");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.wl.entries.map((x) => x.id)).toEqual(["x3"]);
    expect(r.bad.map((b) => b.id)).toEqual(["x1", "x2"]);
  });
  it("합친 크기가 5MB를 넘으면 넣지 않는다", () => {
    const big = "가".repeat(2_000_000);
    const r = importWorklog(emptyWorklog(), { ...emptyWorklog(), entries: [e("b1", { text: big }), e("b2", { text: big })] }, "2026-12-11");
    expect(r.ok).toBe(false);
    expect(IMPORT_MAX).toBe(5 * 1024 * 1024);
  });
  it("가져온 파일의 보고서·사이트 기록 등 다른 칸은 건드리지 않는다", () => {
    const cur: Worklog = { ...emptyWorklog(), dismissed: ["d"] };
    const r = importWorklog(cur, { ...emptyWorklog(), dismissed: ["z"], reports: [] }, "2026-12-11");
    expect(r.ok && r.wl.dismissed).toEqual(["d"]);
  });
});
