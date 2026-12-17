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
  /toLocaleString\(\s*("ko-KR")?\s*\)/,   // 숫자 쉼표 꼴(금액 amt·건수 cnt)은 money.ts 한 곳. 날짜(옵션 붙은 꼴·new Date)는 아래에서 뺌
  /\$\{[\w.]+\((?:[^()]|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))*\)\}원/,   // 함수 결과 뒤에 「원」 손으로 붙이기 — 글 속 금액은 wonT·eokT·signedWonT
  /\.toLocaleString\([^)]*\)\.replace\(\/\^-\//,
  /\b(const|let)\s+\w+\s*=\s*\(\s*(\w+)[^)]*\)(\s*:\s*string)?\s*=>\s*(amt|wonT|eok|eokT|signedAmt|signedWonT|signedEok|signedEokT|cnt|withUnit)\(\s*\2\s*[,)]/,   // 다른 이름으로 다시 부르기(won·W·num…) 금지
  /export\s+const\s+won\b/,
  /[>]\s*0\s*\?\s*"\+"\s*:\s*""/,   // 손으로 「+」 붙이기 — signedAmt·signedWonT·signedEok
  /toFixed\([^)]*\)\}?억/,   // 짧은 억 꼴은 eokAxis
];
const SAVE_FORM = "// 저장 글 꼴(금액 꼴 아님)";   // 사용자가 넣은 글을 저장 규칙 글(「N원」)로 되돌리는 줄만 뺀다
const DATE = /new Date\([^)]*\)\.toLocaleString|toLocaleString\("ko-KR",\s*\{/;

describe("금액 꼴 한 곳", () => {
  it("calc/money.ts 밖에서 금액 꼴을 따로 만들지 않는다", () => {
    const hits: string[] = [];
    for (const f of files) fs.readFileSync(new URL(f, root), "utf8").split("\n").forEach((l, i) => {
      if (!l.includes(SAVE_FORM) && BAD.some((re) => re.test(l.replace(DATE, "")))) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
    });
    expect(hits).toEqual([]);
  });
});
