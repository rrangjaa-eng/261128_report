import { describe, it, expect } from "vitest";
import { makePayoutChecks, readPayoutChecks, setPayoutCheck } from "./checks";
import { memoryBackend } from "../localstore";
import { makeBackup, readBackup } from "../backup/format";
import { readSettings, restoreSettings } from "../backup/settings";

describe("금요일 출금 체크(본인 확인표·대표 보고·지급이 함께 씀)", () => {
  it("기본은 모두 체크, 뺀 줄만 저장하고 다시 켜면 지운다", () => {
    let c = setPayoutCheck({}, "20261204", "off", "ref:1", false);
    expect(c["20261204"]!.off).toEqual(["ref:1"]);
    c = setPayoutCheck(c, "20261204", "off", "ref:1", true);
    expect(c).toEqual({});
  });
  it("자금계획에 없는 요청은 켠 것만 저장", () => {
    const c = setPayoutCheck({}, "20261204", "add", "pay:7", true);
    expect(c["20261204"]!.add).toEqual(["pay:7"]);
  });
  it("저장한 뒤 새로 읽어도 그대로(다시 계산해도 풀리지 않음)", async () => {
    const b = memoryBackend();
    const a = makePayoutChecks(b);
    await a.load(); await a.set("20261204", "off", "ref:1", false);
    const again = makePayoutChecks(b); await again.load();
    expect([...again.off("20261204")]).toEqual(["ref:1"]);
  });
  it("모양이 틀린 값은 버린다", () => {
    expect(readPayoutChecks({ x: { off: ["a"] }, "20261204": { off: [1, "a", "a"], add: "no" } })).toEqual({ "20261204": { off: ["a"], add: [] } });
  });
});

describe("본인이 정한 값도 백업·클라우드에 함께", () => {
  it("최소 보유현금·팀 목표·결산 답·인쇄 기록·출금 체크를 싣고 되살린다(모르는 열쇠는 뺌)", async () => {
    const b = memoryBackend();
    await b.set("minCash", 50_000_000); await b.set("teamTargets", { "2026": { t1: 1 } }); await b.set("closing-answers", { carryLoss: 1 });
    await b.set("payoutChecks", { "20261204": { off: ["ref:1"], add: [] } }); await b.set("secret", "x");
    const st = await readSettings(b);
    expect(Object.keys(st).sort()).toEqual(["closing-answers", "minCash", "payoutChecks", "teamTargets"]);
    const text = JSON.stringify(makeBackup({ extension: {}, uploads: {}, now: new Date(0), settings: { ...st, secret: "x" } }));
    const r = readBackup(text);
    expect(r.ok && r.backup.settings).toEqual(st);
    const b2 = memoryBackend();
    await restoreSettings(b2, r.ok ? r.backup.settings : null);
    expect(await b2.get("minCash")).toBe(50_000_000);
    expect(await b2.get("secret")).toBeUndefined();
  });
});

describe("두 탭(사용자 2026-12-04 점검): 다른 탭이 저장한 체크를 지우지 않는다", () => {
  it("탭 A와 B가 각각 다른 줄을 빼도 둘 다 남는다", async () => {
    const b = memoryBackend();
    const a = makePayoutChecks(b), c = makePayoutChecks(b);
    await a.load(); await c.load();
    await a.set("20261204", "off", "X", false);
    await c.set("20261204", "off", "Y", false);
    const again = makePayoutChecks(b); await again.load();
    expect([...again.off("20261204")].sort()).toEqual(["X", "Y"]);
  });
});
