// 「확인함」은 한 곳(calc/fixes.ts isSeen)에서 금액과 함께 본다(2026-12-25 판단 구조 1단계).
// 예전에는 중복 의심 전표·장부에서 못 찾은 요청이 금액을 보지 않았고, 첫 화면 문장은 확인함을 몰라 점검 목록과 숫자가 갈렸다(미지급 11곳 / 6곳).
import { describe, expect, it } from "vitest";
import { buildOwn } from "./fromCalc";
import { emptyFixes, isSeen, readFixes, setFix, stampSeen, type CheckFixes } from "../calc/fixes";
import { dupKey, duplicateLines, duplicateVouchers } from "../calc/dupvouchers";
import { line } from "../calc/testdata";
import { caps } from "./judge.test.data";
import { stampStored } from "./ownPage";
import { FIXES_KEY } from "../calc/fixes";
import { memoryBackend } from "../localstore";

const at = "2026-12-01T00:00:00Z";
const seen = (key: string, sig?: string, f: CheckFixes = emptyFixes()) => setFix(f, "seen", key, { at, ...(sig ? { sig } : {}) });

describe("확인함은 그때 금액과 함께 기억한다", () => {
  const L = (v: string, acct: string, dr: number, cr: number) => ({ ...line("20261105", v, acct, dr, cr), tradeCode: "7", tradeName: "가" });
  const two = (n: number) => [L("1", "45500", n, 0), L("1", "25300", 0, n), L("2", "45500", n, 0), L("2", "25300", 0, n)];
  const key = dupKey({ date: "20261105", vouchers: ["1", "2"] });
  const open = (n: number, f: CheckFixes) => duplicateVouchers(two(n), "20261101", "20261130", f.seen).groups.length;

  it("중복 의심 전표: 확인한 금액이면 내려가고, 전표 금액이 바뀌면 다시 나온다", () => {
    expect(open(100, seen(key, "100"))).toBe(0);
    expect(open(900, seen(key, "100"))).toBe(1);
  });
  it("프로젝트 차이의 중복 단서도 같은 판정이다", () => {
    expect(duplicateLines(two(100), seen(key, "100").seen).size).toBe(0);
    expect(duplicateLines(two(900), seen(key, "100").seen).size).toBe(2);
  });
  it("금액 없이 저장된 예전 확인함(중복·못 찾은 요청)은 그대로 인정하고, 다른 종류는 인정하지 않는다", () => {
    expect(isSeen(seen(key), key, "100")).toBe(true);
    expect(isSeen(seen("stale:pay:q1"), "stale:pay:q1", "55")).toBe(true);
    expect(isSeen(seen("apnoplan:7"), "apnoplan:7", "55")).toBe(false);
  });
  it("예전 확인함에 지금 금액을 한 번 적어 두면 그 뒤 금액이 바뀔 때 다시 나온다. 이미 금액이 있는 것은 건드리지 않는다", () => {
    const f = seen("stale:pay:q1", "55", seen(key));
    const g = stampSeen(f, { [key]: "100", "stale:pay:q1": "77", "stale:pay:q9": "1" });
    expect(g.seen).toEqual({ [key]: { at, sig: "100" }, "stale:pay:q1": { at, sig: "55" } });
    expect(open(900, readFixes(g))).toBe(1);
    expect(stampSeen(g, { [key]: "900" })).toBe(g);
  });
});

const build = (fixes?: CheckFixes) => buildOwn(caps(), "20261201", { minCash: null, fixes })!;
/** 점검 줄 전부에서 그 앞머리의 확인함 줄 */
const rowsOf = (d: ReturnType<typeof build>, head: string) => d.model.checks.flatMap((c) => c.rows ?? []).filter((r) => String(r._seen ?? "").startsWith(head));
const advOf = (d: ReturnType<typeof build>, ref: string) => d.model.advice.find((a) => a.ref === ref);

describe("첫 화면 문장과 점검 목록이 같은 확인함을 본다", () => {
  it("계획에 없는 미지급: 확인함으로 내린 거래처는 문장의 수와 금액에서도 빠진다", () => {
    const all = rowsOf(build(), "apnoplan:");
    expect(all).toHaveLength(2);
    expect(advOf(build(), "ap")).toMatchObject({ figure: 490, text: expect.stringContaining("2곳(490원)") });
    const b = all.find((r) => r._seen === "apnoplan:2")!, d = build(seen(String(b._seen), String(b._sig)));
    expect(rowsOf(d, "apnoplan:")).toHaveLength(1);
    expect(advOf(d, "ap")).toMatchObject({ figure: 90, text: expect.stringContaining("1곳(90원)") });
    const c = all.find((r) => r._seen === "apnoplan:3")!;
    expect(advOf(build(seen(String(c._seen), String(c._sig), seen(String(b._seen), String(b._sig)))), "ap")).toBeUndefined();
  });
  it("계획에 없는 지급 요청: 확인함으로 내린 건은 문장에서도 빠진다", () => {
    expect(advOf(build(), "req")).toMatchObject({ figure: 180, text: expect.stringContaining("2건") });
    const d = build(seen("notplan:pay:q1", "110"));
    expect(rowsOf(d, "notplan:").map((r) => r._seen)).toEqual(["notplan:pay:q2"]);
    expect(advOf(d, "req")).toMatchObject({ figure: 70, text: expect.stringContaining("1건") });
  });
  it("틀린 점검: 줄을 모두 확인함으로 내려 통과가 된 점검은 「맞지 않습니다」라고 하지 않는다", () => {
    const d0 = build(), bad = d0.model.advice.filter((a) => a.ref.startsWith("chk-") && a.text.includes("맞지 않습니다"));
    expect(bad.length).toBeGreaterThan(0);
    let f = emptyFixes();
    for (const c of d0.model.checks) if (c.status === "fail") for (const r of c.rows ?? []) if (r._seen) f = seen(String(r._seen), String(r._sig), f);
    const d = build(f), ok = new Set(d.model.checks.filter((c) => c.status === "ok").map((c) => c.title));
    for (const a of d.model.advice) for (const t of ok) expect(a.text).not.toContain(`「${t}」`);
  });
});

describe("장부에서 못 찾은 승인 끝난 요청", () => {
  const client = (f?: CheckFixes) => build(f).model.unbooked!.filter((x) => x.approved).map((x) => x.client);
  it("확인한 금액이면 내려가고, 금액이 다르면 다시 나온다", () => {
    expect(client()).toEqual(["X"]);
    expect(rowsOf(build(), "stale:")[0]).toMatchObject({ _sig: "55" });
    expect(client(seen("stale:pay:q3", "55"))).toEqual([]);
    expect(client(seen("stale:pay:q3", "44"))).toEqual(["X"]);
  });
  it("금액 없이 저장된 확인함에 적을 지금 금액을 함께 돌려준다(이미 적힌 것은 빼고)", () => {
    const dup = "dup:20261115:3,4";
    expect(build(seen("stale:pay:q3", undefined, seen(dup))).seenNow).toEqual({ [dup]: "200", "stale:pay:q3": "55" });
    expect(build(seen("stale:pay:q3", "55")).seenNow).toEqual({});
  });
  it("고르는 창에서 저장할 때 쓸 금액이 그 건에 붙어 있다", () => {
    expect(build().fixOptions.subjects["seen|dup:20261115:3,4"]).toMatchObject({ sig: "200" });
  });
});

describe("예전 확인함에 금액을 적어 저장하기", () => {
  const old = seen("stale:pay:q1"), now = { "stale:pay:q1": "55" };
  it("한 번 저장하고, 두 번째는 저장하지 않는다", async () => {
    const b = memoryBackend(); await b.set(FIXES_KEY, old);
    let writes = 0; const c = { ...b, set: async (k: string, v: unknown) => { writes++; await b.set(k, v); } };
    const f = await stampStored(c, old, now);
    expect(f.seen["stale:pay:q1"]).toEqual({ at, sig: "55" });
    expect(readFixes(await b.get(FIXES_KEY)).seen).toEqual(f.seen);
    expect(writes).toBe(1);
    expect(await stampStored(c, f, now)).toBe(f);
    expect(writes).toBe(1);
  });
  it("저장하지 못하면 예전 값 그대로 둔다(다음에 다시)", async () => {
    const b = { ...memoryBackend(), set: async () => { throw new Error("full"); } };
    expect(await stampStored(b, old, now)).toBe(old);
  });
});
