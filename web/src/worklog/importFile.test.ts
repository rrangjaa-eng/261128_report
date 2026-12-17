import { describe, expect, it } from "vitest";
import { emptyWorklog, type Case, type Entry, type Worklog } from "./model";
import { fixImportedTimes, importWorklog, IMPORT_MAX } from "./importFile";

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
  it("합친 크기가 서버 저장 한도를 넘으면 넣지 않는다(서버와 같은 값인지는 server/test/worklog.test.mjs)", () => {
    // 연도 넘어갈 때 점검 #31: 한 해 약 1MB씩 늘어 5MB 는 몇 해 안에 찬다 → 30MB(백업 압축 본문 한도와 같은 크기)
    expect(IMPORT_MAX).toBe(30 * 1024 * 1024);
    const big = "가".repeat(6_000_000);
    const r = importWorklog(emptyWorklog(), { ...emptyWorklog(), entries: [e("b1", { text: big }), e("b2", { text: big })] }, "2026-12-11");
    expect(r.ok).toBe(false);
  });
  it("가져온 파일의 보고서·사이트 기록 등 다른 칸은 건드리지 않는다", () => {
    const cur: Worklog = { ...emptyWorklog(), dismissed: ["d"] };
    const r = importWorklog(cur, { ...emptyWorklog(), dismissed: ["z"], reports: [] }, "2026-12-11");
    expect(r.ok && r.wl.dismissed).toEqual(["d"]);
  });
});

describe("가져오기 검토 지적(테스트 자료)", () => {
  it("파일 안에서 같은 id가 두 번 나오면 하나만 넣는다", () => {
    const r = importWorklog(emptyWorklog(), { ...emptyWorklog(), entries: [e("d"), e("d")], cases: [c("k"), c("k")] }, "2026-12-11");
    expect(r.ok && [r.wl.entries.length, r.wl.cases.length]).toEqual([1, 1]);
  });
  it("모양이 깨진 줄은 멈추지 않고 빼고 센다", () => {
    const inc = { ...emptyWorklog(), entries: [e("q", { qty: [{} as never] }), e("ok")], todos: [null] };
    const r = importWorklog(emptyWorklog(), inc, "2026-12-11");
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.wl.entries.map((x) => x.id)).toEqual(["ok"]);
    expect(r.bad.length).toBe(2);
  });
  it("없는 사안·넣지 않은 일지를 가리키는 할 일은 넣지 않는다", () => {
    const t = (id: string, o: object) => ({ id, title: id, createdAt: "t1", updatedAt: "t1", ...o });
    const inc = { ...emptyWorklog(), entries: [e("ok")], todos: [t("t1", { caseId: "없음" }), t("t2", { fromEntry: "없는 일지" }), t("t3", { fromEntry: "ok" })] };
    const r = importWorklog(emptyWorklog(), inc, "2026-12-11");
    expect(r.ok && r.wl.todos.map((x) => x.id)).toEqual(["t3"]);
  });
  it("다음 할 일 줄 수는 가져온 할 일이 이미 맡은 줄을 빼고 센다", () => {
    const nx = { what: "할 것", who: "", due: "" };
    const inc = { ...emptyWorklog(), entries: [e("n", { detail: { next: nx, nextMore: [nx] } })], todos: [{ id: "t", title: "할 것", fromEntry: "n", createdAt: "t1", updatedAt: "t1" }] };
    const r = importWorklog(emptyWorklog(), inc, "2026-12-11");
    expect(r.ok && r.nexts).toBe(1);
  });
});

describe("2026 일괄 입력분 작성 시각 바로잡기(테스트 자료)", () => {
  const BAD = "2026-12-11T12:00:00.000Z";
  it("imp26- 일지·사안의 일괄 시각을 일한 날 오전 9시(한국)로, 고친 시각은 그대로 둔다", () => {
    const wl: Worklog = { ...emptyWorklog(),
      entries: [e("imp26-a", { date: "2026-03-02", caseId: "imp26-c", createdAt: BAD, updatedAt: BAD }), e("imp26-b", { date: "2026-02-10", caseId: "imp26-c", createdAt: BAD, updatedAt: BAD }),
        e("imp26-x", { createdAt: "2026-12-11T05:00:00.000Z" }), e("mine", { createdAt: BAD })],
      cases: [{ ...c("imp26-c"), createdAt: BAD, updatedAt: BAD }] };
    const r = fixImportedTimes(wl);
    expect(r.entries.map((x) => x.createdAt)).toEqual(["2026-03-02T00:00:00.000Z", "2026-02-10T00:00:00.000Z", "2026-12-11T05:00:00.000Z", BAD]);
    expect(r.entries[0]!.updatedAt).toBe(BAD);
    expect(r.cases[0]!.createdAt).toBe("2026-02-10T00:00:00.000Z");
    expect(fixImportedTimes(r)).toBe(r);   // 두 번째는 바꿀 것 없음
  });
});

describe("2026 일괄 입력분 종료 처리(테스트 자료)", () => {
  const BAD = "2026-12-11T12:00:00.000Z";
  it("손대지 않은 imp26- 일지는 그날 종료(사안 일지도), 사안은 마지막 일지 날 종료. 결과가 있거나 사용자가 고친 것은 그대로", () => {
    const wl: Worklog = { ...emptyWorklog(),
      entries: [e("imp26-a", { date: "2026-03-02", createdAt: BAD, updatedAt: BAD }), e("imp26-b", { date: "2026-02-10", caseId: "imp26-c", createdAt: BAD, updatedAt: BAD }),
        e("imp26-d", { date: "2026-05-01", caseId: "imp26-c", createdAt: BAD, updatedAt: BAD }),
        e("imp26-r", { createdAt: BAD, updatedAt: "2026-12-11T04:00:00.000Z" }), e("imp26-s", { createdAt: BAD, updatedAt: BAD, detail: { result: "됨" } }), e("mine", { createdAt: BAD, updatedAt: BAD })],
      cases: [{ ...c("imp26-c"), createdAt: BAD, updatedAt: BAD }] };
    const r = fixImportedTimes(wl);
    expect(r.entries.map((x) => x.endedOn ?? null)).toEqual(["2026-03-02", "2026-02-10", "2026-05-01", null, null, null]);
    expect(r.cases[0]!.endedOn).toBe("2026-05-01");
    expect(fixImportedTimes(r).entries).toEqual(r.entries);
  });
});
