// 날짜(YYYYMMDD)·달(YYYYMM)·줄 id·이름 비교 도우미.
import type { JournalLine } from "./journal";

export const dottedDate = (d: string) => `${d.slice(0, 4)}. ${+d.slice(5, 7)}. ${+d.slice(8, 10)}.`;

type Dated = { date: string; id: string };
export const byDateId = (a: Dated, b: Dated) =>
  a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id);
// 입출금 목록은 기존 문자열 정렬을 유지한다.
export const byLocalDateId = (a: Dated, b: Dated) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id);

export const DAY = 86_400_000;
export const utc = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
export const ymd = (t: number) => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");

/** 서울 시각 "YYYY-MM-DDTHH:MM:SS"(24시간, 서울은 서머타임 없음 = UTC+9). 서울 날짜·시각 꼴은 모두 이것에서 자른다(seoulTime.standard.test). */
export const seoulClock = (t: number | string | Date) => new Date((typeof t === "number" ? t : new Date(t).getTime()) + 9 * 3_600_000).toISOString().slice(0, 19);
const okTime = (t: number | string | Date) => !Number.isNaN(typeof t === "number" ? t : new Date(t).getTime());
/** 서울 시각 「HH:MM」(24시간). 시각으로 읽을 수 없으면 "". */
export const seoulHm = (t: number | string | Date | undefined) => (t !== undefined && t !== "" && okTime(t) ? seoulClock(t).slice(11, 16) : "");
/** 서울 날짜 "YYYY-MM-DD"(시각·ISO 글·Date). 서울 날짜는 모든 화면이 이것만 쓴다. */
export const seoulIso = (t: number | string | Date) => seoulClock(t).slice(0, 10);
/** 서울 날짜 "YYYYMMDD". */
export const seoulYmd = (t: number | string | Date) => seoulIso(t).replace(/-/g, "");
/** 받은·인쇄한 시각(ISO 문자열) → 서울 날짜 YYYY-MM-DD. 시각으로 읽을 수 없으면 앞 10자 그대로(코덱스 검토 보고 M14: UTC 날짜를 자르던 것). */
export const seoulDayOf = (at: string) => (Number.isNaN(Date.parse(at)) ? at.slice(0, 10) : seoulIso(at));

/** 서울 해(숫자). */
export const seoulYear = (t: number | string | Date) => +seoulIso(t).slice(0, 4);
/** 서울 날짜·시각 "YYYYMMDD-HHmm"(파일 이름 등). */
export const seoulStamp = (t: number | string | Date) => {
  const s = seoulClock(t);
  return `${s.slice(0, 10).replace(/-/g, "")}-${s.slice(11, 13)}${s.slice(14, 16)}`;
};
/** 받은 시각 → 「12월 17일 09:30」(서울, 24시간). 시각으로 읽을 수 없으면 null. 화면의 「언제」는 모두 이 꼴. */
export const seoulWhen = (t: string | number | Date): string | null => {
  if (!okTime(t)) return null;
  const s = seoulClock(t);
  return `${+s.slice(5, 7)}월 ${+s.slice(8, 10)}일 ${s.slice(11, 16)}`;
};

// 날짜 두 꼴: 계산은 YYYYMMDD, 화면·보고 모형은 YYYY-MM-DD. 꼴을 바꿀 때는 이 둘만 쓴다.
/** YYYYMMDD 또는 YYYY-MM-DD(뒤에 시각이 붙어도) → YYYY-MM-DD. */
/** 서울 그날 0시(ms). YYYY-MM-DD·YYYYMMDD 모두 받는다. */
export const seoulMidnight = (d: string) => utc(toYmd(d)) - 9 * 3_600_000;
export const toIso = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}` : d.slice(0, 10));
/** YYYYMMDD 또는 YYYY-MM-DD → YYYYMMDD. */
export const toYmd = (d: string) => toIso(d).replace(/-/g, "");

export const addDays = (d: string, n: number) => ymd(utc(d) + n * DAY);
/** ISO 날 더하기(어느 꼴을 받아도 YYYY-MM-DD 로). */
export const isoAddDays = (d: string, n: number) => toIso(addDays(toYmd(d), n));
/** 요일(0=일 … 6=토), 달력 날짜 그대로(시간대 영향 없음). */
export const weekdayOf = (d: string) => new Date(utc(toYmd(d))).getUTCDay();
/** 그 주 월요일(YYYYMMDD). */
export const mondayOf = (d: string) => addDays(toYmd(d), -((weekdayOf(d) + 6) % 7));
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / DAY);
export const monthOf = (d: string) => d.slice(0, 6);
/** 달 더하기. YYYYMM 은 YYYYMM 으로, YYYY-MM(뒤 날짜는 버림)은 YYYY-MM 으로 돌려준다. */
export function addMonths(m: string, n: number): string {
  const dash = m[4] === "-", mm = dash ? m.slice(5, 7) : m.slice(4, 6);
  const i = +m.slice(0, 4) * 12 + (+mm - 1) + n;
  return `${Math.floor(i / 12)}${dash ? "-" : ""}${String((i % 12) + 1).padStart(2, "0")}`;
}
export function endOfMonth(m: string): string {
  return addDays(`${addMonths(m, 1)}01`, -1);
}
/** 달(YYYY-MM 또는 YYYYMM)의 끝날 YYYY-MM-DD. */
export const isoMonthEnd = (m: string) => toIso(endOfMonth(m.replace("-", "").slice(0, 6)));
/** 짧은 날짜에 붙일 해: 기준 해와 같으면 "", 다르면 "YYYY/"(해를 넘긴 날짜가 헷갈리지 않게). */
export const yearPrefix = (d: string, refYear: number) => (+d.slice(0, 4) === refYear ? "" : `${d.slice(0, 4)}/`);
/** 짧은 날짜 "MM/DD", 기준 해와 다르면 "YYYY/MM/DD". */
export const shortDate = (d: string, refYear: number) => { const s = toYmd(d); return `${yearPrefix(s, refYear)}${s.slice(4, 6)}/${s.slice(6, 8)}`; };
// 해 없는 짧은 날짜 네 꼴(YYYYMMDD·YYYY-MM-DD 모두 받음). 화면마다 따로 만들지 않는다(oneSource.standard.test).
/** 「12/5」 */
export const mdSlash = (d: string) => { const s = toYmd(d); return `${+s.slice(4, 6)}/${+s.slice(6, 8)}`; };
/** 「12/05」(자리를 맞추는 표·근거 글) */
export const mdPad = (d: string) => { const s = toYmd(d); return `${s.slice(4, 6)}/${s.slice(6, 8)}`; };
/** 「12월 5일」 */
export const mdKo = (d: string) => { const s = toYmd(d); return `${+s.slice(4, 6)}월 ${+s.slice(6, 8)}일`; };
/** 「12. 5.」 */
export const mdDot = (d: string) => { const s = toYmd(d); return `${+s.slice(4, 6)}. ${+s.slice(6, 8)}.`; };
/** 근거 줄 id. seq 가 있으면 jl:seq, 없으면 jl:날짜-전표-계정-차변-대변. */
export const lineId = (l: JournalLine) =>
  l.seq ? `jl:${l.seq}` : `jl:${l.date}-${l.voucher}-${l.account}-${l.debit}-${l.credit}`;

/** 중앙값(사용자 카드 2026-12-17): 홀수 건은 가운데, 짝수 건은 두 가운데 평균을 반올림. 없으면 null. 걸린 날·반영 비율 등 모든 중앙값이 이것 하나. */
export function median(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), h = s.length >> 1;
  return s.length % 2 ? s[h]! : Math.round((s[h - 1]! + s[h]!) / 2);
}
