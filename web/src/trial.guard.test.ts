// 위하고 시산표 줄(llp 차변 잔액·rrp 대변 잔액) 읽기는 calc/statement.ts trialNets 한 곳(2026-12-17 중복 계산 조사 M2).
// 예전엔 일곱 곳이 각자 읽어 빈 칸(0 vs 못 읽음)·묶는 기준·못 읽을 때(0·빼기·null)가 달랐다.
// 이 검사: 다른 파일이 시산표 금액 칸(.llp·.rrp)을 직접 읽으면 실패한다.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL, o: { recursive: true }): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const root = new URL("./", import.meta.url);
/** 남아도 되는 곳: 시산표 줄을 읽는 한 곳(파일)과 원본에서 따로 세는 스스로 점검의 그 한 줄(글자 그대로). */
const ALLOW = new Set(["calc/statement.ts"]);
const LINE_ALLOW = [{ file: "report/selfaudit.ts", text: "const tbBal = new Map(tb.map((r) => [String(r.cd_acctit), n(r.llp) - n(r.rrp)]));" }];
const hits = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !ALLOW.has(f))
  .filter((f) => fs.readFileSync(new URL(f, root), "utf8").split("\n").some((l) => /\.(llp|rrp)\b/.test(l) && !LINE_ALLOW.some((a) => a.file === f && a.text === l.trim())));

/** 계정 잔액에서 손익을 내는 반복(손익 계정 잔액 더하기)은 calc/profit.ts balanceProfit 한 곳. */
const PL_LOOP = /\b(pl|profit|p)\s*[+-]=\s*\w+\.balance\b/;
const PL_ALLOW = ["calc/profit.ts"];
const plHits = fs.readdirSync(root, { recursive: true }).map(String)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !PL_ALLOW.includes(f))
  .filter((f) => PL_LOOP.test(fs.readFileSync(new URL(f, root), "utf8")));

describe("시산표 금액 읽기는 calc/statement.ts 한 곳", () => {
  it("다른 파일이 .llp·.rrp 를 직접 읽지 않는다", () => { expect(hits).toEqual([]); });
  it("계정 잔액 → 손익 반복은 calc/profit.ts balanceProfit 밖에 없다", () => { expect(plHits).toEqual([]); });
  it("빼 둔 파일은 지금도 빼야 하는 곳이다(쓸모없어진 예외를 남기지 않음, 전수 조사 묶음 9)", () => {
    const read = (f: string) => fs.readFileSync(new URL(f, root), "utf8");
    expect([...ALLOW].filter((f) => !/\.(llp|rrp)\b/.test(read(f)))).toEqual([]);
    expect(PL_ALLOW.filter((f) => !PL_LOOP.test(read(f)))).toEqual([]);
    expect(LINE_ALLOW.filter((a) => !read(a.file).split("\n").some((l) => l.trim() === a.text && /\.(llp|rrp)\b/.test(l)))).toEqual([]);
  });
});
