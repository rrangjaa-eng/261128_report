// 긴 계산을 나눠 돌리기(slowly.ts): 결과는 한 번에 돌린 것과 같고, 사이사이 누름을 먼저 받는다(2026-12-28 「메뉴를 눌러도 한참 걸려」).
import { describe, it, expect } from "vitest";
import { breathe, job, refresher } from "./slowly";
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

describe("refresher — 같은 화면을 다시 세는 일은 한 번에 하나만", () => {
  /** 한 번 세는 데 여러 번 쉬고, 끝날 때 아직 새것이면 그린다. */
  const screen = () => {
    const log = { runs: 0, together: 0, most: 0, drawn: [] as string[] };
    const r = refresher<string>(async (v, fresh) => {
      log.runs++; log.most = Math.max(log.most, ++log.together);
      for (let i = 0; i < 5; i++) await breathe();
      log.together--;
      if (fresh()) log.drawn.push(v);
    });
    return { log, r };
  };
  it("도는 사이 거듭 불러도 서로 처음으로 돌리지 않고, 가장 나중 자료로 한 번 그린다", async () => {
    const { log, r } = screen();
    const a = r.show("옛"); await breathe();
    const b = r.show("새");
    await Promise.all([a, b]);
    expect(log).toMatchObject({ runs: 2, most: 1, drawn: ["새"] });
  });
  it("정한 값만 바뀌었으면(again) 도는 중인 새 자료를 옛 자료로 되돌리지 않는다", async () => {
    const { log, r } = screen();
    await r.again();                       // 아직 한 번도 안 그렸으면 할 일이 없다
    expect(log.runs).toBe(0);
    await r.show("옛");
    const a = r.show("새"); await breathe();
    await Promise.all([a, r.again()]);
    expect(log.drawn).toEqual(["옛", "새"]);
    expect(log.most).toBe(1);
  });
  it("도는 사이 값이 저장되면(touch) 그 값으로 다시 센다. 멈춘 뒤에도 다시 부를 수 있다", async () => {
    const { log, r } = screen();
    const a = r.show("자료"); await breathe(); r.touch(); await a;
    expect(log).toMatchObject({ runs: 2, drawn: ["자료"] });
    let bad = true;
    const x = refresher<number>(async () => { if (bad) throw new Error("멈춤"); });
    await expect(x.show(1)).rejects.toThrow("멈춤");
    bad = false; await x.show(2);
  });
});
