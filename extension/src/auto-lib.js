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

/** ["YYYYMM", ...] → [[연도, [달...]], ...] (기수가 해마다 달라 해마다 화면을 따로 연다) */
export function monthsByYear(months) {
  const by = new Map();
  for (const ym of months) {
    const y = +ym.slice(0, 4);
    if (!by.has(y)) by.set(y, []);
    by.get(y).push(ym);
  }
  return [...by];
}

/**
 * 열린 SmartA 회계 탭 주소에서 화면 번호만 바꾼다. 나머지 글자는 손대지 않는다(실제 위하고에서 쓰던 예전 확장과 같은 방식).
 * year 를 주면 기수(gisu)·연도(yminsa)를 그해로, searchData 가 있으면 그해 1/1~12/31로 바꾸고 날짜(searchDate)는 뺀다
 * (자금계획은 날짜 없이 열어야 '계획월' 보기로 열림). 회계연도 = 달력 연도.
 */
export function smartaScreenUrl(fromUrl, screen, year) {
  const u = new URL(fromUrl);
  const m = u.hash.match(/^#\/smarta\/account\/[A-Z0-9]+(\?.*)$/);
  if (!m) return null;
  let q = m[1];
  if (year) {
    const gisu = +(q.match(/[?&]gisu=(\d+)/) || [])[1];
    const base = +(q.match(/[?&]yminsa=(\d{4})/) || [])[1];
    if (!gisu || !base) return null;
    q = q.replace(/([?&]gisu=)\d+/, "$1" + (gisu + year - base))
      .replace(/([?&]yminsa=)\d{4}/, "$1" + year)
      .replace(/([?&]searchData=)\d+/, `$1${year}0101${year}1231`)
      .replace(/&searchDate=\d+/, "")
      .replace(/\?searchDate=\d+&?/, "?");
  }
  return `${u.origin}/#/smarta/account/${screen}${q}`;
}

/** 인트라넷 목록 쪽 주소 */
export const intranetPageUrl = (kind, n) => `https://intranet.plant8.co.kr/${kind}/index/?page=${n}`;

/** 쪽 내용 표시(같은 줄이 다시 나오면 끝쪽을 지난 것) */
export const pageSig = (rows) => (rows.length ? JSON.stringify(rows) : "");
