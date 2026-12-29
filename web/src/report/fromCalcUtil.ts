// fromCalc.ts 의 buildOwn이 쓰는 작은 도움 함수. fromCalc.ts 에서 그대로 옮겨 왔다(계산 바뀜 없음).
import type { Captures } from "../localstore";
import type { CashDay, ExpectedItem } from "./model";
import { isRough } from "./derive";
import type { RawRow } from "../calc/journal";
import type { PlanItem, CashEvent } from "../calc/cashflow";
import { inGroup } from "../calc/accounts";
import { addMonths, endOfMonth, monthOf, toIso } from "../calc/util";

export { str } from "../calc/str";
/** YYYYMMDD → YYYY-MM-DD */
export const iso = toIso;
/** YYYYMM → YYYY-MM */
export const isoM = (m: string) => `${m.slice(0, 4)}-${m.slice(4, 6)}`;
/** 화면 id 로 쓸 수 있게(#r-<ref>) */
export const rid = (s: string) => s.replace(/[^\w가-힣-]/g, "_");
export const rows = (c: Captures, s: string): [string, RawRow[]][] => Object.entries(c[s]?.parts ?? {}).map(([k, p]) => [k, p.rows]);
export const isCash = (code: string) => inGroup(code, "cash");
export const isDeposit = (code: string) => inGroup(code, "deposit");

/** 월간 보고가 다룰 달: 기준일이 그 달 마지막 날이면 그 달, 아니면 지난달(마감된 달). YYYYMM */
export const reportMonthOf = (asOf: string) => (asOf === endOfMonth(monthOf(asOf)) ? monthOf(asOf) : addMonths(monthOf(asOf), -1));

/** 장부일 다음 날부터 날마다 끝 잔액. days = 자금계획·차입금·세금(cashflow forecastMonths), expected = 예상(확실한 것은 bal 에, 어림한 것은 balExp 에만 — derive isRough). */
export function planCashDays(start: number, asOf: string, days: readonly { date: string; inflow: number; outflow: number }[], expected: readonly CashEvent[]): CashDay[] {
  const from = days[0]?.date ?? "";
  const by = new Map<string, { sure: number; rough: number }>();
  for (const e of expected) {
    // 전망 첫 달에 든 예상은 날짜가 장부일까지여도 첫날에 센다(달 합계 sumExpected 와 같게).
    const d = e.date < from && monthOf(e.date) === monthOf(from) ? from : e.date;
    const v = by.get(d) ?? { sure: 0, rough: 0 }, amt = e.direction === "in" ? e.amount : -e.amount;
    if (isRough(e)) v.rough += amt; else v.sure += amt;
    by.set(d, v);
  }
  let bal = start, rough = 0;
  return days.map((d) => {
    const e = by.get(d.date);
    bal += d.inflow - d.outflow + (e?.sure ?? 0); rough += e?.rough ?? 0;
    return { date: toIso(d.date), bal, balExp: bal + rough };
  });
}

/** 예상 입출금 한 건(CashEvent) → 화면 줄(ExpectedItem). */
export const toExpected = (e: CashEvent): ExpectedItem => ({
  id: rid(e.id), date: iso(e.date), kind: e.direction === "in" ? "들어옴" : "나감", label: e.label, amount: e.amount,
  cat: e.cat ?? (e.source === "tax" ? "세금" : "그 밖"), ...(e.basis ? { basis: e.basis } : {}), ...(e.how ? { how: e.how } : {}), ...(e.project ? { project: e.project } : {}),
});
