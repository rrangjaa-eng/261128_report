import { describe, expect, it } from "vitest";
import { keepTrying } from "./keepTrying";

const setup = (ok: () => boolean) => {
  let t = 0, due = true, runs = 0;
  const k = keepTrying({ due: () => due, run: async () => { runs++; if (ok()) due = false; }, now: () => t });
  return { k, at: (v: number) => { t = v; }, runs: () => runs, need: () => { due = true; } };
};
describe("못 보낸 것을 저절로 다시 보내기", () => {
  it("보낼 것이 없으면 부르지 않는다", async () => {
    const s = setup(() => true);
    await s.k.now(); await s.k.now(); await s.k.tick();
    expect(s.runs()).toBe(1);
  });
  it("실패가 이어지면 점점 늦게(최대 5분), 연결이 돌아오면 바로", async () => {
    const s = setup(() => false);
    await s.k.tick(); expect(s.runs()).toBe(0);          // 처음 본 때부터 30초 뒤
    s.at(30_000); await s.k.tick(); expect(s.runs()).toBe(1);
    s.at(60_000); await s.k.tick(); expect(s.runs()).toBe(1);
    s.at(90_000); await s.k.tick(); expect(s.runs()).toBe(2);
    for (let i = 0; i < 6; i++) { s.at(90_000 + (i + 1) * 3_600_000); await s.k.tick(); }
    const n = s.runs();
    s.at(90_000 + 6 * 3_600_000 + 299_000); await s.k.tick(); expect(s.runs()).toBe(n);
    s.at(90_000 + 6 * 3_600_000 + 300_000); await s.k.tick(); expect(s.runs()).toBe(n + 1);
    await s.k.now(); expect(s.runs()).toBe(n + 2);
  });
  it("창으로 돌아올 때는 바로 보내되, 방금(30초 안) 해 봤으면 다시 하지 않는다", async () => {
    const s = setup(() => false);
    await s.k.back(); expect(s.runs()).toBe(1);
    s.at(10_000); await s.k.back(); expect(s.runs()).toBe(1);
    s.at(30_000); await s.k.back(); expect(s.runs()).toBe(2);
  });
  it("보내는 중에는 겹쳐 보내지 않는다", async () => {
    let done!: () => void, runs = 0;
    const k = keepTrying({ due: () => true, run: () => { runs++; return new Promise<void>((r) => { done = r; }); }, now: () => 0 });
    const a = k.now(); void k.now(); expect(runs).toBe(1); done(); await a;
  });
  it("보내다 오류가 나도 다음 차례에 다시 보낸다", async () => {
    let runs = 0;
    const k = keepTrying({ due: () => true, run: async () => { runs++; throw new Error("x"); }, now: () => 0 });
    await k.now(); await k.now(); expect(runs).toBe(2);
  });
});
