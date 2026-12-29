import { describe, it, expect } from "vitest";
import { howText } from "../calc/how";
import { hireCredit, perHead } from "./headcount";
import { judgeCredits } from "./credits";
import { statementsFrom } from "./statements";
import { line } from "../calc/testdata";
import type { JournalLine } from "../calc/journal";
import { buildClosing } from "./build";
import { setTaxConfirmation } from "./schedule";
import { closingYears, periodWord, priorYearNeeded } from "../calc/viewyear";
import type { Captures } from "../localstore";

// 손자료(실제 금액 아님). 연도 넘어갈 때 점검 「나」: 보는 해 한 곳.
const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "" });
const rowsOf = (y: number) => [
  j(`${y}0105`, "1", "10800", "외상매출금", 900_000_000, 0), j(`${y}0105`, "1", "40100", "용역매출", 0, 900_000_000),
  j(`${y}0110`, "2", "81300", "접대비", 10_000_000, 0), j(`${y}0110`, "2", "10300", "보통예금", 0, 10_000_000),
];
const cap = (cur: unknown[], prev: unknown[]): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: cur as never[] } } },
  wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "x", rows: prev as never[] } } },
});
const small = (y: number) => [j(`${y}0105`, "1", "81300", "접대비", 1_000_000, 0), j(`${y}0105`, "1", "10300", "보통예금", 0, 1_000_000)];

describe("결산할 해 고르기(#15): 1~5월엔 작년도 고를 수 있다", () => {
  for (const y of [2027, 2028, 2030]) {
    it(`${y}년 2월: 목록에 ${y - 1}·${y}, ${y - 1}을 고르면 작년 분개장으로 결산`, () => {
      const c = cap(small(y), rowsOf(y - 1));
      const now = buildClosing(c, {}, `${y}0215`)!;
      expect(now.years).toEqual([y - 1, y]);
      expect(now.st.year).toBe(y);
      const prev = buildClosing(c, { closingYear: y - 1 }, `${y}0215`)!;
      expect(prev.st.year).toBe(y - 1);
      expect(prev.closingYear).toBe(y - 1);
      expect(prev.years).toEqual([y - 1, y]);
      expect(prev.st.revenue).toBe(900_000_000);
    });
  }
  it("작년을 골라도 올해 장부에서 낸 작년 법인세는 낸 것으로", () => {
    const base = buildClosing(cap(small(2027), rowsOf(2026)), { closingYear: 2026 }, "20270320")!;
    const amt = base.schedule.find((x) => x.id === "tax:corp:final:2026")!.amount;
    const paid = [...small(2027), j("20270325", "9", "26100", "미지급세금", amt, 0), j("20270325", "9", "10300", "보통예금", 0, amt)];
    const m = buildClosing(cap(paid, rowsOf(2026)), { closingYear: 2026 }, "20270328")!;
    expect(m.st.year).toBe(2026);
    expect(m.schedule.find((x) => x.id === "tax:corp:final:2026")!.paid).toBe(true);
  });
  it("6월부터는 올해만(작년 고른 답은 올해로 돌아감)", () => {
    const m = buildClosing(cap(small(2027), rowsOf(2026)), { closingYear: 2026 }, "20270610")!;
    expect(m.years).toEqual([2027]);
    expect(m.st.year).toBe(2027);
  });
});

describe("올해 중간예납(#18): 올해 신고서·장부 값이 없어도 1~8월엔 작년 연말 예상으로 남는다", () => {
  for (const y of [2027, 2029]) {
    for (const day of ["0102", "0415", "0720"]) {
      it(`${y}-${day}`, () => {
        const m = buildClosing(cap(small(y), rowsOf(y - 1)), {}, `${y}${day}`)!;
        const it2 = m.schedule.find((x) => x.id === `tax:corp:interim:${y}`);
        expect(it2).toMatchObject({ date: `${y}0831`, paid: false });
        expect(it2!.amount).toBeGreaterThan(0);
      });
    }
  }
  for (const y of [2027, 2029]) it(`${y}: 작년 추정 중간예납은 올해 확정 법인세에서 뺀다(두 번 세지 않음)`, () => {
    const m = buildClosing(cap(small(y), rowsOf(y - 1)), {}, `${y}0215`)!;
    const iv = m.schedule.find((x) => x.id === `tax:corp:interim:${y}`)!;
    const fin = m.schedule.find((x) => x.id === `tax:corp:final:${y}`);
    // 올해 장부는 손실이라 확정 법인세는 환급(=− 중간예납) 또는 0: 중간예납만큼 줄어야 한다.
    expect(fin).toBeDefined();
    expect(howText(fin!.how)).toContain(`중간예납 ${iv.amount.toLocaleString("ko-KR")}원 장부에 아직 없는 것`);
    expect(fin).toMatchObject({ direction: "in", amount: iv.amount });
  });
  // 흩어진 답 고치기(2026-12-25): 「더 낼 법인세」와 납부 일정이 같은 답을 내야 한다.
  for (const y of [2027, 2029]) it(`${y}: 더 낼 법인세 = 납부 일정의 안 낸 줄 합계(중간예납 납부를 직접 확인하기 전에도, 뒤에도)`, () => {
    const c = cap(rowsOf(y), rowsOf(y - 1)), answers = { byYear: { [y]: { pr_interim: 5_000_000 } } }, today = `${y}1001`;
    const left = (m: NonNullable<ReturnType<typeof buildClosing>>) => m.schedule.filter((x) => x.id.endsWith(`:${y}`) && !x.paid).reduce((n, x) => n + (x.direction === "in" ? -x.amount : x.amount), 0);
    const a = buildClosing(c, answers as never, today)!, iv = a.schedule.find((x) => x.id === `tax:corp:interim:${y}`)!;
    expect(a.yearEnd.payable).toBe(left(a));
    const b = buildClosing(c, setTaxConfirmation(answers, iv, true) as never, today)!;
    expect(b.schedule.find((x) => x.id === iv.id)).toMatchObject({ paid: true, manual: true });
    expect(b.yearEnd.payable).toBe(a.yearEnd.payable - 5_000_000);
    expect(b.yearEnd.payable).toBe(left(b));
    expect(b.yearEnd.taxTotal).toBe(a.yearEnd.taxTotal);
    expect(b.yearEnd.steps.find((x) => x.key === "paidOff")!.amount).toBe(-5_000_000);
    expect(b.schedule.filter((x) => x.id !== iv.id)).toEqual(a.schedule.filter((x) => x.id !== iv.id));   // 확정 신고·다음 해 줄은 그대로(두 번 빼지 않음)
  });
  it("올해 중간예납을 0으로 답하면 작년 추정을 쓰지 않는다", () => {
    const m = buildClosing(cap(small(2027), rowsOf(2026)), { byYear: { "2027": { pr_interim: 0 } } } as never, "20270215")!;
    expect(m.schedule.map((x) => x.id)).not.toContain("tax:corp:interim:2027");
  });
  it("9월이 되면 더하지 않는다(납부일 지남)", () => {
    const m = buildClosing(cap(small(2027), rowsOf(2026)), {}, "20270905")!;
    expect(m.schedule.filter((x) => !x.paid).map((x) => x.id)).not.toContain("tax:corp:interim:2027");
  });
  it("올해 장부에 중간예납 전표가 있으면 그 값(작년 추정을 쓰지 않음)", () => {
    const booked = [...small(2027), j("20270830", "5", "13600", "선납세금", 7_000_000, 0), j("20270830", "5", "10300", "보통예금", 0, 7_000_000)];
    const m = buildClosing(cap(booked, rowsOf(2026)), {}, "20270831")!;
    expect(m.schedule.find((x) => x.id === "tax:corp:interim:2027")!.amount).toBe(7_000_000);
  });
});

describe("보는 해 도우미", () => {
  it("closingYears", () => {
    expect(closingYears("20270115", 2027)).toEqual([2026, 2027]);
    expect(closingYears("20270102", 2026)).toEqual([2026]);
    expect(closingYears("20270601", 2027)).toEqual([2027]);
    expect(closingYears("20261217", 2026)).toEqual([2026]);
  });
  it("periodWord: 오늘이 든 기간만 「올해·이번 달·이번 주」", () => {
    expect(periodWord("year", "2026-01-01", "2026-12-31", "2026-12-17")).toBe("올해");
    expect(periodWord("year", "2026-01-01", "2026-12-31", "2027-01-08")).toBe("2026년");
    expect(periodWord("month", "2026-12-01", "2026-12-31", "2027-01-08")).toBe("2026년 12월");
    expect(periodWord("month", "2027-01-01", "2027-01-31", "2027-02-03")).toBe("1월");
    expect(periodWord("week", "2026-12-28", "2027-01-01", "2026-12-30")).toBe("이번 주");
    expect(periodWord("week", "2026-12-21", "2026-12-25", "2027-01-04")).toBe("2026년 12/21~12/25 주");
    expect(periodWord("day", "2026-12-30", "2026-12-30", "2026-12-30")).toBe("오늘");
    expect(periodWord("day", "2026-12-29", "2026-12-29", "2026-12-30")).toBe("12/29");
  });
});

describe("해마다 바뀌는 답은 해별로(#20 신용평가, #26 통합고용)", async () => {
  const { answersFor, storeAnswers, isYearly } = await import("./build");
  it("대표 경력·연체·체납·소송·대표 신용점수는 해마다 따로", () => {
    for (const k of ["cr_exp", "cr_delinq", "cr_tax", "cr_suit", "cr_ceo"]) expect(isYearly(k)).toBe(true);
    for (const k of ["cr_cert", "cr_audit", "cr_site"]) expect(isYearly(k)).toBe(false);
    const stored = { cr_exp: 10, cr_delinq: "없음", cr_cert: "벤처" } as never;
    expect(answersFor(stored, 2026)).toMatchObject({ cr_exp: 10, cr_delinq: "없음", cr_cert: "벤처" });
    const y27 = answersFor(stored, 2027) as Record<string, unknown>;
    expect(y27.cr_exp).toBeUndefined();
    expect(y27.cr_delinq).toBeUndefined();
    expect(y27.cr_cert).toBe("벤처");
    const saved = storeAnswers(stored, { ...y27, cr_exp: 11 }, 2027);
    expect(answersFor(saved, 2026)).toMatchObject({ cr_exp: 10 });
    expect(answersFor(saved, 2027)).toMatchObject({ cr_exp: 11 });
  });
  it("계획·예산·주주 소득은 해마다 새로, 회사 방침과 차 사실은 이어 쓴다(1-6)", () => {
    for (const k of ["dv_wage", "dv_gift", "bg_growth", "bg_raise", "bg_inflation", "bg_g_10", "bg_h_10", "bg_hm_10", "sh_0_wageAmt", "sh_0_fin", "sh_0_other"]) expect(isYearly(k), k).toBe(true);
    for (const k of ["dv_retire", "dv_retireAmt", "remainCost", "carKind", "carLog", "sh_0_name", "sh_0_share", "sh_0_minor", "sh_0_wage"]) expect(isYearly(k), k).toBe(false);
    // 2026년에 적은 답은 2026년 것으로 남는다
    const stored = { bg_raise: 3, dv_wage: "올림", dv_retire: "없음", sh_0_name: "가", sh_0_fin: 5 } as never;
    expect(answersFor(stored, 2026)).toMatchObject({ bg_raise: 3, dv_wage: "올림", sh_0_fin: 5 });
    expect(answersFor(stored, 2027)).toEqual({ dv_retire: "없음", sh_0_name: "가" });
  });
  it("새해에 주주 줄을 지우면 앞 해에 남은 그 줄의 소득도 지운다(이름 없는 주주가 앞 해에 생기지 않게)", () => {
    const stored = { sh_0_name: "가", sh_1_name: "나", sh_1_share: 40, byYear: { 2026: { sh_1_fin: 5, sh_0_fin: 1 } } } as never;
    const flat = { ...answersFor(stored, 2027) } as Record<string, unknown>;
    delete flat.sh_1_name; delete flat.sh_1_share;
    expect(answersFor(storeAnswers(stored, flat, 2027), 2026)).toEqual({ sh_0_name: "가", sh_0_fin: 1 });
  });
  it("재작년·3년 전 인원 답도 해마다 따로", () => {
    for (const k of ["hcPrevPrev", "hcPrev3", "hcYouthPrev2", "hcKin", "hcYouthAdd"]) expect(isYearly(k)).toBe(true);
  });
});

describe("통합고용 3년차(#26): 재작년에 늘어난 몫도 센다", () => {
  for (const y of [2027, 2028, 2029]) {
    it(`${y}년: ${y - 2}년에 늘어난 인원(3년차)까지`, () => {
      // 3년 전 4명 → 재작년 6명 → 작년 7명 → 올해 8명
      const h = (...ns: (number | null)[]) => ns.map((n) => (n === null ? null : { old: n, fresh: n }));
      const c = hireCredit({ year: y, zone: "수도권", heads: h(8, 7, 6, 4) });
      expect(c.lines.map((x) => [x.cohort, x.nth, x.people])).toEqual([[y, 1, 1], [y - 1, 2, 1], [y - 2, 3, 2]]);
      expect(c.lines[2]!.amount).toBe(2 * perHead("수도권", y - 2, 3, false));
      // 올해 인원이 재작년보다 줄면 종전 규정(2025년 증가분)은 3년차 몫이 없고, 새 규정은 남아 있는 만큼(5 − 4 = 1명)만 센다
      expect(hireCredit({ year: y, zone: "수도권", heads: h(5, 7, 6, 4) }).lines.filter((x) => x.nth === 3).map((x) => x.people)).toEqual(y === 2027 ? [] : [1]);
      // 3년 전 인원을 모르면 3년차 몫은 세지 않는다
      expect(hireCredit({ year: y, zone: "수도권", heads: h(8, 7, 6, null) }).lines.some((x) => x.nth === 3)).toBe(false);
    });
    it(`${y}년: 재작년·3년 전 인원 답으로 판정, 모르면 묻는다`, () => {
      const L = (d: string, a: string, dr: number, cr: number, nm: string): JournalLine => ({ ...line(d, "1", a, dr, cr), accountName: nm });
      const ls = [L(`${y}0105`, "10800", 1_000_000_000, 0, "외상매출금"), L(`${y}0105`, "40100", 0, 1_000_000_000, "용역매출")];
      const A = { founded: "2015-03-02", industry: "전시·행사 대행업", region: "수도권 안(과밀억제권역 밖)", independent: "아니오", headcountNow: 8, headcountPrev: 7 };
      const run = (a: object) => judgeCredits({ st: statementsFrom([], ls, `${y}1130`), lines: ls, answers: a as never, computedTax: 50_000_000, revenueYear: { amount: 1_000_000_000, detail: "장부 매출" } }).results.find((x) => x.id === "employment")!;
      const ask = run(A);
      expect(ask.checks.flatMap((c) => c.ask ?? [])).toEqual(expect.arrayContaining(["hcPrevPrev", "hcPrev3"]));
      const all = run({ ...A, hcPrevPrev: 6, hcPrev3: 4 });
      expect(all.amountNote).toContain(`${y - 2}년에 늘어난 2.00명(3년차)`);
      expect(all.amount).toBe(perHead("수도권", y, 1, false) + perHead("수도권", y - 1, 2, false) + 2 * perHead("수도권", y - 2, 3, false));
    });

    it(`${y}년: 올해 인원이 그대로여도 작년·재작년에 늘어난 몫(2·3년차)을 묻고 센다`, () => {
      const L = (d: string, a: string, dr: number, cr: number, nm: string): JournalLine => ({ ...line(d, "1", a, dr, cr), accountName: nm });
      const ls = [L(`${y}0105`, "10800", 1_000_000_000, 0, "외상매출금"), L(`${y}0105`, "40100", 0, 1_000_000_000, "용역매출")];
      const A = { founded: "2015-03-02", industry: "전시·행사 대행업", region: "수도권 안(과밀억제권역 밖)", independent: "아니오", headcountNow: 7, headcountPrev: 7 };
      const run = (a: object) => judgeCredits({ st: statementsFrom([], ls, `${y}1130`), lines: ls, answers: a as never, computedTax: 50_000_000, revenueYear: { amount: 1_000_000_000, detail: "장부 매출" } }).results.find((x) => x.id === "employment")!;
      expect(run(A).checks.flatMap((c) => c.ask ?? [])).toEqual(expect.arrayContaining(["hcPrevPrev", "hcPrev3"]));
      const r = run({ ...A, hcPrevPrev: 4, hcPrev3: 4 });
      expect(r.amount).toBe(3 * perHead("수도권", y - 1, 2, false));
      expect(r.checks[0]).toMatchObject({ label: "상시근로자 증가", ok: true });
      expect(r.verdict).not.toBe("조건 되면 가능");   // 조문 대조 전이면 「확인 필요」, 대조하면 「해당」
    });
  }
});

describe("작년을 다시 보는 마지막 날 = 올해 중간예납 기한(쉬는 날이면 다음 영업일, 점검 라)", () => {
  it("2030-08-31 토 → 09-02 까지, 2027 은 08-31 까지", () => {
    expect(priorYearNeeded("20300902")).toBe(true);
    expect(priorYearNeeded("20300903")).toBe(false);
    expect(priorYearNeeded("20270831")).toBe(true);
    expect(priorYearNeeded("20270901")).toBe(false);
  });
});
