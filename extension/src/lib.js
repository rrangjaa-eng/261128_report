// 확장에서 쓰는 순수 함수(시험 가능). 화면·저장소에 손대지 않는다.

/** 모으는 자료 종류. 위하고는 응답 주소, 인트라넷은 쪽 주소로 알아본다. */
export const SOURCES = {
  wehago_journal: { label: "위하고 분개장", re: /\/smarta\/sabk0113\/?(\?|$)/ },
  wehago_plan: { label: "위하고 자금계획(목록)", re: /\/smarta\/safm0102\/?(\?|$)/ },
  wehago_plan_detail: { label: "위하고 자금계획(상세)", re: /\/smarta\/safm0102\/detail\/?(\?|$)/ },
  // 0.4.0: 응답 주소 규칙은 실제 위하고에서 쓰던 예전 확장(NEED)과 같다. 시산표 /sacl0104/account, 차입금 /safm0109, 초기이월 /sabm0109/bsflist(_01 등)
  wehago_trial_balance: { label: "위하고 합계잔액시산표", re: /\/smarta\/sacl0104\/account\/?(\?|$)/ },
  wehago_loans: { label: "위하고 차입금현황", re: /\/smarta\/safm0109\/?(\?|$)/ },
  wehago_opening: { label: "위하고 거래처별초기이월", re: /\/smarta\/sabm0109\/bsflist[^/?]*\/?(\?|$)/ },
  intranet_projects: { label: "인트라넷 프로젝트 목록", re: /^\/project\/index(\/\d+)?\/?$/ },
  intranet_payments: { label: "인트라넷 지급 요청", re: /^\/payment\/index(\/\d+)?\/?$/ },
};

const pick = (keys, s) => keys.find((k) => SOURCES[k].re.test(s)) ?? null;
export const wehagoSourceOf = (url) => pick(["wehago_journal", "wehago_plan_detail", "wehago_plan", "wehago_trial_balance", "wehago_loans", "wehago_opening"], String(url));
export const intranetSourceOf = (pathname) => pick(["intranet_projects", "intranet_payments"], pathname);

// 개인정보·비밀값은 저장하지 않는다. 칸 이름으로 버리고, 주민번호 모양 글자는 어디에 있든 뒷자리를 가린다.
const DROP_KEY = /(passw|^pw_|token|secret|^tel_|^cel_|phone|mobile|email|^em_|^zip|addr|^add_|account_no|acnum|bnkacct|card_no|no_card|ftnumber|profile_url|^ip_|social|jumin|no_res|연락처|전화|휴대|핸드폰|이메일|메일|주소|계좌|카드|주민|비밀번호)/i;
// 앞 6자리가 실제 생년월일(월 01~12, 일 01~31)일 때만 주민번호로 본다.
// 이름 끝에 붙은 계좌번호(밑줄 뒤 10자리 넘는 숫자, 예: "신한대출_기술보증기금_987654321098")는 지운다. 날짜 같은 8자리는 둔다.
const ACCT_TAIL = /_(?:\d[-‐‑–—]?){9,}\d(?!\d)/g;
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
  return typeof v === "string" ? v.replace(RRN, "$1-$2******").replace(ACCT_TAIL, "") : v;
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

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
/** {data:{...}} 로 싸여 왔으면 안쪽, 아니면 그대로. */
const inner = (j) => (isObj(j) && isObj(j.data) ? j.data : j);
// 줄이 든 칸: 시산표 main_rows(계정 줄), 차입금현황 group01(대출 줄). 예전 확장·프로그램이 읽던 칸과 같다.
const ROWS_FIELD = { wehago_trial_balance: "main_rows", wehago_loans: "group01" };

/** 위하고 응답 글 → 줄 목록. {data:[...]} 또는 [...] 모양(시산표·차입금은 그 칸)만 받는다. */
export function wehagoRows(text, source) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  const field = ROWS_FIELD[source];
  const rows = field ? (Array.isArray(inner(j)?.[field]) ? inner(j)[field] : null)
    : Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : null;
  if (!rows) return null;
  return rows.filter((r) => r && typeof r === "object" && !Array.isArray(r)).map(scrub);
}

const TOTAL_KEY = /^(tot|total|totalcount|total_count|totcnt|tot_cnt|totalcnt|total_cnt|cnt_total)$/i;

/** 화면이 알려 주는 전체 건수(응답에 있으면). 없으면 null. */
export function wehagoTotal(text) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  for (const o of [j, inner(j)]) {
    if (!isObj(o)) continue;
    for (const [k, v] of Object.entries(o)) {
      if (!TOTAL_KEY.test(k)) continue;
      const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? +v : NaN;
      if (Number.isInteger(n) && n >= 0) return n;
    }
  }
  return null;
}

/** 요청 글자(쿼리·JSON)와 주소 쿼리의 [이름, 값] (본문 먼저). */
function reqParams(url, body) {
  const out = [];
  const fromJson = (t) => {
    try {
      const j = JSON.parse(t);
      if (!isObj(j)) return null;
      return new URLSearchParams(Object.entries(j).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => [k, String(v)]));
    } catch { return null; }
  };
  for (const src of [typeof body === "string" ? body : "", String(url).split("?")[1] || ""]) {
    const p = (src.trim().startsWith("{") && fromJson(src)) || new URLSearchParams(src);
    out.push(...p);
  }
  return out;
}

const DATE_NAME = /(date|^da_|^dt_|ym|month|year|^yy)/i;
/** 날짜 값(4·6·8자리)만 남긴 열쇠. 세션 값은 버린다. */
function dateKey(url, body) {
  const got = new Map();
  for (const [k, v] of reqParams(url, body)) {
    if (DATE_NAME.test(k) && !SESSION_KEY.test(k) && /^(\d{4}|\d{6}|\d{8})$/.test(v) && !got.has(k)) got.set(k, v);
  }
  return [...got].map(([k, v]) => `${k}=${v}`).join("&") || "전체";
}

/** 받은 응답의 열쇠. 시산표는 조회 날짜(기준일을 알려고), 초기이월은 응답 주소 끝(bsflist_01 등)까지. */
export function captureKey(source, url, body) {
  if (source === "wehago_trial_balance") return dateKey(url, body);
  const base = wehagoKey(url, body);
  if (source === "wehago_opening") {
    const tail = String(url).split("?")[0].replace(/\/+$/, "").split("/").pop();
    return base === "전체" ? tail : `${tail}&${base}`;
  }
  return base;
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
export function tableRows(header, body, extras = []) {
  const seen = {};
  const names = header.map((h, i) => {
    const base = (h || "").trim() || `칸${i + 1}`;
    seen[base] = (seen[base] || 0) + 1;
    return seen[base] === 1 ? base : `${base}_${seen[base]}`;
  });
  // extras[i]: 그 줄에 붙일 칸(링크 속 고유번호 등). 표 머리글과 이름이 겹치면 표 글자를 남긴다.
  return body
    .map((cells, i) => [cells.map((c) => (c || "").replace(/\s+/g, " ").trim()), extras[i] || {}])
    .filter(([vals]) => vals.some(Boolean) && !vals.some((v) => TOTAL.test(v)))
    .map(([vals, ex]) => scrub({ ...ex, ...Object.fromEntries(names.map((n, i) => [n, vals[i] ?? ""])) }));
}

// 인트라넷 줄 안의 링크·onclick 에 든 고유번호(표 글자에는 안 보임). 예전 프로그램(ceo_report/intranet.py)이 실제 인트라넷에서 쓰던 모양:
//   프로젝트 목록: /project/payment?pro_num=N   지급 요청 목록: /preview/paymentwrite?pro_num=N&quo_num=N[,N]&cmd=check
// pro_num = 인트라넷 프로젝트 고유번호(지급 요청 ↔ 프로젝트를 행사명 글자 없이 잇는 키), quo_num = 견적 줄 번호.
const PRO_NUM = /[?&](?:amp;)?pro_num=(\d{1,9})(?!\d)/;
const QUO_NUM = /[?&](?:amp;)?quo_num=(\d{1,9}(?:,\d{1,9}){0,49})(?![\d,])/;

/** 한 줄의 링크·onclick 글자 목록 → { pro_num, quo_num } (없으면 빈 글자). 프로젝트 쪽은 /project/payment 링크, 지급 쪽은 /preview/paymentwrite 링크만 본다. */
export function rowIds(kind, refs) {
  const path = kind === "project" ? "/project/payment" : "/preview/paymentwrite";
  let pro = "", quo = "";
  for (const raw of refs || []) {
    let t = String(raw || "");
    try { t = decodeURIComponent(t); } catch { /* 그대로 */ }
    if (!t.includes(path)) continue;
    const p = PRO_NUM.exec(t)?.[1] || "";
    if (!p) continue;
    if (pro && pro !== p) return { pro_num: "", quo_num: "", 고유번호확인: `한 줄에 서로 다른 pro_num(${pro}, ${p})` };
    pro = p;
    if (kind === "payment") quo = QUO_NUM.exec(t)?.[1] || quo;
  }
  return kind === "payment" ? { pro_num: pro, quo_num: quo } : { pro_num: pro };
}

/** 조회 요청 글자(쿼리·JSON·주소)의 start_date·end_date 값만 바꾼다. 「지금 모으기」의 분개장 조회에만 쓴다(사용자 결정 2026-11-30). */
export function setRange(text, start, end) {
  return String(text)
    .replace(/(["']?start_date["']?\s*[:=]\s*["']?)\d{8}/, `$1${start}`)
    .replace(/(["']?end_date["']?\s*[:=]\s*["']?)\d{8}/, `$1${end}`);
}
