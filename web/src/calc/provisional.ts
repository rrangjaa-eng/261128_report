// 잠정 달 규칙은 이 파일 한 곳(땜빵 조사 묶음 4, 2026-12-17).
//   비용 전표가 그 달 끝 뒤 다음 달 말까지 들어온다(실제 2026년 4~10월). 그래서 기준일이 그 다음 달 말일 이전(포함)이면 그 달은 잠정 = 이번 달·전월.
//   예전엔 대표 보고(fromCalc)·손익분기(breakeven)·비용 표(costs/ui)·자금 단계(stages)가 따로 셌고, 달 손익(profit)은 「이번 달만」이라 달랐다.
import { addMonths, endOfMonth, monthOf } from "./util";

/** 그 달(YYYYMM 또는 YYYY-MM)의 숫자가 아직 잠정인지(기준일 asOf YYYYMMDD). 기준일 뒤의 달은 장부가 없는 달이라 잠정이 아니다(비용 표, 사용자 2026-12-04). */
export function isProvisionalMonth(month: string, asOf: string): boolean {
  const m = month.replace("-", "").slice(0, 6);
  return m <= monthOf(asOf) && asOf <= endOfMonth(addMonths(m, 1));
}
/** 잠정 구간 첫날(전월 1일, YYYYMMDD): 이 날 이후의 줄은 잠정 달에 든다. */
export const provisionalFrom = (asOf: string) => `${addMonths(monthOf(asOf), -1)}01`;
/** 잠정 달 판정 함수. closedThrough(YYYYMM 또는 YYYY-MM)를 주면 그 달까지는 마감된 것으로 본다:
 *  월간 보고는 그 달 자료가 다 들어온 뒤 내는 보고라 보고하는 달까지 확정(사용자 2026-12-17). 본인 확인표·주간은 기준일 규칙 그대로. */
export const provisionalOf = (asOf: string, closedThrough?: string) => {
  const c = closedThrough?.replace("-", "").slice(0, 6);
  return (month: string): boolean => !(c && month.replace("-", "").slice(0, 6) <= c) && isProvisionalMonth(month, asOf);
};
