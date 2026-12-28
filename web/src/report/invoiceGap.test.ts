// 인트라넷 계산서 ↔ 장부 매출(사용자 카드 2026-12-28): 모은 자료에서 화면 모델까지. 보고 숫자와 「이익이 다른 곳」은 그대로다.
import { describe, expect, it } from "vitest";
import { buildOwn } from "./fromCalc";
import { caps, j } from "./judge.test.data";
import { ledgerRevenue } from "./derive";
import { auditAll, evidenceOffScreen } from "./selfaudit";

/** [P1] 장부 매출 500원. [P2] 는 행사 시작 전이고 매출 전표가 [P1] 이 아닌 제 코드로 90원만 있다. */
const make = (bill: string, more: Record<string, string>[] = []) => {
  const c = caps();
  c.wehago_journal!.parts.a!.rows.push(j("20261120", "8", "1", "10800", "외상매출금", 90, 0, "1", "A", "[W1][P2] 다음 행사"), j("20261120", "8", "2", "40100", "용역매출", 0, 90, "1", "A", "[W1][P2] 다음 행사"));
  Object.assign(c.intranet_projects!.parts.p!.rows[0] as Record<string, unknown>, { 계산서: bill });
  c.intranet_projects!.parts.p!.rows.push(...more);
  return buildOwn(c, "20261201", { minCash: null })!.model;
};
const P2 = (bill: string) => ({ 행사명: "[P2] 다음 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2027-02-01", 견적금액: "300", 실행가: "100", pro_num: "78", 계산서: bill });

describe("계산서가 다른 곳", () => {
  it("행사 시작 전 프로젝트도 나오고, 근거 전표 합이 장부 금액과 같다", () => {
    const m = make("500", [P2("300")]), g = m.invoiceGap!;
    expect(g.rows.map((r) => [r.code, r.event, r.invoiced, r.revenue, r.advance, r.diff])).toEqual([["P2", "2027-02-01", 300, 90, 0, -210]]);
    expect(m.evidence["bill-P2"]!.reduce((a, l) => a + l.amount, 0)).toBe(90);
    expect(evidenceOffScreen(m)).toEqual([]);
  });
  it("인트라넷 계산서 금액은 보고 숫자와 「이익이 다른 곳」을 바꾸지 않는다", () => {
    const strip = (m: ReturnType<typeof make>) => { const { invoiceGap: _g, evidence, ...rest } = m; return JSON.stringify([rest, Object.entries(evidence).filter(([k]) => !k.startsWith("bill-"))]); };
    const a = make("500", [P2("90")]), b = make("1", [P2("999")]);
    expect(b.invoiceGap!.rows).toHaveLength(2);
    expect(strip(b)).toBe(strip(a));
    expect(b.profitGap!.rows.map((r) => r.code)).not.toContain("P2");
  });
  const bill = { 행사명: "[P1] 행사", 계산서: "500" };
  /** 자료를 고친 뒤 모델까지. */
  /** 받은 날을 today 로(장부일은 받은 날보다 뒤일 수 없다). */
  const fresh = (c: ReturnType<typeof caps>, today: string) => { for (const x of Object.values(c)) for (const p of Object.values(x!.parts)) p.at = `${today.slice(0, 4)}-${today.slice(4, 6)}-${today.slice(6)}T00:00:00Z`; return c; };
  const built = (edit: (c: ReturnType<typeof caps>) => void, today = "20261201", o: object = {}) => { const c = caps(); Object.assign(c.intranet_projects!.parts.p!.rows[0] as object, bill); edit(c); return buildOwn(fresh(c, today), today, { minCash: null, ...o })!.model; };
  const book = (c: ReturnType<typeof caps>, name: string, rows: ReturnType<typeof j>[]) => { c[name] = { label: name, parts: { a: { at: "2026-12-01T00:00:00Z", rows } } } as never; };
  const adv = (d: string, no: string, amt: number, pj: string) => [j(d, no, "1", "10300", "보통예금", amt, 0), j(d, no, "2", "25900", "선수금", 0, amt, "1", "A", pj)];
  const old = (c: ReturnType<typeof caps>, code: string) => { c.upload_old_projects = { label: "x", parts: { a: { at: "2026-12-01T00:00:00Z", rows: [{ 행사명: `[${code}] 예전`, 견적금액: "1", 실행가: "1", 행사일: "2026-01-01" }] } } } as never; };
  it("지난 보고에는 없다: 인트라넷 칸은 지금 값뿐이다", () => {
    expect(built(() => {}, "20261210").invoiceGap).toBeDefined();
    const past = built((c) => c.wehago_journal!.parts.a!.rows.push(j("20261205", "9", "1", "83100", "지급수수료", 1, 0), j("20261205", "9", "2", "10300", "보통예금", 0, 1)), "20261210", { focus: "month", until: "20261130" });
    expect(past.past).toBeDefined(); expect(past.invoiceGap).toBeUndefined();
  });
  it("작년·재작년 장부에 잡힌 금액까지 더하고, 작년 장부가 없으면 없다고 한다", () => {
    const m = built((c) => { (c.intranet_projects!.parts.p!.rows[0] as Record<string, string>).계산서 = "800"; book(c, "wehago_journal_prev", adv("20251210", "1", 200, "[W1][P1] 행사")); book(c, "wehago_journal_prev2", adv("20241210", "1", 100, "[W1][P1] 행사")); });
    expect(m.invoiceGap).toMatchObject({ rows: [], noPrev: false, noPrev2: false });
    expect(built(() => {}).invoiceGap!.noPrev).toBe(true);
  });
  it("장부에만 있는 코드는 예전 목록이 있어야 가릴 수 있고, 없으면 보지 않았다고 알린다", () => {
    const add = (c: ReturnType<typeof caps>) => c.wehago_journal!.parts.a!.rows.push(...adv("20261120", "8", 70, "[W1][Z9] 모르는 행사"));
    const g = built((c) => { add(c); old(c, "OLD"); }).invoiceGap!;
    expect(g.rows.map((r) => [r.code, r.listed, r.diff, r.approval])).toEqual([["Z9", false, 70, ""]]); expect(g.noOld).toBe(false);
    expect(built((c) => { add(c); old(c, "Z9"); }).invoiceGap!.rows).toEqual([]);
    expect(built(add).invoiceGap).toMatchObject({ rows: [], noOld: true });
  });
  it("여러 날 행사는 시작하는 날도 함께 넘긴다", () => {
    const r = built((c) => { Object.assign(c.intranet_projects!.parts.p!.rows[0] as object, { 계산서: "1", 행사일: "2026.11.20-2026.12.20" }); }).invoiceGap!.rows[0]!;
    expect([r.eventStart, r.event]).toEqual(["2026-11-20", "2026-12-20"]);
  });
  it("1월에 여는 12월 월간 보고도 지금 보고의 표를 함께 쓴다", () => {
    const c = caps(); Object.assign(c.intranet_projects!.parts.p!.rows[0] as object, { ...bill, 계산서: "1" });
    c.wehago_journal_prev = c.wehago_journal!; c.wehago_trial_balance_prev = c.wehago_trial_balance!;
    book(c, "wehago_journal", [j("20270104", "1", "1", "83100", "지급수수료", 1, 0), j("20270104", "1", "2", "10300", "보통예금", 0, 1)]);
    fresh(c, "20270105"); const now = buildOwn(c, "20270105", { minCash: null })!.model, dec = buildOwn(c, "20270105", { minCash: null, focus: "month" })!.model;
    expect(now.invoiceGap!.rows.map((r) => [r.code, r.revenue])).toEqual([["P1", 500]]);
    expect(dec.invoiceGap).toEqual(now.invoiceGap); expect(dec.evidence["bill-P1"]).toEqual(now.evidence["bill-P1"]);
  });
  it("스스로 점검은 선수금까지 더한 금액을 근거 전표와 맞춘다", () => {
    const c = caps(); Object.assign(c.intranet_projects!.parts.p!.rows[0] as object, bill); c.wehago_journal!.parts.a!.rows.push(...adv("20261120", "8", 70, "[W1][P1] 행사"));
    const r = auditAll(c, "20261201")!.find((x) => x.rule.startsWith("근거 전표 합 = 장부 매출 + 선수금"))!;
    expect(r.status).toBe("통과"); expect(r.detail).toMatch(/^1곳 중 불일치 0/);
  });
  it("「이익이 다른 곳」·「전체 표」도 같은 재작년 장부를 더한다: 전체 표의 장부 매출 = 계산서 비교의 장부 매출", () => {
    const rev = (d: string, amt: number) => [j(d, "1", "1", "10800", "외상매출금", amt, 0, "1", "A", "[W1][P1] 행사"), j(d, "1", "2", "40100", "용역매출", 0, amt, "1", "A", "[W1][P1] 행사")];
    const m = built((c) => { (c.intranet_projects!.parts.p!.rows[0] as Record<string, string>).계산서 = "1"; book(c, "wehago_journal_prev", rev("20251210", 200)); book(c, "wehago_journal_prev2", rev("20241210", 100)); });
    const p = m.projects.find((x) => x.id === m.invoiceGap!.rows[0]!.id)!;
    expect(p.prior!.revenue).toBe(300); expect(ledgerRevenue(p)).toBe(m.invoiceGap!.rows[0]!.revenue);
    const g = m.profitGap!.rows.find((r) => r.code === "P1"); expect(g).toBeDefined(); expect(g!.revenue).toBe(ledgerRevenue(p));
  });
});
