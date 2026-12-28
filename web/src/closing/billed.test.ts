// 「계산서가 다른 곳에 있음」의 판정은 한 곳(calc/billed.ts): 첫 화면·대표 보고와 결산의 남은 매출·수주 잔고·진행 단계가 같은 답을 읽는다(사용자 카드 2026-12-29 「결산과 자금 함께 고치기」).
import { describe, expect, it } from "vitest";
import { buildClosing } from "./build";
import { buildOwn } from "../report/fromCalc";
import type { Captures } from "../localstore";
import { j } from "../report/judge.test.data";
import { emptyFixes, type CheckFixes } from "../calc/fixes";
import ownRaw from "../report/fromCalc.ts?raw";
import buildRaw from "./build.ts?raw";

const at = "2026-12-01T00:00:00Z", M = 1_000_000;
const sale = (no: string, d: string, code: string, amt: number, t: string, tn: string) =>
  [j(d, no, "1", "10800", "외상매출금", amt, 0, t, tn, `[W1][${code}] 행사`), j(d, no, "2", "40100", "용역매출", 0, amt, t, tn, `[W1][${code}] 행사`)];
const pj = (번호: string, code: string, 클라이언트: string, 견적금액: number, more: Record<string, string> = {}) =>
  ({ 번호, pro_num: 번호, 행사명: `[${code}] 행사`, 클라이언트, 팀: "1팀", 행사일: "2026-10-10", 견적금액: String(견적금액), 실행가: "0", 팀장: "미승인", ...more });
/** A(견적 1,000만)에 B 의 계산서 400만이 들어감. C 는 거래처가 달라 정말 덜 끊긴 것. */
const caps = (b: Record<string, string> = {}): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [...sale("1", "20261015", "A1", 10 * M, "100", "가나상사"), ...sale("2", "20261016", "A1", 4 * M, "100", "가나상사"), ...sale("3", "20261017", "C1", M, "200", "다라상사"),
    j("20261130", "9", "1", "83100", "지급수수료", 1, 0), j("20261130", "9", "2", "10300", "보통예금", 0, 1)] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [pj("1", "A1", "가나상사", 10 * M), pj("2", "B1", "가나상사", 4 * M, b), pj("3", "C1", "다라상사", 7 * M)] } } },
} as unknown as Captures);
const closing = (c: Captures, fixes: CheckFixes = emptyFixes()) => buildClosing(c, {}, "20261201", { fixes })!.remain;
const own = (c: Captures) => buildOwn(c, "20261201", { minCash: null })!.model;

describe("다른 곳에 이미 잡힌 매출", () => {
  it("결산의 남은 매출에서 빼고 까닭을 남긴다. 정말 덜 끊긴 것은 그대로 더한다", () => {
    const r = closing(caps());
    expect(r.projects.map((p) => [p.code, p.revenue])).toEqual([["C1", 6 * M]]);
    expect(r.settled).toEqual([{ code: "B1", name: "행사", amount: 4 * M, why: "다른 곳" }]);
  });
  it("결산이 뺀 것 = 첫 화면이 「다른 곳에 모두 잡힘」으로 본 것", () => {
    const m = own(caps());
    expect(m.monthSales.invoicesOther!.filter((x) => x.billed?.all).map((x) => x.code)).toEqual(["B1"]);
    expect(m.monthSales.invoicesDue.map((x) => x.code)).toEqual(["C1"]);
  });
  it("답과 팀장 승인도 한 번만 뺀다(까닭은 답 → 다른 곳 → 팀장 승인)", () => {
    const f = emptyFixes(); f.invoices.B1 = { answer: "done", sig: `${4 * M}|0`, at };
    expect(closing(caps(), f).settled.map((x) => x.why)).toEqual(["답"]);
    expect(closing(caps({ 팀장: "승인완료" })).settled.map((x) => x.why)).toEqual(["다른 곳"]);
  });
  it("수주 잔고와 진행 단계 표도 매출이 끝난 프로젝트를 남은 매출로 세지 않는다", () => {
    const x = own(caps()).extra!, row = (h: string, code: string) => h.split("<tr").find((s) => s.includes(`>${code}<`))!;
    expect(x.backlog).toContain("6,000,000"); expect(row(x.backlog!, "B1")).toContain("계산서가 다른 곳에 있거나 견적을 확인할 것");
    expect(row(x.stages!, "A1")).toBeTruthy();
  });
  it("같은 자료에서 결산 답만 고치면 그대로이고, 점검에서 거래처를 직접 이으면 다시 센다", () => {
    const c = caps({ 클라이언트: "가나 별칭" }), linked = { ...emptyFixes(), trades: { "가나 별칭": { code: "100", name: "가나상사", at } } };
    const why = (f: CheckFixes, ans = {}) => buildClosing(c, ans, "20261201", { fixes: f })!.remain.settled.map((x) => x.why);
    expect(why(emptyFixes())).toEqual([]);   // 거래처를 몰라 누구 몫인지 모름
    expect(why(linked)).toEqual(["다른 곳"]);
    expect(why(linked, { remainCost: "요청" })).toEqual(["다른 곳"]);
    expect(why(emptyFixes())).toEqual([]);
  });
  it("판정을 화면마다 따로 셈하지 않는다", () => {
    for (const s of [ownRaw, buildRaw]) { expect(s).not.toMatch(/gapClues\(|profitGap\(|gapScope\(/); expect(s).toContain("calc/billed"); }
  });
});
