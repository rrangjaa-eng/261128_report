import { describe, it, expect } from "vitest";
import { parseAnswers, lawStateText, loadAnswers, saveAnswers, recordArticle, confirmArticle } from "./ui";
import { memoryBackend } from "../localstore";

describe("결산 칸 — 답 읽기·저장", () => {
  it("빈 칸은 모름(빠짐), 숫자 칸은 숫자로", () => {
    expect(parseAnswers([["region", "수도권 밖"], ["founded", ""], ["carryLoss", "1,000"], ["headcountNow", "12"]]))
      .toEqual({ region: "수도권 밖", carryLoss: 1000, headcountNow: 12 });
  });
  it("못 읽는 숫자는 모름으로 둔다", () => { expect(parseAnswers([["headcountNow", "열둘"]])).toEqual({}); });
  it("숫자 칸은 금액 읽기 한 규칙(끝 「원」·「%」 허용, 쉼표는 세 자리마다만)", () => {
    expect(parseAnswers([["carryLoss", "1,000원"], ["cr_lastOpm", "12.5%"], ["headcountNow", "1,00"]])).toEqual({ carryLoss: 1000, cr_lastOpm: 12.5 });
  });
  it("답은 이 브라우저 저장소에만", async () => {
    const b = memoryBackend();
    expect(await loadAnswers(b)).toEqual({});
    await saveAnswers(b, { region: "수도권 밖" });
    expect(await loadAnswers(b)).toEqual({ region: "수도권 밖" });
  });
});

describe("조문 확인 표시", () => {
  const got = { ok: true as const, status: 200, law: "조세특례제한법", jo: 6, sub: 0, title: "제6조", mst: "1", effective: "20260101", text: "t", hash: "h1", fetchedAt: "" };
  it("처음 받은 글을 기준으로 두고, 바뀌면 확인할 때까지 계속 '바뀜'", async () => {
    const b = memoryBackend();
    expect((await recordArticle(b, got)).text).toBe("2026-01-01 시행 · 처음 받음(이 글을 기준으로 둠)");
    expect((await recordArticle(b, got)).text).toBe("2026-01-01 시행 · 그대로");
    const changed = await recordArticle(b, { ...got, hash: "h2" });
    expect(changed.text).toBe("2026-01-01 시행 · 바뀜 — 계산 기준을 세무사와 다시 확인하세요");
    expect(changed.changed).toBe(true);
    expect((await recordArticle(b, { ...got, hash: "h2" })).changed).toBe(true);
    await confirmArticle(b, { ...got, hash: "h2" });
    expect((await recordArticle(b, { ...got, hash: "h2" })).text).toBe("2026-01-01 시행 · 그대로");
  });
  it("못 받으면 까닭", () => { expect(lawStateText({ ok: false, reason: "LAW_OC 없음" })).toBe("조문을 못 받음: LAW_OC 없음"); });
});

describe("차입금 만기일 — 확정된 것만", () => {
  it("연장 예정(미확정)은 빼고 상환 예정·연장 완료는 둔다", async () => {
    const { settledLoanDue } = await import("./ui");
    expect(settledLoanDue({ a: "20270101", b: "20270201", c: "20270301" }, { a: "예정", b: "상환" })).toEqual({ b: "20270201", c: "20270301" });
    expect(settledLoanDue(null, null)).toBeNull();
  });
});

it("두 세목을 함께 직접 확인하고 한 건을 취소해도 기존 결산 답과 다른 세목은 보존", async () => {
  const { saveTaxConfirmation } = await import("./ui");
  const { corpTaxSchedule } = await import("./schedule");
  const b = memoryBackend();
  await saveAnswers(b, { region: "수도권 밖" });
  const [a, c] = corpTaxSchedule(2026, { afterCredits: 200, prepaid: 0, local: 20, computed: 200, nong: 0 } as never, null, null, "20270501");
  await Promise.all([saveTaxConfirmation(b, a!, true), saveTaxConfirmation(b, c!, true)]);
  expect(Object.keys(await loadAnswers(b)).filter(k => k.startsWith("tax:corp:"))).toHaveLength(2);
  await saveTaxConfirmation(b, a!, false);
  const stored = await loadAnswers(b);
  expect(Object.keys(stored).filter(k => k.startsWith("tax:corp:"))).toEqual([c!.id]);
  expect(stored.region).toBe("수도권 밖");
});

it("이전에 열어 둔 결산 답 저장이 다른 탭에서 직접 확인하거나 취소한 납부를 덮지 않는다", async () => {
  const { saveTaxConfirmation } = await import("./ui");
  const { corpTaxSchedule } = await import("./schedule");
  const b = memoryBackend();
  const [item] = corpTaxSchedule(2026, { afterCredits: 200, prepaid: 0, local: 20, computed: 200, nong: 0 } as never, null, null, "20270501");
  const before = await loadAnswers(b);
  await saveTaxConfirmation(b, item!, true);
  const confirmed = await loadAnswers(b);
  before.region = "수도권 밖";
  await saveAnswers(b, before);
  expect.soft((await loadAnswers(b))[item!.id]).toBe(confirmed[item!.id]);
  await saveTaxConfirmation(b, item!, false);
  await saveAnswers(b, confirmed);
  expect((await loadAnswers(b))[item!.id]).toBeUndefined();
});
