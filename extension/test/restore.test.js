import { describe, it, expect } from "vitest";
import { checkRestore } from "../src/restore-lib.js";

const good = { wehago_journal: { label: "위하고 분개장", parts: { "전체": { at: "2026-11-30T00:00:00Z", rows: [{ a: 1 }] } } } };

describe("백업에서 되살리기(확장)", () => {
  it("맞는 모양이면 그대로 받는다", () => {
    expect(checkRestore(good)).toEqual({ ok: true, captures: good });
  });
  it("자료를 바꾼 시각·뺀 조각 기록도 그대로 받는다(뺀 조각을 서버가 되살리지 않게)", () => {
    const c = { wehago_card: { label: "위하고 신용카드(카드사 매입)", at: "2026-12-16T00:00:00Z", parts: {}, removed: { a: "2026-12-10T00:00:00Z" } } };
    expect(checkRestore(c).captures.wehago_card).toMatchObject({ at: "2026-12-16T00:00:00Z", removed: { a: "2026-12-10T00:00:00Z" } });
  });
  it("되돌린 때(put)도 그대로 받는다(되돌린 조각이 클라우드의 다른 조각에 밀리지 않게)", () => {
    const c = { wehago_journal: { label: "위하고 분개장", parts: { a: { at: "2026-11-30T00:00:00Z", put: "2026-12-28T00:00:00Z", rows: [] }, b: { at: "t", put: 3, rows: [] } } } };
    expect(checkRestore(c).captures.wehago_journal.parts).toEqual({ a: { at: "2026-11-30T00:00:00Z", put: "2026-12-28T00:00:00Z", rows: [] }, b: { at: "t", rows: [] } });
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
  it("객체 기본 이름(constructor 등)은 모르는 이름으로 거절", () => {
    for (const k of ["constructor", "toString", "__proto__"]) {
      const c = JSON.parse(`{"${k}": {"label": "x", "parts": {}}}`);
      expect(checkRestore(c).ok).toBe(false);
    }
  });
  it("되살릴 때도 개인정보 칸은 버리고 이름표는 확장 것으로 쓴다", () => {
    const r = checkRestore({ wehago_journal: { label: "아무거나", parts: { k: { at: "t", rows: [{ a: 1, 연락처: "010-1234-5678" }] } } } });
    expect(r.ok).toBe(true);
    expect(r.captures.wehago_journal.label).toBe("위하고 분개장");
    expect(r.captures.wehago_journal.parts.k.rows).toEqual([{ a: 1 }]);
  });
});
