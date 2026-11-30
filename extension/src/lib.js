// 확장에서 쓰는 순수 함수(시험 가능). 화면·저장소에 손대지 않는다.

/** 모으는 자료 종류. 위하고는 응답 주소, 인트라넷은 쪽 주소로 알아본다. */
export const SOURCES = {
  wehago_journal: { label: "위하고 분개장", re: /\/smarta\/sabk0113\/?(\?|$)/ },
  wehago_plan: { label: "위하고 자금계획(목록)", re: /\/smarta\/safm0102\/?(\?|$)/ },
  wehago_plan_detail: { label: "위하고 자금계획(상세)", re: /\/smarta\/safm0102\/detail\/?(\?|$)/ },
  intranet_projects: { label: "인트라넷 프로젝트 목록", re: /^\/project\/index(\/\d+)?\/?$/ },
  intranet_payments: { label: "인트라넷 지급 요청", re: /^\/payment\/index(\/\d+)?\/?$/ },
};

const pick = (keys, s) => keys.find((k) => SOURCES[k].re.test(s)) ?? null;
export const wehagoSourceOf = (url) => pick(["wehago_journal", "wehago_plan_detail", "wehago_plan"], String(url));
export const intranetSourceOf = (pathname) => pick(["intranet_projects", "intranet_payments"], pathname);

// 개인정보·비밀값은 저장하지 않는다. 칸 이름으로 버리고, 주민번호 모양 글자는 어디에 있든 뒷자리를 가린다.
const DROP_KEY = /(passw|^pw_|token|secret|^tel_|^cel_|phone|mobile|email|^em_|^zip|addr|^add_|account_no|acnum|bnkacct|card_no|no_card|ftnumber|profile_url|^ip_|social|jumin|no_res|연락처|전화|휴대|핸드폰|이메일|메일|주소|계좌|카드|주민|비밀번호)/i;
// 앞 6자리가 실제 생년월일(월 01~12, 일 01~31)일 때만 주민번호로 본다.
const RRN = /(?<!\d)(\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01]))\s*[-‐‑–—.]?\s*([1-8])\d{6}(?!\d)/g;

export function scrub(v) {
  if (Array.isArray(v)) return v.map(scrub);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).filter(([k]) => !DROP_KEY.test(k)).map(([k, x]) => [k, scrub(x)]));
  }
  if (typeof v === "number" && Number.isInteger(v) && String(v).length === 13) {
    const t = String(v).replace(RRN, "$1-$2******");
    return t === String(v) ? v : t;
  }
  return typeof v === "string" ? v.replace(RRN, "$1-$2******") : v;
}

/** 요청 본문(문자열·URLSearchParams·FormData) → 쿼리 글자. 그 밖(파일 등)은 빈 글자. */
export function bodyText(body) {
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (typeof FormData !== "undefined" && body instanceof FormData) {
    const p = new URLSearchParams();
    for (const [k, v] of body) if (typeof v === "string") p.append(k, v);
    return p.toString();
  }
  return "";
}

const SESSION_KEY = /(token|sess|^sid$|csrf|auth|^key$|api_?key|sign|^_)/i;

/** 인트라넷 쪽 열쇠: 쪽 번호 + 검색 조건(세션 값은 뺌), 이름순. */
export function intranetKey(pathname, search) {
  const p = new URLSearchParams(search);
  const page = p.get("page") || String(pathname).match(/\/(\d+)\/?$/)?.[1] || "1";
  const rest = [...p].filter(([k]) => k !== "page" && !SESSION_KEY.test(k)).sort(([a], [b]) => a.localeCompare(b));
  return [`page=${page}`, ...rest.map(([k, v]) => `${k}=${v}`)].join("&");
}

/** 위하고 응답 글 → 줄 목록. {data:[...]} 또는 [...] 모양만 받는다. */
export function wehagoRows(text) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const rows = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : null;
  if (!rows) return null;
  return rows.filter((r) => r && typeof r === "object" && !Array.isArray(r)).map(scrub);
}

/** 위하고 요청에서 기간·날짜만 뽑아 같은 조회를 알아보는 열쇠로 쓴다(세션·서명 값은 버림). */
export function wehagoKey(url, body) {
  const keep = ["start_date", "end_date", "gisu", "date", "cd_fitem"];
  const got = new Map();
  const fromJson = (t) => {
    try {
      const j = JSON.parse(t);
      if (!j || typeof j !== "object" || Array.isArray(j)) return null;
      return new URLSearchParams(Object.entries(j).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => [k, String(v)]));
    } catch { return null; }
  };
  for (const src of [typeof body === "string" ? body : "", String(url).split("?")[1] || ""]) {
    const p = (src.trim().startsWith("{") && fromJson(src)) || new URLSearchParams(src);
    for (const k of keep) if (p.has(k) && !got.has(k)) got.set(k, p.get(k));
  }
  return [...got].map(([k, v]) => `${k}=${v}`).join("&") || "전체";
}

const TOTAL = /^(합계|총계|소계|total)$/i;

/** 표(머리글 + 줄의 칸 글자) → 줄 객체 목록. 빈 줄·합계 줄은 버린다. 겹친 머리글엔 _2, _3, 빈 머리글엔 칸N. */
export function tableRows(header, body) {
  const seen = {};
  const names = header.map((h, i) => {
    const base = (h || "").trim() || `칸${i + 1}`;
    seen[base] = (seen[base] || 0) + 1;
    return seen[base] === 1 ? base : `${base}_${seen[base]}`;
  });
  return body
    .map((cells) => cells.map((c) => (c || "").replace(/\s+/g, " ").trim()))
    .filter((vals) => vals.some(Boolean) && !vals.some((v) => TOTAL.test(v)))
    .map((vals) => scrub(Object.fromEntries(names.map((n, i) => [n, vals[i] ?? ""]))));
}

/** 조회 요청 글자(쿼리·JSON·주소)의 start_date·end_date 값만 바꾼다. 「지금 모으기」의 분개장 조회에만 쓴다(사용자 결정 2026-11-30). */
export function setRange(text, start, end) {
  return String(text)
    .replace(/(["']?start_date["']?\s*[:=]\s*["']?)\d{8}/, `$1${start}`)
    .replace(/(["']?end_date["']?\s*[:=]\s*["']?)\d{8}/, `$1${end}`);
}
