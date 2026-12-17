// 날짜 칸 읽기 한 곳(중복 계산 묶음 7, 2026-12-17). 화면(web/src/calc/journal.ts 가 다시 내보냄)·서버 자금계획 기록·확장이 함께 쓴다.
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());

/** "20261201"·"2026-12-01"·"2026.12.01"·"2026/12/01" → "20261201". 달력에 없는 날(2월 31일 등)·다른 꼴은 null. */
export function normDate(v) {
  const s = str(v).replace(/[-./]/g, "");
  if (!/^\d{8}$/.test(s)) return null;
  const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? s : null;
}

/** 시각이 붙은 칸(인트라넷 등록일 「2026-12-01 10:20」, 위하고 입력 시각 「2026-12-01T…」·「20261201…」)의 앞 날짜 → "YYYYMMDD". 못 읽으면 null. */
export function leadDate(v) {
  const m = /^(\d{4})[-./]?(\d{2})[-./]?(\d{2})/.exec(str(v));
  return m ? normDate(`${m[1]}${m[2]}${m[3]}`) : null;
}
