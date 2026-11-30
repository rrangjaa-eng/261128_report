// 지급요청서 관리팀 승인 건수(사용자 2026-11-30 「입력 습관·업무 성과에 반영할 것」 → 다).
// 기준: 인트라넷 지급요청 원문. 삭제(Y) 뺌, 관리팀승인 「수락완료」만, 번호로 한 번씩. 승인한 날짜 칸이 없어 등록일로 센다.
import type { RawRow } from "../calc/journal";

export interface PayReviews { dates: string[]; asOf: string | null }   // 등록일 YYYY-MM-DD
const str = (v: unknown) => (v == null ? "" : String(v).trim());

export function payReviewsFrom(rows: RawRow[], asOf: string | null = null): PayReviews {
  const by = new Map<string, string>();
  for (const r of rows) {
    const no = str(r["번호"]), d = /^(\d{4})[-.](\d{2})[-.](\d{2})/.exec(str(r["등록일"]));
    if (!no || !d || str(r["삭제"]) === "Y" || str(r["관리팀승인"]) !== "수락완료") continue;
    if (!by.has(no)) by.set(no, `${d[1]}-${d[2]}-${d[3]}`);
  }
  return { dates: [...by.values()].sort(), asOf };
}
export const payReviewCount = (p: PayReviews, start: string, end: string) => p.dates.filter((d) => d >= start && d <= end).length;

let current: PayReviews | null = null;
export const setPayReviews = (p: PayReviews | null) => { current = p; };
export const getPayReviews = () => current;
