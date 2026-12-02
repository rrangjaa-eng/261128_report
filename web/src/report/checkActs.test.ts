import { describe, it, expect } from "vitest";
import { applySeen, checkLevelRow, seenCols, seenName } from "./checkActs";
import { emptyFixes, readFixes, setFix, isSeen } from "../calc/fixes";
import type { Check } from "./model";

const labels: Record<string, string> = {};
const row = (key: string, sig: string | number, extra: Record<string, string | number> = {}) => ({ 이름: key, ...seenCols(labels, key, sig, `건 ${key}`), ...extra });

describe("점검 줄 확인함(사용자 2026-12-02 「점검을 했으면 처리를 바로」)", () => {
  const c: Check = { status: "fail", title: "가", detail: "두 건", rows: [row("a:1", 100), row("a:2", 200)] };

  it("확인함 한 줄만 내리고 점검은 그대로 어긋남", () => {
    const fx = setFix(emptyFixes(), "seen", "a:1", { at: "t", sig: "100" });
    const [out] = applySeen([c], fx);
    expect(out!.rows!.map((r) => r.이름)).toEqual(["a:2"]);
    expect(out!.status).toBe("fail");
    expect(out!.detail).toContain("확인함으로 내린 1건");
  });

  it("다 확인하면 통과, 줄은 없어짐", () => {
    let fx = setFix(emptyFixes(), "seen", "a:1", { at: "t", sig: "100" });
    fx = setFix(fx, "seen", "a:2", { at: "t", sig: "200" });
    const [out] = applySeen([c], fx);
    expect(out!.status).toBe("ok");
    expect(out!.rows).toBeUndefined();
  });

  it("금액이 바뀌면(sig 다름) 다시 나온다", () => {
    const fx = setFix(emptyFixes(), "seen", "a:1", { at: "t", sig: "99" });
    expect(applySeen([c], fx)[0]).toBe(c);
  });

  it("참고 줄(_info)만 남으면 통과로 본다", () => {
    const d: Check = { status: "fail", title: "나", detail: "", rows: [row("b:1", ""), row("b:2", "", { _info: 1 })] };
    const [out] = applySeen([d], setFix(emptyFixes(), "seen", "b:1", { at: "t" }));
    expect(out!.status).toBe("ok");
    expect(out!.rows).toHaveLength(1);
  });

  it("통과였던 점검은 그대로 통과", () => {
    const d: Check = { status: "ok", title: "다", detail: "", rows: [row("c:1", "")] };
    expect(applySeen([d], setFix(emptyFixes(), "seen", "c:1", { at: "t" }))[0]!.status).toBe("ok");
  });

  it("줄 없는 점검은 내용이 바뀌면 다시 나온다(점검 전체 한 줄)", () => {
    const e: Check = { status: "unknown", title: "라", detail: "자료 없음" };
    const r = checkLevelRow(e, labels, { _collect: 1 });
    expect(r._seen).toBe("chk:라");
    expect(r._collect).toBe(1);
    const fx = setFix(emptyFixes(), "seen", "chk:라", { at: "t", sig: "자료 없음" });
    expect(isSeen(fx, "chk:라", "자료 없음")).toBe(true);
    expect(isSeen(fx, "chk:라", "자료 1건 없음")).toBe(false);
  });

  it("확인함 값(sig)은 저장·백업에서 되살아난다, 예전 값(sig 없음)도 그대로", () => {
    const fx = readFixes({ seen: { "a:1": { at: "t", sig: "100" }, "stale:pay:1": { at: "t" } } });
    expect(fx.seen["a:1"]).toEqual({ at: "t", sig: "100" });
    expect(isSeen(fx, "stale:pay:1")).toBe(true);
  });

  it("「직접 정한 것」 이름: 지금 자료에 있으면 그 이름, 없으면 앞머리로", () => {
    expect(seenName("a:1", labels)).toBe("건 a:1");
    expect(seenName("notplan:pay:7", {})).toBe("자금계획에 없는 지급 요청 pay:7");
  });
});
