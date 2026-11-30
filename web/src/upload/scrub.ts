// 개인정보 거르기. 확장(extension/src/lib.js)의 scrub 과 같은 규칙이다. 한쪽을 바꾸면 다른 쪽도 같이 바꾼다.

// 칸 이름이 이렇게 생기면 칸째 버린다.
const DROP_KEY = /(passw|^pw_|token|secret|^tel_|^cel_|phone|mobile|email|^em_|^zip|addr|^add_|account_no|acnum|bnkacct|card_no|no_card|ftnumber|profile_url|^ip_|social|jumin|no_res|연락처|전화|휴대|핸드폰|이메일|메일|주소|계좌|카드|주민|비밀번호)/i;
// 앞 6자리가 실제 생년월일(월 01~12, 일 01~31)일 때만 주민번호로 본다.
const RRN = /(?<!\d)(\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))\s*[-‐‑–—.]?\s*([1-8])\d{6}(?!\d)/g;

export const isPersonalKey = (k: string) => DROP_KEY.test(k);

/** 값 하나: 주민번호 모양이면 뒷자리를 가린다. */
export function maskValue(v: unknown): unknown {
  if (typeof v === "number" && Number.isInteger(v) && String(v).length === 13) {
    const t = String(v).replace(RRN, "$1-$2******");
    return t === String(v) ? v : t;
  }
  return typeof v === "string" ? v.replace(RRN, "$1-$2******") : v;
}

/** 줄 하나: 개인정보 칸은 버리고 나머지 값은 가린다. */
export function scrubRow(r: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(r).filter(([k]) => !isPersonalKey(k)).map(([k, v]) => [k, maskValue(v)]));
}
