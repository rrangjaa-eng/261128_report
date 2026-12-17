import { describe, it, expect } from "vitest";
import { pruneNames, makeHistoryPrune } from "../historyprune.mjs";

// 기록 정리(연도 넘어갈 때 점검 「바」 #31, 사용자 카드 2026-12-17 「90일 지난 건 달마다 하나만」).
const h = (s) => `history/${s}.json.gz`;
// 목록 항목: 이름과 버킷이 적은 마지막 고친 시각(updated). -edits 는 그날 내내 덮어써 그날 마지막 저장 시각을 갖는다.
const at = (n, updated) => ({ name: n, updated: updated ?? `${n.slice(8, 18)}T${(/T(\d{2}-\d{2}-\d{2})/.exec(n)?.[1] ?? "00-00-00").replace(/-/g, ":")}Z` });
const E = (ns) => ns.map((n) => at(n));

describe("지울 기록 고르기", () => {
  const names = [
    h("2026-11-30T10-00-00"), h("2026-11-30T16-35-01"), h("2026-11-30-edits"),
    h("2026-12-01T09-00-00"), h("2026-12-15-edits"), h("2026-12-31T23-00-00"),
    h("2027-01-02T08-00-00"), h("2027-03-20T08-00-00"),
  ];
  it("90일 지난 기록은 달마다 마지막 하나만 남기고 나머지를 지운다", () => {
    expect(pruneNames(E(names), "2027-04-10", { ingested: h("2027-03-20T08-00-00") })).toEqual([
      h("2026-11-30-edits"), h("2026-11-30T10-00-00"), h("2026-12-01T09-00-00"), h("2026-12-15-edits"),
    ]);
  });
  it("90일 안의 기록은 그대로(오늘 − 90일 날짜부터 남김)", () => {
    const ing = { ingested: h("2027-03-20T08-00-00") };
    expect(pruneNames(E(names), "2027-02-28", ing)).toEqual([]);
    expect(pruneNames(E(names), "2027-03-01", ing)).toEqual([h("2026-11-30-edits"), h("2026-11-30T10-00-00")]);
    expect(pruneNames(E(names), "2027-03-31", ing)).toEqual([h("2026-11-30-edits"), h("2026-11-30T10-00-00"), h("2026-12-01T09-00-00")]);
  });
  it("그달 마지막 저장이 -edits 면(마지막 수집 뒤에 정한 값만 바꿈) -edits 를 남긴다", () => {
    const es = [at(h("2026-11-30T09-00-00"), "2026-11-30T00:00:00Z"), at(h("2026-11-30-edits"), "2026-11-30T14:00:00Z")];
    expect(pruneNames(es, "2027-04-10", { ingested: h("2027-03-20T08-00-00") })).toEqual([h("2026-11-30T09-00-00")]);
  });
  it("고친 시각을 모르는 기록이 있는 달은 지우지 않는다", () => {
    const es = [at(h("2026-11-01T09-00-00")), { name: h("2026-11-02T09-00-00") }, at(h("2026-12-01T09-00-00")), at(h("2026-12-02T09-00-00"))];
    expect(pruneNames(es, "2027-04-10", { ingested: h("2027-03-20T08-00-00") })).toEqual([h("2026-12-01T09-00-00")]);
  });
  it("자금계획 줄 기록(planlog)이 아직 읽지 않은 기록은 지우지 않는다", () => {
    expect(pruneNames(E(names), "2027-04-10", { ingested: h("2026-11-30T10-00-00") })).toEqual([h("2026-11-30-edits"), h("2026-11-30T10-00-00")]);
    expect(pruneNames(E(names), "2027-04-10", { ingested: "" })).toEqual([]);
  });
  it("모양이 다른 이름은 건드리지 않는다", () => {
    expect(pruneNames(E([h("2026-01-01T00-00-00"), "history/note.txt", h("2026-01-02T00-00-00")]), "2030-01-01", { ingested: h("2029-12-31T00-00-00") })).toEqual([h("2026-01-01T00-00-00")]);
  });
  for (const y of [2027, 2028, 2029, 2030]) {
    it(`${y}년 3월 1일: 90일 전(윤년 포함)을 날짜로 센다`, () => {
      const d = new Date(Date.UTC(y, 2, 1) - 90 * 86_400_000).toISOString().slice(0, 10);   // 이날부터는 남김
      const prev = new Date(Date.UTC(y, 2, 1) - 91 * 86_400_000).toISOString().slice(0, 10);
      const ns = [h(`${prev}T01-00-00`), h(`${prev}T02-00-00`), h(`${d}T01-00-00`), h(`${d}T02-00-00`)];
      expect(pruneNames(E(ns), `${y}-03-01`, { ingested: ns[3] })).toEqual([h(`${prev}T01-00-00`)]);
    });
  }
});

describe("기록 정리 실행", () => {
  const fake = (names) => {
    const calls = [];
    const fetchFn = async (url, opt = {}) => {
      calls.push(`${opt.method ?? "GET"} ${decodeURIComponent(url)}`);
      if ((opt.method ?? "GET") === "GET") return { ok: true, status: 200, json: async () => ({ items: names.map((name) => at(name)) }) };
      return { ok: true, status: 204 };
    };
    return { calls, fetchFn };
  };
  const names = [h("2026-01-05T00-00-00"), h("2026-01-20T00-00-00"), h("2026-12-01T00-00-00")];
  it("고른 기록만 지우고, 하루 한 번만 돈다", async () => {
    const f = fake(names);
    let t = Date.parse("2026-12-17T00:00:00Z");
    const p = makeHistoryPrune({ bucket: "bk", token: async () => "t", fetchFn: f.fetchFn, now: () => new Date(t), ingested: async () => h("2026-12-01T00-00-00") });
    expect(await p.run()).toEqual({ deleted: 1 });
    expect(f.calls.filter((c) => c.startsWith("DELETE"))).toEqual([`DELETE https://storage.googleapis.com/storage/v1/b/bk/o/${h("2026-01-05T00-00-00")}`]);
    expect(await p.run()).toEqual({ deleted: 0, skipped: true });
    t += 25 * 3600 * 1000;
    expect((await p.run()).skipped).toBeUndefined();
  });
  it("지우다 실패하면 멈추고 다음 저장 때 다시 한다(같은 날이어도)", async () => {
    let fail = true;
    const fetchFn = async (url, opt = {}) => (opt.method === "DELETE" ? (fail ? { ok: false, status: 503 } : { ok: true, status: 204 }) : { ok: true, status: 200, json: async () => ({ items: names.map((n) => at(n)) }) });
    const p = makeHistoryPrune({ bucket: "bk", token: async () => "t", fetchFn, now: () => new Date("2026-12-17T00:00:00Z"), ingested: async () => h("2026-12-01T00-00-00") });
    await expect(p.run()).rejects.toThrow("503");
    fail = false;
    expect(await p.run()).toEqual({ deleted: 1 });
  });
  it("자금계획 기록을 못 읽으면 아무것도 지우지 않는다", async () => {
    const f = fake(names);
    const p = makeHistoryPrune({ bucket: "bk", token: async () => "t", fetchFn: f.fetchFn, now: () => new Date("2026-12-17T00:00:00Z"), ingested: async () => { throw new Error("x"); } });
    expect((await p.run()).deleted).toBe(0);
    expect(f.calls.some((c) => c.startsWith("DELETE"))).toBe(false);
  });
});
