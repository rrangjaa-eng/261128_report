import { describe, it, expect } from "vitest";
import { makeBackup, readBackup, backupFileName, describeBackup } from "./format";

const ext = { wehago_journal: { label: "위하고 분개장", parts: { a: { at: "t", rows: [{ 금액: 100 }, { 금액: 200 }] } } } };
const up = { upload_journal: { label: "위하고 분개장(엑셀)", parts: { "a.xlsx": { at: "t", rows: [{ x: 1 }] } } } };
const now = new Date("2026-11-30T09:05:00");

describe("백업 파일", () => {
  it("만들고 다시 읽으면 같다", () => {
    const b = makeBackup({ extension: ext, uploads: up, now });
    expect(b.kind).toBe("report-261128-backup");
    expect(b.version).toBe(1);
    expect(b.madeAt).toBe(now.toISOString());
    expect(readBackup(JSON.stringify(b))).toEqual({ ok: true, backup: b });
  });
  it("대표 보고에서 고친 값도 담고 다시 읽는다(없으면 칸 자체가 없음)", () => {
    const e = { "pay|plan:1-2026113001|amount": { kind: "pay", key: "plan:1-2026113001", field: "amount", value: 1, orig: 2, at: "" } };
    const b = makeBackup({ extension: ext, uploads: up, now, reportEdits: e });
    expect(b.reportEdits).toEqual(e);
    expect(readBackup(JSON.stringify(b))).toEqual({ ok: true, backup: b });
    expect("reportEdits" in makeBackup({ extension: ext, uploads: up, now, reportEdits: {} })).toBe(false);
  });
  it("깨진 JSON", () => {
    expect(readBackup("{ nope")).toEqual({ ok: false, error: "백업 파일을 읽을 수 없습니다(JSON 아님)." });
  });
  it("다른 종류 파일", () => {
    const r = readBackup(JSON.stringify({ ...makeBackup({ extension: {}, uploads: {}, now }), kind: "x" }));
    expect(r).toEqual({ ok: false, error: "이 사이트의 백업 파일이 아닙니다." });
  });
  it("모르는 판", () => {
    const r = readBackup(JSON.stringify({ ...makeBackup({ extension: {}, uploads: {}, now }), version: 2 }));
    expect(r).toEqual({ ok: false, error: "모르는 백업 판(2)입니다." });
  });
  it("올린 자료는 아는 종류 이름만 받는다", () => {
    const b = makeBackup({ extension: {}, uploads: JSON.parse('{"toString": {"label": "x", "parts": {}}}'), now });
    const r = readBackup(JSON.stringify(b));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("toString");
  });
  it("올린 자료도 개인정보 칸은 버리고 주민번호는 가린다", () => {
    const b = makeBackup({ extension: {}, uploads: { upload_journal: { label: "위하고 분개장(엑셀)", parts: { f: { at: "t", rows: [{ a: 1, 연락처: "010", 비고: "900101-1234567" }] } } } }, now });
    const r = readBackup(JSON.stringify(b));
    expect(r.ok).toBe(true);
    if (r.ok) {
      const row = r.backup.uploads.upload_journal.parts.f.rows[0] as Record<string, unknown>;
      expect(row.연락처).toBeUndefined();
      expect(row.비고).not.toContain("1234567");
    }
  });
  it("확장이 빠진 백업 표시를 읽는다", () => {
    const b = { ...makeBackup({ extension: {}, uploads: up, now }), extensionSkipped: true };
    const r = readBackup(JSON.stringify(b));
    expect(r.ok && r.backup.extensionSkipped).toBe(true);
  });
  it("자료 모양이 틀림", () => {
    const base = makeBackup({ extension: {}, uploads: {}, now });
    for (const bad of [
      { ...base, extension: [] },
      { ...base, uploads: undefined },
      { ...base, extension: { a: { label: "a", parts: { k: { at: "t", rows: "x" } } } } },
      { ...base, uploads: { a: { parts: {} } } },
      { ...base, madeAt: 3 },
    ]) {
      const r = readBackup(JSON.stringify(bad));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(/^백업 파일 모양이 맞지 않습니다/);
    }
    expect(readBackup("null").ok).toBe(false);
  });
  it("파일 이름", () => {
    expect(backupFileName(new Date("2026-11-30T00:05:00Z"))).toBe("report-backup-20261130-0905.json");
  });
  it("파일 이름은 이 PC 시간대와 상관없이 서울 날짜·시각(서울 1월 1일 0시 5분)", () => {
    expect(backupFileName(new Date("2026-12-31T15:05:00Z"))).toBe("report-backup-20270101-0005.json");
  });
  it("안에 든 것: 자료 이름과 줄 수만(금액은 없음)", () => {
    const lines = describeBackup(makeBackup({ extension: ext, uploads: up, now }));
    expect(lines).toEqual(["확장: 위하고 분개장 2행", "올린 파일: 위하고 분개장(엑셀) 1행"]);
    expect(lines.join(" ")).not.toContain("100");
  });
  it("비어 있으면 그렇다고 알린다", () => {
    expect(describeBackup(makeBackup({ extension: {}, uploads: {}, now }))).toEqual(["(자료 없음)"]);
  });
});

describe("백업 허용 목록(확장 자료)", () => {
  it("새 종류(시산표·차입금·초기이월)와 info 를 받는다", () => {
    const e = { wehago_trial_balance: { label: "위하고 합계잔액시산표", parts: { k: { at: "t", rows: [{ a: 1 }], info: { 기준일: "2026-11-30", 받은줄수: 1 } } } },
      wehago_loans: { label: "위하고 차입금현황", parts: {} }, wehago_opening: { label: "위하고 거래처별초기이월", parts: {} } };
    const b = makeBackup({ extension: e, uploads: {}, now });
    expect(readBackup(JSON.stringify(b))).toEqual({ ok: true, backup: b });
  });
  it("모르는 확장 자료 이름은 거절", () => {
    const b = makeBackup({ extension: { wehago_unknown: { label: "x", parts: {} } }, uploads: {}, now });
    const r = readBackup(JSON.stringify(b));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("wehago_unknown");
  });
});

it.each(["invalid", "2026-02-29T00:00:00.000Z"])("만든 시각이 잘못된 파일은 읽기 오류로 돌려준다 (%s)", (madeAt) => {
  const b = { ...makeBackup({ extension: ext, uploads: up, now }), madeAt };
  expect(readBackup(JSON.stringify(b))).toMatchObject({ ok: false });
});
