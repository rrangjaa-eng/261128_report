// 저장소 열쇠 가드(2026-12-25): 이 브라우저 저장소에 쓰는 열쇠는 모두 백업에 싣거나, 싣지 않는 까닭을 적는다.
// 전에는 새 입력 칸(경영 살핌 직접 넣는 칸)·조문 확인 기록이 목록에 빠져, 사이트 데이터를 지우면 사라졌다.
import { describe, expect, it } from "vitest";
import { BACKUP_KEYS } from "./snapshot";
import { DEVICE_KEYS } from "./settings";

const src = new Map(Object.entries(import.meta.glob<string>("../**/*.ts", { query: "?raw", import: "default", eager: true })).filter(([f]) => !f.endsWith(".test.ts")));

/** 코드가 쓰는 열쇠: set·updateStored·updateStoredAll·changeStored 의 열쇠 자리. 이름은 그 파일(없으면 다른 파일)의 상수에서 찾는다. */
function writtenKeys(): { key: string; file: string }[] {
  const constsOf = (s: string) => {
    const m = new Map([...s.matchAll(/\b([A-Z][A-Z_]*)\s*=\s*"([^"]+)"/g)].map(x => [x[1]!, x[2]!]));
    for (const x of s.matchAll(/\bconst ([A-Z][A-Z_]*) = ([A-Z][A-Z_]*);/g)) if (m.has(x[2]!)) m.set(x[1]!, m.get(x[2]!)!);   // 다른 이름으로 내보낸 것
    return m;
  };
  const all = new Map([...src.values()].flatMap(s => [...constsOf(s)]));
  const out: { key: string; file: string }[] = [];
  for (const [file, s] of src) {
    const own = constsOf(s);
    const names = [
      ...[...s.matchAll(/\b(?:backend|disk|b|g|guard|settings|watchStore)\.set\(\s*([A-Z][A-Z_]*|"[^"]+")\s*,/g)].map(m => m[1]!),
      ...[...s.matchAll(/\bupdateStored(?:<.*?>)?\(\s*[\w.]+\s*,\s*([A-Z][A-Z_]*|"[^"]+")/g)].map(m => m[1]!),
      ...[...s.matchAll(/\b(?:changeStored|updateStoredAll)\(\s*[\w.]+\s*,\s*\[([^\]]*)\]/g)].flatMap(m => m[1]!.split(",").map(x => x.trim()).filter(x => /^([A-Z][A-Z_]*|"[^"]+")$/.test(x))),
    ];
    for (const n of names) out.push({ key: n.startsWith("\"") ? n.slice(1, -1) : own.get(n) ?? all.get(n) ?? `모르는 이름 ${n}`, file });
  }
  return out;
}

describe("저장소 열쇠는 모두 백업에 싣거나 까닭이 있다", () => {
  const used = writtenKeys();
  it("찾는 방법이 살아 있다(알려진 열쇠를 찾아낸다)", () => {
    const keys = new Set(used.map(u => u.key));
    for (const k of ["watchNotes", "closing-articles", "closing-estlog", "transferLog", "worklogUnsent", "minCash", "loanDue", "forecastLog", "uploads"]) expect([...keys]).toContain(k);
  });
  it("빠진 열쇠가 없다", () => {
    const known = new Set<string>([...BACKUP_KEYS, ...Object.keys(DEVICE_KEYS)]);
    expect(used.filter(u => !known.has(u.key))).toEqual([]);
  });
  it("백업에 싣는 열쇠를 「싣지 않음」에 겹쳐 적지 않는다", () => {
    expect(Object.keys(DEVICE_KEYS).filter(k => BACKUP_KEYS.includes(k))).toEqual([]);
  });
});
