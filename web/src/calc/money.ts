// 금액 읽기. 원천은 server/amount.mjs 한 곳(서버·확장도 같은 파일을 쓴다). 못 읽는 값은 null — 절대 0 으로 채우지 않는다.
import { parseAmount, parseLooseAmount } from "../../../server/amount.mjs";
export { parseAmount, parseLooseAmount };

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
export const signedEok = (n: Amount): string => { const t = eok(n); return ok(n) && t !== "0" && n > 0 ? `+${t}` : t; };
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
export const cnt = (n: Amount, digits?: number, empty = "—"): string => {
  if (!ok(n)) return empty;
  const t = digits === undefined ? Math.abs(n).toLocaleString("ko-KR") : Math.abs(n).toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return (n < 0 && /[1-9]/.test(t) ? "−" : "") + t;   // 음수는 빼기 기호(amt 와 같게), 반올림해 0 이면 부호 없음
};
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
export const pctPt = (p: Amount, digits = 1, empty = "—"): string => (ok(p) ? `${fixP(p, digits, false)}%` : empty);
/** 비율(0.123) → 「12.3%」. 자릿수 고정(표·보고). */
export const pct = (r: Amount, digits = 1, empty = "—"): string => (ok(r) ? pctPt(r * 100, digits) : empty);
/** 글 속 비율: 끝 0 없이 「12%」·「9.9%」(세율 등은 pctT(r, 4)). */
export const pctT = (r: Amount, digits = 1, empty = "—"): string => (ok(r) ? pctPtT(r * 100, digits) : empty);
/** 이미 % 단위인 값(사용자가 넣은 목표·지분·증가율)을 글 속 꼴로: 끝 0 없이 「12%」. ÷100 했다가 pctT 로 되돌리지 않는다. */
export const pctPtT = (p: Amount, digits = 1, empty = "—"): string => (ok(p) ? `${fixP(p, digits, true)}%` : empty);
/** 부호 붙은 % 단위 차이: 「+1.2%」·「−1.2%」, 반올림해 0 이면 부호 없음. */
export const signedPctPt = (p: Amount, digits = 1, empty = "—"): string => {
  if (!ok(p)) return empty;
  const t = pctPt(p, digits);
  return p > 0 && /[1-9]/.test(t) ? `+${t}` : t;
};
/** 부호 붙은 비율 차이(0.012 → 「+1.2%」). */
export const signedPct = (r: Amount, digits = 1, empty = "—"): string => (ok(r) ? signedPctPt(r * 100, digits) : empty);

/** 합계 글자: 읽은 금액만 더하고, 못 읽은 값(null)은 「모름 N건」으로 붙인다(0으로 세지 않음, 사용자 카드 Q3 2026-12-23). */
export const sumWithUnknown = (vals: readonly (number | null)[], fmt: (n: number) => string = (n) => amt(n)): string => {
  const known = vals.filter((v): v is number => v !== null && Number.isFinite(v));
  return fmt(known.reduce((a, v) => a + v, 0)) + unknownNote(vals.length - known.length);
};
/** 합계 뒤에 붙이는 「 · 모름 N건」(N=0이면 빈 글자). 못 읽은 금액 건수만 아는 곳(프로젝트 요청 등)도 이것을 쓴다. */
export const unknownNote = (n: number): string => (n ? ` · 모름 ${cnt(n)}건` : "");

/** 걸린 줄에서 「걸린 금액」으로 볼 칸: 차이·없는 몫을 적은 칸, 없으면 첫 금액 칸(「(원)」으로 끝나는 이름). 점검 표와 할 일이 함께 쓴다. */
export const hitWonHead = (heads: readonly string[]): string | undefined => {
  const won = heads.filter((h) => h.endsWith("(원)"));
  return won.find((h) => /차이|없는|마이너스|남은/.test(h)) ?? won[0];
};
