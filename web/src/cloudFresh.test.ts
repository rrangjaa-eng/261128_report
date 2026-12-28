import { describe, expect, it, vi } from "vitest";
import { makeCloudFresh, type Sig } from "./cloudFresh";
import { sourceSigs } from "../../server/cloudsave.mjs";
import type { Captures } from "./localstore";
import type { Backup } from "./backup/format";

const part = (day: string, n = 1) => ({ at: `2026-12-${day}T00:00:00.000Z`, rows: [{ n }] });
const src = (parts: Captures[string]["parts"], more = {}) => ({ label: "자료", parts, ...more });
type Two = { extension: Captures; uploads: Captures };
const OLD: Two = { extension: { wehago_journal: src({ a: part("04") }) }, uploads: {} };
const NEW: Two = { extension: { wehago_journal: src({ a: part("28", 2) }), wehago_plan: src({ p: part("28") }) }, uploads: { upload_journal: src({ "x.xlsx": part("20") }) } };
const sigOf = (d: Two, sha256 = "s1"): Sig => ({ status: 200, sha256, srcSig: sourceSigs(d) });
const bodyOf = (d: Two) => ({ ok: true as const, backup: d as unknown as Backup });

describe("사이트를 열 때 클라우드 최신본과 견주기", () => {
  it("이 PC 자료가 옛것이면 최신본의 늦게 받은 조각으로 보이고, 확장에 채울 자료를 준다", async () => {
    const r = await makeCloudFresh({ sig: async () => sigOf(NEW), body: async () => bodyOf(NEW) })()(OLD);
    expect(r.state).toBe("merged");
    expect(r.extension).toEqual(NEW.extension);
    expect(r.uploads).toEqual(NEW.uploads);
    expect(Object.keys(r.fill).sort()).toEqual(["wehago_journal", "wehago_plan"]);
  });
  it("지문이 같으면 본문을 받지 않는다", async () => {
    const body = vi.fn();
    const r = await makeCloudFresh({ sig: async () => sigOf(NEW), body })()(NEW);
    expect(r).toMatchObject({ state: "same", extension: NEW.extension, fill: {} });
    expect(body).not.toHaveBeenCalled();
  });
  it("이 PC 자료가 더 새것이면 그대로 두고 확장에 채우지 않는다", async () => {
    const r = await makeCloudFresh({ sig: async () => sigOf(OLD), body: async () => bodyOf(OLD) })()(NEW);
    expect(r).toMatchObject({ state: "same", extension: NEW.extension, uploads: NEW.uploads, fill: {} });
  });
  it("같은 최신본의 본문은 한 번만 받고, 최신본이 바뀌면 다시 받는다", async () => {
    let sha = "s1";
    const body = vi.fn(async () => bodyOf(NEW));
    const fresh = makeCloudFresh({ sig: async () => sigOf(NEW, sha), body });
    await fresh()(OLD); await fresh()(OLD);
    expect(body).toHaveBeenCalledTimes(1);
    sha = "s2"; await fresh()(OLD);
    expect(body).toHaveBeenCalledTimes(2);
  });
  it("지문이 없는 예전 최신본은 본문으로 견준다", async () => {
    const r = await makeCloudFresh({ sig: async () => ({ status: 200, sha256: "s", srcSig: null }), body: async () => bodyOf(NEW) })()(OLD);
    expect(r.state).toBe("merged");
  });
  it("올려 둔 것이 없으면(404) 이 PC 자료 그대로, 서버가 바쁘다는 답(503)은 확인 못 한 것", async () => {
    for (const [status, state] of [[404, "none"], [503, "failed"]] as const) {
      const r = await makeCloudFresh({ sig: async () => ({ status }), body: async () => bodyOf(NEW) })()(OLD);
      expect(r).toMatchObject({ state, extension: OLD.extension, fill: {} });
    }
  });
  it("확인하지 못하면 이 PC 자료를 주되 못 했다고 알리고, 다음에는 다시 받는다", async () => {
    let bad = true;
    const fresh = makeCloudFresh({ sig: async () => { if (bad) throw new Error("끊김"); return sigOf(NEW); }, body: async () => bodyOf(NEW) });
    expect(await fresh()(OLD)).toMatchObject({ state: "failed", extension: OLD.extension, fill: {} });
    bad = false;
    expect((await fresh()(OLD)).state).toBe("merged");
    let broken = true;
    const late = makeCloudFresh({ sig: async () => sigOf(NEW), body: async () => (broken ? { ok: false as const, error: "응답 502" } : bodyOf(NEW)) });
    expect((await late()(OLD)).state).toBe("failed");
    broken = false;
    expect((await late()(OLD)).state).toBe("merged");
  });
  it("답이 오지 않으면 정한 시간 뒤 이 PC 자료로 연다", async () => {
    const r = await makeCloudFresh({ sig: () => new Promise(() => {}), body: async () => bodyOf(NEW), sigMs: 5 })()(OLD);
    expect(r.state).toBe("failed");
  });
});
