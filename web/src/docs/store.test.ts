import { describe, expect, it } from "vitest";
import { DOC_MAX } from "../../../server/doc-kinds.mjs";
import { checkFile, listDocs, sendDoc } from "./store";

const answer = (status: number, body: unknown, calls: [string, RequestInit?][] = []) => (async (u: string, i?: RequestInit) => { calls.push([u, i]); return new Response(typeof body === "string" ? body : JSON.stringify(body), { status }); }) as typeof fetch;
const f = new File(["%PDF-"], "정관 & 부칙.pdf");

describe("서류 주고받기", () => {
  it("종류·이름·날짜는 주소에, 본문은 파일 그대로, 전용 머리글과 함께 보낸다", async () => {
    const calls: [string, RequestInit?][] = [];
    await sendDoc({ kind: "articles", date: "2025-01-13", file: f }, answer(200, { status: 200 }, calls));
    const u = new URL(calls[0]![0], "http://x");
    expect([u.pathname, ...["kind", "date", "name"].map((k) => u.searchParams.get(k))]).toEqual(["/api/docs", "articles", "2025-01-13", "정관 & 부칙.pdf"]);
    expect(calls[0]![1]).toMatchObject({ method: "POST", body: f, headers: { "x-report-save": "1" } });
  });
  it("서버가 거절하면 그 까닭으로 실패한다", async () => {
    await expect(sendDoc({ kind: "articles", date: "2025-01-13", file: f }, answer(415, { error: "PDF 만" }))).rejects.toThrow("PDF 만");
    await expect(listDocs(answer(502, "<html>"))).rejects.toThrow("502");
    await expect(listDocs(answer(200, "<html>로그인"))).rejects.toThrow();   // 로그인이 풀려 다른 화면이 온 경우를 빈 목록으로 보지 않는다
  });
  it("보내기 전에 종류와 크기를 본다", () => {
    expect(checkFile(f)).toBeNull();
    expect(checkFile(new File(["x"], "a.JPG"))).toBeNull();
    expect(checkFile(new File(["x"], "a.hwp"))).toContain("PDF, PNG, JPG");
    expect(checkFile(new File([], "a.pdf"))).toContain("빈 파일");
    expect(checkFile({ name: "a.pdf", size: DOC_MAX + 1 })).toContain("20MB");
  });
});
