import { describe, it, expect, vi } from "vitest";
import { memoryBackend, UPLOADS, updateStored } from "./localstore";
import { announcing, OWN_LOGS } from "./otherTabs";
import { DEVICE_KEYS, SETTINGS_KEYS } from "./backup/settings";
import { trackedBackend } from "./backup/savedAt";
import { FIXES_KEY } from "./calc/fixes";

// 두 탭(2026-12-28): 한 탭에서 답한 「이 금액으로 끝났음」이 다른 탭의 계산서 미발행에 새로고침 전까지 남았다.
// 값이 저장소에 쓰이는 한 곳에서 다른 탭에 알려야, 새 입력 칸이 생겨도 빠지지 않는다.
describe("저장한 것을 다른 탭에 알림", () => {
  const tab = () => { const said = vi.fn<(keys: string[]) => void>(); return { said, b: announcing(memoryBackend(), said) }; };

  it("직접 정한 값이 바뀌면 저장이 끝난 뒤 바뀐 열쇠를 알린다", async () => {
    const { said, b } = tab(), t = trackedBackend(b);
    await t.set("minCash", 5);
    await updateStored(t, FIXES_KEY, (v) => v ?? {}, () => ({ invoices: { P1: { answer: "done", sig: "1" } } }));
    expect(said.mock.calls).toEqual([[["minCash"]], [[FIXES_KEY]]]);
  });

  it("감싸지 않은 저장(클라우드에서 합친 값·올린 엑셀)도 알린다", async () => {
    const { said, b } = tab();
    await b.set("minCash", 5);
    await updateStored(b, UPLOADS, (v) => v ?? {}, () => ({ x: 1 }));
    expect(said.mock.calls).toEqual([[["minCash"]], [[UPLOADS]]]);
  });

  it("같은 값을 다시 쓰면 알리지 않는다", async () => {
    const { said, b } = tab();
    await b.set("teamTargets", { a: 1 });
    await b.set("teamTargets", { a: 1 });
    expect(said).toHaveBeenCalledTimes(1);
  });

  it("화면이 스스로 남기는 기록과 이 기기 값은 알리지 않는다(두 탭이 서로 끝없이 다시 계산하지 않게)", async () => {
    const { said, b } = tab();
    for (const k of [...OWN_LOGS, ...Object.keys(DEVICE_KEYS), "savedAt"]) await b.set(k, { n: 1 });
    expect(said).not.toHaveBeenCalled();
    for (const k of OWN_LOGS) expect(SETTINGS_KEYS).toHaveProperty(k);
  });

  it("저장에 실패하면 알리지 않는다", async () => {
    const said = vi.fn(), b = announcing({ get: async () => undefined, set: async () => { throw new Error("꽉 참"); } }, said);
    await expect(b.set("minCash", 1)).rejects.toThrow("꽉 참");
    expect(said).not.toHaveBeenCalled();
  });
});
