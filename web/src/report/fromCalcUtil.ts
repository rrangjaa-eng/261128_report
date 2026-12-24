// fromCalc.ts 의 buildOwn이 쓰는 작은 도움 함수. fromCalc.ts 에서 그대로 옮겨 왔다(계산 바뀜 없음).
import type { Captures } from "../localstore";
import type { ExpectedItem } from "./model";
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

/** 예상 입출금 한 건(CashEvent) → 화면 줄(ExpectedItem). */
export const toExpected = (e: CashEvent): ExpectedItem => ({
  id: rid(e.id), date: iso(e.date), kind: e.direction === "in" ? "들어옴" : "나감", label: e.label, amount: e.amount,
  cat: e.cat ?? (e.source === "tax" ? "세금" : "그 밖"), ...(e.how ? { how: e.how } : {}), ...(e.project ? { project: e.project } : {}),
});
