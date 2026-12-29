import taxesSrc from "./taxes.ts?raw";
import fromCalcSrc from "../report/fromCalc.ts?raw";
import { describe, it, expect } from "vitest";
import { buildTaxes, taxParts } from "./taxes";
import type { Captures } from "../localstore";
import { emptyFixes } from "../calc/fixes";

// 손자료(실제 금액 아님). 정답은 주석의 손계산.
const j = (da_date: string, no_acct: string, cd_acctit: string, dr: number, cr: number, cd_trade = "", nm_trade = "") =>
  ({ da_date, no_acct, cd_acctit, nm_acctit: "", mn_bungae1: dr, mn_bungae2: cr, nm_remark: "", cd_trade, nm_trade });
const rows = [
  // 3분기 부가세: 예수금 1,000,005 − 대급금 300,000 = 700,005 → 700,000. 10/23 에 700,000 납부(맞음).
  j("20260805", "1", "10800", 1_000_005, 0), j("20260805", "1", "25500", 0, 1_000_005),
  j("20260810", "2", "13500", 300_000, 0), j("20260810", "2", "25300", 0, 300_000),
  j("20261023", "3", "25500", 700_000, 0, "TAX", "세무서"), j("20261023", "3", "10300", 0, 700_000),
  // 4분기: 11/5 예수금 500,000 (장부일까지 쌓인 금액).
  j("20261105", "4", "10800", 500_000, 0), j("20261105", "4", "25500", 0, 500_000),
  // 4대보험 공단: 10·11월 직원 몫 100·120, 달 말에 회사 몫과 함께 미지급비용으로. 10월 몫 200 은 11/10 납부.
  j("20261025", "5", "25400", 0, 100, "N1", "공단"), j("20261030", "6", "25400", 100, 0, "N1", "공단"), j("20261030", "6", "81700", 100, 0, "N1", "공단"), j("20261030", "6", "26200", 0, 200, "N1", "공단"),
  j("20261110", "7", "26200", 200, 0, "N1", "공단"), j("20261110", "7", "10300", 0, 200),
  j("20261125", "8", "25400", 0, 130, "N1", "공단"), j("20261130", "9", "25400", 120, 0, "N1", "공단"), j("20261130", "9", "81700", 120, 0, "N1", "공단"), j("20261130", "9", "26200", 0, 240, "N1", "공단"),
];
const caps: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "2026-11-30T00:00:00Z", rows: rows as never } } } };

describe("세금 납부(결산·세금)", () => {
  it("납부 주기는 계산이 정한 값(cycle)을 그대로 쓴다: 이름·기간 글자에서 다시 알아내지 않는다(땜빵 조사 묶음 2)", () => {
    const x = buildTaxes(caps, "20261130")!;
    expect(x.due.filter((d) => d.kind === "원천세·4대보험").map((d) => d.cycle)).toEqual(x.due.filter((d) => d.kind === "원천세·4대보험").map(() => "monthly"));
    expect(x.due.filter((d) => d.kind === "원천세·4대보험").length).toBeGreaterThan(0);
  });
  it("작년 장부를 못 쓰면 빈 장부가 아니라 없음(null)으로 넘긴다: 대표 보고(fromCalc)와 같은 끝남 판정", () => {
    expect(taxesSrc).toContain("prevLines: prevBook.lines, tradeChain");
    expect(fromCalcSrc).toContain("prevLines: prev.lines, tradeChain");
  });
  it("분개장이 없으면 null, 화면은 안내 한 줄", () => {
    expect(buildTaxes({}, "20261130")).toBeNull();
  });
  const m = buildTaxes(caps, "20261130", [{ id: "tax:corp:final:2026", date: "20270331", amount: 9_000, label: "법인세 2026(확정 신고)", paid: false, direction: "out" as const }])!;
  it("납부 일정: 공단 12/10 은 미지급비용 잔액(직원 몫 + 회사 몫), 뒤 달은 어림, 부가세는 쌓인 금액, 법인세 일정도 같은 표에", () => {
    expect(m.asOf).toBe("20261130");
    expect(m.due.map((d) => [d.date, d.kind, d.label, d.amount, d.state])).toEqual([
      ["20261210", "원천세·4대보험", "공단 2026년 11월분", 240, "낼 것"],
      ["20270111", "원천세·4대보험", "공단 2026년 12월분", 240, "어림"],   // 1/10 일요일 → 1/11
      ["20270125", "부가세", "부가세 2026년 4분기", 500_000, "어림"],
      ["20270210", "원천세·4대보험", "공단 2027년 1월분", 240, "어림"],
      ["20270310", "원천세·4대보험", "공단 2027년 2월분", 240, "어림"],
      ["20270331", "법인세", "법인세 2026(확정 신고)", 9_000, "어림"],
      ["20270412", "원천세·4대보험", "공단 2027년 3월분", 240, "어림"],   // 4/10 토요일 → 4/12
      ["20270510", "원천세·4대보험", "공단 2027년 4월분", 240, "어림"],
    ]);
    expect(m.soon).toMatchObject({ amount: 240, count: 1 });
    expect(m.soon.rows.map((d) => d.date)).toEqual(["20261210"]);
    expect(m.vatNow).toEqual({ period: "2026년 4분기", accrued: 500_000, due: "20270125" });
  });
  // 2026-12-24: 자금계획 줄에는 일만 있고 계획월은 조각 열쇠에 있는데, 이 화면만 계획월 없이 읽어 한 줄도 못 봤다.
  it("자금계획에 이미 있는 세금은 「자금계획에 있음」으로, 계획 금액을 보인다(대표 보고와 같은 자금계획 읽기)", () => {
    const plan = { label: "자금계획 상세", parts: { "gisu=2&date=202701&cd_fitem=601": { at: "2026-11-30T00:00:00Z", rows: [{ da_fplan: "11", yn_inout: "지급", cd_trade: "N1", nm_trade: "공단", mn_fplan: "250", rmk_fplan: "" }] as never } } };
    const x = buildTaxes({ ...caps, wehago_plan_detail: plan }, "20261130")!;
    expect(x.due.filter((d) => d.date === "20270111").map((d) => [d.label, d.amount, d.state])).toEqual([["공단 2026년 12월분", 250, "자금계획에 있음"]]);
  });
  it("지난 분기 부가세: 계산값(10원 미만 버림)과 실제 납부 전표를 견준다", () => {
    expect(m.vat).toEqual([{ period: "2026년 3분기", due: "20261026", calc: 700_000, paid: 700_000, paidDate: "20261023", waiting: 0, state: "맞음" }]);   // 10/25 일요일 → 10/26
    const off = buildTaxes({ wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: rows.map((r) => (r.no_acct === "3" ? { ...r, mn_bungae1: r.mn_bungae1 ? 701_300 : 0, mn_bungae2: r.mn_bungae2 ? 701_300 : 0 } : r)) as never } } } }, "20261130")!;
    expect(off.vat[0]).toMatchObject({ paid: 701_300, state: "차이" });
    expect(off.advice.some((a) => a.level === "확인" && a.text.includes("차이 1,300원"))).toBe(true);
    const none = buildTaxes({ wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: rows.filter((r) => r.no_acct !== "3") as never } } } }, "20261130")!;
    expect(none.vat[0]).toMatchObject({ paid: null, state: "납부 전표 없음" });
  });
  it("납부처: 거래처 코드로 나누고, 미지급비용으로 옮겨 내는 곳은 예수금에 남은 잔액을 따로 알린다", () => {
    // 예수금 100 − 100 + 130 − 120 = 10 남음. 미지급비용 200 − 200 + 240 = 240.
    expect(m.payees).toEqual([{ code: "N1", name: "공단", cycle: "매달(미지급비용으로 옮겨 납부)", withheld: 10, accrued: 240, lastPaid: { date: "20261110", amount: 200 }, residue: 10 }]);
  });
  it("화면 조각: 할 일과 까닭·납부 일정·신고 일정·부가세·내는 곳·신고서 숫자가 제 칸에 하나씩", () => {
    const x = taxParts(m);
    expect(x.advice).toContain("할 일과 사유");
    expect(x.vat).toContain("지난 부가세");
    expect(x.payees).toContain("원천세·4대보험 납부처");
    expect(x.payees).toContain("공단");
    expect(x.calendar).toMatch(/data-key="tax-calendar" open>/);
    expect(x.words).toContain("세무사에게 확인할 것");
    expect([...x.near, ...x.far].length).toBe(m.due.length);
  });
});

describe("세금 계산 한 번만(2026-12-04 되풀이 계산 고침)", () => {
  const corp = [{ id: "tax:corp:final:2026", date: "20270331", amount: 9_000, label: "법인세 2026(확정 신고)", paid: false, direction: "out" as const }];
  it("같은 자료·같은 날·같은 법인세 일정이면 앞서 계산한 것을 그대로 쓴다", () => {
    const a = buildTaxes(caps, "20261130", corp)!;
    expect(buildTaxes(caps, "20261130", corp.map((c) => ({ ...c })))).toBe(a);
    expect(a).toEqual(buildTaxes(structuredClone(caps), "20261130", corp));
  });
  it("날짜·법인세 일정·직접 이은 값이 다르면 다시 계산한다", () => {
    const a = buildTaxes(caps, "20261130", corp)!;
    expect(buildTaxes(caps, "20261129", corp)).not.toBe(a);
    expect(buildTaxes(caps, "20261130", [{ ...corp[0], amount: 8_000 }])).not.toBe(a);
    expect(buildTaxes(caps, "20261130", corp, emptyFixes())).not.toBe(a);
  });
});

describe("세금 납부 경계일과 절사", () => {
  const book = (date: string, amount = 200) => ({ wehago_journal: { label: "", parts: { a: { at: "x", rows: [
    j("20260102", "1", "25500", 0, amount), j("20260102", "1", "10800", amount, 0),
    j("20260331", "2", "13500", 100, 0), j("20260331", "2", "25300", 0, 100),
    j(date, "3", "10800", 100, 0), j(date, "3", "41200", 0, 100),
  ] } } } });
  it.each([["20260426","납부 전"], ["20260427","오늘 납부"], ["20260428","납부 전표 없음"]])("부가세 기한 %s", (today, state) => {
    const m = buildTaxes(book(today), today)!;
    expect(m.vat[0]!.state).toBe(state);
    expect(m.advice.some((x) => x.text.includes("지났는데"))).toBe(today === "20260428");
  });
  it.each([[90,"환급"], [100,"납부액 없음"], [101,"납부액 없음"], [110,"납부 전"]] as const)("부가세 경계 %i", (v, state) =>
    expect(buildTaxes(book("20260331", v), "20260331")!.vat[0]!.state).toBe(state));
  it("기한 당일 미납만 남긴다", () => {
    const corp = { id: "tax:corp:interim:2026", date: "20260831", direction: "out" as const, paid: false, amount: 5000000, label: "중간예납" };
    for (const paid of [false, true]) {
      const m = buildTaxes(book(corp.date), corp.date, [{ ...corp, paid }])!;
      expect(m.due.find(x => x.id === corp.id)?.state).toBe(paid ? undefined : "오늘 납부");
      expect(m.soon.amount).toBe(paid ? 0 : corp.amount);
    }
  });
});

describe("30일 안에 낼 세금 한 규칙(전수 조사 묶음 6)", () => {
  it("오늘부터 30일 안 기한의 안 낸 세금 전부: 자금계획에 이미 있는 세금도 센다", async () => {
    const { soonOf } = await import("./taxes");
    const r = (date: string, state: "낼 것" | "자금계획에 있음" | "어림", amount: number | null) => ({ id: date, date, kind: "부가세" as const, label: date, amount, state, how: [] });
    const s = soonOf([r("20261210", "자금계획에 있음", 100), r("20261230", "어림", null), r("20261231", "낼 것", 5)], "20261130");
    expect(s.rows.map((d) => d.date)).toEqual(["20261210", "20261230"]);   // 12/30 = 오늘 + 30일까지
    expect(s).toMatchObject({ amount: 100, count: 2 });
    expect(s.first?.date).toBe("20261210");
  });
  it("첫 화면·결산 단계 줄은 30일을 따로 세지 않는다", async () => {
    type Fs = { readFileSync(p: URL, e: "utf8"): string };
    const fs = (await import("node:" + "fs")) as Fs;
    for (const f of ["../main.ts", "./ui.ts"]) expect(fs.readFileSync(new URL(f, import.meta.url), "utf8")).not.toMatch(/[aA]ddDays\([^)]*,\s*30\)/);
  });
});

// 흩어진 답 고치기(2026-12-25): 자금 전망은 예금에서 나간 것만 냈다고 보는데, 이 표는 미지급비용으로 옮기기만 해도 「맞음」이었다.
describe("부가세를 냈나: 자금 전망과 같은 규칙(예금에서 나간 것만)", () => {
  const base = rows.filter((r) => r.no_acct !== "3");
  const moved = [j("20261023", "3", "25500", 700_000, 0), j("20261023", "3", "26200", 0, 700_000, "TAX", "세무서")];
  const paid = [j("20261028", "30", "26200", 700_000, 0, "TAX", "세무서"), j("20261028", "30", "10300", 0, 700_000)];
  const vat = (xs: unknown[], today = "20261130") => buildTaxes({ wehago_journal: { label: "", parts: { a: { at: "x", rows: [...base, ...xs] as never } } } }, today)!;
  it("옮기기만 했으면 낸 것이 아니다: 기한이 지났으면 알리고 옮겨 둔 금액을 적는다", () => {
    const m = vat(moved);
    expect(m.vat[0]).toMatchObject({ paid: null, paidDate: null, waiting: 700_000, state: "납부 전표 없음" });
    expect(m.advice.find((a) => a.text.includes("3분기 부가세"))!.text).toContain("미지급비용으로 옮겨 둔 700,000원");
  });
  it("옮긴 뒤 예금에서 나가면 「맞음」, 납부일은 예금에서 나간 날", () => {
    expect(vat([...moved, ...paid]).vat[0]).toMatchObject({ paid: 700_000, paidDate: "20261028", waiting: 0, state: "맞음" });
  });
  it("옮길 때 뗀 끝수·세액공제는 안 낸 금액이 아니다: 옮긴 금액은 미지급비용 대변까지", () => {
    const cut = [j("20261023", "3", "25500", 700_005, 0), j("20261023", "3", "26200", 0, 700_000, "TAX"), j("20261023", "3", "93000", 0, 5)];
    expect(vat([...cut, ...paid]).vat[0]).toMatchObject({ paid: 700_005, waiting: 0, state: "맞음" });
    const credit = [j("20261023", "3", "25500", 700_000, 0), j("20261023", "3", "26200", 0, 690_000, "TAX"), j("20261023", "3", "93000", 0, 10_000)];
    const less = [j("20261028", "30", "26200", 690_000, 0, "TAX"), j("20261028", "30", "10300", 0, 690_000)];
    expect(vat([...credit, ...less]).vat[0]).toMatchObject({ paid: 700_000, waiting: 0, state: "맞음" });
    expect(vat(credit).vat[0]).toMatchObject({ paid: null, waiting: 690_000, state: "납부 전표 없음" });
  });
  it("한 전표에서 납부처 둘로 나눠 옮겼으면 둘 다 내야 다 낸 것이다", () => {
    const split = [j("20261023", "3", "25500", 700_000, 0), j("20261023", "3", "26200", 0, 400_000, "TAX"), j("20261023", "3", "26200", 0, 300_000, "TAX2")];
    const pay = (no: string, date: string, trade: string, v: number) => [j(date, no, "26200", v, 0, trade), j(date, no, "10300", 0, v)];
    const a = pay("30", "20261028", "TAX", 400_000), b = pay("31", "20261029", "TAX2", 300_000);
    expect(vat([...split, ...a]).vat[0]).toMatchObject({ paid: 400_000, waiting: 300_000, state: "납부 전표 없음" });
    expect(vat([...split, ...a, ...b]).vat[0]).toMatchObject({ paid: 700_000, paidDate: "20261029", waiting: 0, state: "맞음" });
  });
  it("같은 세무서에 미지급비용으로 낸 원천세는 부가세 납부가 아니다", () => {
    const wht = [j("20261031", "31", "25400", 50_000, 0, "TAX"), j("20261031", "31", "26200", 0, 50_000, "TAX"), j("20261110", "32", "26200", 50_000, 0, "TAX"), j("20261110", "32", "10300", 0, 50_000)];
    expect(vat([...moved, ...wht]).vat[0]).toMatchObject({ paid: null, waiting: 700_000 });
  });
  it("먼저 옮긴 것부터 갚는다: 앞서 옮긴 몫을 낸 전표를 뒤 분기 납부로 또 세지 않는다", () => {
    const old = [j("20260925", "33", "25400", 300_000, 0, "TAX"), j("20260925", "33", "26200", 0, 300_000, "TAX")];
    const part = [j("20261028", "30", "26200", 400_000, 0, "TAX"), j("20261028", "30", "10300", 0, 400_000)];
    expect(vat([...old, ...moved, ...part]).vat[0]).toMatchObject({ paid: 100_000, waiting: 600_000 });
  });
  it("옮긴 줄에도 낸 줄에도 거래처코드가 없으면 코드 없는 것끼리 맞춘다", () => {
    expect(vat([...moved, ...paid].map((r) => ({ ...r, cd_trade: "" }))).vat[0]).toMatchObject({ paid: 700_000, waiting: 0, state: "맞음" });
  });
  it("옮긴 전표의 부가세예수금 줄이 둘이어도 납부는 한 번만 센다", () => {
    const two = [j("20261023", "3", "25500", 400_000, 0), j("20261023", "3", "25500", 300_000, 0), moved[1]!];
    const half = [j("20261028", "30", "26200", 350_000, 0, "TAX"), j("20261028", "30", "10300", 0, 350_000)];
    expect(vat([...two, ...half]).vat[0]).toMatchObject({ paid: 350_000, waiting: 350_000, state: "납부 전표 없음" });
  });
});
