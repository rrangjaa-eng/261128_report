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
    expect(scan(/\bcost\s*\/\s*[\w.]*\blife\b|\/\s*[\w.]*\blife\b\s*\*/, ["closing/fixedassets.ts"])).toEqual([]);
  });
  it("세금 끝수 10원 버림은 rules.ts tenWon 한 벌", () => {
    expect(scan(/Math\.floor\([^\n]*\/\s*10\)\s*\*\s*10\b/, ["closing/rules.ts"])).toEqual([]);
  });
  it("지방소득세 비율을 숫자로 박지 않는다((1 + 비율) 반올림·× 0.1·× 1.1)", () => {
    expect(scan(/Math\.round\([^\n]*\(1 \+ [\w.]*local\)|\btax\s*\*\s*0\.1\b|\brate\s*\*\s*1\.1\b|-\s*0\.1\)\s*<=/, [])).toEqual([]);
  });
  it("지방소득세 비율 키는 rules.ts(값)·lawwatch.ts(조문 대조)·dividend.ts(근거 목록)만 쓴다", () => {
    expect(scan(/"(개인)?지방소득세비율"/, ["closing/rules.ts", "closing/lawwatch.ts", "closing/dividend.ts"])).toEqual([]);
    expect(scan(/"지방소득세비율"/, ["closing/rules.ts", "closing/lawwatch.ts"])).toEqual([]);
  });
  it("세율·기준 금액을 글에 숫자로 박지 않는다(기준표 값: dividendLineRate·corpLocalRate·personLocalRate·금융소득기준)", () => {
    expect(scan(/15\.4\s*%|0\.154\b|3\.3\s*%|8\.8\s*%|(법인세|소득세|산출세액)의 (약 )?10%|금융소득[^\n]*20,000,000원/, ["closing/rules.ts"])).toEqual([]);
  });
  it("세금 계산은 그해 기준표 비율을 쓴다(LATEST 고정 금지)", () => {
    expect(scan(/(person|corp)LocalRate\(LATEST\)|dividendLineRate\(LATEST\)/, [])).toEqual([]);
  });
  it("원천 소득세율·중소기업 매출 기준은 기준표(withholdOf·중소기업매출상한/하한)에서 읽는다(전수 조사 묶음 6)", () => {
    expect(scan(/\b0\.03\s*,\s*0\.08\b|\b(1500|400)e8\b|(40|150),000,000,000원/, ["closing/rules.ts"])).toEqual([]);
  });
});
