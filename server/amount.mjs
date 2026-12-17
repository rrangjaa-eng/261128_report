// 금액 글 읽기 한 곳(2026-12-17 중복 계산 조사 M1). 화면(web/src/calc/money.ts 가 다시 내보냄)·확장(esbuild 가 묶음)·서버가 모두 이 파일을 쓴다.
// 서버는 TS 를 못 읽고 배포 이미지에 server/ 만 들어가므로 이 파일이 원천이다. 다른 곳에서 쉼표를 지워 숫자로 읽지 않는다(amount.guard.test 가 막음).
// 못 읽는 값은 null 로 돌려준다 — 절대 0 으로 채우지 않는다.

const BODY = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/;

/**
 * 숫자 또는 금액 글자를 읽는다.
 * 허용: 1000, "360,100,000", "(1,000)" = -1000, "-1,000", 앞뒤·부호 옆 공백.
 * 쉼표는 세 자리마다만 허용("1,00" 은 못 읽음). 그 밖은 null.
 */
export function parseAmount(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v + 0 : null;
  if (typeof v !== "string") return null;
  let s = v.trim();
  let neg = false;
  if (s.startsWith("(") && s.endsWith(")")) { neg = true; s = s.slice(1, -1).trim(); }
  else if (s.startsWith("-")) { neg = true; s = s.slice(1).trim(); }
  if (!BODY.test(s)) return null;
  const n = Number(s.replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  return neg ? -n + 0 : n + 0; // +0: -0 을 0 으로
}

/**
 * 사람이 적은 숫자(인트라넷 금액·손으로 넣는 칸): 끝의 단위 하나(기본 「원」, 칸에 따라 「%」·「년」·「점」)와 공백을 떼고 parseAmount.
 * 빈 칸·못 읽으면 null. 단위는 끝에 한 번만 뗀다(「1,000원원」·「1,0원00」은 못 읽음).
 */
export function parseLooseAmount(v, units = ["원"]) {
  if (typeof v !== "string") return parseAmount(v);
  let s = v.trim();
  const u = units.find((x) => s.endsWith(x));
  if (u) s = s.slice(0, -u.length).trim();
  return s === "" ? null : parseAmount(s);
}
