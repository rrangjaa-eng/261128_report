import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { judgeCredits } from "./credits";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님)
const L = (date: string, v: string, account: string, d: number, c: number, accountName = ""): JournalLine =>
  ({ ...line(date, v, account, d, c), accountName });
const base = [
  L("20260105", "1", "10800", 1_000_000_000, 0, "외상매출금"), L("20260105", "1", "40100", 0, 1_000_000_000, "용역매출"),
];
const rnd = [L("20260301", "2", "82300", 40_000_000, 0, "경상연구개발비"), L("20260301", "2", "10300", 0, 40_000_000, "보통예금")];
const invest = [L("20260401", "3", "21200", 30_000_000, 0, "비품"), L("20260401", "3", "10300", 0, 30_000_000, "보통예금")];
const machine = [L("20260401", "3", "20600", 30_000_000, 0, "기계장치"), L("20260401", "3", "10300", 0, 30_000_000, "보통예금")];
// 한 해 매출 예상은 결산(build.ts)이 확정 + 확보로 넘긴다. 여기서는 장부 매출 그대로(12달로 늘리지 않음).
const ry = (st: { revenue: number }) => ({ amount: st.revenue, detail: "장부 매출" });
const run = (lines: JournalLine[], answers = {}, computedTax = 50_000_000) => {
  const st = statementsFrom([], lines, "20261130");
  return judgeCredits({ st, lines, answers, computedTax, revenueYear: ry(st) });
};
const find = (r: ReturnType<typeof run>, id: string) => r.results.find((x) => x.id === id)!;

const startupOk = { founded: "2025-03-02", industry: "전시·행사 대행업", region: "수도권 안(과밀억제권역 밖)", youngFounder: "예", independent: "아니오" };

describe("감면·공제 판정 — 고정 목록이 아니라 회사 조건으로", () => {
  it("넓은 목록을 본다(10개 넘음), 결과마다 근거 조문", () => {
    const r = run(base);
    expect(r.results.length).toBeGreaterThan(10);
    for (const x of r.results) expect(x.ref.law).toBeTruthy();
  });
  it("모르는 조건은 '확인 필요' + 질문으로", () => {
    const r = run(base);
    expect(find(r, "startup").verdict).toBe("확인 필요");
    const keys = r.questions.map((q) => q.key);
    expect(keys).toEqual(expect.arrayContaining(["founded", "region", "youngFounder", "industry"]));
    expect(r.questions.find((q) => q.key === "founded")!.affects).toContain("창업중소기업 세액감면");
  });
  it("청년·과밀억제권역 밖 창업 5년 안이면 창업감면 100% 해당", () => {
    const s = find(run(base, startupOk), "startup");
    expect(s.verdict).toBe("해당");
    expect(s.amount).toBe(50_000_000);
    expect(s.ref).toEqual({ law: "조세특례제한법", jo: 6 });
  });
  it("청년 아님 + 과밀억제권역 안이면 창업감면 해당 없음", () => {
    expect(find(run(base, { ...startupOk, youngFounder: "아니오", region: "수도권 과밀억제권역" }), "startup").verdict).toBe("해당 없음");
  });
  it("창업감면과 중소기업 특별감면은 둘 중 큰 것 하나만 고른다", () => {
    const r = run(base, startupOk);
    expect(find(r, "sme-special").verdict).toBe("해당");
    expect(r.chosen.map((c) => c.id)).toContain("startup");
    expect(r.chosen.map((c) => c.id)).not.toContain("sme-special");
  });
  it("중소기업 특별감면: 소기업·수도권 밖·기타 업종 30%", () => {
    const s = find(run(base, { ...startupOk, region: "수도권 밖", founded: "2015-01-01" }), "sme-special");
    expect(s.verdict).toBe("해당");
    expect(s.amount).toBe(15_000_000);
  });
  it("상시근로자가 늘면 통합고용 공제 해당(늘어난 인원 × 1명당 금액), 줄면 '조건 되면 가능'", () => {
    const A = { ...startupOk, founded: "2020-03-02" };
    const up = find(run(base, { ...A, headcountNow: 12, headcountPrev: 10 }), "employment");
    expect(up.verdict).toBe("해당");
    expect(up.amount).toBe(8_000_000); // 2026년에 늘어난 2명 × 수도권 1년차 4,000,000원. 재작년 인원을 몰라 작년 몫은 넣지 않음
    expect(up.checks.map((c) => c.detail).join(" ")).toContain("재작년 인원을 몰라");
    expect(find(run(base, { ...A, headcountNow: 9, headcountPrev: 10 }), "employment").verdict).toBe("조건 되면 가능");
    expect(find(run(base, { headcountNow: 12, headcountPrev: 10 }), "employment").verdict).toBe("확인 필요"); // 본점 위치 모름
  });
  it("통합고용: 작년이 설립한 해면 작년 인원이 모두 작년에 늘어난 몫(2년차, 2025년 금액), 청년 등은 답으로", () => {
    const up = find(run(base, { ...startupOk, headcountNow: 8, headcountPrev: 5, hcYouth: 1 }), "employment");
    expect(up.amount).toBe(2 * 4_000_000 + 1 * 7_000_000 + 5 * 8_500_000);
    expect(up.amountNote).toContain("2025년에 늘어난 5.00명(2년차)");
    const r = run(base, { ...startupOk, headcountNow: 8, headcountPrev: 5 });
    expect(r.questions.map((q) => q.key)).toEqual(expect.arrayContaining(["hcYouth", "hcYouthPrev"]));
    expect(r.chosen.find((c) => c.id === "employment")).toMatchObject({ amount: 3 * 4_000_000 + 5 * 8_500_000, nong: true });
  });
  it("통합고용: 급여 자료로 센 인원이 답보다 먼저, 올해 설립이면 작년 0명", () => {
    const hc = (year: number, avg: number) => ({ year, months: [{ ym: `${year}01`, n: avg, from: "장부" as const }], avg, excluded: 1, from: "장부 급여 전표의 사원 코드" });
    const st = statementsFrom([], base, "20261130");
    const r = judgeCredits({ st, lines: base, answers: { ...startupOk, headcountNow: 99, headcountPrev: 1 }, computedTax: 50_000_000, hire: { now: hc(2026, 7), prev: hc(2025, 5) }, revenueYear: ry(st) });
    const e = r.results.find((x) => x.id === "employment")!;
    // 장부 인원에는 1년이 안 된 사원이 섞여 있어, 사원별 공제 조건을 받기 전에는 올해 늘어난 몫을 넣지 않는다.
    expect(e.amount).toBe(5 * 8_500_000);
    expect(e.checks[0]).toMatchObject({ source: "자료", ok: true });
    expect(e.checks.find((x) => x.label === "근로기간 1년 이상")!.detail).toContain("인사 5종");
    const first = judgeCredits({ st, lines: base, answers: { ...startupOk, founded: "2026-02-01" }, computedTax: 50_000_000, hire: { now: hc(2026, 3), prev: null }, revenueYear: ry(st) });
    expect(first.results.find((x) => x.id === "employment")).toMatchObject({ amount: null, verdict: "확인 필요" });
  });
  const hcOf = (year: number, avg: number) => ({ year, months: [{ ym: `${year}01`, n: avg, from: "장부" as const }], avg, excluded: 1, from: "장부 급여 전표의 사원 코드" });
  const syOf = (year: number, avg: number, youth = 0, oldYouth = youth) => ({ year, of: 12, avg, youth, oldYouth, rows: [{ code: "0002", months: 12, youthMonths: 0, why: "모두 셈", youth: "일반" }] });
  const withStaff = (extra: object, hire: object, year = 2026) => {
    const st = statementsFrom([], base, `${year}1130`);
    const r = judgeCredits({ st, lines: base, answers: { ...startupOk, ...extra } as never, computedTax: 50_000_000, revenueYear: ry(st), hire: { now: hcOf(year, 9), prev: hcOf(year - 1, 5), ...hire } });
    return { r, e: r.results.find((x) => x.id === "employment")! };
  };
  it("올해 급여 인원을 모르면 사원등록이 있어도 올해 인원을 묻는다", () => {
    const { e } = withStaff({}, { now: null, staff: [syOf(2026, 7), syOf(2025, 0)] });
    expect(e.verdict).toBe("확인 필요");
    expect(e.checks[0]!.ask).toContain("headcountNow");
  });
  it("2026년부터의 신고 인원은 급여 자료가 없어도 쓴다", () => {
    const { r, e } = withStaff({}, { prev: null, filed: [null, { heads: 5, youth: 0 }], staff: [syOf(2027, 7), syOf(2026, 0)] }, 2027);
    expect(e.checks[0]!.detail).toContain("작년 신고서 5.00명");
    expect(r.questions.map((q) => q.key)).not.toContain("headcountPrev");
  });
  it("신고 인원만 있고 청년 등이 비었으면 사원등록의 청년 등으로 센다", () => {
    const { e } = withStaff({}, { filed: [null, { heads: 5, youth: null }], staff: [syOf(2026, 7, 2), syOf(2025, 0, 0, 1)] });
    expect(e.amount).toBe(7_000_000 + 4_000_000 + 14_500_000 + 4 * 8_500_000);
  });
  it("사원별 공제 조건을 받으면 1년 이상 인원과 청년 등을 스스로 세고, 사원마다 판정을 붙이고, 그 질문은 하지 않는다", () => {
    const { r, e } = withStaff({}, { staff: [syOf(2026, 7, 2), syOf(2025, 0, 0, 1)] });
    // 올해: 7 − max(0, 5) = 2명, 청년 2 − 1 = 1명 / 작년: 5명 가운데 청년 1명
    expect(e.amount).toBe(7_000_000 + 4_000_000 + 14_500_000 + 4 * 8_500_000);
    expect(e.staff!.rows).toHaveLength(1);
    const keys = r.questions.map((q) => q.key);
    for (const k of ["hcOther", "hcYouth", "hcYouthPrev"]) expect(keys).not.toContain(k);
    expect(keys).toEqual(expect.arrayContaining(["hcKin", "hcYouthAdd"]));
    // 단시간·주주 친족은 답으로 빼고, 장애인·경력단절은 답으로 우대
    expect(withStaff({ hcKin: 1, hcYouthAdd: 1 }, { staff: [syOf(2026, 8, 2), syOf(2025, 0, 0, 1)] }).e.amount).toBe(2 * 7_000_000 + 14_500_000 + 4 * 8_500_000);
  });
  it("작년 신고서의 상시근로자 수가 있으면 작년 인원은 그것으로(급여 인원보다 먼저)", () => {
    const { e } = withStaff({}, { staff: [syOf(2026, 7, 0, 1.5), syOf(2025, 0)], filed: [null, { heads: 4.5, youth: 1.5 }] });
    expect(e.amount).toBe(2.5 * 4_000_000 + 1.5 * 14_500_000 + 3 * 8_500_000);
    expect(e.checks[0]!.detail).toContain("작년 신고서 4.50명");
    // 올해 청년 등이 신고서보다 줄면 작년에 늘어난 청년 등 몫은 빼고 알린다. 장애인 등으로 답한 인원은 더해서 견준다.
    const less = { staff: [syOf(2026, 7, 0, 1), syOf(2025, 0)], filed: [null, { heads: 4.5, youth: 1.5 }] };
    expect(withStaff({}, less).e.checks.map((x) => x.label)).toContain("청년 등 인원 유지");
    expect(withStaff({ hcYouthAdd: 1 }, less).e.checks.map((x) => x.label)).not.toContain("청년 등 인원 유지");
  });
  it("장부에서 급여를 받았지만 사원등록 명단에 없는 사원이 있으면 알린다", () => {
    const { e } = withStaff({}, { staff: [syOf(2026, 7), syOf(2025, 0)], noFact: ["0077"] });
    expect(e.checks.find((x) => x.label === "근로기간 1년 이상")).toMatchObject({ ok: true, detail: expect.stringContaining("0077") });
  });
  it("중소기업 특별감면 한도는 상시근로자가 줄면 1명당 5,000,000원씩 준다", () => {
    const A = { founded: "2015-03-02", industry: "전시·행사 대행업", region: "수도권 밖", independent: "아니오" };
    const r = run(base, { ...A, headcountNow: 8, headcountPrev: 10 }, 400_000_000);
    const s = r.results.find((x) => x.id === "sme-special")!;
    expect(s.amount).toBe(90_000_000);
    expect(s.amountNote).toContain("2.00명 감소");
  });
  it("근로소득 증대: 설립 뒤 3년이 안 됐으면 해당 없음", () => {
    expect(find(run(base, startupOk), "wage").verdict).toBe("해당 없음");
  });
  it("연구개발비가 장부에 있는데 연구소 인정이 없으면 '조건 되면 가능', 있으면 25%", () => {
    const no = find(run([...base, ...rnd], { labApproved: "아니오" }), "rnd");
    expect(no.verdict).toBe("조건 되면 가능");
    expect(no.lines[0]!.voucher).toBe("2");
    const yes = find(run([...base, ...rnd], { ...startupOk, labApproved: "예" }), "rnd");
    expect(yes.verdict).toBe("해당");
    expect(yes.amount).toBe(10_000_000);
    expect(yes.minTax).toBe(false);
  });
  it("기계장치를 사면 통합투자 공제 후보(자산 확인 전이라 '확인 필요', 자동으로 세금에서 빼지 않음), 근거 줄은 그 전표", () => {
    const r = run([...base, ...machine], { ...startupOk });
    const inv = find(r, "investment");
    expect(inv.verdict).toBe("확인 필요");
    expect(inv.amount).toBe(3_000_000);
    expect(inv.lines.map((l) => l.voucher)).toEqual(["3"]);
    expect(r.chosen.map((c) => c.id)).not.toContain("investment");
  });
  it("비품·토지·건물은 통합투자 공제 대상이 아니라 금액에 넣지 않는다(과대 방지)", () => {
    const land = [L("20260402", "4", "20100", 500_000_000, 0, "토지"), L("20260402", "4", "10300", 0, 500_000_000, "보통예금")];
    const inv = find(run([...base, ...invest, ...land], { ...startupOk }), "investment");
    expect(inv.amount).toBeNull();
    expect(inv.verdict).toBe("조건 되면 가능");
  });
  it("감면과 통합투자 공제는 같은 해 함께 못 받는다 — 알림", () => {
    const r = run([...base, ...machine], startupOk);
    const ids = r.chosen.map((c) => c.id);
    expect(ids).toContain("startup");
    expect(ids).not.toContain("investment");
    expect(r.notes.join(" ")).toContain("127조");
  });
  it("판정 근거에 자료 값과 답이 구분돼 보인다", () => {
    const s = find(run(base, startupOk), "startup");
    expect(s.checks.some((c) => c.source === "답")).toBe(true);
    const sme = find(run(base, startupOk), "sme-special");
    expect(sme.checks.some((c) => c.source === "자료")).toBe(true);
  });

  // ── 코덱스 검토 묶음 나(법인세 정확성): 여러 해 날짜로 ──
  const yearBase = (Y: number, rev: number) => [L(`${Y}0105`, "1", "10800", rev, 0, "외상매출금"), L(`${Y}0105`, "1", "40100", 0, rev, "용역매출")];
  const runY = (Y: number, lines: JournalLine[], answers = {}, use?: Record<string, { mode?: "자동" | "넣음" | "안 넣음"; amount?: number | null }>, computedTax = 50_000_000) =>
    { const st = statementsFrom([], lines, `${Y}1130`); return judgeCredits({ st, lines, answers, computedTax, use, revenueYear: ry(st) }); }
  const mid = { founded: "2010-03-02", industry: "전시·행사 대행업", region: "수도권 밖", youngFounder: "아니오", independent: "아니오" };
  it.each([2027, 2028, 2030])("%i년 M01: 소기업 기준을 넘는 중기업도 중소기업 특별감면을 중기업 감면율로 받는다", (Y) => {
    const r = runY(Y, yearBase(Y, 5_000_000_000), mid);   // 연 약 5,454,545,454원 > 소기업 기준 3,000,000,000원
    const s = find(r, "sme-special");
    expect(s.verdict).toBe("해당");
    expect(s.amount).toBe(7_500_000);   // 50,000,000 × 15%(중기업·수도권 밖)
    // 수도권 안의 지식기반 아닌 중기업은 감면율 0 → 해당 없음
    expect(find(runY(Y, yearBase(Y, 5_000_000_000), { ...mid, region: "수도권 안(과밀억제권역 밖)" }), "sme-special").verdict).toBe("해당 없음");
  });
  it("수도권 중기업 지식기반산업 10%는 2026년까지. 2027년부터는 출판업 등만 15%라 정보통신업은 세부 업종 확인 필요(조특법 7조, 법률 제22152호)", () => {
    const it = { ...mid, industry: "정보통신업(소프트웨어 등)", region: "수도권 안(과밀억제권역 밖)" };
    expect(find(runY(2026, yearBase(2026, 8_000_000_000), it), "sme-special").amount).toBe(5_000_000);
    const s = find(runY(2027, yearBase(2027, 8_000_000_000), it), "sme-special");
    expect(s.verdict).toBe("확인 필요");
    expect(s.amount).toBeNull();
  });
  it.each([2027, 2029])("%i년 H08: 중소기업이 아니면(계열) 창업·벤처 감면도 해당 없음", (Y) => {
    const r = runY(Y, yearBase(Y, 1_000_000_000), { ...startupOk, founded: `${Y - 1}-03-02`, independent: "예", venture: "예" });
    expect(find(r, "startup").verdict).toBe("해당 없음");
    expect(find(r, "venture").verdict).toBe("해당 없음");
    expect(r.chosen.map((c) => c.id)).not.toContain("startup");
  });
  it.each([2027, 2030])("%i년 H06: 손으로 「넣음」을 골라도 감면은 하나만, 감면과 통합투자 공제는 함께 넣지 않는다", (Y) => {
    const A = { ...startupOk, founded: `${Y - 1}-03-02` };
    const lines = [...yearBase(Y, 1_000_000_000), ...machine.map((l) => ({ ...l, date: `${Y}0401` }))];
    // 창업감면(자동 해당, 50,000,000) + 특별감면 넣음 → 「넣음」으로 고른 특별감면 하나만
    const a = runY(Y, lines, A, { "sme-special": { mode: "넣음" } });
    const red = a.chosen.filter((c) => ["startup", "venture", "sme-special", "relocate", "tech"].includes(c.id)).map((c) => c.id);
    expect(red).toEqual(["sme-special"]);
    expect(find(a, "startup").inCalc).toBe(false);
    expect(a.notes.join(" ")).toContain("하나만");
    // 감면(넣음) + 통합투자(넣음, 금액 고침) → 큰 쪽 하나
    // 「자동」을 고르면 어떻게 되는지(autoIn)는 지금 무엇을 골라 두었든 실제로 자동으로 계산한 결과와 같다
    const others = ["넣음", "안 넣음"] as const, base = runY(Y, lines, A);
    const cands = base.results.filter((r) => r.kind === "감면" || r.kind === "공제").map((r) => r.id);
    let on = 0;
    for (const mine of cands) for (const mode of others) for (const other of ["startup", "sme-special", "investment"]) {
      if (other === mine) continue;
      const rest = { [other]: { mode: "넣음" as const, amount: 90_000_000 } };
      for (const u of [{}, rest]) {
        const auto = find(runY(Y, lines, A, u), mine).inCalc;
        if (auto) on++;
        expect(find(runY(Y, lines, A, { ...u, [mine]: { mode } }), mine).autoIn, `${mine} ${mode} ${Object.keys(u)}`).toBe(auto);
      }
    }
    expect(on).toBeGreaterThan(0);
    const b = runY(Y, lines, A, { "sme-special": { mode: "넣음" }, investment: { mode: "넣음", amount: 90_000_000 } });
    const ids = b.chosen.map((c) => c.id);
    expect(ids).toContain("investment");
    expect(ids.filter((i) => ["startup", "sme-special"].includes(i))).toEqual([]);
    expect(b.notes.join(" ")).toContain("127조");
  });
  it.each([2028, 2030])("%i년 H07: 「해당 없음」 후보는 저장된 「넣음」·금액이 있어도 계산에 넣지 않고 알린다", (Y) => {
    const A = { ...startupOk, youngFounder: "아니오", region: "수도권 과밀억제권역", founded: `${Y - 1}-03-02` };
    const r = runY(Y, yearBase(Y, 1_000_000_000), A, { startup: { mode: "넣음", amount: 10_000_000 } });
    expect(find(r, "startup").verdict).toBe("해당 없음");
    expect(r.chosen.map((c) => c.id)).not.toContain("startup");
    expect(find(r, "startup").inCalc).toBe(false);
    expect(r.notes.join(" ")).toContain("창업중소기업 세액감면");
  });
  it.each([2027, 2030])("%i년 H01: 수입배당금 익금불산입은 「넣음」 금액을 과세표준 줄이는 것으로 넘긴다", (Y) => {
    const ls = [...yearBase(Y, 1_000_000_000), L(`${Y}0601`, "9", "10300", 20_000_000, 0, "보통예금"), L(`${Y}0601`, "9", "90300", 0, 20_000_000, "배당금수익")];
    const r = runY(Y, ls, startupOk, { "dividend-in": { mode: "넣음", amount: 6_000_000 } });
    const c = r.chosen.find((x) => x.id === "dividend-in")!;
    expect(c.exclusion).toBe(true);
    expect(c.reduction).toBe(false);
    expect(c.nong).toBe(false);
  });
});

// 땜빵 조사 묶음 5: 작년 신고서에 감면이 있으면 「해당」으로 고정하고 모르는 조건을 지워 보이지 않게 했다.
describe("작년에 받은 중소기업 특별세액감면 — 판정은 올해 조건으로", () => {
  const prior = { reduction: 5_000_000, computed: 50_000_000 };
  const runP = (answers: Record<string, string>) =>
    { const st = statementsFrom([], base, "20261130"); return judgeCredits({ st, lines: base, answers, computedTax: 50_000_000, prior, revenueYear: ry(st) }); }
  it("올해 조건을 모르면 「확인 필요」로 두고 모르는 조건을 그대로 보인다(금액은 작년 비율)", () => {
    const s = find(runP({}), "sme-special");
    expect(s.verdict).toBe("확인 필요");
    expect(s.checks.some((c) => c.ok === null)).toBe(true);
    expect(s.checks[0]!.label).toBe("작년 신고서에 이 감면을 받음");
    expect(s.amount).toBe(5_000_000);
    const r = runP({});
    expect(r.chosen.map((c) => c.id)).not.toContain("sme-special");
    expect(r.notes.some((t) => t.includes("작년엔 중소기업 특별세액감면을 받았지만") && t.includes("법인세 계산에 넣지 않았습니다"))).toBe(true);
  });
  it("올해 조건이 다 맞으면 「해당」", () => {
    const s = find(runP({ ...startupOk, founded: "2015-01-01" }), "sme-special");
    expect(s.checks.filter((c) => c.ok === null)).toEqual([]);
    expect(s.verdict).toBe("해당");
  });
});
