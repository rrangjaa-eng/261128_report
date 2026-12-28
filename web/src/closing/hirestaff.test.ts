// 통합고용 세액공제: 위하고 사원등록 판정(확장이 사원 코드별로 남긴 것)이 결산까지 이어져 인원·청년 등·화면의 사원별 판정이 되는지.
import { describe, it, expect } from "vitest";
import { buildClosing, type ClosingAnswers } from "./build";
import { creditWhy } from "./view";
import { COLLECT_GROUPS } from "../collectPlan";
import type { Captures } from "../localstore";

// 손자료: 실제 회사·사원 아님
const pay = (y: number, m: number, code: string) => ({ da_date: `${y}${String(m).padStart(2, "0")}25`, no_acct: code, cd_acctit: "80200", nm_acctit: "직원급여", mn_bungae1: 3_000_000, mn_bungae2: 0, nm_remark: "", nm_project: "", nm_emp: `[${code}]갑` });
const f = (사원코드: string, 일년된달: string, x: object = {}) => ({ 사원코드, 일년된달, 마지막달: "", 임원: 0, 청년끝: "", 고령: 0, 병역확인: 0, ...x });
const run = (staff: object[] | null, extra: object = {}, lastPay = true) => {
  const rows = [];
  for (let m = 1; m <= 11; m++) for (const c of ["0001", "0002", "0003", "0004", ...(m >= 6 ? ["0005"] : [])]) rows.push(pay(2026, m, c));
  const cap = {
    wehago_journal: { label: "", parts: { a: { at: "x", rows } } },
    ...(lastPay ? { wehago_payroll: { label: "", parts: { "year=2025": { at: "x", rows: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((m) => ({ 월: String(m).padStart(2, "0"), 인원: 3 })) } } } } : {}),
    ...(staff ? { wehago_staff: { label: "", parts: { "year=2026": { at: "2026-12-28T00:00:00Z", rows: staff } } } } : {}),
  } as unknown as Captures;
  const m = buildClosing(cap, { founded: "2025-02-01", region: "수도권 안(과밀억제권역 밖)", industry: "전시·행사 대행업", independent: "아니오", sh_0_wage: "0001", ...extra } as ClosingAnswers, "20261217")!;
  return m.credits.results.find((x) => x.id === "employment")!;
};
const FACTS = [f("0001", "202601"), f("0002", "202601", { 청년끝: "999912" }), f("0003", "202601"), f("0004", "202601"), f("0005", "202705")];

describe("사원등록 판정 → 통합고용 세액공제", () => {
  it("사원등록이 없으면 올해 늘어난 몫을 넣지 않고 받으라고 알린다", () => {
    const e = run(null);
    expect(e.amount).toBe(2 * 8_500_000);   // 작년 늘어난 2명(급여 3명 − 주주 1명)
    expect(e.staff).toBeUndefined();
    expect(e.checks.some((c) => c.detail.includes("인사 5종"))).toBe(true);
    expect(COLLECT_GROUPS.find((g) => g.key === "hr")!.label).toContain("인사 5종");
  });
  it("1년이 안 된 사원은 빼고 센다", () => {
    const e = run(FACTS);
    expect(e.staff!.avg).toBe(3);
    // 올해 3 − 작년 2 = 1명 / 작년 2명 가운데 청년 1명(작년에도 근무)
    expect(e.amount).toBe(4_000_000 + 14_500_000 + 8_500_000);
  });
  it("작년 신고서에 적은 인원이 있으면 작년 인원은 그것으로", () => {
    expect(run(FACTS, { byYear: { 2026: { pr_heads: 2.5, pr_youth: 0.5 } } }).amount).toBe(0.5 * 7_000_000 + 0.5 * 14_500_000 + 2 * 8_500_000);
  });
  it("작년 인원을 모르면 사원등록이 있어도 작년 인원을 묻는다", () => {
    const e = run(FACTS, { founded: "2020-02-01" }, false);
    expect(e.verdict).toBe("확인 필요");
    expect(e.checks.find((c) => c.label === "상시근로자 증가")!.ask).toContain("headcountPrev");
  });
  const OLD = f("0009", "202001", { 임원: 1, 마지막달: "202212" });
  it("그만둔 임원은 그만둔 뒤 달의 인원에서 빼지 않는다", () => {
    expect(run([...FACTS, OLD]).amount).toBe(run(FACTS).amount);
    expect(run([...FACTS, { ...OLD, 마지막달: "" }]).amount).not.toBe(run(FACTS).amount);   // 재직 중이면 뺀다
  });
  it("입사일을 모르는 임원은 급여 화면 인원에서 빼지 않는다(작년 인원을 줄여 공제가 커지지 않게)", () => {
    expect(run([...FACTS, { ...OLD, 일년된달: "", 마지막달: "" }]).amount).toBe(run(FACTS).amount);
  });
  it("뺄 사람 답은 작년·올해에서 똑같이 빼고, 사원등록이 있으면 예전 답(hcOther)은 쓰지 않는다", () => {
    expect(run(FACTS, { byYear: { 2026: { hcOther: 1 } } }).amount).toBe(run(FACTS).amount);
    // 올해 3−1 = 2명, 작년 2−1 = 1명 → 늘어난 1명 그대로. 작년 1명은 청년
    expect(run(FACTS, { byYear: { 2026: { hcKin: 1 } } }).amount).toBe(4_000_000 + 14_500_000);
  });
  it("급여는 받았지만 명단에 없는 사원 코드를 알린다", () => {
    expect(run(FACTS.slice(0, 4)).checks.find((c) => c.label === "근로기간 1년 이상")!.detail).toContain("0005");
  });
  it("모르는 조건은 계산을 막지 않아도 ✓ 가 아니라 ? 로 보인다", () => {
    expect(creditWhy(run(null))).toMatch(/ck-unk"><span class="ck-mark">\?<\/span>근로기간 1년 이상/);
  });
  it("화면에 사원 코드마다 센 달 수와 까닭을 보인다(뺀 사람 먼저)", () => {
    const html = creditWhy(run(FACTS));
    expect(html).toContain("사원별 판정 5명");
    expect(html).toContain("뺀 사람 2명");
    expect(html).toContain("아직 1년이 안 됨(2027년 5월에 됨)");
    expect(html.indexOf("0005")).toBeLessThan(html.indexOf("0002"));
    expect(html).toContain("10/10")   // 11월은 월말 전표가 없어 아직 끝나지 않은 달;
  });
});
