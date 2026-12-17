// 저장 값을 읽다 실패하면 조용히 빈 값으로 계산·저장하지 않는다(땜빵 전수 조사 묶음 1, 2026-12-17).
// 읽기만 하는 값은 readNoted, 다시 쓰는 값은 guardedStore·updateStored 를 쓴다(못 읽으면 화면 아래 알림, 덮어쓰지 않음).
import { describe, it, expect } from "vitest";

const RAW = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;

describe("저장 값 읽기 실패를 삼키지 않는다", () => {
  it("…get(키).catch(() => null·undefined·{}·[]) 꼴이 없다", () => {
    const bad = Object.entries(RAW).flatMap(([p, s]) =>
      s.split("\n").map((l, i) => [i + 1, l] as const)
        .filter(([, l]) => /\.get\([^)]*\)\s*\.catch\(\s*\(\)\s*=>\s*(null|undefined|\{\}|\[\])\s*\)/.test(l))
        .map(([n]) => `${p}:${n}`));
    expect(bad).toEqual([]);
  });
});
