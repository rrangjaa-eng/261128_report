import { describe, it, expect } from "vitest";
import { lawStateText, loadAnswers, changeAnswers, recordArticle, confirmArticle } from "./ui";
import { applyForm, parseAnswers, type FormCell } from "./values";
import { newShareholderIds, shareholderRows } from "./shareholders";
import { memoryBackend, type Backend } from "../localstore";
import { mergeSaved } from "../backup/saved";
import { trackedBackend } from "../backup/savedAt";
import { readBackupSnapshot } from "../backup/snapshot";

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
    await changeAnswers(b, 2026, (a) => { a.region = "수도권 밖"; });
    expect(await loadAnswers(b)).toEqual({ region: "수도권 밖", byYear: { "2026": {} } });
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
  it("연장 예정(미확정)은 빼고 상환 예정과 직접 넣은 새 만기일은 둔다", async () => {
    const { settledLoanDue } = await import("./ui");
    expect(settledLoanDue({ a: "20270101", b: "20270201", c: "20270301" }, { a: "예정", b: "상환" })).toEqual({ b: "20270201", c: "20270301" });
    expect(settledLoanDue(null, null)).toBeNull();
  });
});

it("두 세목을 함께 직접 확인하고 한 건을 취소해도 기존 결산 답과 다른 세목은 보존", async () => {
  const { saveTaxConfirmation } = await import("./ui");
  const { corpTaxSchedule } = await import("./schedule");
  const b = memoryBackend();
  await changeAnswers(b, 2026, (a) => { a.region = "수도권 밖"; });
  const [a, c] = corpTaxSchedule(2026, { afterCredits: 200, prepaid: 0, local: 20, computed: 200, nong: 0 } as never, null, null, "20270501");
  await Promise.all([saveTaxConfirmation(b, a!, true), saveTaxConfirmation(b, c!, true)]);
  expect(Object.keys(await loadAnswers(b)).filter(k => k.startsWith("tax:corp:"))).toHaveLength(2);
  await saveTaxConfirmation(b, a!, false);
  const stored = await loadAnswers(b);
  expect(Object.keys(stored).filter(k => k.startsWith("tax:corp:"))).toEqual([c!.id]);
  expect(stored.region).toBe("수도권 밖");
});

it("결산 답 저장이 다른 탭에서 직접 확인하거나 취소한 납부를 덮지 않는다", async () => {
  const { saveTaxConfirmation } = await import("./ui");
  const { corpTaxSchedule } = await import("./schedule");
  const b = memoryBackend();
  const [item] = corpTaxSchedule(2026, { afterCredits: 200, prepaid: 0, local: 20, computed: 200, nong: 0 } as never, null, null, "20270501");
  await saveTaxConfirmation(b, item!, true);
  const confirmed = (await loadAnswers(b))[item!.id];
  await changeAnswers(b, 2026, (a) => { a.region = "수도권 밖"; });
  expect((await loadAnswers(b))[item!.id]).toBe(confirmed);
  await saveTaxConfirmation(b, item!, false);
  await changeAnswers(b, 2026, (a) => { a.region = "수도권 안"; });
  expect((await loadAnswers(b))[item!.id]).toBeUndefined();
});

/** 화면의 칸: 고친 것과 고치지 않은 것. */
const cell = (key: string, value: string, edited = false): FormCell => ({ key, value, edited });
const save = (b: Backend, cells: FormCell[], drawn?: string[]) => changeAnswers(b, 2026, (a) => applyForm(a, cells, drawn));

describe("결산 칸 저장 — 고친 칸만", () => {
  it("화면을 연 뒤 다른 탭이 고친 칸을 옛 값으로 덮지 않는다", async () => {
    const b = memoryBackend();
    await b.set("closing-answers", { region: "앞", byYear: { "2026": { pr_base: 1, pr_total: 2 } } });
    const mine = [cell("region", "앞"), cell("pr_base", "10", true), cell("pr_total", "2")];
    await save(b, [cell("region", "다른 탭", true), cell("pr_total", "20", true)]);
    await save(b, mine);
    expect(await loadAnswers(b)).toEqual({ region: "다른 탭", byYear: { "2026": { pr_base: 10, pr_total: 20 } } });
  });
  it("고쳐서 비운 칸은 모름(지움)", async () => {
    const b = memoryBackend();
    await save(b, [cell("region", "가", true), cell("carryLoss", "5", true)]);
    await save(b, [cell("region", "가"), cell("carryLoss", "", true)]);
    expect(await loadAnswers(b)).toEqual({ region: "가", byYear: { "2026": {} } });
  });
});

describe("주주 칸 저장 — 줄마다 바뀌지 않는 이름", () => {
  const two = { sh_0_name: "가", sh_0_share: 60, sh_1_name: "나", sh_1_share: 40 };
  const drawn = ["0", "1"];
  const cells = (over: Record<string, string> = {}, ids = drawn) => ids.flatMap((i) => (["name", "share"] as const).map((f) => {
    const k = `sh_${i}_${f}` as const; return cell(k, over[k] ?? String(two[k as keyof typeof two]), k in over);
  }));
  it("저장된 줄은 고치지 않으면 이름도 값도 그대로", async () => {
    const b = memoryBackend(); await b.set("closing-answers", two);
    await save(b, cells(), drawn);
    const { byYear: _, ...rest } = await loadAnswers(b);
    expect(rest).toEqual(two);
  });
  it("앞줄을 빼도 뒷줄의 이름은 그대로고, 그 사이 다른 탭이 더한 줄은 남는다", async () => {
    const b = memoryBackend(); await b.set("closing-answers", { ...two, sh_x1_name: "다" });
    await save(b, cells({}, ["1"]), drawn);
    const { byYear: _, ...rest } = await loadAnswers(b);
    expect(rest).toEqual({ sh_1_name: "나", sh_1_share: 40, sh_x1_name: "다" });
  });
  it("새 줄은 모든 칸을 저장하고, 다른 곳에서 뺀 줄은 고쳤을 때만 온전히 되살린다", async () => {
    const b = memoryBackend(); await b.set("closing-answers", {});
    await save(b, [...cells({ sh_1_share: "41" }), cell("sh_n_name", "라")], drawn);
    const { byYear: _, ...rest } = await loadAnswers(b);
    expect(rest).toEqual({ sh_1_name: "나", sh_1_share: 41, sh_n_name: "라" });
  });
  it("예전 글 한 덩어리는 처음 저장할 때 보이는 줄을 모두 칸으로 옮기고 지운다", async () => {
    const b = memoryBackend(); await b.set("closing-answers", { shareholders: "가 / 60\n나 / 40" });
    await save(b, cells(), []);
    const { byYear: _, ...rest } = await loadAnswers(b);
    expect(rest).toEqual(two);
  });
  it("두 PC에서 서로 다른 주주를 더하고 합치면 둘 다 온전히 남는다", async () => {
    const pc = async (name: string, at: string) => {
      const raw = memoryBackend(); await raw.set("closing-answers", two);
      const [id] = newShareholderIds(1);
      await save(trackedBackend(raw, () => new Date(at)), [...cells(), cell(`sh_${id}_name`, name, true), cell(`sh_${id}_share`, "1", true)], drawn);
      return raw;
    };
    const a = await pc("다", "2026-12-28T01:00:00Z"), b = await pc("라", "2026-12-28T02:00:00Z");
    await mergeSaved(a, { madeAt: null, ...await readBackupSnapshot(b) });
    await mergeSaved(b, { madeAt: null, ...await readBackupSnapshot(a) });
    const got = (await loadAnswers(a)) as Record<string, unknown>;
    expect(shareholderRows(got).map((i) => got[`sh_${i}_name`]).sort()).toEqual(["가", "나", "다", "라"]);
    expect(await loadAnswers(b)).toEqual(got);
  });
});
