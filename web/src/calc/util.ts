// 날짜(YYYYMMDD)·달(YYYYMM)·줄 id·이름 비교 도우미.
import type { JournalLine } from "./journal";

const DAY = 86_400_000;
const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");

/** 서울 날짜 "YYYY-MM-DD"(시각·ISO 글·Date). 서울 날짜는 모든 화면이 이것만 쓴다. */
export const seoulIso = (t: number | string | Date) => new Date((typeof t === "number" ? t : new Date(t).getTime()) + 9 * 3_600_000).toISOString().slice(0, 10);
/** 서울 날짜 "YYYYMMDD". */
export const seoulYmd = (t: number | string | Date) => seoulIso(t).replace(/-/g, "");
/** 받은·인쇄한 시각(ISO 문자열) → 서울 날짜 YYYY-MM-DD. 시각으로 읽을 수 없으면 앞 10자 그대로(코덱스 검토 보고 M14: UTC 날짜를 자르던 것). */
export const seoulDayOf = (at: string) => (Number.isNaN(Date.parse(at)) ? at.slice(0, 10) : seoulIso(at));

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
