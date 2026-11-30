import { describe, it, expect } from "vitest";
import { parseAnswers, lawStateText, loadAnswers, saveAnswers, recordArticle } from "./ui";
import { memoryBackend } from "../localstore";

describe("결산 칸 — 답 읽기·저장", () => {
  it("빈 칸은 모름(빠짐), 숫자 칸은 숫자로", () => {
    expect(parseAnswers([["region", "수도권 밖"], ["founded", ""], ["carryLoss", "1,000"], ["headcountNow", "12"]]))
      .toEqual({ region: "수도권 밖", carryLoss: 1000, headcountNow: 12 });
  });
  it("못 읽는 숫자는 모름으로 둔다", () => { expect(parseAnswers([["headcountNow", "열둘"]])).toEqual({}); });
  it("답은 이 브라우저 저장소에만", async () => {
    const b = memoryBackend();
    expect(await loadAnswers(b)).toEqual({});
    await saveAnswers(b, { region: "수도권 밖" });
    expect(await loadAnswers(b)).toEqual({ region: "수도권 밖" });
  });
});

describe("조문 확인 표시", () => {
  const got = { ok: true as const, status: 200, law: "조세특례제한법", jo: 6, sub: 0, title: "제6조", mst: "1", effective: "20260101", text: "t", hash: "h1", fetchedAt: "" };
  it("처음 받으면 시행일과 '처음 받음', 다음엔 그대로/바뀜", async () => {
    const b = memoryBackend();
    expect(await recordArticle(b, got)).toBe("2026-01-01 시행 · 처음 받음");
    expect(await recordArticle(b, got)).toBe("2026-01-01 시행 · 그대로");
    expect(await recordArticle(b, { ...got, hash: "h2" })).toBe("2026-01-01 시행 · 바뀜 — 계산 기준을 세무사와 다시 확인하세요");
  });
  it("못 받으면 까닭", () => { expect(lawStateText({ ok: false, reason: "LAW_OC 없음" })).toBe("조문을 못 받음: LAW_OC 없음"); });
});
