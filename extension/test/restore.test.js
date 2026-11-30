import { describe, it, expect } from "vitest";
import { checkRestore } from "../src/restore-lib.js";

const good = { wehago_journal: { label: "위하고 분개장", parts: { "전체": { at: "2026-11-30T00:00:00Z", rows: [{ a: 1 }] } } } };

describe("백업에서 되살리기(확장)", () => {
  it("맞는 모양이면 그대로 받는다", () => {
    expect(checkRestore(good)).toEqual({ ok: true, captures: good });
  });
  it("빈 자료도 받는다", () => {
    expect(checkRestore({})).toEqual({ ok: true, captures: {} });
  });
  it("모르는 자료 이름은 거절", () => {
    const r = checkRestore({ ...good, upload_journal: { label: "x", parts: {} } });
    expect(r.ok).toBe(false);
    expect(r.error).toContain("upload_journal");
  });
  it("객체가 아니면 거절", () => {
    for (const v of [null, undefined, [], "x", 3]) expect(checkRestore(v).ok).toBe(false);
  });
  it("label·parts·rows 모양이 틀리면 거절", () => {
    expect(checkRestore({ wehago_plan: { parts: {} } }).ok).toBe(false);
    expect(checkRestore({ wehago_plan: { label: "a", parts: [] } }).ok).toBe(false);
    expect(checkRestore({ wehago_plan: { label: "a", parts: { k: { at: "t", rows: {} } } } }).ok).toBe(false);
    expect(checkRestore({ wehago_plan: { label: "a", parts: { k: { rows: [] } } } }).ok).toBe(false);
  });
});
