// 두 탭에서 「직접 정한 것」을 저장해도 먼저 한 처리가 사라지지 않는다(2026-12-04 화면 점검: 탭 B 저장이 탭 A 처리를 지움).
import { describe, it, expect } from "vitest";
import { memoryBackend, updateStored } from "../localstore";
import { FIXES_KEY, readFixes, setFix } from "./fixes";

describe("updateStored: 저장 직전에 다시 읽고 바꾼 한 건만 더한다", () => {
  it("탭 A·B가 잇달아 저장해도 둘 다 남는다", async () => {
    const b = memoryBackend();
    await updateStored(b, FIXES_KEY, readFixes, (f) => setFix(f, "seen", "a", { at: "1" }));
    const last = await updateStored(b, FIXES_KEY, readFixes, (f) => setFix(f, "seen", "b", { at: "2" }));
    expect(Object.keys(last.seen).sort()).toEqual(["a", "b"]);
    expect(Object.keys(readFixes(await b.get(FIXES_KEY)).seen).sort()).toEqual(["a", "b"]);
  });
  // 코덱스 검토(2026-12-16) 「읽기 실패 뒤 저장 막기」: 못 읽은 채 들고 있던 값(처음부터 못 읽었으면 빈 값)으로 덮으면 저장된 것이 지워진다.
  it("읽기가 실패하면 저장하지 않는다", async () => {
    let sets = 0;
    const b = { get: async () => { throw new Error("x"); }, set: async () => { sets++; } };
    await expect(updateStored(b, FIXES_KEY, readFixes, (f) => setFix(f, "seen", "c", { at: "3" }))).rejects.toThrow();
    expect(sets).toBe(0);
  });
});
