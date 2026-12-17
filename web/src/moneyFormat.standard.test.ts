// 금액 꼴은 calc/money.ts(amt·wonT·signedAmt·eok) 한 곳에서만 만든다(사용 편의성 3-나, 2026-12-17).
// 화면마다 따로 만든 금액 꼴 함수(won·W·wn…)가 「원」 붙임·음수 표시·−0 처리를 서로 다르게 했다(제안서 V2).
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts") && f !== "calc/money.ts");
// 금액을 숫자 글자로 바꾸는 줄: 「원」을 붙이거나, 반올림한 값을 쉼표 글자로 바꾸거나, 금액 꼴 이름의 함수를 만드는 줄.
const BAD = [
  /toLocaleString\([^)]*\)\)?\}원/,
  /Math\.round\([^)]*\)\)?(\s*\|\|\s*0\))?\.toLocaleString\(/,
  /\$\{(won|w|W|wn|wonS|nf|nfk|amt|num|n|eok|wonT)\((?:[^()]|\([^()]*\))*\)\}원/,   // 글 속 금액은 wonT·eokT(「원원」 막음)
  /\.toLocaleString\([^)]*\)\.replace\(\/\^-\//,   // 음수 「−」 바꿔 붙이기는 amt 안에서만
  /\b(const|let)\s+(won\w*|wonS|wonT|wonU|W|w|wn|amt|fmt|n0|evWon|num|eok)\s*=\s*\([^)]*\)[^\n]*toLocaleString\(/,
  /Math\.round\([^\n]*\* 1000\) \/ 10\}%/,   // 비율 글자는 calc/money.ts ratePct 한 벌
];

describe("금액 꼴 한 곳", () => {
  it("calc/money.ts 밖에서 금액 꼴을 따로 만들지 않는다", () => {
    const hits: string[] = [];
    for (const f of files) fs.readFileSync(new URL(f, root), "utf8").split("\n").forEach((l, i) => {
      if (BAD.some((re) => re.test(l))) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
    });
    expect(hits).toEqual([]);
  });
});
