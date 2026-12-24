// 금액 글 읽기(「1,000」「(1,000)」「1,000원」)는 server/amount.mjs 한 곳에서만 한다(2026-12-17 중복 계산 조사 M1).
// 화면(web/src/calc/money.ts 가 다시 내보냄)·확장(esbuild 가 묶음)·서버가 모두 이 파일을 쓴다.
// 예전엔 열 곳 넘게 각자 쉼표를 지우고 Number 로 읽어 「1,00」「(1,000)」「빈칸」을 저마다 다르게 읽었다(몇 곳은 못 읽으면 0).
// 이 검사: 쉼표를 지워 숫자로 읽는 사본이 다시 생기면 실패한다.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const DIRS = ["web/src/", "extension/src/", "server/"];
const SRC = /\.(ts|tsx|js|mjs|cjs)$/, TEST = /\.test\.|\/test\/|^test\//;

/** 쉼표·숫자 아닌 글자를 지워 숫자로 읽기, 쉼표 든 숫자 꼴 검사. 따옴표·u 깃발·replaceAll·split/join 꼴도. (\D 는 날짜·번호 다듬기라 뺌) */
const COPY = [
  /\.replace\(\s*\/(?:,|\[[^\]]*,[^\]]*\]|\[\^\\d[^\]]*\])\/[gu]*,\s*(?:""|''|``)\s*\)/,
  /\.replaceAll\(\s*["'`],["'`]/,
  /\.split\(\s*["'`],["'`]\s*\)\.join\(\s*(?:""|''|``)\s*\)/,
  /\[\\d,\]\+|\[,\\d\]\+|\[0-9,\]\+|\[,0-9\]\+/,
];

const ONE = "server/amount.mjs";
/** 다른 꼴이라 남는 곳(파일 + 그 줄 글자): 조문 글의 한글 단위 금액(「1천450만원」·「2억원」, korAmount) 읽기. 쉼표 든 숫자 금액은 parseAmount 로 읽는다. */
const ALLOW: { file: string; text: string }[] = [{ file: "web/src/closing/lawwatch.ts", text: 'let rest = text.replace(/[\\s,]/g, "").replace("원", ""), total = 0;' }];
const over = DIRS.flatMap((dir) => { const d = new URL(`../../${dir}`, import.meta.url); return fs.readdirSync(d, { recursive: true }).map(String)
  .filter((f) => SRC.test(f) && !TEST.test(f) && !f.includes("node_modules") && dir + f !== ONE)
  .flatMap((f) => fs.readFileSync(new URL(f, d), "utf8").split("\n").map((l, i) => ({ file: dir + f, at: `${dir}${f}:${i + 1}`, l })))
  .filter(({ l }) => COPY.some((re) => re.test(l)))
  .filter(({ file, l }) => !ALLOW.some((a) => a.file === file && l.trim() === a.text))
  .map((h) => h.at); });

describe("금액 글 읽기는 server/amount.mjs 한 곳", () => {
  it("쉼표를 지워 숫자로 읽는 사본이 없다", () => {
    expect(over).toEqual([]);
  });
  it("남겨 둔 줄은 지금도 그 파일에 있다(쓸모없어진 예외를 남기지 않음, 전수 조사 묶음 9)", () => {
    const dead = ALLOW.filter((a) => !fs.readFileSync(new URL(`../../${a.file}`, import.meta.url), "utf8").split("\n").some((l) => l.trim() === a.text));
    expect(dead).toEqual([]);
  });
});
