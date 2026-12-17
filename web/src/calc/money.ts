// 금액 읽기. 못 읽는 값은 null 로 돌려준다 — 절대 0 으로 채우지 않는다.

const BODY = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?$/;

/**
 * 숫자 또는 금액 글자를 읽는다.
 * 허용: 1000, "360,100,000", "(1,000)" = -1000, "-1,000", 앞뒤·부호 옆 공백.
 * 쉼표는 세 자리마다만 허용("1,00" 은 못 읽음). 그 밖은 null.
 */
export function parseAmount(v: unknown): number | null {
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

export const isBlank = (v: unknown) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");

/**
 * 차변·대변 한 쌍 읽기(분개장 mn_bungae1/2, 시산표 llp/rrp).
 * 가정: 한 줄은 보통 한쪽에만 금액이 있으므로, 한쪽이 비고 다른 쪽이 읽히면 빈 쪽은 0.
 * 둘 다 비었거나, 비지 않았는데 못 읽는 값이 있으면 error.
 */
export function readPair(debitRaw: unknown, creditRaw: unknown): { debit: number; credit: number } | { error: string } {
  const db = isBlank(debitRaw), cb = isBlank(creditRaw);
  if (db && cb) return { error: "금액이 둘 다 비어 있음" };
  const debit = db ? 0 : parseAmount(debitRaw);
  const credit = cb ? 0 : parseAmount(creditRaw);
  if (debit === null) return { error: `차변 금액을 읽을 수 없음: ${String(debitRaw)}` };
  if (credit === null) return { error: `대변 금액을 읽을 수 없음: ${String(creditRaw)}` };
  return { debit, credit };
}

/** 인트라넷 금액: 끝의 '원'과 공백을 떼고 parseAmount. 못 읽으면 null. */
export function parseLooseAmount(v: unknown): number | null {
  if (typeof v !== "string") return parseAmount(v);
  const s = v.trim().replace(/\s*원$/, "").trim();
  return s === "" ? null : parseAmount(s);
}

/** 비율 '12.5%' → 12.5. 못 읽으면 null. */
export function parsePercent(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/\s*%$/, "").replace(/^-\s+/, "-");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Number(s) + 0;
}

// ── 금액 꼴 하나(사용 편의성 3-나, 2026-12-17). 화면·보고·근거 글이 모두 이것만 쓴다(moneyFormat.standard.test 가 막음).
//    표 칸 = amt(숫자만, 원 단위), 글 = wonT(「N원」), 증감 = signedAmt(「+·−」), 요약·카드 = eok(「억·만」).
type Amount = number | null | undefined;
const ok = (n: Amount): n is number => typeof n === "number" && Number.isFinite(n);

/** 표 칸 금액: 원 단위 반올림, 쉼표, 음수는 「−」(빼기 기호), −0 은 「0」. 값이 없으면 empty. */
export const amt = (n: Amount, empty = "—"): string => {
  if (!ok(n)) return empty;
  const r = Math.round(n);
  return (r < 0 ? "−" : "") + Math.abs(r).toLocaleString("ko-KR");
};
/** 글 속 금액: 「98,000원」. */
export const wonT = (n: Amount, empty = "—"): string => (ok(n) ? `${amt(n)}원` : empty);
/** 증감: 「+1,200」·「−1,200」, 0 은 「0」. */
export const signedAmt = (n: Amount, empty = "—"): string => (!ok(n) ? empty : Math.round(n) > 0 ? `+${amt(n)}` : amt(n));
/** 요약·카드 금액: 「4억 4,770만」·「8,410만」·「0」. 만 원 아래는 반올림(1만 원 미만은 「N원」). */
export const eok = (n: Amount, empty = "—"): string => {
  if (!ok(n)) return empty;
  const a = Math.abs(n), s = n < 0 ? "−" : "";
  if (a > 0 && a < 1e4) return `${s}${amt(a)}원`;
  const r = Math.round(a / 1e4), e = Math.floor(r / 1e4), m = r % 1e4;
  if (!e && !m) return "0";
  return s + [e ? `${e.toLocaleString("ko-KR")}억` : "", m ? `${m.toLocaleString("ko-KR")}만` : ""].filter(Boolean).join(" ");
};
/** 글 속 요약 금액: 「4억 4,770만원」. 만 원 미만은 eok 가 이미 「N원」이라 한 번만 붙인다. */
export const eokT = (n: number): string => { const t = eok(n); return t === "—" || t.endsWith("원") ? t : `${t}원`; };
/** 부호 붙은 글 금액: 「+3,000원」·「−3,000원」·「0원」. */
export const signedWonT = (n: Amount, empty = "—"): string => (ok(n) ? `${signedAmt(n)}원` : empty);
/** 부호 붙은 요약: 「+1억 2,000만」·「−8,410만」·「0」(0 은 부호 없음, signedAmt 와 같게). */
export const signedEok = (n: number): string => { const t = eok(n); return ok(n) && t !== "0" && n > 0 ? `+${t}` : t; };
/** 부호 붙은 글 속 요약: 「+1억 2,000만원」. */
export const signedEokT = (n: number): string => { const t = signedEok(n); return t === "—" || t.endsWith("원") ? t : `${t}원`; };
/** 차트 축·끝 이름표 짧은 꼴: 「4.2억」·「15억」·「3,500만」·「900」. d = 억 소수 자리, "만" = 만 단위로만. */
export const eokAxis = (v: number, d?: number | "만"): string => {
  const a = Math.abs(v), s = v < 0 ? "−" : "";
  if (d === "만") return `${s}${amt(a / 1e4)}만`;
  if (a >= 1e8) return `${s}${+(a / 1e8).toFixed(d ?? (a >= 1e9 ? 0 : 1))}억`;
  if (a >= 1e4) return `${s}${amt(a / 1e4)}만`;
  return `${s}${amt(a)}`;
};
/** 건수·행 수·인원 꼴(금액 아님): 「12,345」, 자릿수를 주면 소수 그만큼(「3.50」). 쉼표 꼴은 이 파일 한 곳에서만 만든다. */
export const cnt = (n: Amount, digits?: number, empty = "—"): string =>
  !ok(n) ? empty : digits === undefined ? n.toLocaleString("ko-KR") : n.toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** 단위 붙은 수량(업무일지 등): 단위가 「원」이면 금액 꼴(wonT), 아니면 「12,345개」. */
export const withUnit = (n: Amount, unit: string, empty = "—"): string => (!ok(n) ? empty : unit === "원" ? wonT(n) : `${cnt(n)}${unit}`);
/** 정확해야 하는 경계 금액(세율 구간 등): 억 단위로 딱 떨어지면 「2억」, 아니면 원 단위까지 「200,000,001원」. */
export const eokExact = (n: number): string => (n % 1e8 === 0 ? eok(n) : wonT(n));

// ── 비율 꼴 하나(사용 편의성 3-라, 2026-12-17). 손으로 「…%」를 만들지 않는다(moneyFormat.standard.test 가 막음).
//    값은 비율(0.123)로 받는다. 이미 % 단위인 값(12.3, 사용자가 넣은 목표 등)만 pctPt·signedPctPt.
const fixP = (p: number, digits: number, trim: boolean): string => {
  const t = Math.abs(p).toLocaleString("ko-KR", { minimumFractionDigits: trim ? 0 : digits, maximumFractionDigits: digits });
  return (p < 0 && /[1-9]/.test(t) ? "−" : "") + t;
};
/** % 단위 값(12.3) → 「12.3%」. 자릿수 고정(표·보고). */
export const pctPt = (p: Amount, digits = 1, empty = "–"): string => (ok(p) ? `${fixP(p, digits, false)}%` : empty);
/** 비율(0.123) → 「12.3%」. 자릿수 고정(표·보고). */
export const pct = (r: Amount, digits = 1, empty = "–"): string => (ok(r) ? pctPt(r * 100, digits) : empty);
/** 글 속 비율: 끝 0 없이 「12%」·「9.9%」(세율 등은 pctT(r, 4)). */
export const pctT = (r: Amount, digits = 1, empty = "–"): string => (ok(r) ? pctPtT(r * 100, digits) : empty);
/** 이미 % 단위인 값(사용자가 넣은 목표·지분·증가율)을 글 속 꼴로: 끝 0 없이 「12%」. ÷100 했다가 pctT 로 되돌리지 않는다. */
export const pctPtT = (p: Amount, digits = 1, empty = "–"): string => (ok(p) ? `${fixP(p, digits, true)}%` : empty);
/** 부호 붙은 % 단위 차이: 「+1.2%」·「−1.2%」, 반올림해 0 이면 부호 없음. */
export const signedPctPt = (p: Amount, digits = 1, empty = "–"): string => {
  if (!ok(p)) return empty;
  const t = pctPt(p, digits);
  return p > 0 && /[1-9]/.test(t) ? `+${t}` : t;
};
/** 부호 붙은 비율 차이(0.012 → 「+1.2%」). */
export const signedPct = (r: Amount, digits = 1, empty = "–"): string => (ok(r) ? signedPctPt(r * 100, digits) : empty);
