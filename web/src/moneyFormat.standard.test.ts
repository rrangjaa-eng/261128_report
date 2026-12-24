// 금액 꼴은 calc/money.ts(amt·wonT·signedAmt·eok) 한 곳에서만 만든다(사용 편의성 3-나, 2026-12-17).
// 화면마다 따로 만든 금액 꼴 함수(won·W·wn…)가 「원」 붙임·음수 표시·−0 처리를 서로 다르게 했다(제안서 V2).
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts") && f !== "calc/money.ts");
// 확장(extension/src)도 같은 money.ts 를 묶어 쓴다(확장 0.11.27) — 같은 규칙으로 본다.
const extRoot = new URL("../../extension/src/", import.meta.url);
const extFiles = fs.readdirSync(extRoot, { recursive: true }).map(String).filter((f) => f.endsWith(".js") && !f.endsWith(".test.js"));
// 금액을 숫자 글자로 바꾸는 줄: 「원」을 붙이거나, 반올림한 값을 쉼표 글자로 바꾸거나, 금액 꼴 이름의 함수를 만드는 줄.
const FNS = "amt|wonT|eok|eokT|signedAmt|signedWonT|signedEok|signedEokT|eokAxis|eokExact|cnt|withUnit|pct|pctT|pctPt|pctPtT|signedPct|signedPctPt";
const BAD = [
  /\.toLocaleString\(/,   // 숫자 쉼표 꼴(금액 amt·건수 cnt)은 money.ts 한 곳. 날짜(new Date(…), 시간대 옵션)는 DATE 로 뺌
  /Intl\.NumberFormat/,
  /\.toLocaleString\([^)]*\)\.replace\(\/\^-\//,
  new RegExp(`\\b(const|let)\\s+\\w+\\s*=\\s*\\(\\s*(\\w+)[^)]*\\)(\\s*:\\s*string)?\\s*=>\\s*\`?(\\$\\{)?(${FNS})\\(\\s*\\2\\s*[,)]`),   // 다른 이름으로 다시 부르기(won·W·nf…)
  new RegExp(`\\b(const|let)\\s+\\w+\\s*=\\s*(${FNS});`),
  /export\s+const\s+won\b/,
  new RegExp(`\\?\\s*["'\`]\\+["'\`]\\s*:[^;]*?\\$\\{(${FNS})\\(`),   // 금액 앞에 손으로 「+」 붙이기 — signedAmt·signedWonT·signedEok
  /\$\{\w+\.sign\}\$\{(amt|wonT|eok)\(/,
  new RegExp(`[+−-]\\$\\{(${FNS})\\(`),   // 「예상 +${eok(x)}」처럼 글자 부호를 금액 앞에 손으로 붙이기
  /export\s*\{[^}]*\b(amt|wonT|eok|cnt)\b[^}]*\}/,   // money.ts 함수를 다른 파일에서 다시 내보내기(가져오는 길 두 벌)
  /toFixed\([^)]*\)\}?\s*["'`]?\s*(억|만)/,   // 짧은 억·만 꼴은 eokAxis
  new RegExp(`=>\\s*\\(?\\s*\\w+\\s*===?\\s*null\\s*\\?[^:]*:\\s*\`?(\\$\\{)?(${FNS})\\(`),   // 빈 값 글만 바꾸는 얇은 함수 — money 함수의 empty 인자로
  /\$\{(?!cnt\(|withUnit\()[^{}`]+\}(건|개|행|명|곳|쪽|줄|회|묶음|가지|달|배|MB)/,   // 건수·인원 꼴은 cnt(1,000 넘으면 쉼표, 소수 자릿수는 cnt(n, 2)). 「장」은 직함(팀장), 「번」은 번호(요청 12번)와 겹쳐 뺌
  new RegExp(`["'][+−-]["']\\s*\\}\\$\\{(${FNS})\\(`),   // 「${나감 ? "−" : "+"}${amt(x)}」 — signedAmt
  /\$\{(?!cnt\(|withUnit\()[^{}`]+\}\s?(\/\s?\$\{cnt\(|(건|개|행|명|곳|쪽|줄|회)(?![가-힣]))/,   // 「${a}/${cnt(b)}」·「${n} 건」 — 쌍과 띄운 단위도 cnt
  /=>\s*\(?\s*\w+\s*===?\s*null\s*\?[^:]*:\s*`\$\{\w+\}[가-힣]+`/,   // 「n === null ? "–" : `${n}일`」 — withUnit(n, "일", "–")
  /Math\.round\([^\n]*\* 1000\) \/ 10\}%/,   // 비율 글자는 calc/money.ts pctT 한 벌
];
// 비율 꼴은 pct·pctT·pctPt·signedPct·signedPctPt(3-라). CSS 너비(width:${x}%)와 저장 글(SAVE_FORM)은 뺀다.
const PCT = [/(?<![\w-]:\s*)\$\{(?!(pct|pctT|pctPt|pctPtT|signedPct|signedPctPt)\()[^{}`]+\}%/, /\+\s*["'`]%["'`]/,
  /\b(pct|pctT|pctPt|pctPtT|signedPct|signedPctPt)\((?:[^()]|\([^()]*\))*\/\s*100\b/,   // % 단위 값을 ÷100 해 되돌리기 — pctPtT·pctPt
  /\b(pctPt|pctPtT|signedPctPt)\((?:[^()]|\([^()]*\))*\*\s*100\b/,   // 비율을 ×100 해 % 단위 함수로 — pct·signedPct
  /\bwithUnit\([^;]*["'`]%["'`]/,   // 「%」를 건수 꼴로 — pctPt·pctPtT
  /\bfunction\s+\w+\s*\([^)]*\)[^{]*\{\s*return\s+(pct|pctT|pctPt|pctPtT|signedPct|signedPctPt)\(/,   // function 꼴로 감싼 얇은 함수
  /\$\{(?!(pct|pctT|pctPt|pctPtT)\()[^{}`]+\}~\$\{(pct|pctT|pctPt|pctPtT)\(/,   // 「50~100%」 범위 앞쪽만 맨 숫자 — 양쪽 다 비율 함수
  /\b(const|let)\s+\w+\s*=\s*\([^)]*\)(\s*:\s*string)?\s*=>\s*(pct|pctT|pctPt|pctPtT|signedPct|signedPctPt)\(/,   // 비율 함수를 감싸는 얇은 함수(pc·rate…) — 부르는 곳에서 바로
];
// 함수 결과·값 뒤에 「원」 손으로 붙이기 — 글 속 금액은 wonT·eokT·signedWonT·figT. 사용자 입력을 저장 글로 되돌리는 줄만 SAVE_FORM 으로 뺀다.
const WON = /\$\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}\s?원(?![가-힣])/;
const SAVE_FORM = "(금액 꼴 아님)";   // 저장 규칙 글·입력 칸 옆 단위 글처럼 금액·비율을 그리지 않는 줄. 이 표시는 「원」·「%」 붙이기 규칙만 뺀다
const DATE = /new Date\([^)]*\)\.toLocaleString\("ko-KR"(,\s*\{[^}]*timeZone[^}]*\})?\)|\.toLocaleString\("ko-KR",\s*\{\s*timeZone/g;

describe("금액 꼴 한 곳", () => {
  it("calc/money.ts 밖에서 금액 꼴을 따로 만들지 않는다", () => {
    const hits: string[] = [];
    expect(extFiles.length).toBeGreaterThan(5);   // 확장 파일도 실제로 읽는지
    const all = [...files.map((f) => new URL(f, root)), ...extFiles.map((f) => new URL(f, extRoot))];
    for (const u of all) fs.readFileSync(u, "utf8").split("\n").forEach((l, i) => {
      const f = u.pathname.split("/").slice(-3).join("/");
      if (BAD.some((re) => re.test(l.replace(DATE, ""))) || (!l.includes(SAVE_FORM) && (WON.test(l) || PCT.some((re) => re.test(l))))) hits.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
    });
    expect(hits).toEqual([]);
  });
  it("「(금액 꼴 아님)」 표시는 정한 곳·정한 줄 수에서만 쓴다(주석 한 줄로 검사를 비켜 가지 않게, 전수 조사 묶음 9)", () => {
    // 법 기준표 고치기 화면: 입력 칸 옆 단위 글 4줄 + 사용자 입력을 저장 글로 되돌리는 줄 3줄.
    const SAVE_FORM_AT: Record<string, number> = { "closing/lawview.ts": 7 };
    const got: Record<string, number> = {};
    for (const f of files) { const n = fs.readFileSync(new URL(f, root), "utf8").split(SAVE_FORM).length - 1; if (n) got[f] = n; }
    for (const f of extFiles) { const n = fs.readFileSync(new URL(f, extRoot), "utf8").split(SAVE_FORM).length - 1; if (n) got[`extension/src/${f}`] = n; }
    expect(got).toEqual(SAVE_FORM_AT);
  });
  it("막는 꼴 견본: 옛 길이 다시 생기면 걸린다", () => {
    const hit = (l: string) => BAD.some((re) => re.test(l.replace(DATE, ""))) || (!l.includes(SAVE_FORM) && (WON.test(l) || PCT.some((re) => re.test(l))));
    const bad = [
      "const won = (n: number) => wonT(n);",
      "const nK = (n: number) => `${cnt(n)}`;",
      "const W = wonT;",
      "x.toLocaleString('ko-KR')",
      "v.toLocaleString(\"ko-KR\", { maximumFractionDigits: 0 })",
      "new Intl.NumberFormat(\"ko-KR\")",
      "`${d >= 0 ? \"+\" : \"−\"}${eok(Math.abs(d))}`",
      "`${r.sign}${wonT(r.amount)}`",
      "`${total}원`",
      "`${amt(a + b)} 원`",
      "`${(a / 1e8).toFixed(1)}억`",
      "`예상 +${eok(w.expIn)}`",
      "export { eok };",
      "const people = (n: number | null) => (n === null ? \"—\" : withUnit(n, \"명\"));",
      "`합계 ${xs.length}건`",
      "`${(m).toFixed(1)}개월`",
      "`${e.kind === \"나감\" ? \"−\" : \"+\"}${amt(e.amount)}`",
      "`${reps.length}회`",
      "`${kOk}/${cnt(kAll)}`",
      "const days = (n: number | null) => (n === null ? \"–\" : `${n}일`);",
      "`${(r * 100).toFixed(1)}%`",
      "`${(x.op / x.salary).toFixed(1).replace(\"-\", \"−\")}배`",
      "`부채가 자기자본의 ${(v / 100).toFixed(1)}배`",
      "`합치면 ${(bytes / 1048576).toFixed(1)}MB`",
      "`${ratio(a, b)}%`",
      "const pc = (r: number) => pct(r);",
      "`${r >= g ? \"+\" : \"−\"}${pct(r - g)}`",
      "x.toFixed(1) + \"%\"",
      "`${pctT(g / 100, 2)}`",
      "`${pctT((x.t.targetRate ?? 0) / 100, 4)}`",
      "`${pctPtT(g / 100)}`",
      "`${pctPt(r * 100)}`",
      "`${signedPctPt(d * 100, 1)}`",
      "withUnit(x, \"%\")",
      "function pc(r: number) { return pct(r); }",
      "`${half * 100}~${pctT(full, 4)}`",
      "const pc = (e: MonthEst | null) => pctPt(e?.pctNow, 0);",
      "export const gapRate = (p: number, base: number): string => (base ? pctPt((p / base) * 100) : \"–\");",
    ];
    const good = [
      "new Date(x).toLocaleString(\"ko-KR\")",
      "`${wonT(n)} 원가 ${amt(c)}`",
      "`합계 ${cnt(xs.length)}건 · ${withUnit(n, \"명\")}`",
      "`${pct(r)} · ${signedPctPt(g, 0)} · ${pctPtT(t, 4)} · ${pctT(a, 4)}~${pctT(b, 4)}`",
      "style=\"width:${w}%\"",
      "`${cnt(x.op / x.salary, 1)}배`",
    ];
    expect(bad.filter((l) => !hit(l))).toEqual([]);
    expect(good.filter(hit)).toEqual([]);
  });
});
