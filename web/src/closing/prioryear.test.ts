import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import type { Captures } from "../localstore";
import { closingDocs } from "./docs";
import { renderClosing } from "./sheet";
import { closingValues } from "./values";
import { asIs, yearWords } from "./yearwords";
import { dividendSplit } from "./dividend";
import { scheduleHtml, selfCheckHtml } from "./view";

// 손자료(실제 금액 아님). 1월이 되면 확장은 올해 분개장만 새로 모으고 작년 것은 「작년 분개장」으로 둔다.
const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "" });
const rows2026 = [
  j("20260105", "1", "10800", "외상매출금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
  j("20260110", "2", "81300", "접대비", 10_000_000, 0), j("20260110", "2", "10300", "보통예금", 0, 10_000_000),
];
const prevOnly: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: rows2026 } } } };
const jan = (rows: unknown[]): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: rows as never[] } } },
  wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "x", rows: rows2026 } } },
});
const cur2027 = [j("20270105", "1", "81300", "접대비", 1_000_000, 0), j("20270105", "1", "10300", "보통예금", 0, 1_000_000)];
const ids = (m: { schedule: { id: string; paid: boolean }[] } | null) => (m?.schedule ?? []).filter((x) => !x.paid).map((x) => x.id);

describe("1~5월: 작년 법인세·지방소득세 납부를 예상에서 빠뜨리지 않는다(사용자 2026-12-04)", () => {
  // 기준: 작년 분개장만 있는 자료로 2026년을 다 끝난 해로 결산한 값.
  const dec = buildClosing(prevOnly, { closingYear: 2026 }, "20270115")!;
  const final = dec.schedule.find((x) => x.id === "tax:corp:final:2026")!;
  it("작년 법인세(3/31)·지방소득세(4/30)가 1월에도 남는다(작년 분개장으로 다시 계산)", () => {
    const m = buildClosing(jan(cur2027), {}, "20270115")!;
    expect(ids(m)).toEqual(expect.arrayContaining(["tax:corp:final:2026", "tax:corp:local:2026"]));
    expect(m.schedule.find((x) => x.id === "tax:corp:final:2026")).toMatchObject({ date: "20270331", amount: final.amount });
  });
  it("올해 분개장이 아직 비어 있어도(1월 초) 작년으로 계산한다", () => {
    const m = buildClosing(jan([]), {}, "20270102")!;
    expect(m).not.toBeNull();
    expect(ids(m)).toEqual(expect.arrayContaining(["tax:corp:final:2026", "tax:corp:local:2026"]));
  });
  it("3월에 법인세를 다 내면 법인세만 낸 것으로(남는 돈을 지방소득세로 넘기지 않음)", () => {
    const paid = [...cur2027, j("20270325", "9", "26100", "미지급세금", final.amount + 5_000_000, 0), j("20270325", "9", "10300", "보통예금", 0, final.amount + 5_000_000)];
    const m = buildClosing(jan(paid), {}, "20270328")!;
    expect(ids(m)).not.toContain("tax:corp:final:2026");
    expect(m.schedule.find((x) => x.id === "tax:corp:local:2026")).toMatchObject({ paid: false, amount: dec.schedule.find((x) => x.id === "tax:corp:local:2026")!.amount });
  });
  it("법인세를 일부만 냈으면 남은 만큼만 예상에", () => {
    const paid = [...cur2027, j("20270320", "9", "26100", "미지급세금", 30_000_000, 0), j("20270320", "9", "10300", "보통예금", 0, 30_000_000)];
    const m = buildClosing(jan(paid), {}, "20270322")!;
    expect(m.schedule.find((x) => x.id === "tax:corp:final:2026")).toMatchObject({ paid: false, amount: final.amount - 30_000_000 });
  });
  it("4월에 낸 지방소득세는 3/31이 지난 법인세에 먹히지 않는다", () => {
    const loc = dec.schedule.find((x) => x.id === "tax:corp:local:2026")!.amount;
    const paid = [...cur2027, j("20270420", "9", "26100", "미지급세금", loc, 0), j("20270420", "9", "10300", "보통예금", 0, loc)];
    expect(ids(buildClosing(jan(paid), {}, "20270425")!)).not.toContain("tax:corp:local:2026");
  });
  it("작년 결산 전표에 확정 세액이 들어오면 올해 결산과 작년 결산의 일정·머리글이 모두 그 금액이고 예상을 옆에 적는다(사용자 2026-12-29)", () => {
    const t = (code: string, amount: number) => ({ ...j("20261231", "99", "26100", "미지급세금", 0, amount), cd_trade: code });
    const c = jan(cur2027); (c.wehago_journal_prev!.parts.a!.rows as unknown[]) = [...rows2026, j("20261231", "99", "99800", "법인세등", 9_900_000, 0), t("60", 9_000_000), t("70", 900_000)];
    for (const answers of [{}, { closingYear: 2026 }]) {
      const m = buildClosing(c, answers, "20270320")!;
      expect(m.schedule.filter((x) => /(final|local):2026/.test(x.id)).map((x) => x.amount)).toEqual([9_000_000, 900_000]);
      const h = scheduleHtml(m); expect(h).toContain("9,000,000원"); expect(h).toMatch(/예상 [\d,]+원/);
    }
    const tax = closingDocs(buildClosing(c, { closingYear: 2026 }, "20270320")!, {}).tax;
    expect(tax.say).toContain("9,900,000원"); expect(tax.say).toContain("확정"); expect(tax.sub).toContain("예상");
  });
  // 코덱스 검토 결산 H11: 1~5월 배당 판단도 아직 안 낸 작년 법인세·지방소득세를 현금에서 뺀다(납부 일정과 같은 목록).
  it("배당 판단의 「배당에 쓸 수 있는 현금」에서 작년 법인세·지방소득세를 뺀다", () => {
    const c = { ...jan(cur2027), wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [
      { cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 2_000_000_000 }, { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 100_000_000 },
      { cd_acctit: "37700", nm_acctit: "미처분이익잉여금", mn_amt: 1_900_000_000 }] } } } } as Captures;
    const m = buildClosing(c, { byYear: { "2027": { dv_big: "없음", dv_wage: "없음", dv_gift: "없음" } }, dv_retire: "없음" } as never, "20270215",
      { forecast: { low: null, soon: { date: "20270131", balance: 1_990_000_000, deposit: 0, monthOut: 0, nextEnd: "20270228", out: 0, loans: [], corpOut: 0, debts: [] } } })!;
    const labels = m.advice.facts.map((f) => f.label);
    expect(labels.some((l) => l.includes("2026") && l.includes("법인세"))).toBe(true);
    const minus = m.advice.facts.filter((f) => f.label.startsWith("− ")).reduce((n, f) => n + (f.amount ?? 0), 0);
    const due = m.schedule.filter((x) => !x.paid && x.direction !== "in" && x.date > m.yearBasis.date).reduce((n, x) => n + x.amount, 0);
    expect(minus).toBeGreaterThanOrEqual(due);
  });
  // PR 351 검토 지적: 현금은 오늘 잔액인데 차입금은 작년 말 잔액이라, 올해 이미 갚은 몫을 또 뺐다.
  it("작년 결산을 봐도 배당 판단의 차입금은 오늘 잔액으로 뺀다", () => {
    // 작년에 3억 빌려 작년 말 잔액 3억, 올해 2억 갚아 오늘 1억.
    const loan = [{ ...j("20261001", "5", "26000", "단기차입금", 0, 300_000_000), cd_trade: "9", nm_trade: "은행9" }, j("20261001", "5", "10300", "보통예금", 300_000_000, 0)];
    const c = { ...jan(cur2027), wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "x", rows: [...rows2026, ...loan] } } },
      wehago_trial_balance_prev: { label: "작년 시산표", parts: { t: { at: "x", rows: [
        { cd_acctit: "10800", nm_acctit: "외상매출금", llp: 500_000_000, rrp: 0 }, { cd_acctit: "10300", nm_acctit: "보통예금", llp: 1_990_000_000, rrp: 0 }, { cd_acctit: "26000", nm_acctit: "단기차입금", llp: 0, rrp: 300_000_000 },
        { cd_acctit: "33100", nm_acctit: "자본금", llp: 0, rrp: 100_000_000 }, { cd_acctit: "37500", nm_acctit: "이월이익잉여금", llp: 0, rrp: 1_600_000_000 }, { cd_acctit: "40100", nm_acctit: "용역매출", llp: 0, rrp: 500_000_000 }, { cd_acctit: "81300", nm_acctit: "접대비", llp: 10_000_000, rrp: 0 }], info: { 기준일: "20261231" } } } } } as Captures;
    const soon = { date: "20270215", balance: 1_800_000_000, deposit: 0, monthOut: 0, nextEnd: "20270331", out: 0, loans: [], corpOut: 0, debts: [{ trade: "9", name: "은행9", due: "20270420", amount: 100_000_000, repay: true }] };
    const at = (closingYear: number) => buildClosing(c, { closingYear, byYear: Object.fromEntries(["2026", "2027"].map((y) => [y, { dv_big: "없음", dv_wage: "없음", dv_gift: "없음", dv_retire: "없음" }])) } as never, "20270215",
      { loanDue: { "9": "20270420" }, forecast: { low: null, soon } })!;
    const m = at(2026);
    expect(m.closingYear).toBe(2026);
    expect(m.advice.facts.filter((f) => f.label.includes("은행9")).map((f) => f.amount)).toEqual([100_000_000]);
  });
  it("6월부터는 더하지 않는다", () => {
    const m = buildClosing(jan(cur2027), {}, "20270610")!;
    expect(ids(m).some((x) => x.endsWith(":2026") && !x.includes("interim"))).toBe(false);
  });
});

describe("작년 초기이월 = 작년 시산표 − 작년 분개장", () => {
  it("시산표 기준일 뒤 전표는 빼지 않는다(분개장에 미리 넣은 뒤 날짜 전표가 있을 때)", async () => {
    const { priorOpeningRows } = await import("./prioryear");
    const trial = [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 900, rrp: 0 }];
    const journal = [j("20260110", "1", "10300", "보통예금", 0, 100), j("20261220", "2", "10300", "보통예금", 0, 50)];
    expect(priorOpeningRows(trial, journal, "20261204")).toEqual([{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }]);
  });
});

describe("작년 자료 메모", () => {
  it("같은 모은 자료면 같은 작년 자료 객체(뒤 계산 메모가 맞게)", async () => {
    const { priorYearCaptures } = await import("./prioryear");
    const c = jan(cur2027);
    expect(priorYearCaptures(c)).toBe(priorYearCaptures(c));
  });
  // 1월에 작년 연간 보고를 내면 그 보고의 「작년」은 재작년이다. 예전엔 비어서 12월에 보던 비교 칸이 1월에 사라졌다(2026-12-27).
  it("작년을 「올해」로 볼 때 앞 해들도 한 해씩 당긴다. 작년 초기이월은 그해 것이 아니라 넣지 않는다", async () => {
    const { priorYearCaptures } = await import("./prioryear");
    const one = (y: number, rows: unknown[]) => ({ label: `${y}`, parts: { [`start_date=${y}0101`]: { at: "x", rows } } });
    const c = { ...jan(cur2027), wehago_journal_prev2: one(2025, [1]), wehago_journal_prev3: one(2024, [2]), wehago_trial_balance_prev2: one(2025, [3]), wehago_trial_balance_prev3: one(2024, [4]), wehago_opening_prev: one(2026, [5]), wehago_opening_trade_prev: one(2026, [6]) } as unknown as Captures;
    const v = priorYearCaptures(c)!;
    expect(["wehago_journal_prev", "wehago_journal_prev2", "wehago_trial_balance_prev", "wehago_trial_balance_prev2"].map((s) => Object.keys(v[s]!.parts)[0])).toEqual(["start_date=20250101", "start_date=20240101", "start_date=20250101", "start_date=20240101"]);
    for (const s of ["wehago_journal_prev3", "wehago_trial_balance_prev3", "wehago_opening_prev", "wehago_opening_trade_prev"]) expect(v[s]).toBeUndefined();
  });
  it("작년 자료에는 올린 엑셀 분개장을 넣지 않는다(올해 줄이 작년 분개장에 섞이지 않게)", async () => {
    const { priorYearCaptures } = await import("./prioryear");
    const c = { ...jan(cur2027), upload_journal: { label: "엑셀", parts: { "a.xlsx": { at: "2099-01-01T00:00:00Z", rows: [{ 전표일자: "2027-01-05", 전표번호: "1", Code: "81100", 계정과목: "x", 차변: 1, 대변: "" }] } } } };
    expect(priorYearCaptures(c as never)!.upload_journal).toBeUndefined();
  });
  it("초기이월 부호: 부채·자본은 대변 잔액을 양수로, 시산표가 없으면 빈 목록", async () => {
    const { priorOpeningRows } = await import("./prioryear");
    const trial = [{ cd_acctit: "25100", nm_acctit: "외상매입금", llp: 0, rrp: 300 }, { cd_acctit: "33100", nm_acctit: "자본금", llp: 0, rrp: 1000 }];
    const journal = [j("20260301", "1", "25100", "외상매입금", 0, 100), j("20260301", "1", "10300", "보통예금", 100, 0)];
    expect(priorOpeningRows(trial, journal, "20261231")).toEqual(expect.arrayContaining([
      { cd_acctit: "25100", nm_acctit: "외상매입금", mn_amt: 200 }, { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 1000 }]));
    expect(priorOpeningRows([], journal)).toEqual([]);
    // 시산표에 못 읽는 계정이 하나라도 있으면 틀린 초기이월을 만들지 않고 빈 목록(손익만으로 결산).
    expect(priorOpeningRows([...trial, { cd_acctit: "10300", nm_acctit: "보통예금", llp: "1,00", rrp: 0 }], journal, "20261231")).toEqual([]);
  });
});

import { setTaxConfirmation } from "./schedule";
it("기한이 지난 전년도 법인세는 직접 확인하거나 전표가 있어야 납부 완료", () => {
  const c = jan(cur2027);
  const get = (a = {}) => buildClosing(c, a, "20270401")!;
  const due = get().schedule.find(x => x.id === "tax:corp:final:2026")!;
  expect(due).toMatchObject({ paid: false, overdue: true });
  expect(renderClosing(get())).toContain("납부 확인 필요");
  const confirmed = setTaxConfirmation({}, due, true);
  const paid = get(confirmed).schedule.find(x => x.id === due.id)!;
  expect(paid).toMatchObject({ paid: true, manual: true });
  expect(renderClosing(get(confirmed))).toContain("확인 취소");
  expect(setTaxConfirmation(confirmed, paid, false)).toEqual({});
  const stale = setTaxConfirmation({}, { ...due, amount: due.amount - 1 }, true);
  expect(get(stale).schedule.find(x => x.id === due.id)!.paid).toBe(false);
});

// 리뷰(2026-12-24): 장부를 받은 날 뒤 날짜로 미리 넣은 납부 전표는, 그 날짜가 지나도 다시 받기 전에는 낸 것도 기한이 지난 것도 아니다(예상 출금에 남음).
describe("법인세 납부 판정은 장부를 받은 날까지", () => {
  const got = (c: Captures, at: string): Captures => ({ ...c, wehago_journal: { label: "분개장", parts: { a: { ...c.wehago_journal!.parts.a!, at } } } });
  it("작년 법인세: 3/20 에 받은 장부에 3/31 납부를 미리 넣었으면 4/1 에 열어도 낼 것으로", () => {
    const pre = [...cur2027, j("20270331", "9", "26100", "미지급세금", 30_000_000, 0), j("20270331", "9", "10300", "보통예금", 0, 30_000_000)];
    const full = buildClosing(jan(cur2027), {}, "20270320")!.schedule.find((x) => x.id === "tax:corp:final:2026")!;
    const x = buildClosing(got(jan(pre), "2027-03-20T01:00:00Z"), {}, "20270401")!.schedule.find((d) => d.id === full.id)!;
    expect([x.paid, x.overdue, x.amount]).toEqual([false, undefined, full.amount]);
    // 4/1 에 다시 받으면 낸 만큼 뺀다.
    expect(buildClosing(got(jan(pre), "2027-04-01T01:00:00Z"), {}, "20270401")!.schedule.find((d) => d.id === full.id)!.amount).toBe(full.amount - 30_000_000);
  });
  it("중간예납: 8/20 에 받은 장부에 8/31 납부를 미리 넣었으면 9/1 에 열어도 낼 것으로, 2027~2030", () => {
    for (const y of [2027, 2028, 2029, 2030]) {
      const c: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [j(`${y}0105`, "1", "81300", "접대비", 1_000_000, 0), j(`${y}0105`, "1", "10300", "보통예금", 0, 1_000_000),
        j(`${y}0831`, "9", "13600", "선납세금", 5_000_000, 0), j(`${y}0831`, "9", "10300", "보통예금", 0, 5_000_000)] as never[] } } } };
      const at = (d: string) => buildClosing(got(c, d), {}, `${y}0901`)!.schedule.find((x) => x.id === `tax:corp:interim:${y}`)!;
      const x = at(`${y}-08-20T01:00:00Z`);
      expect([x.paid, x.overdue, x.amount], `${y}`).toEqual([false, undefined, 5_000_000]);
      expect(at(`${y}-09-01T01:00:00Z`).paid, `${y}`).toBe(true);
    }
  });
});

// 자동 검토(2026-12-24): 12/31 까지 다 받은 표시(지문기준일)가 작년 자료로 바꿀 때 빠져, 끝난 작년을 아직 안 끝난 해로 보고 남은 달 예상을 더했다.
it("12/31 전에 받았어도 다 받은 표시가 있는 작년 장부는 새해에도 끝난 해로 본다. 표시가 없으면 받은 날까지", () => {
  const at = "2026-12-30T03:00:00Z";
  const cap = (info?: Record<string, string>): Captures => ({
    wehago_journal: { label: "분개장", parts: { a: { at: "2027-01-05T03:00:00Z", rows: cur2027 as never[] } } },
    wehago_journal_prev: { label: "작년 분개장", parts: { a: { at, rows: rows2026, ...(info ? { info } : {}) } } },
  });
  const method = (c: Captures) => buildClosing(c, { closingYear: 2026 }, "20270105")!.remain.method;
  expect(method(cap({ 지문기준일: "2026-12-31" }))).toBe("없음");
  expect(method(cap())).toBe("예상");
});

// 결산 화면까지 이어지는지: 작년 분개장을 넘기지 않으면 기납부세액에 든 작년 중간예납을 원천징수로 보아 대조가 틀린다(2026-12-28).
it.each([2027, 2028, 2030])("%i년 결산: 낸 세금을 작년 신고서와 견줄 때 작년 분개장의 중간예납·원천징수를 쓴다", (y) => {
  const t = (date: string, no: string, acct: string, n: number, trade: string) => [{ ...j(date, no, acct, "세금", n, 0), cd_trade: trade }, j(date, no, "10300", "보통예금", 0, n)];
  const one = (rows: unknown[]) => ({ label: "분개장", parts: { a: { at: `${y}-12-20T03:00:00Z`, rows } } });
  const prev = [...t(`${y - 1}0620`, "1", "13600", 100_000, "8"), ...t(`${y - 1}0620`, "2", "13600", 10_000, "9"), ...t(`${y - 1}0828`, "3", "13600", 5_000_000, "7")];
  const cur = [...t(`${y}0320`, "1", "26100", 4_900_000, "7"), ...t(`${y}0320`, "2", "26100", 990_000, "6"), ...t(`${y}0828`, "3", "13600", 4_950_000, "7")];
  const answers = { byYear: { [y]: { pr_total: 10_000_000, pr_nong: 0, pr_paid: 5_100_000, pr_local: 1_000_000 } } } as never;
  const at = (withPrev: boolean) => buildClosing({ wehago_journal: one(cur), ...(withPrev ? { wehago_journal_prev: one(prev) } : {}) } as unknown as Captures, answers, `${y}1220`)!
    .paidTax.map((x) => [x.kind, x.amount, x.expected]);
  expect(at(true)).toEqual([["법인세", 4_900_000, 4_900_000], ["법인지방소득세", 990_000, 990_000], ["법인세 중간예납", 4_950_000, 4_950_000]]);
  expect(at(false).map((x) => x[2])).toEqual([4_900_000, null, null]);
});

// 문제 분석 1-2·1-8(2026-12-29)
describe("1월에 보는 작년 결산", () => {
  const open = { label: "작년 초기이월", parts: { "bsflist_01&gisu=2": { at: "x", rows: [
    { cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 90_000_000 }, { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 90_000_000 }] as never[] } } };
  const at = (c: Captures, today = "20270115") => buildClosing(c, { closingYear: 2026 } as never, today)!;
  it("작년 말 시산표를 아직 못 받았으면 갖고 있는 작년 초기이월로 기초 현금을 센다", () => {
    const m = at({ ...jan(cur2027), wehago_opening_prev: open });
    expect(m.st.year).toBe(2026);
    expect(m.hasOpening).toBe(true);
    expect([m.cash!.start, m.cash!.end]).toEqual([90_000_000, 80_000_000]);
  });
  it("0원뿐인 작년 초기이월은 쓰지 않는다", () => {
    const zero = { label: "x", parts: { "bsflist_01&gisu=2": { at: "x", rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 0 }] as never[] } } };
    expect(at({ ...jan(cur2027), wehago_opening_prev: zero }).hasOpening).toBe(false);
  });
  it("작년 초 잔액을 알 길이 없으면 기초·기말 현금은 0원이 아니라 모름", () => {
    const m = at(jan(cur2027)), lines = closingDocs(m).cash.panes[0]!.lines;
    for (const id of ["cl-cash-start", "cl-cash-end"]) expect(lines.find((l) => l.id === id)).toMatchObject({ v: [null, null], need: expect.stringContaining("초기이월") });
  });
  it("보는 결산이 지난 해면 「올해」「작년」을 연도로 적고, 전표 적요는 그대로 둔다", () => {
    const rows = [...rows2026, { ...j("20260301", "7", "81300", "접대비", 50_000_000, 0), nm_remark: "올해 감사 선물" }, j("20260301", "7", "10300", "보통예금", 0, 50_000_000)];
    const c = { ...jan(cur2027), wehago_journal_prev: { label: "작년", parts: { a: { at: "x", rows } } }, wehago_opening_prev: open } as Captures;
    const html = renderClosing(at(c), { values: closingValues(at(c), {} as never), vals: {} });
    const text = html.replaceAll("올해 감사 선물", "").replaceAll("「작년 신고서」", "");
    expect(html).toContain("올해 감사 선물");
    expect(text.replace(/<div data-part-(?:body|head)="pay"[\s\S]*?(?=<div data-part-|$)/g, "").match(/.{0,30}(?:올해|작년|내년).{0,20}/g)).toBeNull();
    expect(text).toContain("2026년 현금과 예금이");
    expect(renderClosing(buildClosing(jan(cur2027), { closingYear: 2027 } as never, "20270215")!)).toContain("올해 현금과 예금이");
  });
});
it("연도 말 바꾸기: 조사까지 맞춘다", () => {
  expect(yearWords("올해로 끝, 올해가 작년보다, 올해를 재작년·내년과, 올해는 2026 올해, 올해 말", 2026)).toBe("2026년으로 끝, 2026년이 2025년보다, 2026년을 2024년·2027년과, 2026년은 2026년, 2026년 말");
});

// 검토 지적(2026-12-29): 모르는 잔액을 0원에서 센 값이 서류의 다른 줄(유동성·달마다 보기·시사점)에 남았다.
it("작년 초 잔액을 모르면 서류 어디에도 0원에서 센 잔액이 없다", () => {
  const m = buildClosing(jan(cur2027), { closingYear: 2026 } as never, "20270115")!;
  expect(m.cash).toMatchObject({ start: null, end: null, deposit: null, diff: 0 });
  expect(m.cash!.months.every((x) => x.end === null)).toBe(true);
  const html = renderClosing(m), cash = html.slice(html.indexOf('data-part-body="cash"'));
  expect(cash).not.toMatch(/잔액[^<]{0,30}[−-]10,000,000원/);
  expect(cash).not.toContain("월말 현금 잔액이 가장 낮았던 달");
  expect(cash).toContain("초기이월 자료가 없어");
});
// 배당은 결산한 다음 해에 지급하므로 주주 세금·건강보험료는 지급하는 해의 세법으로 센다(배당가산율 2026년 10%, 2027년 11%).
describe("배당 세금의 해", () => {
  const holder = { sh_0_name: "가", sh_0_share: 100, sh_0_minor: "아니오", sh_0_wage: "직접 입력", sh_0_wageAmt: 100_000_000, sh_0_fin: 0, sh_0_other: 0 };
  const at = (pay?: string) => buildClosing(prevOnly, { closingYear: 2026, byYear: { "2026": { cashDividend: 200_000_000, ...(pay ? { dv_pay: pay } : {}) } }, ...holder } as never, "20270115")!;
  it("비우면 다음 해, 지급 예정일을 넣으면 그해", () => {
    expect(at().payYear).toBe(2027);
    expect(at("2028-01-10").payYear).toBe(2028);
    expect(at("2026-12-30").payYear).toBe(2026);
  });
  it("주주별 세금이 지급하는 해의 값이고, 한도와 이익준비금은 결산하는 해의 값", () => {
    const m = at(), n = at("2026-12-30");
    expect(m.shareholderForm).toHaveLength(1);
    expect(m.holderPay[0]!.tax).not.toBe(n.holderPay[0]!.tax);
    expect(m.holderPay).toEqual(dividendSplit(2027, [{ name: "가", share: 1, minor: false, wage: 100_000_000, otherFinancial: 0, otherIncome: 0 }])(200_000_000));
    expect(m.divLimit).toBe(n.divLimit);
  });
});
it("장부에서 옮긴 이름은 연도로 바꾸지 않고, 보이는 글자도 그대로다", () => {
  expect(yearWords(`올해 상각: ${asIs("올해의 기자상 비품")}`, 2026).replace(/\u2060/g, "")).toBe("2026년 상각: 올해의 기자상 비품");
  expect(yearWords(asIs("재작년·작년·내년 행사"), 2026).replace(/\u2060/g, "")).toBe("재작년·작년·내년 행사");
  expect(asIs("일반 행사")).toBe("일반 행사");
});
it("지난 해 결산의 숫자 점검 줄도 연도로 적는다", () => {
  const m = buildClosing(jan(cur2027), { closingYear: 2026 } as never, "20270115")!;
  expect(renderClosing(m).match(/<div class="closing-check">[\s\S]*?<\/ul>/)![0]).not.toMatch(/올해|작년/);
  expect(selfCheckHtml({ ...m, todayYear: 2026 })).toContain("올해");
});
