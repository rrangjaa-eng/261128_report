import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { needCount, monthCheck, taxOf } from "./readiness";
import { profitOf } from "./derive";
import { amt } from "../calc/money";
import { plRows, renderPl, type PlClosing } from "./plSheet";
import type { ReportModel } from "./model";

const M = 1_000_000;
/** 판관비·영업외·작년이 있는 월간 모델(11월). */
function month11(): ReportModel {
  const m = makeSample();
  Object.assign(m.profit.month, { sga: 39 * M, nonOpIncome: 1 * M, nonOpExpense: 3 * M });
  Object.assign(m.profit.ytd, { sga: 420 * M, nonOpIncome: 5 * M, nonOpExpense: 25 * M });
  Object.assign(m.prevMonth!, { sga: 37 * M, nonOpIncome: 0, nonOpExpense: 2 * M });
  m.plMonths = m.plMonths.map((x, i) => ({ ...x, sga: i < 10 ? 38 * M : 40 * M, nonOpIncome: 0, nonOpExpense: 2 * M }));
  const sum = { revenue: 1_400 * M, cost: 1_250 * M, sga: 400 * M, nonOpIncome: 0, nonOpExpense: 24 * M };
  m.prevYear = { year: 2025, full: sum, same: { ...sum, until: "2025-11-30" }, now: sum, months: Array.from({ length: 12 }, (_, i) => ({ month: `2025-${String(i + 1).padStart(2, "0")}`, revenue: 100 * M, cost: 90 * M, sga: 30 * M, nonOpIncome: 0, nonOpExpense: 2 * M })) };
  return m;
}
/** 한 달 앞선 본인 모델(12월). */
function month12(year = 2026): ReportModel {
  const m = month11(), jan = year === 2027, ym = jan ? "2027-01" : "2026-12", label = jan ? "1월" : "12월";
  m.asOf = `${ym}-20`; m.monthSales.month = ym; m.monthSales.sales = 77 * M;
  m.profit.month = { ...m.profit.month, label, revenue: 77 * M, cost: 70 * M };
  m.trades.monthLabel = label;
  const last = { month: ym, revenue: 77 * M, cost: 70 * M, sga: 38 * M, nonOpIncome: 0, nonOpExpense: 0, provisional: true };
  m.plMonths = jan ? [last] : [...m.plMonths, last];
  if (jan) { m.profit.ytd = { ...m.profit.month, label: "올해 누계" }; m.prevYear = { ...m.prevYear!, year: 2026 }; }
  return m;
}
function closing(m: ReportModel, year = 2026): PlClosing {
  const p = m.profit.ytd;
  const est = (more: number, dep: number) => {
    const op = profitOf(p) + more, pretax = op + p.nonOpIncome! - p.nonOpExpense! - dep, s = (key: string, amount: number) => ({ key, label: key, amount, note: "", plain: "" });
    return { payable: 9 * M, steps: [s("revenue", p.revenue + more), s("cogs", -(p.cost - p.sga!)), s("sga", -p.sga!), s("operating", op), s("nonOpIn", p.nonOpIncome!), s("nonOpOut", -p.nonOpExpense!), s("dep", -dep), s("baddebt", 0), s("pretax", pretax), s("adj", 1 * M), s("computed", 17 * M), s("taxTotal", -18 * M), s("net", pretax - 18 * M)] };
  };
  return { st: { year }, now: est(0, 0), yearEnd: est(200 * M, 2 * M), prior: { total: 10 * M, local: 1 * M, nong: 0.5 * M }, taxByYear: [{ year, payable: 9 * M, lawNeeds: 2 }], outlooks: [], lawNeeds: 2,
    cash: { year, start: 10 * M, end: 40 * M }, credit: { grade: { hi: "BBB", lo: "BB+" } }, surplus: { unappropriated: 300 * M }, plan: { year: year + 1 }, planConfirmed: null };
}
const of = (rows: ReturnType<typeof plRows>, id: string) => rows.find((r) => r.id === id)!;
const ids = (html: string) => [...html.matchAll(/ id="([^"]+)"/g)].map((x) => x[1]!);
const cellOf = (html: string, id: string) => html.match(new RegExp(`<td[^>]* id="${id}"[^>]*>(.*?)</td>`))?.[1]?.replace(/<[^>]+>/g, "");

describe("손익 표의 줄(plRows)", () => {
  it("칸마다 매출 − 매출원가 = 매출총이익, − 판관비 = 영업이익, 영업외·결산 조정까지 = 세전, − 법인세 = 당기순이익", () => {
    const m = month11(), rows = plRows(m, m, closing(m)), v = (id: string, i: number) => of(rows, id).cells[i] ?? 0;
    for (const i of [0, 1, 2, 3, 4]) {
      expect(v("sales", i) - v("cogs", i)).toBe(v("gross", i));
      expect(v("gross", i) - v("sga", i)).toBe(v("op", i));
      expect(v("op", i) + v("nonop", i) + v("adj", i)).toBe(v("pretax", i));
    }
    for (const i of [2, 3, 4]) expect(v("pretax", i) - v("tax", i)).toBe(v("net", i));
    expect(of(rows, "tax").cells).toEqual([undefined, undefined, 18 * M, 18 * M, 11.5 * M]);
    expect(of(rows, "due").cells[3]).toBe(9 * M);
    expect(of(rows, "op").cells[0]).toBe(profitOf(m.profit.month));
    expect(of(rows, "op").cells[1]).toBe(m.prevMonth!.profit);
    const e = closing(m).yearEnd.steps.find((s) => s.key === "net")!.amount;
    expect(v("net", 3)).toBe(e);
  });
  it("확인할 것은 현황 확인표의 판단 그대로, 원가 카드는 매출원가 줄에", () => {
    const m = month11();
    m.cardWait = [{ date: "2026-11-20", card: "", shop: "가", account: "외주", state: "미정", amount: 3 * M, cost: true }, { date: "2026-11-21", card: "", shop: "나", account: "식대", state: "미정", amount: 1 * M }] as ReportModel["cardWait"];
    const c = closing(m), rows = plRows(m, m, c), k = monthCheck(m, taxOf(c, 2026)), ck = (id: string) => k.rows.find((r) => r.id === id)!;
    expect(of(rows, "sales").need).toEqual(ck("sales").need);
    expect(of(rows, "cogs").need).toEqual(ck("gross").need);
    expect(ck("gross").need).toHaveLength(1);
    expect(of(rows, "gross").need).toEqual([]);
    expect(of(rows, "sga").need).toEqual(ck("sga").need);
    expect(of(rows, "op").why).toEqual(ck("profit").why);
    expect(of(rows, "due").need).toEqual(ck("tax").need);
    expect(needCount({ rows })).toBe(needCount({ rows: k.rows.filter((r) => r.id !== "gap") }));
  });
  it("판관비를 모르는 자료는 원가·총이익·판관비를 모름으로 두고 영업이익은 그대로", () => {
    const m = makeSample(), rows = plRows(m, m, null);
    for (const id of ["cogs", "gross", "sga"]) expect(of(rows, id).cells[0]).toBeNull();
    expect(of(rows, "op").cells[0]).toBe(profitOf(m.profit.month));
  });
  it("결산이 없거나 다른 해면 세금·연말 예상은 모름, 지금까지 손익은 장부 그대로", () => {
    const m = month11();
    for (const c of [null, closing(m, 2025)]) {
      const rows = plRows(m, m, c);
      expect(of(rows, "sales").cells.slice(2)).toEqual([m.profit.ytd.revenue, null, 1_400 * M]);
      expect(of(rows, "tax").cells).toEqual([undefined, undefined, null, null, null]);
      expect(of(rows, "net").cells[2]).toBeNull();
    }
  });
});

describe("손익 표 그리기(renderPl)", () => {
  it.each([["같은 달", month11(), month11()], ["다음 달", month11(), month12()], ["해가 바뀐 1월", month11(), month12(2027)]])("%s: 보고서에서 오는 자리가 모두 한 번씩, 값은 본인 모델", (_, rep, now) => {
    const html = renderPl(rep, now, closing(rep)), all = ids(html);
    expect(all.length).toBe(new Set(all).size);
    for (const id of ["r-o-sales", "r-sales", "r-profit-month", "r-profit-ytd", "r-o-profit", "r-recon", "r-inv", "r-o-team", "r-inout", "r-cost", ...now.trades.sales.map((t) => `r-sale-${t.id}`), ...now.trades.purchases.map((t) => `r-buy-${t.id}`), ...now.costAccounts.map((a) => `r-acc-${a.code}`), ...now.teams.map((t) => `r-team-${t.id}`)])
      expect(all, id).toContain(id);
    expect(cellOf(html, "r-sales")).toBe(amt(now.monthSales.sales));
    expect(cellOf(html, "r-profit-month")).toBe(amt(profitOf(now.profit.month)));
    expect(cellOf(html, "r-profit-ytd")).toBe(amt(profitOf(now.profit.ytd)));
  });
  it("단추 셋: 보고 달 · 올해 달마다 · 작년 달마다, 분기로 묶은 합 = 누계", () => {
    const html = renderPl(month11(), month12(), closing(month11()));
    expect([...html.matchAll(/data-span="\w"[^>]*>([^<]+)/g)].map((x) => x[1])).toEqual(["11월 보고", "2026년 달마다", "2025년 달마다"]);
    for (const h of ["1~3월", "4~6월", "7~9월", "10월", "12월"]) expect(html).toContain(h);
    expect(html).toContain("월간 보고에 들어가는 11월 손익");
  });
  it("보고 달과 이번 달이 다르면 내역 표에 두 달을 다 적는다", () => {
    const rep = month11(), now = month12();
    now.trades.sales = [{ ...now.trades.sales[0]!, month: 7 * M }];
    const html = renderPl(rep, now, null), tr = html.match(/<tr id="r-sale-s1">.*?<\/tr>/)![0];
    expect(tr).toContain(amt(60 * M)); expect(tr).toContain(amt(7 * M));
    expect(html).toContain("하늘전자");   // 보고 달에만 있는 거래처도 빠지지 않는다
  });
  it("계정별 합 = 표의 매출원가·판관비", () => {
    const m = month11(), rows = plRows(m, m, null), html = renderPl(m, m, null);
    const y = m.costAccounts.filter((a) => a.code < "80000").reduce((s, a) => s + a.ytd, 0);
    expect(html).toContain(amt(y));
    expect(of(rows, "cogs").open).toBe("pl-cogs");
  });
  it("아래 줄: 결산이 없으면 숫자를 지어내지 않는다", () => {
    const m = month11(), a = renderPl(m, m, closing(m)), b = renderPl(m, m, null);
    expect(a).toContain("BBB"); expect(a).toContain("#closing/pay"); expect(a).toContain("#results/cost");
    expect(b).toContain("결산을 계산하면 나옵니다.");
  });
});
