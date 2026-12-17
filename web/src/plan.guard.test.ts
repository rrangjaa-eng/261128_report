import { describe, expect, it } from "vitest";
// 자금계획 줄 규칙(조각 열쇠의 계획월·예정일·입금/지급·원전표 열쇠)과 날짜 칸 읽기는 server/planrow.mjs·server/ymd.mjs 한 곳(중복 계산 묶음 7).
// 다른 파일이 다시 자기 사본을 만들지 않게 막는다.
type Dirent = { name: string; isDirectory(): boolean };
type Fs = { readFileSync(p: string, e: "utf8"): string; readdirSync(p: string, o: { withFileTypes: true }): Dirent[] };
const fs = (await import("node:" + "fs")) as Fs;
const path = (await import("node:" + "path")) as { join(...p: string[]): string };
const ROOT = new URL("../../", import.meta.url).pathname;
const DIRS = ["web/src", "extension/src", "server"];
/** 원천 두 파일. */
const OWN = new Set(["server/planrow.mjs", "server/ymd.mjs"]);
/** 일부러 따로 세는 곳: 대표 보고 스스로 점검(원본 칸에서 다시 셈해 견줌)은 지급 날 읽기만. payreq.ts 는 지급 날·등록일의 원천. */
const EXEMPT: Record<string, string> = { "web/src/report/selfaudit.ts": "payDue", "web/src/calc/payreq.ts": "payreq.ts" };
const files: string[] = [];
const walk = (d: string) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
  const p = `${d}/${e.name}`;
  if (e.isDirectory()) { if (e.name !== "node_modules" && e.name !== "test") walk(p); }
  else if (/\.(ts|js|mjs)$/.test(e.name) && !/\.(test|guard\.test)\.|\.d\.mts$/.test(e.name)) files.push(p);
} };
DIRS.forEach(walk);
const RULES: [string, RegExp][] = [
  ["원전표 비고 모양", /\\d\{10\}\)\\s\*-\\s\*\(\\d\{8\}\)/],
  ["da_fplan 예정일", /da_fplan.*(padStart|\.slice\(|Number\(|parseInt\(|\.length)|(padStart|Number\(|parseInt\().*da_fplan/],
  ["조각 열쇠 date 칸", /URLSearchParams\([^)]*\)\.get\("date"\)|date=\(\\d\{6\}\)|param\([^)]*"date"\)/],
  ["달력 날짜 검사 사본", /getUTCMonth\(\)\s*===\s*m\s*-\s*1/],
  ["yn_inout 글자 판정", /[!=]==\s*["'](입금|지급|출금)["']|["'](입금|지급|출금)["']\s*[!=]==|\bcase\s+["'](입금|지급)["']/],
  ["지급요청 날 읽기(payreq.ts payDue)", /normDate\(str\(\w+\??\.지급(예정|요청)일\)|지급예정일.*(\|\||\?\?).*지급요청일|ymd\(\w+\??\.지급(예정|요청)일/],
  ["등록일 읽기(payreq.ts payReg)", /normDate\([^)]*등록일|등록일"?\]?\)\)?\.?\w*\s*;?\s*$|\/\^\(\\d\{4\}\)\[-\.\]/],
];
describe("자금계획 줄 규칙·날짜 읽기 한 곳", () => {
  it("server/planrow.mjs·ymd.mjs 밖에 사본이 없다", () => {
    const hits: string[] = [];
    for (const f of files) {
      if (OWN.has(f)) continue;
      const lines = fs.readFileSync(path.join(ROOT, f), "utf8").split("\n");
      lines.forEach((l: string, i: number) => { for (const [name, re] of RULES) if (re.test(l) && !(EXEMPT[f] && name.includes(EXEMPT[f]!))) hits.push(`${f}:${i + 1} ${name}`); });
    }
    expect(hits).toEqual([]);
  });
});
