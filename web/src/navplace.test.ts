import { afterEach, describe, expect, it, vi } from "vitest";
import { keepPlace, MAX_PLACES, mountPlaces, movesOn, reached } from "./navplace";

describe("보던 자리 기억", () => {
  it("방문마다 하나씩 적고, 오래된 것부터 버린다", () => {
    let m: Record<string, number> = {};
    for (let i = 0; i < MAX_PLACES + 5; i++) m = keepPlace(m, `n${i}`, i + 1);
    expect(Object.keys(m)).toHaveLength(MAX_PLACES);
    expect(m.n0).toBeUndefined(); expect(m[`n${MAX_PLACES + 4}`]).toBe(MAX_PLACES + 5);
  });
  it("같은 방문은 마지막 자리만, 맨 위로 돌아가 있었으면 적지 않는다", () => {
    expect(keepPlace({ a: 10, b: 5 }, "a", 30)).toEqual({ b: 5, a: 30 });
    expect(keepPlace({ a: 10, b: 5 }, "a", 0)).toEqual({ b: 5 });
  });
  it("표가 아직 짧으면(그리는 중) 더 기다린다", () => {
    expect(reached({ scrollHeight: 900, clientHeight: 600 }, 500)).toBe(false);
    expect(reached({ scrollHeight: 1200, clientHeight: 600 }, 500)).toBe(true);
  });
});

describe("표가 길어지기를 기다리는 동안", () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it("다른 화면으로 가도 가려던 자리를 잃지 않는다", () => {
    vi.useFakeTimers();
    const kept: Record<string, string> = { navPlace: JSON.stringify({ a: 800 }) }, on: Record<string, (e: unknown) => void> = {};
    vi.stubGlobal("sessionStorage", { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => { kept[k] = v; } });
    vi.stubGlobal("history", { state: { navAt: "a" }, replaceState: () => {} });
    vi.stubGlobal("addEventListener", (ev: string, f: (e: unknown) => void) => { on[ev] = f; });
    vi.stubGlobal("window", globalThis); vi.stubGlobal("scrollY", 0); vi.stubGlobal("scrollTo", () => {});
    vi.stubGlobal("document", { documentElement: { scrollHeight: 100, clientHeight: 100 } });
    const p = mountPlaces(() => null);
    p.arrive(); vi.advanceTimersByTime(200); p.leave();
    expect(JSON.parse(kept.navPlace!)).toEqual({ a: 800 });
    // 새로고침 단축키는 화면을 움직이는 키가 아니다
    p.arrive(); on.keydown!({ type: "keydown", key: "F5" }); on.pagehide!({});
    expect(JSON.parse(kept.navPlace!)).toEqual({ a: 800 });
    on.keydown!({ type: "keydown", key: "PageUp" }); on.pagehide!({});
    expect(JSON.parse(kept.navPlace!)).toEqual({});
  });
  it("새로고침·뒤로 가기 단축키와 누르고만 있는 키는 직접 움직인 것이 아니다", () => {
    const k = (key: string, more = {}) => movesOn({ type: "keydown", key, ...more } as KeyboardEvent);
    for (const x of [k("F5"), k("Control"), k("r", { ctrlKey: true }), k("r", { metaKey: true }), k("ArrowLeft", { altKey: true })]) expect(x).toBe(false);
    for (const x of [k("PageDown"), k(" "), k("Tab"), k("End", { ctrlKey: true }), movesOn({ type: "wheel" } as Event)]) expect(x).toBe(true);
  });
});
