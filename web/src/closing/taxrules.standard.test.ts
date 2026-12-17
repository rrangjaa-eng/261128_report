// 세금 규칙은 한 곳에서만 센다(2026-12-17 사용자: 「땜빵하지 말고 근원부터」).
// 정액 상각 몫은 fixedassets.ts straightIn, 지방소득세는 rules.ts localOf·localTax 와 그 비율 값만 쓴다.
// 예전엔 corptax.ts 가 정액 상각식을 두 번 다시 썼고, 배당 계산이 법인 지방소득세 비율로 개인 지방소득세를 반올림해 셌다.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("../", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));
const scan = (bad: RegExp, allow: string[]) => {
  const hits: string[] = [];
  for (const f of files) if (!allow.includes(f)) fs.readFileSync(new URL(f, root), "utf8").split("\n").forEach((l, i) => {
    if (bad.test(l)) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
  });
  return hits;
};

describe("세금 규칙 한 곳", () => {
  it("정액 상각식(원가 ÷ 내용연수)은 fixedassets.ts 밖에서 다시 쓰지 않는다", () => {
    expect(scan(/\/\s*[\w.]*\blife\b\s*\*/, ["closing/fixedassets.ts"])).toEqual([]);
  });
  it("지방소득세는 (1 + 비율)을 곱해 반올림하지 않고 localOf 로 센다", () => {
    expect(scan(/Math\.round\([^\n]*\(1 \+ [\w.]*local\)/, [])).toEqual([]);
  });
  it("법인 지방소득세 비율 키는 법인세 계산(rules.ts)과 조문 대조(lawwatch.ts)만 쓴다", () => {
    expect(scan(/"지방소득세비율"/, ["closing/rules.ts", "closing/lawwatch.ts"])).toEqual([]);
  });
});
