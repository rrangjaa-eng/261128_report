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
  it("서버가 답하지 않으면 끝없이 기다리지 않고 실패로 알린다", async () => {
    const real = globalThis.fetch, wait = AbortSignal.timeout;
    AbortSignal.timeout = () => wait.call(AbortSignal, 5);
    globalThis.fetch = ((_u: unknown, i?: RequestInit) => new Promise((_, no) => { if (!i?.signal) no(new Error("시간 제한 없음")); else i.signal.addEventListener("abort", () => no(i.signal!.reason)); })) as typeof fetch;
    try { expect(await saveToCloud({ extension: ext, uploads: {}, now: new Date() })).toEqual({ ok: false, error: "오래 기다려도 답이 없습니다" }); }
    finally { globalThis.fetch = real; AbortSignal.timeout = wait; }
  });
  it("실패는 오류로, 화면 한 줄은 자료가 PC에 있다고 알린다", async () => {
    const r = await saveToCloud({ extension: ext, uploads: {}, now: new Date(), post: async () => ({ status: 502, json: async () => ({ error: "저장 실패(403)" }) }) });
    expect(r).toEqual({ ok: false, error: "저장 실패(403)" });
    expect(cloudLine(r, "16:35")).toContain("이 PC에 그대로");
    expect(cloudLine({ ok: true, saved: false, at: "" }, "16:35")).toContain("같습니다");
  });
});

import { loadCloudView, viewBackend, viewValues } from "./cloud";
import { memoryBackend } from "./localstore";
import { makeBackup } from "./backup/format";

describe("읽기 전용 보기(확장이 없는 기기)", () => {
  const backup = makeBackup({ extension: {}, uploads: {}, now: new Date("2026-12-02T00:00:00Z"), reportEdits: { a: { x: 1 } }, checkFixes: { trades: { k: "v" } }, settings: { minCash: 5 } });

  it("올려 둔 자료를 읽어 백업 모양으로 확인한다", async () => {
    const ok = await loadCloudView(async () => ({ status: 200, text: async () => JSON.stringify(backup) }));
    expect(ok.ok && ok.backup.madeAt).toBe("2026-12-02T00:00:00.000Z");
    expect(await loadCloudView(async () => ({ status: 404, text: async () => "" }))).toEqual({ ok: false, none: true, error: "올려 둔 자료가 없습니다" });
    expect((await loadCloudView(async () => ({ status: 200, text: async () => "{}" }))).ok).toBe(false);
    expect((await loadCloudView(async () => { throw new Error("끊김"); })).ok).toBe(false);
  });

  it("읽기는 백업 값 먼저, 쓰기는 메모리에만(이 기기 저장소는 그대로)", async () => {
    const disk = memoryBackend();
    await disk.set("minCash", 1); await disk.set("other", "local");
    const b = viewBackend(disk);
    expect(await b.get("minCash")).toBe(1);
    await b.set("minCash", 2);                       // 보통 때는 저장소에 쓴다
    expect(await disk.get("minCash")).toBe(2);
    b.viewOnly(viewValues(backup, { edits: "reportEdits", fixes: "checkFixes" }));
    expect(b.isView()).toBe(true);
    expect(await b.get("minCash")).toBe(5);
    expect(await b.get("reportEdits")).toEqual({ a: { x: 1 } });
    expect(await b.get("checkFixes")).toEqual({ trades: { k: "v" } });
    expect(await b.get("other")).toBe("local");
    await b.set("minCash", 9);
    expect(await b.get("minCash")).toBe(9);
    expect(await disk.get("minCash")).toBe(2);       // 저장소는 안 바뀜
  });
  // 저장 점검(2026-12-25): 휴대폰(보기)에서 서버에 못 보낸 일지는 백업 값이 아니라 이 기기 것이다. 메모리에만 두면 창을 닫을 때 사라진다.
  it("보기에서도 못 보낸 일지는 이 기기에 남고, 백업하는 값은 이 기기에 쓰지 않는다", async () => {
    const disk = memoryBackend(), b = viewBackend(disk);
    b.viewOnly(viewValues(backup, { edits: "reportEdits", fixes: "checkFixes" }));
    await b.atomic!(["worklogUnsent", "worklogUnsentUnreadable"], () => new Map([["worklogUnsent", { rev: "1" }]]));
    await b.set("worklogUnsentUnreadable", [1]);
    await b.set("watchNotes", { leave: [] });
    expect(await disk.get("worklogUnsent")).toEqual({ rev: "1" });
    expect(await disk.get("worklogUnsentUnreadable")).toEqual([1]);
    expect(await disk.get("watchNotes")).toBeUndefined();
    b.viewOnly(viewValues(backup, { edits: "reportEdits", fixes: "checkFixes" }));   // 다시 열어도
    expect(await b.get("worklogUnsent")).toEqual({ rev: "1" });
  });
});

describe("다시 열 때 같은 자료는 다시 올리지 않음(2026-12-04 느림 고침)", () => {
  it("조각 받은 시각·줄 수가 같으면 새 객체라도 안 보내고, 다시 모으면(받은 시각 바뀜) 보낸다", async () => {
    const mem = new Map<string, string>();
    const g = globalThis as unknown as { localStorage?: unknown; fetch: typeof fetch };
    const oldLs = g.localStorage, oldFetch = g.fetch;
    let posts = 0;
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    g.fetch = (async () => { posts++; return new Response(JSON.stringify({ saved: true }), { status: 200 }); }) as typeof fetch;
    try {
      const mk = (at: string) => ({ wehago_journal: { label: "분개장", parts: { a: { at, rows: [{ 금액: 1 }] } } } });
      const now = new Date("2026-12-04T00:00:00Z");
      expect(await saveToCloud({ extension: mk("t1"), uploads: {}, now, settings: { minCash: 1 } })).toMatchObject({ ok: true, saved: true });
      expect(await saveToCloud({ extension: mk("t1"), uploads: {}, now, settings: { minCash: 1 } })).toMatchObject({ ok: true, saved: false });
      expect(posts).toBe(1);
      await saveToCloud({ extension: mk("t1"), uploads: {}, now, settings: { minCash: 2 } });   // 직접 정한 값이 바뀜
      expect(posts).toBe(2);
      await saveToCloud({ extension: mk("t2"), uploads: {}, now, settings: { minCash: 2 } });   // 다시 모음
      expect(posts).toBe(3);
    } finally { g.localStorage = oldLs; g.fetch = oldFetch; }
  });
  // 코덱스 검토 화면 틀 M11(2026-12-16): 이 브라우저에 남기는 지문은 고정 길이 해시만(올린 엑셀·직접 정한 값 원문을 남기지 않음).
  it.each([2027, 2030])("이 브라우저에 남기는 지문에 자료 원문이 없다(%i년)", async (y) => {
    const mem = new Map<string, string>();
    const g = globalThis as unknown as { localStorage?: unknown; fetch: typeof fetch };
    const oldLs = g.localStorage, oldFetch = g.fetch;
    g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
    g.fetch = (async () => new Response(JSON.stringify({ saved: true }), { status: 200 })) as typeof fetch;
    try {
      const ext = { wehago_journal: { label: "분개장", parts: { a: { at: `${y}-01-02`, rows: [{ 금액: 1 }] } } } };
      const up = { upload_x: { label: "엑셀", parts: { b: { at: `${y}-01-02`, rows: [{ 거래처: "가나상사표시", 금액: 123456 }] } } } };
      await saveToCloud({ extension: ext, uploads: up, now: new Date(`${y}-01-02T00:00:00Z`), settings: { memo: "설정원문표시" } });
      const v = [...mem.values()].join("|");
      expect(v).toMatch(/^[0-9a-f]{64}$/);
      expect(v).not.toContain("가나상사표시");
      expect(v).not.toContain("설정원문표시");
    } finally { g.localStorage = oldLs; g.fetch = oldFetch; }
  });
});

it("200이어도 저장 확인이 없으면 실패, 다음 요청 때 전송을 재시도", async () => {
  const old = globalThis.fetch;
  const replies = ["안내 화면", "{}", '{"saved":false}', '{"saved":false,"same":true}'];
  globalThis.fetch = async () => new Response(replies.shift(), { status: 200 });
  try {
    const send = () => saveToCloud({ extension: ext, uploads: {}, now: new Date(), settings: { minCash: 8 } });
    for (let i = 0; i < 3; i++) expect((await send())?.ok).toBe(false);
    expect(await send()).toMatchObject({ ok: true, saved: false });
    expect(replies).toHaveLength(0);
  } finally { globalThis.fetch = old; }
});

it("행이 없는 자료의 삭제 기록과 교체 시각도 다시 전송한다", async () => {
  const old = globalThis.fetch, ls = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const mem = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: (k: string) => mem.get(k), setItem: (k: string, v: string) => mem.set(k, v),
  } });
  let posts = 0;
  globalThis.fetch = async () => { posts++; return new Response('{"saved":true}'); };
  try {
    const send = (at: string) => saveToCloud({ extension: { ...ext, wehago_card: { label: "카드", at, parts: {}, removed: { a: "2026-12-01" } } }, uploads: {}, now: new Date() });
    await send("2026-12-02");
    await send("2026-12-03");
    expect(posts).toBe(2);
  } finally {
    globalThis.fetch = old;
    if (ls) Object.defineProperty(globalThis, "localStorage", ls);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
});

it("마지막 조각을 뺀 기록만 남아도 서버로 보낸다", async () => {
  const source = { label: "분개장", parts: {}, at: "2026-12-02", removed: { a: "2026-12-01" } };
  const r = await saveToCloud({ extension: { wehago_journal: source }, uploads: {}, now: new Date(),
    post: async () => ({ status: 200, json: async () => ({ saved: true }) }) });
  expect(r).toMatchObject({ ok: true, saved: true });
});

it("읽기 전용에서 다른 기기의 변경 시각과 올린 자료를 혼합하지 않는다", async () => {
  const disk = memoryBackend();
  await disk.set("savedAt", { "s:minCash": { at: "old" } });
  await disk.set("uploads", { local: true });
  await disk.set("minCash", 50);
  const b = viewBackend(disk);
  b.viewOnly(viewValues(makeBackup({ extension: {}, uploads: {}, now: new Date(), savedAt: { "s:minCash": { at: "new", del: true } } }), { edits: "reportEdits", fixes: "checkFixes" }));
  expect(await b.get("savedAt")).toEqual({ "s:minCash": { at: "new", del: true } });
  expect(await b.get("uploads")).toEqual({});
  expect(await b.get("minCash")).toBeUndefined();
  expect(await disk.get("minCash")).toBe(50);
});

it("읽기 전용 보기에서 정한 값을 바꾸면 남지 않는다는 것을 알릴 수 있게 부른다(이 기기만의 값은 아님)", async () => {
  const lost: string[] = [], b = viewBackend(memoryBackend(), (k) => lost.push(k));
  await b.set("minCash", 1); expect(lost).toEqual([]);
  b.viewOnly(new Map());
  await b.set("minCash", 2); await b.set("worklogUnsent", { wl: 1 }); await b.atomic!(["teamTargets"], () => new Map([["teamTargets", {}]]));
  expect(lost).toEqual(["minCash", "teamTargets"]);
});

it("클라우드 자료를 받기 전에도 읽기 전용이다: 이 기기 값은 읽되 바꾼 값은 남기지 않고 알리며, 올려 둔 자료가 없으면 보통 저장소로 돌아간다", async () => {
  const lost: string[] = [], disk = memoryBackend(), b = viewBackend(disk, (k) => lost.push(k));
  await disk.set("minCash", 1);
  b.viewOnly(new Map());
  expect(await b.get("minCash")).toBe(1);
  await b.set("minCash", 2);
  expect(lost).toEqual(["minCash"]);
  expect(await disk.get("minCash")).toBe(1);
  b.viewOnly(null);
  expect(b.isView()).toBe(false);
  await b.set("minCash", 3);
  expect(await disk.get("minCash")).toBe(3);
});
