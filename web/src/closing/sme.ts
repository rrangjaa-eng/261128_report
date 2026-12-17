// 중소기업 여부(매출·독립성) 판단은 이 파일 한 곳(땜빵 조사 묶음 4, 2026-12-17).
//   예전엔 결산(build.ts: 남은 달 예상으로 센 한 해 매출)과 감면 판단(credits.ts: 지금까지 매출을 단순히 늘린 값)이 한 해 매출을 따로 셌다.
//   매출 기준: 조세특례제한법 시행령 2조·중소기업기본법 시행령 별표1(업종별 평균매출 400억~1,500억 원).

/** 어느 업종이든 이 매출 이상이면 중소기업이 아니다. */
export const SME_CEILING = 1500e8;
/** 이 매출 미만이면 어느 업종이든 매출 기준은 맞는다. 사이는 업종별 기준 확인 필요. */
export const SME_SURE = 400e8;

export interface SmeStatus { ok: boolean | null; label: string; why: string }
/** revenueYear = 결산의 한 해 매출 예상(build.ts 한 곳에서 셈). independent = 답 「대기업 계열·지분 30% 이상」(예/아니오/모름). */
export function smeStatus(revenueYear0: number, independent: unknown): SmeStatus {
  const revenueYear = Math.round(revenueYear0);   // 원 단위로 반올림한 뒤 견줌(결산·감면 판단이 같은 값)
  if (revenueYear >= SME_CEILING) return { ok: false, label: "중소기업(매출 기준)", why: "어느 업종이든 중소기업 기준을 넘음" };
  if (independent === "예") return { ok: false, label: "중소기업(독립성)", why: "대기업 계열·다른 회사 지분 30% 이상이라고 답함" };
  if (revenueYear >= SME_SURE) return { ok: null, label: "중소기업(매출 기준)", why: "업종별 기준(40,000,000,000원~150,000,000,000원) 확인 필요" };
  if (independent === null || independent === undefined) return { ok: null, label: "중소기업", why: "매출 기준은 맞음. 계열·지분 여부를 답해 주세요" };
  return { ok: true, label: "중소기업", why: "매출 기준 맞음, 계열 아님(답)" };
}
