// 영업일·기한 한 곳(연도 넘어갈 때 점검 「라」, 2026-12-17). 쉬는 날 판정은 여기서만 한다.
// 기한이 주말·공휴일이면 다음 영업일로 판정(사용자 2026-11-30 검토 결정 라-3): 세금 기한·카드 결제일·업무 기한 모두.
// 공휴일: 관공서 공휴일(대체공휴일·선거일 포함) 2025~2027. 목록에 없는 해는 토·일만 뺀다.
// 해마다 다음 해 공휴일을 더한다(docs/ROUTINE.md 매년, 우주항공청 월력요항 — 보통 6월 발표). 표가 없는 해의 기한은 신고 일정에 「공휴일 표가 아직 없어」라고 적힌다.
// 확인(2026-12-01): 우주항공청 「2027년 월력요항」(대체공휴일 7일: 2. 9.·5. 3.·7. 19.·8. 16.·10. 4.·10. 11.·12. 27.)과
// 관공서의 공휴일에 관한 규정 개정(대통령령 제36290호, 2026. 4. 30.: 노동절 2026. 5. 1.부터, 제헌절 2026. 5. 11.부터 공휴일).
// 새로 지정되는 임시공휴일은 여기에 더한다.
import { toIso } from "./util";
const HOLIDAYS = new Set([
  "2025-01-01", "2025-01-27", "2025-01-28", "2025-01-29", "2025-01-30", "2025-03-03", "2025-05-05", "2025-05-06", "2025-06-03", "2025-06-06",
  "2025-08-15", "2025-10-03", "2025-10-06", "2025-10-07", "2025-10-08", "2025-10-09", "2025-12-25",
  "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-03-02", "2026-05-01", "2026-05-05", "2026-05-25", "2026-06-03", "2026-07-17", "2026-08-17",
  "2026-09-24", "2026-09-25", "2026-09-28", "2026-10-05", "2026-10-09", "2026-12-25",
  "2027-01-01", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-03", "2027-05-05", "2027-05-13", "2027-07-19", "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16",
  "2027-10-04", "2027-10-11", "2027-12-27",
]);
/** 공휴일 표가 있는 해. */
export const HOLIDAY_YEARS: readonly number[] = [...new Set([...HOLIDAYS].map((d) => +d.slice(0, 4)))].sort();
export const holidaysKnown = (year: number) => HOLIDAY_YEARS.includes(year);
const add1 = (s: string) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
export const isOffDay = (s: string) => { const w = new Date(s + "T00:00:00Z").getUTCDay(); return w === 0 || w === 6 || HOLIDAYS.has(s); };
const sub1 = (s: string) => { const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); };
/** 그날이 쉬는 날이면 그 전 영업일, 아니면 그날. */
export function prevBizDay(s: string): string {
  let d = s;
  for (let i = 0; i < 15 && isOffDay(d); i++) d = sub1(d);
  return d;
}
/** 출금 금요일: 금요일(YYYYMMDD)이 공휴일이면 그 전 영업일(위하고 자금계획도 그날로 잡힘, 실제 2026-12-24·12-31). */
export const payFriday = (fri: string) => prevBizDay(toIso(fri)).replace(/-/g, "");
/** 그날(YYYYMMDD)부터 첫 출금일 = 이번 지급일. 금요일(공휴일이면 그 전 영업일) 당일은 그날(사용자 카드 2026-12-17 「금요일 당일 = 이번 지급일」).
 *  대표 보고·첫 화면·자금 화면의 금요일 출금(fromCalc payDate)과 대량이체 파일이 이 한 규칙을 쓴다. */
export function payDayFrom(day: string): string {
  const iso = toIso(day), w = new Date(iso + "T00:00:00Z").getUTCDay();
  const fri = new Date(iso + "T00:00:00Z"); fri.setUTCDate(fri.getUTCDate() + ((5 - w + 7) % 7));
  for (let i = 0; i < 3; i++, fri.setUTCDate(fri.getUTCDate() + 7)) { const d = payFriday(fri.toISOString().slice(0, 10).replace(/-/g, "")); if (d >= day) return d; }
  return fri.toISOString().slice(0, 10).replace(/-/g, "");
}
/** 그날이 쉬는 날이면 다음 영업일, 아니면 그날. */
export function nextBizDay(s: string): string {
  let d = s;
  for (let i = 0; i < 15 && isOffDay(d); i++) d = add1(d);
  return d;
}
/** 기한(YYYYMMDD 또는 YYYY-MM-DD)이 쉬는 날이면 다음 영업일. YYYYMMDD 로 돌려준다(세금·카드 기한). */
export const dueOn = (d: string) => nextBizDay(toIso(d)).replace(/-/g, "");
