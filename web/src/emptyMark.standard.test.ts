// 값이 없을 때 표시는 「—」 하나(전수 조사 묶음 7·Q2, 사용자 카드 2026-12-24).
// 금액 칸은 「—」, 비율 칸은 「–」(짧은 줄표), 한 곳은 「-」로 같은 뜻을 세 기호로 썼다. 0 은 0 으로 둔다(모름과 섞지 않음).
// 범위(「1–12 / 111건」)는 줄표가 아니라 「~」·「–」 사이 숫자라 아래 RANGE 로 뺀다.
import { describe, expect, it } from "vitest";
import { amt, cnt, eok, pct, pctPt, pctPtT, pctT, signedAmt, signedPct, signedPctPt, signedWonT, withUnit, wonT } from "./calc/money";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
const files = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !f.endsWith(".d.ts"));
const extRoot = new URL("../../extension/src/", import.meta.url);
const extFiles = fs.readdirSync(extRoot, { recursive: true }).map(String).filter((f) => f.endsWith(".js") && !f.endsWith(".test.js"));
/** 짧은 줄표(–)를 빈 값으로 쓰는 꼴: 글자 하나짜리 따옴표·「–」·태그 사이·글 속 「–로」 「–.」. */
const EN_EMPTY = [/["'`]–["'`]/, /「–」/, />–</, /(?<![\d}])–(?![\d$])/];
/** 짧은 줄을 빈 값으로 쓰는 꼴: "-" 한 글자를 표 칸·결과로 돌려주기. */
const HYPHEN_EMPTY = /(\|\||\?\?)\s*"-"|[?:]\s*"-"\s*\}?\s*<\/td>|\?\s*[^:]+:\s*"-"(?!\s*[,)\]])|:\s*"-"\s*\}/;
/** 정규식 글자 묶음 안(「[-‐‑–—]」 꼴, 주민번호·계좌 지우기)은 빈 값이 아니다. */
const CHAR_CLASS = /\[[^\]"'`]*–[^\]"'`]*\]/g;   // 정규식 글자 묶음만(따옴표 든 배열 ["–"] 은 빼지 않음)

const lineHits = (text: string, f: string): string[] => {
  const out: string[] = [];
  text.split("\n").forEach((l, i) => {
    const s = l.replace(CHAR_CLASS, "");
    if (EN_EMPTY.some((re) => re.test(s)) || HYPHEN_EMPTY.test(s)) out.push(`${f}:${i + 1}: ${l.trim().slice(0, 120)}`);
  });
  return out;
};

describe("빈 값 표시 「—」 하나", () => {
  it("금액·건수·비율 꼴의 기본 빈 값이 모두 「—」", () => {
    for (const f of [amt, wonT, signedAmt, signedWonT, eok, cnt, pct, pctT, pctPt, pctPtT, signedPct, signedPctPt]) expect((f as (n: null) => string)(null)).toBe("—");
    expect(withUnit(null, "일")).toBe("—");
  });
  it("0 은 「—」가 아니라 0 으로 보인다(모름과 섞지 않음)", () => {
    expect(amt(0)).toBe("0");
    expect(pct(0)).toBe("0.0%");
  });
  it("화면·보고 코드에 짧은 줄표 「–」나 「-」를 빈 값으로 쓰지 않는다", () => {
    expect(extFiles.length).toBeGreaterThan(5);
    const hits: string[] = [];
    for (const f of files) hits.push(...lineHits(fs.readFileSync(new URL(f, root), "utf8"), f));
    for (const f of extFiles) hits.push(...lineHits(fs.readFileSync(new URL(f, extRoot), "utf8"), `extension/${f}`));
    expect(hits).toEqual([]);
  });
  it("막는 꼴 견본: 옛 꼴이 다시 생기면 걸린다", () => {
    const hit = (l: string) => lineHits(l, "x").length > 0;
    expect(hit(`const x = v === null ? "–" : amt(v);`)).toBe(true);
    expect(hit(`export const pct = (r: Amount, digits = 1, empty = "–") => r;`)).toBe(true);
    expect(hit("`<td>${got ? cnt(rows) : \"-\"}</td>`")).toBe(true);
    expect(hit("원가가 0원 이하면 –로 둡니다.")).toBe(true);
    expect(hit(`...(ok ? [line("목표", "–")] : [])`)).toBe(true);   // 배열 안 빈 값도 잡음
    expect(hit(`const [a] = tag ? tag.split(" · ") : ["–"];`)).toBe(true);
    expect(hit(`s.replace(/[—–-]/g, "")`)).toBe(false);   // 정규식 글자 묶음
    expect(hit("`${cnt(from + 1)}–${cnt(to)} / ${cnt(total)}건`")).toBe(false);   // 범위
    expect(hit("const RRN = /\\d{6}\\s*[-‐‑–—.]?\\s*\\d{7}/;")).toBe(false);   // 정규식 글자 묶음
    expect(hit("`<td>${esc(v.account || \"-\")}</td>`")).toBe(true);
    expect(hit(`const SIGN = { "+": "순유입", "-": "순유출" };`)).toBe(false);   // 부호 열쇠
  });
});
