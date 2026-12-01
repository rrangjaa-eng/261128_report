import { describe, it, expect } from "vitest";
import { memoryBackend } from "../localstore";
import { mergeSaved, mergedAny, describePoint } from "./saved";
import { FIXES_KEY, readFixes } from "../calc/fixes";

describe("클라우드 값 더하기", () => {
  it("빈 브라우저에 거래처 잇기·결산 답을 채운다", async () => {
    const b = memoryBackend();
    const r = await mergeSaved(b, { madeAt: null, checkFixes: { trades: { 가나상사: { code: "00123", name: "가나상사", at: "x" } }, seen: { k: { at: "y" } } }, settings: { "closing-answers": { q1: "예" }, minCash: 0 }, reportEdits: {} });
    expect(r.fixes).toBe(2); expect(r.settings).toEqual(["최소 보유현금", "결산 질문 답"]); expect(mergedAny(r)).toBe(true);
    expect(readFixes(await b.get(FIXES_KEY)).trades.가나상사.code).toBe("00123");
    expect(await b.get("closing-answers")).toEqual({ q1: "예" });
  });
  it("이 브라우저에 이미 있는 값은 그대로 둔다", async () => {
    const b = memoryBackend();
    await b.set(FIXES_KEY, { trades: { 가나상사: { code: "00999", name: "가나", at: "now" } } });
    await b.set("closing-answers", { q1: "아니오" });
    const r = await mergeSaved(b, { madeAt: null, checkFixes: { trades: { 가나상사: { code: "00123", name: "가나상사", at: "x" } } }, settings: { "closing-answers": { q1: "예" } }, reportEdits: {} });
    expect(mergedAny(r)).toBe(false);
    expect(readFixes(await b.get(FIXES_KEY)).trades.가나상사.code).toBe("00999");
    expect(await b.get("closing-answers")).toEqual({ q1: "아니오" });
  });
  it("목록 한 줄 설명", () => {
    expect(describePoint({ name: "n", madeAt: null, counts: { fixes: { trades: 93, seen: 7, projects: 0 }, settings: ["closing-answers"], edits: 0 } })).toBe("거래처 잇기 93건 · 확인함 7건 · 결산 질문 답");
  });
});
