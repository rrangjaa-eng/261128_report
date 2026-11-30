// 「지금 모으기」에 쓰는 순수 함수(시험 가능).

const pad = (n) => String(n).padStart(2, "0");

/** 지난달 + 이번 달부터 ahead개월 → ["YYYYMM", ...] */
export function planMonths(today, ahead) {
  const out = [];
  for (let i = -1; i < ahead; i++) {
    const d = new Date(today.getFullYear(), today.getMonth() + i, 1);
    out.push(`${d.getFullYear()}${pad(d.getMonth() + 1)}`);
  }
  return out;
}

/** 자금계획입력 화면 달 목록의 글자: "2027년 01월" */
export const monthLabel = (ym) => `${ym.slice(0, 4)}년 ${ym.slice(4, 6)}월`;

/**
 * 열린 SmartA 회계 탭 주소에서 회사 값(cno 등)은 그대로 두고 화면 번호만 바꾼다.
 * year 를 주면 기간을 그해 1월 1일~12월 31일로 넣는다. 날짜(searchDate)는 늘 뺀다(자금계획은 그래야 계획월 보기로 열림).
 */
export function smartaScreenUrl(fromUrl, screen, year) {
  const u = new URL(fromUrl);
  const m = u.hash.match(/^#\/smarta\/account\/[A-Z0-9]+\?(.*)$/);
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  q.delete("searchDate");
  q.delete("searchData");
  if (year) q.set("searchData", `${year}0101${year}1231`);
  return `${u.origin}/#/smarta/account/${screen}?${q.toString()}`;
}

/** 인트라넷 목록 쪽 주소 */
export const intranetPageUrl = (kind, n) => `https://intranet.plant8.co.kr/${kind}/index/?page=${n}`;

/** 쪽 내용 표시(같은 줄이 다시 나오면 끝쪽을 지난 것) */
export const pageSig = (rows) => (rows.length ? JSON.stringify(rows) : "");
