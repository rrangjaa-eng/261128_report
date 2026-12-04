// 두 탭에서 「직접 정한 것」을 저장해도 먼저 한 처리가 사라지지 않는다(2026-12-04 화면 점검: 탭 B 저장이 탭 A 처리를 지움).
import { describe, it, expect } from "vitest";
import { memoryBackend, updateStored } from "../localstore";
import { FIXES_KEY, readFixes, setFix, emptyFixes } from "./fixes";

describe("updateStored: 저장 직전에 다시 읽고 바꾼 한 건만 더한다", () => {
  it("탭 A·B가 각자 오래된 사본을 들고 있어도 둘 다 남는다", async () => {
    const b = memoryBackend();
    const tabA = emptyFixes(), tabB = emptyFixes();   // 둘 다 빈 상태로 열림
    await updateStored(b, FIXES_KEY, readFixes, (f) => setFix(f, "seen", "a", { at: "1" }), tabA);
    const last = await updateStored(b, FIXES_KEY, readFixes, (f) => setFix(f, "seen", "b", { at: "2" }), tabB);
    expect(Object.keys(last.seen).sort()).toEqual(["a", "b"]);
    expect(Object.keys(readFixes(await b.get(FIXES_KEY)).seen).sort()).toEqual(["a", "b"]);
  });
  it("읽기가 실패하면 들고 있던 값에 더한다", async () => {
    const b = { get: async () => { throw new Error("x"); }, set: async () => {} };
    const r = await updateStored(b, FIXES_KEY, readFixes, (f) => setFix(f, "seen", "c", { at: "3" }), setFix(emptyFixes(), "seen", "z", { at: "0" }));
    expect(Object.keys(r.seen).sort()).toEqual(["c", "z"]);
  });
});
