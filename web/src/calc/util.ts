// 날짜(YYYYMMDD)·달(YYYYMM)·줄 id·이름 비교 도우미.
import type { JournalLine } from "./journal";

const DAY = 86_400_000;
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");

export const addDays = (d: string, n: number) => ymd(utc(d) + n * DAY);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);
export const monthOf = (d: string) => d.slice(0, 6);
export function addMonths(m: string, n: number): string {
  const i = +m.slice(0, 4) * 12 + (+m.slice(4, 6) - 1) + n;
  return `${Math.floor(i / 12)}${String((i % 12) + 1).padStart(2, "0")}`;
}
export function endOfMonth(m: string): string {
  return addDays(`${addMonths(m, 1)}01`, -1);
}
/** 근거 줄 id. seq 가 있으면 jl:seq, 없으면 jl:날짜-전표-계정-차변-대변. */
export const lineId = (l: JournalLine) =>
  l.seq ? `jl:${l.seq}` : `jl:${l.date}-${l.voucher}-${l.account}-${l.debit}-${l.credit}`;
/** 거래처 이름 비교용: 공백·(주)·㈜·주식회사 제거. */
export const normName = (s: string) => s.replace(/\(주\)|㈜|주식회사/g, "").replace(/\s+/g, "");
