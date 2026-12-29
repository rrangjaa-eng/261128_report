import { describe, it, expect } from "vitest";
import { trialFingerprint, decidePrevJournal } from "../src/auto-lib.js";

// 가상 자료
const tb = [
  { cd_acctit: null, nm_acctitpr: "<자산>", llp: 999 },
  { cd_acctit: "10300", nm_acctitpr: "보통예금", llp: 100, rrp: 0, l_prc: 500, r_prc: 400 },
  { cd_acctit: "25300", nm_acctitpr: "미지급금", llp: 0, rrp: 50, l_prc: 10, r_prc: 60 },
];

describe("작년 시산표 지문", () => {
  it("5자리 계정 줄의 금액 칸만 본다(이름·묶음 줄·순서는 상관없음)", () => {
    const a = trialFingerprint(tb);
    expect(a).toMatch(/^2:[0-9a-f]{8}$/);
    expect(trialFingerprint([tb[2], tb[1], { ...tb[0], llp: 1 }])).toBe(a);
    expect(trialFingerprint(tb.map((r) => ({ ...r, nm_acctitpr: "다른 이름" })))).toBe(a);
  });
  it("금액이 하나라도 바뀌면 지문이 바뀐다", () => {
    const a = trialFingerprint(tb);
    expect(trialFingerprint(tb.map((r) => (r.cd_acctit === "25300" ? { ...r, r_prc: 61 } : r)))).not.toBe(a);
    expect(trialFingerprint([...tb, { cd_acctit: "13100", llp: 1, rrp: 0 }])).not.toBe(a);
  });
  it("계정 줄이 없으면 null", () => {
    expect(trialFingerprint([])).toBeNull();
    expect(trialFingerprint([tb[0]])).toBeNull();
  });
});

describe("작년 분개장 다시 받을지", () => {
  const now = new Date("2026-11-30T06:00:00Z");
  const stored = { at: "2026-11-20T00:00:00Z", rows: [1, 2], info: { 지문: "2:abcdef01", 지문기준일: "2025-12-31" } };
  const tbOk = { fp: "2:abcdef01", asOf: "2025-12-31" };
  it("지문 같고 30일 안이면 그대로 쓴다", () => {
    expect(decidePrevJournal({ stored, tb: tbOk, prevYear: 2025, now })).toEqual({ reuse: true, why: "작년 시산표 금액이 그대로라 보관한 것을 씀" });
  });
  it("보관한 게 없으면 받는다", () => {
    expect(decidePrevJournal({ stored: null, tb: tbOk, prevYear: 2025, now }).reuse).toBe(false);
  });
  it("지문이 다르면 받는다", () => {
    expect(decidePrevJournal({ stored, tb: { ...tbOk, fp: "2:00000000" }, prevYear: 2025, now })).toMatchObject({ reuse: false, why: "작년 시산표 금액이 바뀜" });
  });
  it("시산표를 못 읽었거나 기준일이 작년 말이 아니면 받는다", () => {
    expect(decidePrevJournal({ stored, tb: null, prevYear: 2025, now }).reuse).toBe(false);
    expect(decidePrevJournal({ stored, tb: { ...tbOk, asOf: "2026-11-30" }, prevYear: 2025, now }).reuse).toBe(false);
  });
  it("30일이 지났으면 받는다(금액이 안 바뀌는 수정 대비)", () => {
    expect(decidePrevJournal({ stored: { ...stored, at: "2026-10-30T00:00:00Z" }, tb: tbOk, prevYear: 2025, now })).toMatchObject({ reuse: false, why: "받은 지 30일이 지남" });
  });
  it("그 줄 「받기」를 직접 눌렀으면 그대로여도 새로 받는다(금액이 같은 전표 고침까지)", () => {
    expect(decidePrevJournal({ stored, tb: tbOk, prevYear: 2025, now, asked: true })).toEqual({ reuse: false, why: "「받기」를 직접 눌러 새로 받음" });
  });
  it("다른 해 것이면 받는다", () => {
    expect(decidePrevJournal({ stored: { ...stored, info: { ...stored.info, 지문기준일: "2024-12-31" } }, tb: tbOk, prevYear: 2025, now }).reuse).toBe(false);
  });
});
