// 위 줄 수집 시각 옆 「N 전」(사용자 2026-12-05 휴대폰 시안). 오래된 자료 판정은 collectPlan isOldData 하나(서울 날짜).

/** 「 · N분/시간/일 전」. 읽을 수 없는 시각이면 빈 글. */
export function agoKo(iso: string, now = Date.now()): string {
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (!(m >= 0)) return "";
  return ` · ${m < 60 ? `${m}분` : m < 48 * 60 ? `${Math.round(m / 60)}시간` : `${Math.round(m / 1440)}일`} 전`;
}
