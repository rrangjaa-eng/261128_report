// 신한은행 대량이체 양식의 은행 코드와 칸 길이. 옛 프로그램(CEO_REPORT ceo_report/transfer.py)과 같은 양식:
// 시트 '입력정보', 머리글 9칸, 은행은 3자리 코드, 칸마다 CP949 바이트 한도.

export const SHEET = "입력정보";
export const HEADER = ["*입금은행", "*입금계좌", "고객관리성명", "*입금액", "출금통장표시내용", "입금통장표시내용", "입금인코드", "비고", "업체사용key"];
export const MAX_BYTES = { account: 16, holder: 20, amount: 15 } as const;

export const BANK_CODES: Record<string, string> = {
  신한: "088", 경남: "039", 광주: "034", 국민: "004", 기업: "003", "지역농·축협": "012", 도이치: "055", 부산: "032",
  KDB산업: "002", 저축: "050", 새마을금고: "045", 수협: "007", 회원수협: "030", 신협: "048", 한국씨티: "027",
  아이엠뱅크: "031", 우리: "020", 우체국: "071", 전북: "037", 제주: "035", 하나: "081", 케이뱅크: "089",
  카카오뱅크: "090", 중국공상: "062", 비엔피파리바: "061", "BOA(BANKOFAMERICA)": "060", HSBC: "054", JP모건체이스: "057",
  SC제일: "023", 산림조합: "064", 중국건설: "067", IBK투자증권: "225", 농협: "011", 유안타증권: "209", KB증권: "218",
  미래에셋증권: "238", 삼성증권: "240", 한국투자증권: "243", NH투자증권: "247", 아이엠증권: "262", 현대차증권: "263",
  한화투자증권: "269", 하나증권: "270", 신한투자증권: "278", 메리츠증권: "287", 유진투자증권: "280", 신영증권: "291",
  대신증권: "267", DB금융투자: "279", 부국증권: "290", 엘에스증권주식회사: "265", 메리츠종합금융증권: "268",
  케이프투자증권: "292", 키움증권: "264", 우리투자증권: "294", 다올투자증권: "227", BNK투자증권: "224",
  카카오페이증권: "288", 상상인증권: "221", 토스증권: "271", 중국은행: "063", 토스뱅크: "092", 교보증권: "261",
  에스케이증권: "266", NH농협증권: "289",
};

const ALIASES: Record<string, string> = {
  NH농협: "농협", 농협중앙회: "농협", 단위농협: "지역농·축협", 축협: "지역농·축협", KB국민: "국민", IBK기업: "기업",
  KEB하나: "하나", SC: "SC제일", 제일: "SC제일", 스탠다드차타드: "SC제일", 씨티: "한국씨티",
  시티: "한국씨티", 산업: "KDB산업", KDB: "KDB산업", 대구: "아이엠뱅크", IM뱅크: "아이엠뱅크", 아이엠: "아이엠뱅크",
  카카오: "카카오뱅크", 케이: "케이뱅크", K뱅크: "케이뱅크", 토스: "토스뱅크", 새마을: "새마을금고",
  MG새마을금고: "새마을금고", 신용협동조합: "신협", 우정사업본부: "우체국", 우체국예금보험: "우체국",
  // 이체 이력·통장에 흔히 적히는 꼴(2026-12-23). 「수협중앙회」는 수협·회원수협 둘 다일 수 있어 넣지 않는다.
  BNK부산: "부산", BNK경남: "경남", JB전북: "전북", KJB광주: "광주", SH수협: "수협", KB: "국민", IBK: "기업", 외환: "하나",
  지역농협: "지역농·축협", "농·축협": "지역농·축협", "농협(단위)": "지역농·축협", "IM뱅크(대구)": "아이엠뱅크", 카뱅: "카카오뱅크",
  MG: "새마을금고", 새마을금고중앙회: "새마을금고", 신협중앙회: "신협", 산림조합중앙회: "산림조합", 우체국예금: "우체국",
  BOA: "BOA(BANKOFAMERICA)", 뱅크오브아메리카: "BOA(BANKOFAMERICA)", SK증권: "에스케이증권", IBK증권: "IBK투자증권",
};

/** 은행 이름 견주는 꼴: 전각·풀어 쓴 한글을 보통 글자로, 띄어쓰기·괄호·가운뎃점·보이지 않는 글자·끝의 쉼표나 마침표를 빼고 대문자로.
 *  그 밖의 기호(「/」「?」 등)는 남긴다: 은행이 둘 적혔거나 확실하지 않은 이름일 수 있다. */
const norm = (t: string) => t.replace(/[·ㆍ‧・]/g, "").normalize("NFKC").replace(/[\s()\p{Cc}\p{Cf}]/gu, "").replace(/[,.]+$/, "").toUpperCase();
const CODES = new Map(Object.entries(BANK_CODES).map(([k, v]) => [norm(k), v]));
const ALIAS = new Map(Object.entries(ALIASES).map(([k, v]) => [norm(k), norm(v)]));
const KNOWN = new Set(Object.values(BANK_CODES));

/** 은행 이름(또는 3자리 코드) → 3자리 코드. 못 찾으면 null(짐작하지 않는다). */
export function bankCode(name: unknown): string | null {
  const v = String(name ?? "").trim();
  if (/^\d{3}$/.test(v)) return KNOWN.has(v) ? v : null;
  const k = norm(v);
  for (const key of [k, k.endsWith("은행") ? k.slice(0, -2) : ""]) {
    if (!key) continue;
    const hit = CODES.get(key) ?? CODES.get(ALIAS.get(key) ?? "");
    if (hit) return hit;
  }
  // 저축은행은 이름이 달라도 이체 코드가 하나. 기호로 이은 이름은 은행 둘일 수 있어 뺀다.
  return /^[\p{L}\p{N}]*저축은행$/u.test(k) && !/[·ㆍ‧・]/.test(v) ? BANK_CODES.저축! : null;
}

/** 모르는 은행 이름과 비슷한 목록 이름(고르라고 보이기만). 별칭도 보아 은행을 증권사보다 먼저 두고, 많으면 일부만 권하지 않고 빈 목록을 준다. */
export function bankNear(name: string): string[] {
  const k = norm(name).replace(/은행$/, "");
  if (k.length < 2) return [];
  const names = Object.keys(BANK_CODES), hit = names.filter((n) => k.includes(norm(n)));
  const byAlias = Object.entries(ALIASES).filter(([a]) => norm(a).includes(k)).map(([, n]) => n);
  const near = [...new Set([...byAlias, ...names.filter((n) => norm(n).includes(k) || hit.some((h) => norm(n).includes(norm(h))))])];
  return near.length <= 4 ? near : [];
}

/** CP949 바이트 수(ASCII 1, 그 밖 2). */
export const nbytes = (t: string) => [...t].reduce((n, c) => n + (c.charCodeAt(0) < 0x80 ? 1 : 2), 0);

/** 예금주로 쓸 수 있는 글자인가: ASCII 와 완성형 한글만(CP949 로 못 바꾸는 글자는 은행이 거절). */
export const holderCharsOk = (t: string) => /^[\x20-\x7e가-힣]+$/.test(t);
/** 계좌번호 숫자만. 띄어쓰기·줄표(긴 것도)·보이지 않는 글자를 빼고 전각 숫자는 보통 숫자로. 점은 「110.123.456789」처럼
 *  세 자리 이상으로 시작해 숫자 묶음을 둘 이상 이을 때만 구분 기호로 본다(점 하나·끝의 「.0」은 엑셀 소수점, 앞의 「1.」은 줄 번호일 수 있음).
 *  동그라미·위첨자 숫자는 계좌 숫자로 바꾸지 않는다. 그 밖의 글자는 남겨 acctNumberOk 가 막는다(숫자만 골라 읽지 않음).
 *  계좌 저장·파일 만들기·확인 필요 표시·자릿수 점검이 함께 쓴다. */
export const acctDigits = (t: string) => {
  const n = t.replace(/[０-９．]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[\s\p{Cc}\p{Cf}\p{Pd}\u2212]/gu, "");
  return /^\d{3,}(\.\d+){2,}$/.test(n) && !n.endsWith(".0") ? n.replace(/\./g, "") : n;
};
/** 이체 파일이 받는 계좌번호 꼴: 숫자만, 16자리 이하. */
export const acctNumberOk = (n: string) => /^\d+$/.test(n) && n.length <= MAX_BYTES.account;
/** 이체 파일이 받는 예금주: 한글·영문 글자만, 한글 10자(영문 20자) 이하. */
export const holderOk = (h: string) => holderCharsOk(h) && nbytes(h) <= MAX_BYTES.holder;

// 은행별로 쓰이는 계좌번호 자릿수(옛 번호·가상계좌 포함). 출처: 금융결제원 CMS 계좌번호체계를 옮긴 공개 자료
// (npm korean-account 0.5.1 registry, 2026-12-16 확인 — 코드는 가져오지 않고 자릿수만 옮김). 표에 없는 은행·증권사는 점검하지 않는다.
// 맞지 않으면 파일에서 빼지 않고 「확인 필요」만 표시한다(사용자 카드 2026-12-16).
export const ACCOUNT_LENGTHS: Record<string, number[]> = {
  "004": [10, 11, 12, 14], "088": [11, 12, 13, 14], "020": [11, 12, 13, 14], "081": [11, 12, 14], "011": [11, 12, 13, 14],
  "012": [13, 14], "003": [10, 11, 12, 14], "023": [11, 14], "027": [10, 11, 12, 13], "032": [12, 13], "039": [12, 13],
  "034": [12, 13], "037": [12, 13], "035": [10, 12], "031": [7, 8, 9, 10, 11, 12, 13, 14], "002": [11, 14], "007": [11, 12, 14],
  "030": [12], "048": [10, 11, 12, 13, 14], "045": [13], "071": [12, 13, 14], "050": [14], "064": [12, 13], "090": [13],
  "089": [10, 12, 13, 14], "092": [12], "055": [10], "057": [10], "054": [12], "061": [14], "060": [12, 14],
};

/** 계좌번호 자릿수가 그 은행에서 쓰이는 것인가. 표에 없는 은행이면 null(점검 안 함). */
export function accountLengthOk(bank: string, number: string): boolean | null {
  const lens = ACCOUNT_LENGTHS[bankCode(bank) ?? ""];
  return lens ? lens.includes(acctDigits(number).length) : null;
}
