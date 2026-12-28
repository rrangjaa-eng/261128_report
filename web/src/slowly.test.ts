// 긴 계산을 나눠 돌리기(slowly.ts): 결과는 한 번에 돌린 것과 같고, 사이사이 누름을 먼저 받는다(2026-12-28 「메뉴를 눌러도 한참 걸려」).
import { describe, it, expect } from "vitest";
import { breathe, job } from "./slowly";
import { makeRecalc, NEEDS } from "./recalc";

const busy = (ms: number) => { const t = performance.now(); while (performance.now() - t < ms); };
function* parts(n: number, ms: number, log: number[] = []) { for (let i = 0; i < n; i++) { busy(ms); log.push(i); yield; } return log.length; }

describe("job", () => {
  it("한 번에 끝내도, 나눠 끝내도 같은 결과이고 부분은 한 번씩만 돈다", async () => {
    const a: number[] = [], b: number[] = [];
    expect(job(parts(4, 0, a)).now()).toBe(4);
    expect(await job(parts(4, 0, b)).slowly()).toBe(4);
    expect(a).toEqual([0, 1, 2, 3]);
    expect(b).toEqual(a);
  });
  it("나눠 돌리는 사이에 들어온 일(누름)이 계산이 끝나기 전에 돈다", async () => {
    const order: string[] = [];
    setTimeout(() => order.push("누름"), 0);
    await job(parts(10, 20)).slowly().then(() => order.push("끝"));
    expect(order).toEqual(["누름", "끝"]);
  });
  it("나눠 돌리는 중에 값이 급하면 남은 것만 이어 끝낸다(처음부터 다시 하지 않음)", async () => {
    const log: number[] = [], j = job(parts(10, 20, log)), slow = j.slowly();
    await breathe();
    expect(j.now()).toBe(10);
    expect(await slow).toBe(10);
    expect(log).toHaveLength(10);
  });
  it("계산하다 멈춘 까닭은 몇 번을 물어도 같다", async () => {
    const j = job((function* () { yield; throw new Error("멈춤"); })());
    await expect(j.slowly()).rejects.toThrow("멈춤");
    expect(() => j.now()).toThrow("멈춤");
  });
});

it("다시 계산은 긴 단계 사이에 쉬어 누름을 먼저 받는다", async () => {
  const order: string[] = [];
  const recalc = makeRecalc(Object.keys(NEEDS).map((name) => ({ name, run: () => { busy(20); order.push(name); } })), () => ({ all: {}, fixes: {} as never }));
  setTimeout(() => order.push("누름"), 0);
  await recalc("data");
  expect(order.indexOf("누름")).toBeGreaterThan(0);
  expect(order.indexOf("누름")).toBeLessThan(order.length - 1);
});
