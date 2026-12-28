import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { needCount, monthCheck, taxOf } from "./readiness";
import { profitOf } from "./derive";
import { amt } from "../calc/money";
import { plRows, renderPl, type PlClosing } from "./plSheet";
import { buildOwn } from "./fromCalc";
import type { Captures } from "../localstore";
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
/** 거래처 17곳: 11월에는 1~15번이, 12월에는 16·17번이 큼. */
function manyClients(): Captures {
  const at = "2026-12-10T00:00:00Z", v = (d: string, no: number, i: number, won: number) => [["10800", "외상매출금", won, 0], ["40100", "용역매출", 0, won]].map(([a, n, dr, cr], k) => ({ da_date: d, no_acct: String(no), sq_acttax2: `${d}-${no}-${k}`, cd_acctit: a, nm_acctit: n, mn_bungae1: dr, mn_bungae2: cr, cd_trade: String(100 + i), nm_trade: `거래처${String(i).padStart(2, "0")}`, nm_project: "", nm_remark: "" }));
  const rows = [...Array.from({ length: 15 }, (_, i) => v("20261110", i + 1, i + 1, 1001 + i)).flat(), ...[16, 17].flatMap((i) => [...v("20261111", i, i, 34 + i), ...v("20261205", i, i, 9000)])];
  return { wehago_journal: { label: "분개장", parts: { a: { at, rows } } } } as unknown as Captures;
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
  it("「지금까지」 대손상각비도 결산 조정에 들어가 세전이익·당기순이익까지 이어진다(2026-12-28)", () => {
    const m = month11(), c = closing(m), base = plRows(m, m, c), bad = 4 * M;
    const step = (k: string, d: number) => { const s = c.now.steps.find((x) => x.key === k)!; s.amount += d; };
    step("baddebt", -bad); step("pretax", -bad); step("net", -bad);
    const rows = plRows(m, m, c), v = (r: typeof rows, id: string) => of(r, id).cells[2] ?? 0;
    for (const id of ["adj", "pretax", "net"]) expect(v(rows, id)).toBe(v(base, id) - bad);
    for (const id of ["sales", "cogs", "sga", "op", "nonop"]) expect(v(rows, id)).toBe(v(base, id));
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
  it("거래처가 많고 달마다 큰 곳이 달라도 거래처마다 제 금액(없는 것과 모르는 것을 0으로 섞지 않는다)", () => {
    const rep = buildOwn(manyClients(), "20261210", { minCash: null, focus: "month" })!.model, now = buildOwn(manyClients(), "20261210", { minCash: null })!.model;
    const html = renderPl(rep, now, null), row = (name: string) => html.match(new RegExp(`<tr id="r-sale-[^"]+"><td>${name}</td>(.*?)</tr>`))?.[1]?.replace(/<[^>]+>/g, " ").trim().split(/\s+/);
    expect(rep.monthSales.month).toBe("2026-11"); expect(now.monthSales.month).toBe("2026-12");
    expect(row("거래처16")).toEqual(["50", "9,000", "9,050"]);   // 11월에 작았다가 12월에 커진 곳
    expect(row("거래처01")).toEqual(["1,001", "0", "1,001"]);   // 12월 순위에서 밀린 곳
    expect(html).not.toContain("그 밖 2곳");
    expect(html.match(/id="r-sale-/g)).toHaveLength(17);
  });
  it("1월: 작년 손익을 보는 표의 칸 이름은 해로 적는다(올해 지금까지 = 2027년과 섞이지 않게)", () => {
    const html = renderPl(month11(), month12(2027), closing(month11())), main = html.match(/<table class="csh csh-r">.*?<\/thead>/s)![0];
    expect(main).toContain("2026년"); expect(main).toContain("2025년"); expect(main).not.toContain("올해 지금까지"); expect(main).not.toContain("작년");
    for (const x of ["x-pl-nonop", "x-pl-tax"]) { const p = html.match(new RegExp(`id="${x}".*?</table>`, "s"))![0]; expect(p, x).toContain("2026년"); expect(p, x).not.toContain("올해 지금까지"); }
    const year = html.match(/<table class="csh csh-y">.*?<\/thead>/s)![0];
    expect(year).toContain("올해 지금까지");
  });
  it("뒤 분기 날짜로 미리 넣은 전표가 있어도 이번 달이 든 분기를 달별로 나누고, 보고서 링크 자리를 지킨다", () => {
    const now = month11(), rep = month11();
    now.asOf = "2026-03-20"; now.monthSales.month = "2026-03"; rep.monthSales.month = "2026-02"; rep.profit.month = { ...rep.profit.month, label: "2월" };
    const html = renderPl(rep, now, null), year = html.slice(html.indexOf('class="csh csh-y"'));
    expect(ids(html)).toEqual(expect.arrayContaining(["r-sales", "r-profit-month", "r-profit-ytd"]));
    expect([...year.slice(0, year.indexOf("</thead>")).matchAll(/<th class="n[^>]*>([^<]*)/g)].map((x) => x[1]!.replace(/ .*/, ""))).toEqual(expect.arrayContaining(["1월", "2월", "3월", "4~6월", "7~9월", "10~12월"]));
  });
  it("잠정 달이 든 분기·누계·작년에도 (잠정)을 붙인다", () => {
    const m = month12(); m.plMonths = m.plMonths.slice(0, 10).map((x, i) => ({ ...x, provisional: i >= 8 }));
    m.monthSales.month = "2026-10"; m.profit.ytd = { ...m.profit.ytd, provisional: true };
    const heads = (h: string, i: number) => [...h.matchAll(/<table class="csh csh-y">(.*?)<\/thead>/gs)][i]![1]!.replace(/<[^>]+>/g, "|");
    expect(heads(renderPl(m, m, null), 0)).toMatch(/4~6월\|.*7~9월 \(잠정\)\|.*10월 \(잠정\)\|.*올해 지금까지 \(잠정\)/);
    const jan = month12(2027); jan.prevYear!.months = jan.prevYear!.months.map((x, i) => ({ ...x, month: x.month.replace("2025", "2026"), provisional: i === 11 }));
    const h = renderPl(month11(), jan, null);
    expect(heads(h, 0)).toContain("작년 (잠정)");
    expect(heads(h, 1)).toMatch(/7~9월\|.*10~12월 \(잠정\)\|.*2026년 \(잠정\)/);
  });
  it("결산 화면이 다른 해를 보고 있어도 더 낼 법인세는 현황 확인표와 같은 값", () => {
    const m = month11(), c = { ...closing(m, 2025), taxByYear: [{ year: 2025, payable: 1, lawNeeds: 0 }, { year: 2026, payable: 9 * M, lawNeeds: 2 }] };
    expect(of(plRows(m, m, c), "due").cells[3]).toBe(9 * M);
  });
  it("접힌 줄 안의 시산표 불일치·장부에 없는 지급 요청을 줄에서 알린다", () => {
    const m = month11();
    m.profit.recon = { asOf: "2026-11-30", rows: [{ label: "매출", trial: 10, report: 12 }, { label: "원가", trial: 5, report: 5 }] } as ReportModel["profit"]["recon"];
    m.unbooked = [{ id: "u1", date: "2026-11-20", client: "가", project: "P", amount: 100, approved: true }] as ReportModel["unbooked"];
    const rows = plRows(m, m, null);
    expect(of(rows, "op").why.join(" ")).toContain("시산표와 1줄이 다릅니다.");
    expect(of(rows, "cogs").why.join(" ")).toContain("장부에 없는 지급 요청 1건은 들어 있지 않습니다.");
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

describe("재작년 칸(사용자 카드 2026-12-27 「A. 재작년 칸 추가」)", () => {
  const with2 = (m: ReportModel): ReportModel => { m.prevYear2 = { ...m.prevYear!, year: m.prevYear!.year - 1, full: { ...m.prevYear!.full, revenue: 900 * M, cost: 800 * M, sga: 300 * M } }; return m; };
  /** 표 네 장(보고 달·올해 달마다·작년 달마다·재작년 달마다)의 머리글. */
  const heads = (html: string, k: "m" | "y" | "p" | "pp") => { const t = [...html.matchAll(/<table class="csh csh-[ry]"><thead>(.*?)<\/thead>/g)].map((x) => x[1]!)[["m", "y", "p", "pp"].indexOf(k)]!; return [...t.matchAll(/<th class="n[^>]*>(.*?)<\/th>/g)].map((x) => x[1]); };
  it("작년 칸 바로 뒤에 재작년 한 해 손익이 붙고, 확인할 것은 그대로다", () => {
    const a = month11(), b = with2(month11()), ra = plRows(a, a, closing(a)), rb = plRows(b, b, closing(b));
    expect(of(rb, "sales").cells).toEqual([...of(ra, "sales").cells, 900 * M]);
    expect(of(rb, "op").cells[5]).toBe(100 * M);
    expect(rb.map((r) => [r.id, r.need, r.why])).toEqual(ra.map((r) => [r.id, r.need, r.why]));
  });
  it("재작년 세금은 재작년 신고서 값이 있을 때만", () => {
    const m = with2(month11()), c = closing(m);
    expect(of(plRows(m, m, c), "tax").cells[5]).toBeNull();
    expect(of(plRows(m, m, { ...c, prior2: { total: 5 * M, local: 1 * M } }), "tax").cells[5]).toBe(6 * M);
  });
  it("표마다 재작년 칸이 있고, 재작년도 달마다 볼 수 있다", () => {
    const m = with2(month11()), h = renderPl(m, m, closing(m));
    expect(heads(h, "m").slice(-2)).toEqual(["작년", "재작년"]);
    expect(heads(h, "y").slice(-2)).toEqual(["작년", "재작년"]);
    expect(heads(h, "pp").at(-1)).toBe("2024년");
    expect(h).toMatch(/영업외수익<\/td>(<td class="n">[^<]*<\/td>){5}<\/tr>/);
  });
  it("1월에 12월 보고를 볼 때는 해로 적는다", () => {
    const rep = with2(month12()), now = with2(month12(2027));
    expect(heads(renderPl(rep, now, null), "m").slice(-2)).toEqual(["2025년", "2024년"]);
  });
  it("재작년 장부가 없으면 칸도 단추도 없다", () => {
    const m = month11(), h = renderPl(m, m, closing(m));
    expect(h).not.toContain("재작년");
    expect(h).not.toContain('data-span="pp"');
  });
});
