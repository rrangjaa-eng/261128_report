// 개인정보 거르기 한 곳: 화면(올린 파일·백업)과 확장(extension/src/lib.js 가 다시 내보냄)이 이 scrub 하나를 쓴다(중복 계산 묶음 11).

// 칸 이름이 이렇게 생기면 칸째 버린다.
const DROP_KEY = /(passw|^pw_|token|secret|^tel_|^cel_|phone|mobile|email|^em_|^zip|addr|^add_|account_no|acnum|bnkacct|card_no|no_card|ftnumber|profile_url|^ip_|social|jumin|no_res|연락처|전화|휴대|핸드폰|이메일|메일|주소|계좌|카드|주민|비밀번호)/i;
// 이름 끝에 붙은 계좌번호(밑줄 뒤 10자리 넘는 숫자, 예: "가은행대출_보증기관_123456789012")는 지운다. 날짜 같은 8자리는 둔다.
const ACCT_TAIL = /_(?:\d[-‐‑–—]?){9,}\d(?!\d)/g;
// 앞 6자리가 실제 생년월일(월 01~12, 일 01~31)일 때만 주민번호로 본다.
const RRN = /(?<!\d)(\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))\s*[-‐‑–—.]?\s*([1-8])\d{6}(?!\d)/g;

export const isPersonalKey = (k: string) => DROP_KEY.test(k);

/** 값 하나: 주민번호 모양이면 뒷자리를 가리고, 이름 끝에 붙은 계좌번호는 지운다. */
export function maskValue(v: unknown): unknown {
  if (typeof v === "number" && Number.isInteger(v) && String(v).length === 13) {
    const t = String(v).replace(RRN, "$1-$2******");
    return t === String(v) ? v : t;
  }
  return typeof v === "string" ? v.replace(RRN, "$1-$2******").replace(ACCT_TAIL, "") : v;
}

/** 값 전체(안쪽 칸·목록까지): 개인정보 칸은 버리고 나머지 값은 가린다. */
export function scrub(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).filter(([k]) => !isPersonalKey(k)).map(([k, x]) => [k, scrub(x)]));
  return maskValue(v);
}

/** 줄 하나(= scrub). */
export const scrubRow = (r: Record<string, unknown>): Record<string, unknown> => scrub(r) as Record<string, unknown>;
