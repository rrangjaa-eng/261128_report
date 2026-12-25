// 「보는 해」 한 곳(2026-12-17 연도 넘어갈 때 점검 「나」).
// 보고·결산·법령 대조·팀 목표·인쇄본 보관은 「오늘의 해」가 아니라 지금 보는 보고·결산의 해를 쓴다.
// 오늘의 해는 기간 이름(「올해」「이번 달」)을 붙일지 정할 때만 쓴다.
import { interimDue } from "../closing/rules";

/** 작년을 함께 보는 마지막 달: 작년 결산·작년 법인세(3/31)·지방소득세(4/30)·성실신고(5/31)까지. */
export const PRIOR_UNTIL_MONTH = 5;

const monthOf = (today: string) => Number(today.slice(4, 6));

/** 결산할 해로 고를 수 있는 해(오름차순). bookYear = 지금 장부(올해 분개장)의 해. 1~5월이고 장부가 올해 것이면 작년도 고를 수 있다.
 *  today = YYYYMMDD(서울). 법령 대조도 이 해들을 함께 대조한다(한 해만 남기면 1월에 작년 감면·공제가 「확인 필요」로 바뀜). */
export function closingYears(today: string, bookYear: number): number[] {
  const cy = Number(today.slice(0, 4));
  return monthOf(today) <= PRIOR_UNTIL_MONTH && bookYear === cy ? [cy - 1, cy] : [bookYear];
}

/** 작년을 다시 결산해야 하는 날인가(작년 세금 일정·작년 결산 고르기): 올해 중간예납 기한(8/31, 쉬는 날이면 다음 영업일)까지. */
export const priorYearNeeded = (today: string) => today <= interimDue(+today.slice(0, 4));

export type PeriodKind = "day" | "week" | "month" | "year";
/** 기간 이름: 오늘이 그 기간 안이면 「오늘」「이번 주」「이번 달」「올해」, 아니면 「2026년」「12월」「12/1~12/5 주」처럼 그 기간 자체.
 *  start·end·today = YYYY-MM-DD 또는 YYYYMMDD. 해가 다르면 달 이름에 해를 붙인다. */
export function periodWord(kind: PeriodKind, start: string, end: string, today: string): string {
  const d = (x: string) => x.replace(/-/g, "");
  const s = d(start), e = d(end), t = d(today);
  if (s <= t && t <= e) return kind === "day" ? "오늘" : kind === "week" ? "이번 주" : kind === "month" ? "이번 달" : "올해";
  if (kind === "year") return `${s.slice(0, 4)}년`;
  if (kind === "month") return s.slice(0, 4) === t.slice(0, 4) ? `${+s.slice(4, 6)}월` : `${s.slice(0, 4)}년 ${+s.slice(4, 6)}월`;
  const md = (x: string) => `${+x.slice(4, 6)}/${+x.slice(6, 8)}`;
  const yy = s.slice(0, 4) === t.slice(0, 4) ? "" : `${s.slice(0, 4)}년 `;
  return kind === "day" ? `${yy}${md(s)}` : `${yy}${md(s)}~${md(e)} 주`;
}
