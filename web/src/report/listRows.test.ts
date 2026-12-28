// 보고서 목록의 「고친 곳」 숫자 때문에 지난주 보고를 통째로 다시 세지 않는다(2026-12-28 사이트 느림: 자료가 바뀔 때마다 약 0.9초).
import { afterEach, describe, expect, it, vi } from "vitest";
import { setFailSink } from "../failNote";
import { memoryBackend } from "../localstore";
import { makeSample } from "../mock/sample";
import { EDITS_KEY, setRow } from "./edits";
import type { OwnData } from "./fromCalc";

const built = vi.hoisted(() => ({ n: 0, fail: false }));
vi.mock("./fromCalc", async (orig) => ({ ...(await orig<object>()), buildOwnParts: function* () { built.n++; yield; if (built.fail) throw new Error("앞 주 계산 오류"); return null; } }));
vi.mock("./gate", async (orig) => ({ ...(await orig<object>()), reportBlocks: () => [] }));   // 자료 신선도는 이 시험의 관심이 아니다

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); built.fail = false; setFailSink(() => {}); });

async function mounted(hash: string, mgmt?: HTMLElement) {
  const { mountReport } = await import("./reportPage");
  const el = { innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement;
  vi.stubGlobal("addEventListener", () => {}); vi.stubGlobal("window", { addEventListener() {} }); vi.stubGlobal("location", { hash }); vi.stubGlobal("document", { title: "", getElementById: () => null });
  const m = makeSample(), p = Object.assign(m.payouts[0]!, { key: "plan:0000000100-2026113000" }), db = memoryBackend();
  const live = setRow(m, {}, "pay", p.key, { what: "고친 글" }, new Date()), one = Object.values(live)[0]!;
  await db.set(EDITS_KEY, { ...live, "pay|없는줄|what": { ...one, key: "없는줄" } });
  const state = { data: { model: m, missing: [] } as unknown as OwnData, st: { added: new Set() }, captures: {}, minCash: null };   // 자료(captures)는 실제처럼 바뀌기 전까지 같은 객체
  const page = mountReport(el, db, () => "20261201", { state: () => state } as never, undefined, mgmt);
  return { page, el };
}

it("고친 줄이 이번 자료에 없어도 목록은 지난주 보고를 만들지 않고, 숫자는 살아 있는 것만 센다", async () => {
  const { page } = await mounted("#today");
  await page.show();
  built.n = 0;
  const week = page.list()[0]!;
  expect(built.n).toBe(0);
  expect(week).toMatchObject({ kind: "대표 주간 보고", status: expect.stringContaining("고친 곳 1") });
});

it("보고서는 지난주 보고를 다 세기를 기다리지 않고 바로 그려지고, 다 세면 자료에서 빠진 줄이 옆 칸에 더해진다", async () => {
  const { page, el } = await mounted("#report/week"), box = { outerHTML: "" };
  const showing = page.show().then(() => el.innerHTML);
  (el as unknown as { querySelector: (s: string) => unknown }).querySelector = (s) => (s === "#report-edits" ? box : null);
  const first = await showing;
  expect(first).toContain("고친 곳 1");
  expect(first).not.toContain("자료에서 빠져");
  await vi.waitFor(() => expect(box.outerHTML).toContain("자료에서 빠져"));
});

describe("지난주 보고 계산이 실패하면", () => {
  const NOTE = "앞 주 보고에서 고친 줄을 찾지 못했습니다(앞 주 계산 오류).";
  const failing = () => { built.fail = true; const notes: string[] = []; setFailSink((x) => notes.push(x)); vi.spyOn(console, "error").mockImplementation(() => {}); return notes; };

  it("알리고, 보고서는 다시 그려도 그대로 열린다(빠졌는지 모르는 줄을 「빠짐」으로 적지 않는다)", async () => {
    const notes = failing(), { page, el } = await mounted("#report/week");
    await page.show();
    expect(el.innerHTML).toContain("고친 곳 1");
    await vi.waitFor(() => expect(notes).toEqual([NOTE]));
    el.innerHTML = "";
    await page.show();
    expect(el.innerHTML).toContain("고친 곳 1");
    expect(el.innerHTML).not.toContain("자료에서 빠져");
  });

  it("경영관리 보고도 「계산하는 중입니다.」에 멈추지 않고 그려진다", async () => {
    const mg = { innerHTML: "", addEventListener() {}, querySelector: () => null, querySelectorAll: () => [] } as unknown as HTMLElement;
    const notes = failing(), { page } = await mounted("#mgmt/week", mg);
    await page.show();
    await vi.waitFor(() => expect(notes).toEqual([NOTE]));
    expect(mg.innerHTML).toContain("mgdoc");
    expect(mg.innerHTML).not.toContain("계산하는 중입니다.");
  });
});
