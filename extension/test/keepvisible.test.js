import { describe, it, expect, vi } from "vitest";
import { installKeepVisible } from "../src/keep-visible.js";

function fakeEnv(hidden) {
  const listeners = [];
  const doc = { _hidden: hidden, addEventListener: (t, f, c) => listeners.push([t, f, c]) };
  Object.defineProperty(doc, "hidden", { get() { return this._hidden; }, configurable: true });
  Object.defineProperty(doc, "visibilityState", { get() { return this._hidden ? "hidden" : "visible"; }, configurable: true });
  const rafCalls = [];
  const win = {
    requestAnimationFrame: (cb) => { rafCalls.push(cb); return rafCalls.length; },
    cancelAnimationFrame: vi.fn(),
    setTimeout: (cb, ms) => setTimeout(cb, ms),
    clearTimeout: (id) => clearTimeout(id),
    performance: { now: () => 1 },
  };
  return { doc, win, listeners, rafCalls };
}

describe("installKeepVisible", () => {
  it("숨은 탭에서도 화면이 보이는 중이라고 알린다", () => {
    const { doc, win } = fakeEnv(true);
    installKeepVisible(win, doc);
    expect(doc.hidden).toBe(false);
    expect(doc.visibilityState).toBe("visible");
  });
  it("숨은 동안에는 그리기 요청을 타이머로 돌린다", async () => {
    const { doc, win, rafCalls } = fakeEnv(true);
    installKeepVisible(win, doc);
    const cb = vi.fn();
    win.requestAnimationFrame(cb);
    expect(rafCalls.length).toBe(0);
    await new Promise((r) => setTimeout(r, 40));
    expect(cb).toHaveBeenCalledTimes(1);
  });
  it("보이는 동안에는 원래 그리기 요청을 쓰고, 취소도 된다", async () => {
    const { doc, win, rafCalls } = fakeEnv(false);
    installKeepVisible(win, doc);
    const id = win.requestAnimationFrame(() => {});
    expect(rafCalls.length).toBe(1);
    win.cancelAnimationFrame(id);
    doc._hidden = true;
    const cb = vi.fn();
    const id2 = win.requestAnimationFrame(cb);
    win.cancelAnimationFrame(id2);
    await new Promise((r) => setTimeout(r, 40));
    expect(cb).not.toHaveBeenCalled();
  });
  it("보임 바뀜 알림을 화면 코드에 넘기지 않는다", () => {
    const { doc, win, listeners } = fakeEnv(true);
    installKeepVisible(win, doc);
    const l = listeners.find(([t]) => t === "visibilitychange");
    expect(l && l[2]).toBe(true);
    const e = { stopImmediatePropagation: vi.fn() };
    l[1](e);
    expect(e.stopImmediatePropagation).toHaveBeenCalled();
  });
  it("두 번 켜도 한 번만 바꾼다", () => {
    const { doc, win } = fakeEnv(true);
    installKeepVisible(win, doc);
    const f = win.requestAnimationFrame;
    installKeepVisible(win, doc);
    expect(win.requestAnimationFrame).toBe(f);
  });
});
