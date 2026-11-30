import { describe, it, expect } from "vitest";
import { saveToCloud, cloudLine } from "./cloud";

const ext = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [{ 금액: 1 }] } } } };

describe("내 구글 클라우드에 올리기", () => {
  it("백업 모양을 압축해 보낸다", async () => {
    let body: Blob | undefined;
    const r = await saveToCloud({ extension: ext, uploads: {}, now: new Date("2026-11-30T07:00:00Z"),
      post: async (b) => { body = b; return { status: 200, json: async () => ({ saved: true }) }; } });
    expect(r).toMatchObject({ ok: true, saved: true });
    const j = JSON.parse(await new Response(body!.stream().pipeThrough(new DecompressionStream("gzip"))).text());
    expect(j).toMatchObject({ kind: "report-261128-backup", version: 1, extension: ext, uploads: {} });
  });
  it("자료가 하나도 없으면 보내지 않는다", async () => {
    let n = 0;
    expect(await saveToCloud({ extension: {}, uploads: {}, now: new Date(), post: async () => { n++; return { status: 200, json: async () => ({}) }; } })).toBeNull();
    expect(n).toBe(0);
  });
  it("실패는 오류로, 화면 한 줄은 자료가 PC에 있다고 알린다", async () => {
    const r = await saveToCloud({ extension: ext, uploads: {}, now: new Date(), post: async () => ({ status: 502, json: async () => ({ error: "저장 실패(403)" }) }) });
    expect(r).toEqual({ ok: false, error: "저장 실패(403)" });
    expect(cloudLine(r, "16:35")).toContain("이 PC에 그대로");
    expect(cloudLine({ ok: true, saved: false, at: "" }, "16:35")).toContain("같습니다");
  });
});
