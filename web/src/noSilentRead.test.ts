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
  // 읽기·저장 약속의 실패를 .catch(() => {}) 로 버리지 않는다(전수 조사 묶음 9: 위 검사는 get(…) 꼴만 봤다). 알릴 곳은 failNote failed(…).
  // 남는 곳: 차례 줄(chain = p.catch…: 오류는 p 를 기다리는 쪽이 받음)과 아래 ALLOW(그 줄 글자 그대로, 까닭).
  const ALLOW: { file: string; text: string; why: string }[] = [
    { file: "./main.ts", text: 'fetch("/api/me").then((r) => (r.ok ? r.json() : null)).then((me) => { if (me) $("who").textContent = me.email; }).catch(() => {});', why: "자료 화면 아래 계정 글자만 그림, 계산·저장 없음" },
    { file: "./localstore.ts", text: "queues.set(b, next.catch(() => undefined)); // 뒤의 작업은 계속하고 이번 오류는 호출자에게 넘긴다.", why: "차례 줄: 오류는 next 를 기다리는 호출자가 받음" },
  ];
  it("약속 실패를 빈 함수로 버리지 않는다(차례 줄·정한 곳 말고)", () => {
    const bad = Object.entries(RAW).flatMap(([p, s]) =>
      s.split("\n").map((l, i) => [i + 1, l] as const)
        .filter(([, l]) => !/^\s*(\/\/|\*)/.test(l) && /\.catch\(\s*(?:\(\s*_?\w*\s*\)\s*=>\s*(?:\{\s*\}|undefined)|function\s*\(\s*\)\s*\{\s*\})\s*\)/.test(l) && !/^\s*chain = \w+\.catch\(\(\) => \{\}\);/.test(l))
        .filter(([, l]) => !ALLOW.some((a) => a.file === p && a.text === l.trim()))
        .map(([n]) => `${p}:${n}`));
    expect(bad).toEqual([]);
  });
  it("남겨 둔 줄은 지금도 그 파일에 있다(쓸모없어진 예외를 남기지 않음)", () => {
    expect(ALLOW.filter((a) => !(RAW[a.file] ?? "").split("\n").some((l) => l.trim() === a.text))).toEqual([]);
  });
});
