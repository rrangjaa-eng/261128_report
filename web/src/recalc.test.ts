// 연동 지킴(사용자 2026-12-01: "모든 항목들이 제대로 유기적으로 연결되고 있는거 맞아?").
// 값이 바뀌면 그 값을 쓰는 모든 화면이 같이 바뀌는지, 새 코드가 직접 정한 것을 빼고 계산하지 않는지 막는다.
import { describe, it, expect } from "vitest";
import { makeRecalc, NEEDS, RECALC_PAGES, CHANGES, type Step } from "./recalc";
import { emptyFixes, setFix } from "./calc/fixes";
import indexHtml from "../index.html?raw";

// 사이트 원본(시험 파일 빼고)을 글자로 읽는다.
const RAW = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const code = Object.entries(RAW).map(([p, s]) => ({ p: p.replace(/^\.\//, ""), s }));
/** 함수 부름의 괄호 안(짝 맞춰). */
const callsOf = (s: string, fn: string) => {
  const out: string[] = [];
  for (let i = s.indexOf(`${fn}(`); i >= 0; i = s.indexOf(`${fn}(`, i + 1)) {
    if (/(function|export function)\s*$/.test(s.slice(Math.max(0, i - 20), i))) continue;   // 정의는 뺌
    let d = 0, j = i + fn.length;
    for (; j < s.length; j++) { if (s[j] === "(") d++; else if (s[j] === ")" && --d === 0) break; }
    out.push(s.slice(i + fn.length + 1, j));
  }
  return out;
};
const topArgs = (a: string) => { let d = 0, n = a.trim() ? 1 : 0; for (const ch of a) { if ("([{".includes(ch)) d++; else if (")]}".includes(ch)) d--; else if (ch === "," && d === 0) n++; } return n; };

describe("모든 메뉴가 「다시 계산」 한 곳에 들어 있다", () => {
  it("index.html 의 메뉴(#page-…)마다 다시 그리는 단계가 정해져 있다", () => {
    const html = indexHtml;
    const pages = [...html.matchAll(/id="page-([a-z]+)"/g)].map((m) => m[1]!);
    expect(pages.length).toBeGreaterThan(5);
    for (const p of pages) expect(RECALC_PAGES[p], `메뉴 ${p}`).toBeTruthy();
  });
  it("main.ts 가 모든 단계를 단다(빠지면 사이트가 켜질 때 멈춤)", () => {
    const main = code.find((c) => c.p === "main.ts")!.s;
    for (const n of Object.keys(NEEDS)) expect(main, n).toContain(`name: "${n}"`);
  });
  it("단계가 빠지면 만들 때 멈춘다", () => {
    expect(() => makeRecalc([{ name: "점검", run: () => {} }], () => ({ all: {}, fixes: emptyFixes() }))).toThrow(/빠졌습니다/);
  });
});

describe("값이 바뀌면 그 값을 쓰는 화면이 모두 다시 그려진다", () => {
  const make = () => {
    const log: { name: string; trades: number }[] = [];
    let fixes = emptyFixes();
    const steps: Step[] = Object.keys(NEEDS).map((name) => ({ name, run: ({ fixes: f }) => { log.push({ name, trades: Object.keys(f.trades).length }); } }));
    const recalc = makeRecalc(steps, () => ({ all: {}, fixes }));
    return { log, recalc, setFixes: (f: typeof fixes) => { fixes = f; } };
  };
  it("점검에서 직접 정한 것 → 현황 점검·업무일지·본인 확인표·대표 보고·현황 숫자가 새 값으로", async () => {
    const t = make();
    t.setFixes(setFix(emptyFixes(), "trades", "가나다", { code: "123", name: "가나다", at: "" }));
    const ran = await t.recalc("fixes");
    expect(ran).toEqual(expect.arrayContaining(["점검", "업무일지", "본인 확인표", "대표 보고", "현황 숫자"]));
    expect(t.log.every((x) => x.trades === 1)).toBe(true);
  });
  it("최소 보유현금·팀 목표 → 본인 확인표·대표 보고·현황 숫자", async () => {
    expect(await make().recalc("settings")).toEqual(expect.arrayContaining(["본인 확인표", "대표 보고", "현황 숫자"]));
  });
  it("경영 살핌에 직접 넣은 칸(정부지원금 조건) → 경영 살핌만 다시(다른 화면은 그 값을 쓰지 않음)", async () => {
    expect(await make().recalc("notes")).toEqual(["경영 살핌"]);
  });
  it("결산 답 → 현황 「법인세 더 낼 돈」", async () => {
    expect(await make().recalc("closing")).toContain("현황 숫자");
  });
  it("결산 답 → 본인 확인표(법인세 납부 일정이 자금 예상 출금에 듦)·대표 보고", async () => {
    expect(await make().recalc("closing")).toEqual(expect.arrayContaining(["본인 확인표", "대표 보고", "현황 숫자"]));
  });
  it("최소 보유현금·팀 목표·차입금 만기 → 결산(배당 판단·예산·차입금 만기)", async () => {
    expect(await make().recalc("settings")).toContain("결산");
  });
  it("점검에서 직접 이은 프로젝트·거래처가 바뀌면 결산도 다시 그린다", async () => {
    expect(await make().recalc("fixes")).toContain("결산");
  });
  it("결산 칸이 읽는 저장 값은 모두 다시 그리는 바뀜에 들어 있다", () => {
    const ui = code.find((c) => c.p === "closing/ui.ts")!.s;
    // 결산 칸은 다른 화면에서 정한 값(최소 보유현금·팀 목표·차입금 만기)을 읽으므로 「settings」에 다시 그려야 한다.
    // 조건이 맞지 않으면 조용히 넘어가지 않고 실패한다(전수 조사 묶음 9): 읽는 길이 바뀌면 이 검사도 함께 고친다.
    expect(ui).toMatch(/backend\.get\("minCash"\)|backend\.get\("teamTargets"\)|LOAN_DUE_KEY/);
    expect(NEEDS["결산"]).toContain("settings");
    // 본인 확인표는 결산 칸의 법인세 일정을 쓰므로 「closing」에 다시 계산해야 한다.
    const main = code.find((c) => c.p === "main.ts")!.s;
    expect(main).toMatch(/closingModel\?\.schedule/);
    expect(NEEDS["본인 확인표"]).toContain("closing");
  });
  it("경영 살핌은 비용표·결산·본인 확인표 뒤에 돌고, 그 셋이 다시 그리는 바뀜에 함께 다시 그린다(이미 낸 결과를 받기만 함)", () => {
    const main = code.find((c) => c.p === "main.ts")!.s;
    const at = (n: string) => main.indexOf(`name: "${n}"`);
    for (const n of ["비용표", "결산", "본인 확인표"]) expect(at(n), n).toBeLessThan(at("경영 살핌"));
    expect(main).toMatch(/closingModel\.remain/);
    expect(main).toMatch(/\.breakeven/);
    expect((main.match(/costLines\(all, fixes\)/g) ?? []).length).toBe(1);   // 장부 줄 정리는 한 번
    for (const c of ["data", "fixes", "settings", "closing"] as const) expect(NEEDS["경영 살핌"]).toContain(c);
  });
  it("자료 표는 맨 앞에서 받은 때부터 그리고(앞 계산이 늦어도 비지 않게), 맞춰 본 결과는 본인 확인표 뒤에 채운다", () => {
    const main = code.find((c) => c.p === "main.ts")!.s;
    const at = (n: string) => main.indexOf(`name: "${n}"`);
    for (const n of Object.keys(NEEDS)) if (n !== "자료") expect(at("자료"), n).toBeLessThan(at(n));
    expect(at("본인 확인표")).toBeLessThan(at("맞춰 본 결과"));
    for (const c of NEEDS["본인 확인표"]!) expect(NEEDS["맞춰 본 결과"]).toContain(c);
  });
  it("금요일 출금 체크 → 대표 보고·지급(대량이체)", async () => {
    expect(await make().recalc("payouts")).toEqual(expect.arrayContaining(["대표 보고", "지급"]));
  });
  it("거래처 계좌 → 본인 확인표(거래처 잇기 후보 「계좌 일치」)", async () => {
    expect(await make().recalc("accounts")).toContain("본인 확인표");
    // main.ts 가 본인 확인표에 거래처 계좌를 넘기므로 「accounts」에 다시 계산해야 한다.
    const main = code.find((c) => c.p === "main.ts")!.s;
    expect(main).toMatch(/live\(accStore\.current\(\)\)/);
    expect(NEEDS["본인 확인표"]).toContain("accounts");
  });
  it("업무일지 → 경영 살핌만(운영 효율 마가 업무일지를 셈)", async () => {
    expect(await make().recalc("worklog")).toEqual(["경영 살핌"]);
    const main = code.find((c) => c.p === "main.ts")!.s;
    expect(main).toMatch(/worklog: worklog\.current\(\)/);
    expect(main).toMatch(/recalc\("worklog"\)/);
  });
  it("새로 모은 자료 → 모든 단계", async () => {
    expect((await make().recalc("data")).sort()).toEqual(Object.keys(NEEDS).sort());
  });
  it("스스로 다시 그린 단계는 건너뛴다", async () => {
    expect(await make().recalc("fixes", ["본인 확인표"])).not.toContain("본인 확인표");
  });
  it("여러 번 불려도 차례로 돌아 앞 계산이 끊기지 않는다", async () => {
    const t = make();
    const [a, b] = await Promise.all([t.recalc("data"), t.recalc("fixes")]);
    expect(a.sort()).toEqual(Object.keys(NEEDS).sort());
    expect(b.length).toBeGreaterThan(0);
  });
  it("모든 바뀜이 적어도 하나의 화면을 다시 그린다", () => {
    for (const c of CHANGES) expect(Object.values(NEEDS).some((x) => x.includes(c)), c).toBe(true);
  });
});

describe("계산 입구는 늘 직접 정한 것을 함께 받는다(빠뜨리면 화면마다 숫자가 달라짐)", () => {
  it("inputsFromCaptures(자료, 직접 정한 것) — 두 번째 값을 꼭 넘긴다(안 쓰는 곳은 null 과 이유)", () => {
    const bad = code.flatMap((c) => callsOf(c.s, "inputsFromCaptures").filter((a) => topArgs(a) < 2).map(() => c.p));
    expect(bad).toEqual([]);
  });
  it("buildOwn(…, { fixes }) — 본인 확인표 계산에 직접 정한 것을 넘긴다", () => {
    const bad = code.flatMap((c) => callsOf(c.s, "buildOwn").filter((a) => !/\bfixes\b/.test(a)).map(() => c.p));
    expect(bad).toEqual([]);
  });
  it("factsFrom(자료, 직접 정한 것) — 업무일지 사실도 같은 값", () => {
    const bad = code.flatMap((c) => callsOf(c.s, "factsFrom").filter((a) => topArgs(a) < 2).map(() => c.p));
    expect(bad).toEqual([]);
  });
});
