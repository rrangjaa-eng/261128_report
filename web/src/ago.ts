// 위 줄 수집 시각 옆 「N 전」과 오래된 자료 표시(사용자 2026-12-05 휴대폰 시안: 수집한 지 하루가 넘으면 경고 색).
const DAY_MIN = 24 * 60;

/** 「 · N분/시간/일 전」. 읽을 수 없는 시각이면 빈 글. */
export function agoKo(iso: string, now = Date.now()): string {
  const m = Math.round((now - Date.parse(iso)) / 60000);
  if (!(m >= 0)) return "";
  return ` · ${m < 60 ? `${m}분` : m < 48 * 60 ? `${Math.round(m / 60)}시간` : `${Math.round(m / 1440)}일`} 전`;
}

/** 수집한 지 하루(24시간)가 넘었나. */
export function isStale(iso: string, now = Date.now()): boolean {
  const t = Date.parse(iso);
  return !isNaN(t) && now - t > DAY_MIN * 60000;
}
