// fromCalc.ts 의 buildOwn이 쓰는 작은 도움 함수. fromCalc.ts 에서 그대로 옮겨 왔다(계산 바뀜 없음).
import type { Captures } from "../localstore";
import type { ExpectedItem } from "./model";
import type { JournalLine, RawRow } from "../calc/journal";
import type { PlanItem, CashEvent } from "../calc/cashflow";
import { planFromParts } from "../calc/parts";
import { inGroup } from "../calc/accounts";
import { addMonths, endOfMonth, monthOf } from "../calc/util";

export const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
/** YYYYMMDD → YYYY-MM-DD */
export const iso = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
/** YYYYMM → YYYY-MM */
export const isoM = (m: string) => `${m.slice(0, 4)}-${m.slice(4, 6)}`;
/** 화면 id 로 쓸 수 있게(#r-<ref>) */
export const rid = (s: string) => s.replace(/[^\w가-힣-]/g, "_");
export const rows = (c: Captures, s: string): [string, RawRow[]][] => Object.entries(c[s]?.parts ?? {}).map(([k, p]) => [k, p.rows]);
export const isCash = (code: string) => inGroup(code, "cash");
export const isDeposit = (code: string) => inGroup(code, "deposit");

/** 장부일: 오늘까지의 분개장 마지막 날. 분개장이 없으면 null. */
export function bookDate(lines: JournalLine[], today: string): string | null {
  let d = "";
  for (const l of lines) if (l.date <= today && l.date > d) d = l.date;
  return d || null;
}

/** 지금 장부일: 분개장 마지막 날, 시산표 기준일이 더 늦으면(그 사이 전표 없음) 그 날. 오늘보다 뒤는 쓰지 않는다. 대표 보고·비용표가 같이 쓴다. */
export function nowBookDate(lines: JournalLine[], trialAsOf: string | null | undefined, today: string): string | null {
  const j = bookDate(lines, today), t = trialAsOf && trialAsOf <= today ? trialAsOf : null;
  return j && t ? (t > j ? t : j) : j;
}

/** 자금계획 상세: 조각 열쇠의 date(YYYYMM…)가 계획월. 같은 줄이 다른 조각에 또 들어 있으면 한 번만(parts.ts). */
export function planItems(c: Captures): { items: PlanItem[]; unreadable: number; dropped: number; zero: number } {
  return planFromParts(Object.entries(c.wehago_plan_detail?.parts ?? {}).map(([key, p]) => ({ key, at: p.at, rows: p.rows as RawRow[] })));
}

/** 월간 보고가 다룰 달: 기준일이 그 달 마지막 날이면 그 달, 아니면 지난달(마감된 달). YYYYMM */
export const reportMonthOf = (asOf: string) => (asOf === endOfMonth(monthOf(asOf)) ? monthOf(asOf) : addMonths(monthOf(asOf), -1));

/** 예상 입출금 한 건(CashEvent) → 화면 줄(ExpectedItem). */
export const toExpected = (e: CashEvent): ExpectedItem => ({
  id: rid(e.id), date: iso(e.date), kind: e.direction === "in" ? "들어옴" : "나감", label: e.label, amount: e.amount,
  cat: e.cat ?? (e.source === "tax" ? "세금" : "그 밖"), ...(e.how ? { how: e.how } : {}),
});
