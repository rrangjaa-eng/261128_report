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
    expect(x.backlog).toContain("6,000,000"); expect(row(x.backlog!, "B1")).toContain("모자란 금액이 다른 곳에 이미 잡혔거나 견적이 부가세 포함");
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
  /** 분개장·프로젝트를 바꿔 끼운 자료. */
  const more = (jr: unknown[], b: Record<string, string> = {}, prev?: unknown[]): Captures => {
    const c = caps(b) as unknown as Record<string, { label: string; parts: Record<string, { at: string; rows: unknown[] }> }>;
    c.wehago_journal!.parts.a!.rows.push(...jr);
    if (prev) c.wehago_journal_prev = { label: "작년 분개장", parts: { p: { at, rows: prev } } };
    return c as unknown as Captures;
  };
  const ownBilled = (c: Captures) => { const m = own(c); return m.monthSales.invoicesOther!.filter((x) => x.billed?.all).map((x) => x.code); };
  const ended = (c: Captures) => closing(c).settled.map((x) => [x.code, x.why]);
  /** 400만 계산서가 A1 이 아니라 프로젝트 코드 없이 들어간 것(계산서를 준 쪽 프로젝트가 없어 모자란 쪽을 봐야만 안다). */
  const loose = (b: Record<string, string>) => {
    const c = caps(b) as unknown as { wehago_journal: { parts: { a: { rows: Record<string, unknown>[] } } } };
    c.wehago_journal.parts.a.rows.splice(2, 2, j("20261016", "2", "1", "10800", "외상매출금", 4 * M, 0, "100", "가나상사"), j("20261016", "2", "2", "40100", "용역매출", 0, 4 * M, "100", "가나상사"));
    return c as unknown as Captures;
  };
  it("행사 전이라 차이 표에 없는 프로젝트도 계산서가 다른 곳에 있으면 결산이 또 더하지 않는다", () => {
    expect(ended(loose({ 행사일: "2026-12-20" }))).toEqual([["B1", "다른 곳"]]);
  });
  it("이익 차이가 0이어서 차이 표에 단서가 없는 프로젝트도 본다(매출과 원가가 같은 만큼 모자람)", () => {
    expect(ended(loose({ 실행가: String(4 * M) }))).toEqual([["B1", "다른 곳"]]);
    expect(ownBilled(loose({ 실행가: String(4 * M) }))).toEqual(["B1"]);
  });
  it("기준일 뒤 날짜로 미리 넣은 계산서도 두 곳이 같이 본다(장부 매출에 이미 들어 있음)", () => {
    const c = caps() as unknown as { wehago_journal: { parts: { a: { rows: Record<string, unknown>[] } } } }, rows = c.wehago_journal.parts.a.rows;
    rows.splice(2, 2, ...sale("2", "20261215", "A1", 4 * M, "100", "가나상사"));
    expect(ended(c as unknown as Captures)).toEqual([["B1", "다른 곳"]]);
    expect(ownBilled(c as unknown as Captures)).toEqual(["B1"]);
  });
  it("올해 거래가 없고 작년 장부에만 있는 거래처 이름도 안다", () => {
    // B1 의 클라이언트가 코드 100 의 옛 이름. 올해 장부에는 새 이름만 있다.
    const prev = sale("7", "20251110", "Z9", M, "100", "가나옛이름");
    expect(ended(more([], { 클라이언트: "가나옛이름" }, prev))).toEqual([["B1", "다른 곳"]]);
    expect(ownBilled(more([], { 클라이언트: "가나옛이름" }, prev))).toEqual(["B1"]);
  });
  it("작년 장부에 같은 이름의 다른 코드가 있어도 올해 장부의 코드로 안다", () => {
    const prev = sale("7", "20251110", "Z9", M, "555", "가나상사");
    expect(ended(more([], {}, prev))).toEqual([["B1", "다른 곳"]]);
    expect(ownBilled(more([], {}, prev))).toEqual(["B1"]);
  });
  it("「더 끊을 것」이라고 답했어도 모자란 금액이 모두 다른 곳에 있으면 더하지 않는다", () => {
    const f = emptyFixes(); f.invoices.B1 = { answer: "more", sig: `${4 * M}|0`, at };
    expect(closing(caps(), f).settled.map((x) => x.why)).toEqual(["다른 곳"]);
  });
  it("판정을 화면마다 따로 셈하지 않는다", () => {
    for (const s of [ownRaw, buildRaw]) { expect(s).not.toMatch(/gapClues\(|profitGap\(|gapScope\(/); expect(s).toContain("calc/billed"); }
    // 거래처 이름표에 넣는 자금계획도 같은 목록(끝난 줄을 빼기 전 전체): 한쪽만 줄이면 같은 이름을 한 곳만 안다.
    expect(/cluesOf\(\{[^\n]*plan: planAll\.items/.test(ownRaw)).toBe(true); expect(buildRaw).toContain("plan = planItems(c).items");
  });
});
