import { describe, expect, it } from "vitest";
// 계산 정의 한 곳(중복 계산 묶음 8): 초기이월 → 거래처별 잔액은 calc/openingtrade.ts openingTradeBalances,
// 계산서 안 낸 매출(견적 − 장부 매출 전부)은 calc/projects.ts planOf 의 plan.unbilled. 다른 파일이 사본을 다시 만들지 않게 막는다.
type Dirent = { name: string; isDirectory(): boolean };
type Fs = { readFileSync(p: string, e: "utf8"): string; readdirSync(p: string, o: { withFileTypes: true }): Dirent[] };
const fs = (await import("node:" + "fs")) as Fs;
const path = (await import("node:" + "path")) as { join(...p: string[]): string };
const ROOT = new URL("../../", import.meta.url).pathname;
/** openingtrade.ts = 원천. keys.ts = 차입금 거래처 「있는지」만 보는 곳(금액을 더하지 않음, openingtrade 가 keys 를 읽어 거꾸로 부르면 순환). */
const OWN = new Set(["web/src/calc/openingtrade.ts", "web/src/calc/keys.ts"]);
const files: string[] = [];
const walk = (d: string) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
  const p = `${d}/${e.name}`;
  if (e.isDirectory()) walk(p);
  else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) files.push(p);
} };
walk("web/src");
describe("계산 정의 한 곳", () => {
  it("견적 − 장부 매출은 projects.ts planOf 밖에서 셈하지 않는다", () => {
    const hits: string[] = [];
    for (const f of files) {
      // 차이 표(profitgap·gapclues)는 원 단위로 먼저 맞춘 견적·매출로 셈한다(원인별 합이 차이와 원 단위로 같게) — 표에 보이는 숫자와 같은 몫.
      if (f === "web/src/calc/projects.ts" || f === "web/src/calc/gapclues.ts") continue;
      fs.readFileSync(path.join(ROOT, f), "utf8").split("\n").forEach((l, i) => { if (/quote\s*-\s*[\w.?]*(whole\.revenue|\brev\b|\.revenue\b)/.test(l)) hits.push(`${f}:${i + 1}`); });
    }
    expect(hits).toEqual([]);
  });
  it("openingtrade.ts 밖에서 mn_amt 를 거래처별로 읽지 않는다", () => {
    const hits: string[] = [];
    for (const f of files) {
      if (OWN.has(f)) continue;
      const src = fs.readFileSync(path.join(ROOT, f), "utf8");
      src.split("\n").forEach((l, i) => { if (/\.mn_amt\b/.test(l) && /\.cd_trade\b/.test(l) && !/mn_amt\s*:/.test(l)) hits.push(`${f}:${i + 1}`); });
    }
    expect(hits).toEqual([]);
  });
});
