// 확장에서 쓰는 순수 함수(시험 가능). 화면·저장소에 손대지 않는다.
import { parseAmount, parseLooseAmount } from "../../server/amount.mjs";
import { payDue } from "../../web/src/calc/payreq.ts";
import { scrub } from "../../web/src/upload/scrub.ts";
import { isObj } from "../../server/worklog.mjs";
import { stamp } from "../../server/source-merge.mjs";
import { seoulYear } from "./auto-lib.js";

/** 모으는 자료 종류. 위하고는 응답 주소, 인트라넷은 쪽 주소로 알아본다. */
export const SOURCES = {
  wehago_journal: { label: "위하고 분개장", re: /\/smarta\/sabk0113\/?(\?|$)/ },
  // 0.7.0: 작년 분개장. 응답 주소는 올해 분개장과 같아(sabk0113) 받는 쪽은 wehago_journal 로 알아보고, 「지금 모으기」가 이 이름으로 둔다.
  wehago_journal_prev: { label: "위하고 작년 분개장", re: /(?!)/ },
  wehago_plan: { label: "위하고 자금계획(목록)", re: /\/smarta\/safm0102\/?(\?|$)/ },
  wehago_plan_detail: { label: "위하고 자금계획(상세)", re: /\/smarta\/safm0102\/detail\/?(\?|$)/ },
  // 0.4.0: 응답 주소 규칙은 실제 위하고에서 쓰던 예전 확장(NEED)과 같다. 시산표 /sacl0104/account, 차입금 /safm0109, 초기이월 /sabm0109/bsflist(_01 등)
  wehago_trial_balance: { label: "위하고 합계잔액시산표", re: /\/smarta\/sacl0104\/account\/?(\?|$)/ },
  // 0.7.0: 작년 12/31 합계잔액시산표(작년 분개장을 다시 받을지 판단 + 올해 초기이월과 대조). 「지금 모으기」가 이 이름으로 둔다.
  wehago_trial_balance_prev: { label: "위하고 작년 말 시산표", re: /(?!)/ },
  wehago_loans: { label: "위하고 차입금현황", re: /\/smarta\/safm0109\/?(\?|$)/ },
  // 0.9.5: 고정자산관리대장(SAAS0107). 응답 주소 /smarta/saas0107/allfixlist(예전 확장 NEED 와 같음). 줄마다 자산코드(cd_fixast, 없으면 소계)·취득일·취득가·당기 상각비(mn_ctdepre1).
  wehago_fixed_assets: { label: "위하고 고정자산관리대장", re: /\/smarta\/saas0107\/allfixlist\/?(\?|$)/ },
  // 0.10.0: 결산 화면 두 개(장부와 줄 단위 대조용). 응답 주소는 예전 프로그램(ceo_report)이 읽던 것과 같다.
  // 재무상태표(SACL0105) /sacl0105/main → main 칸(계정 줄 cd_acctit·nm_acctit·mn_bungae_left/right).
  // 이익잉여금처분계산서(SACL0108) /sacl0108/plusforw → g_list 칸(과목 줄 nm_sq·ty_depth, 당기 금액 mn_sqc·mn_calc, 전기 금액 mn_sq·mn_cal), g_date 칸에 전기 연도(da_tdatey).
  wehago_bs: { label: "위하고 재무상태표", re: /\/smarta\/sacl0105\/main\/?(\?|$)/ },
  wehago_surplus: { label: "위하고 이익잉여금처분계산서", re: /\/smarta\/sacl0108\/plusforw\/?(\?|$)/ },
  wehago_opening: { label: "위하고 거래처별초기이월", re: /\/smarta\/sabm0109\/bsflist[^/?]*\/?(\?|$)/ },
  // 0.9.7: 거래처별초기이월에서 계정 줄을 누르면 오는 그 계정의 거래처별 값. 응답 주소를 아직 모르므로 sabm0109 아래 다른 응답을 모두 후보로 보고,
  // 「지금 모으기」가 계정을 차례로 누르는 동안(relay 의 detail 단계) 온 것과, 화면이 열리며 먼저 온 것 가운데 지금 계정 목록과 맞는 것(0.11.44)만 이 이름으로 둔다.
  wehago_opening_trade: { label: "위하고 거래처별초기이월(계정별 거래처)", re: /\/smarta\/sabm0109\/(?!bsflist)[^?]+/ },
  // 0.11.21: 기수가 바뀐 받기에서 옮겨 둔 작년 초기이월(연도 넘어갈 때 점검 「가」). 화면 응답으로는 받지 않고 「지금 모으기」가 옮긴다.
  wehago_opening_prev: { label: "위하고 작년 거래처별초기이월", re: /(?!)/ },
  wehago_opening_trade_prev: { label: "위하고 작년 거래처별초기이월(계정별 거래처)", re: /(?!)/ },
  // 0.8.0: 신용카드(SAAC0105) 구분 2.매입·자료 2.카드사 목록. 실제 응답 주소 /smarta/saac0105/15/(2026-11-30 확인, 끝 숫자는 화면 조건).
  // 줄마다 전표상태(ty_jungstat: 1 확정가능·2 전표확정·3 확정제외·4 중복전표·5 미추천·6 삭제)와 카드 거래처코드(cd_ctrade). 한 건 상세(/15/번호/)는 받지 않는다.
  wehago_card: { label: "위하고 신용카드(카드사 매입)", re: /\/smarta\/saac0105\/\d+\/?(\?|$)/ },
  // 0.9.6: 인사 화면(원천세 신고서를 채울 만큼만, 사용자 2026-12-01). 응답 주소는 예전 확장(NEED)과 같다.
  // 사원·소득자 이름과 번호는 저장하지 않는다: 화면 안에서 달별 합계로 줄인 뒤에만 넘긴다(아래 REDUCE).
  wehago_payroll: { label: "위하고 급여 달별 합계", re: /\/swsa0105\/total\/?(\?|$)/ },
  // 0.11.42: 사원등록(SWPM0108, 통합고용 세액공제 조건 확인). 사원 코드별 판정만 남긴다(아래 staffFacts, 사용자 카드 2026-12-28).
  wehago_staff: { label: "위하고 사원별 공제 조건", re: /\/swpm0108\/condition\/?(\?|$)/ },
  wehago_biz_income: { label: "위하고 사업소득 달별 합계", re: /\/swbu0103\/tab1\/?(\?|$)/ },
  wehago_other_income: { label: "위하고 기타소득 달별 합계", re: /\/swet0107\/other\/tab01\/?(\?|$)/ },
  wehago_wht_filings: { label: "위하고 원천세 신고 목록", re: /\/swta0101\/sglist\/?(\?|$)/ },
  intranet_projects: { label: "인트라넷 프로젝트 목록", re: /^\/project\/index(\/\d+)?\/?$/ },
  // 0.9.0: 내년 프로젝트 목록(gyear=내년). 장부에 이미 내년 프로젝트 코드(27001 등)가 쓰이기 때문. 「지금 모으기」가 이 이름으로 둔다.
  intranet_projects_next: { label: "인트라넷 프로젝트 목록(내년)", re: /(?!)/ },
  // 0.11.19: 올해 ± 1년(사용자 2026-12-17). 1월에 기본 연도가 바뀌어도 작년 것이 계속 들어오게. 「지금 모으기」만 이 이름으로 둔다.
  intranet_projects_prev: { label: "인트라넷 프로젝트 목록(작년)", re: /(?!)/ },
  intranet_payments: { label: "인트라넷 지급 요청", re: /^\/payment\/index(\/\d+)?\/?$/ },
  intranet_payments_next: { label: "인트라넷 지급 요청(내년)", re: /(?!)/ },
  intranet_payments_prev: { label: "인트라넷 지급 요청(작년)", re: /(?!)/ },
  // 0.5.0: 지급 요청서 보기(cmd=check, 읽기만). 프로젝트·업체·금액·지급일·품목·세부사항, 계좌는 은행과 끝 4자리만.
  intranet_payment_details: { label: "인트라넷 지급 요청 상세", re: /^\/preview\/paymentwrite\/?$/ },
};

/** 인사 화면 자료(0.9.6). 「지금 모으기」가 누른 조회의 응답만 받는다(평소에 화면을 볼 때는 쌓지 않음). */
export const HR_SOURCES = ["wehago_payroll", "wehago_staff", "wehago_biz_income", "wehago_other_income", "wehago_wht_filings"];
/** 결산 화면 자료(0.10.0). 「지금 모으기」가 누른 조회만 받는다(해마다 따로 열어 받으므로 평소 화면을 볼 때 온 것과 섞이지 않게). */
export const CLOSE_SOURCES = ["wehago_bs", "wehago_surplus"];
// 「지금 모으기」가 누른 조회만 받는 자료. 신용카드(0.11.2): 위하고에서 직접 조건을 걸어 본 일부 목록·다른 자료(국세청) 목록이 전체 목록을 덮지 않게.
export const AUTO_ONLY_SOURCES = [...HR_SOURCES, ...CLOSE_SOURCES, "wehago_card"];
const pick = (keys, s) => keys.find((k) => SOURCES[k].re.test(s)) ?? null;
/**
 * 한 자료를 통째로 바꾼 모습(background replaceSources). 조각은 줄 목록, 또는 {rows, info, at}(예전 조각을 그대로 남길 땐 at 으로 받은 때를 지킨다).
 * at = 자료를 통째로 바꾼 시각(조각이 0개여도 남음). removed = 이번에 뺀 옛 조각과 그 조각의 받은 시각 — 서버가 다른 PC 최신본에서 그 조각을 되살리지 않게. 이 PC가 통째로 받은 뒤(at)에 다른 PC가 새로 받은 같은 조각만 남긴다(server/source-merge.mjs mergeSource).
 */
export function replacedSource(old, parts, at, label) {
  const next = Object.fromEntries(Object.entries(parts).map(([k, p]) =>
    [k, Array.isArray(p) ? { at, rows: p } : { at: p.at || at, ...(p.put ? { put: p.put } : {}), rows: p.rows, ...(p.info ? { info: p.info } : {}) }]));
  const removed = { ...(old?.removed ?? {}) };
  for (const [k, p] of Object.entries(old?.parts ?? {})) if (!(k in next) && p?.at) removed[k] = stamp(p);
  for (const k of Object.keys(next)) delete removed[k];
  return { label, at, parts: next, ...(Object.keys(removed).length ? { removed } : {}) };
}

export const wehagoSourceOf = (url) => pick(["wehago_journal", "wehago_plan_detail", "wehago_plan", "wehago_trial_balance", "wehago_loans", "wehago_fixed_assets", "wehago_opening", "wehago_opening_trade", "wehago_card", ...HR_SOURCES, ...CLOSE_SOURCES], String(url));
export const intranetSourceOf = (pathname) => pick(["intranet_projects", "intranet_payments", "intranet_payment_details"], pathname);

// 개인정보·비밀값은 저장하지 않는다: 화면과 같은 한 함수(web/src/upload/scrub.ts, 중복 계산 묶음 11).
export { scrub };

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

/** {data:{...}} 로 싸여 왔으면 안쪽, 아니면 그대로. */
const inner = (j) => (isObj(j) && isObj(j.data) ? j.data : j);
// 줄이 든 칸: 시산표 main_rows(계정 줄), 차입금현황 group01(대출 줄). 예전 확장·프로그램이 읽던 칸과 같다.
// 사업소득조회는 tab1_up(합계 줄 tab1_down 은 안 씀), 기타소득조회는 data 안의 data.
const ROWS_FIELD = { wehago_bs: "main", wehago_trial_balance: "main_rows", wehago_loans: "group01", wehago_biz_income: "tab1_up", wehago_other_income: "data" };

/** 줄은 왔는데 달별 합계를 하나도 못 만들었을 때: 칸 이름만 남긴다(값은 남기지 않음). 칸 이름이 바뀐 것을 알아보려고. */
const shapeOnly = (rows) => [{ 진단: 1, 줄수: rows.length, 칸: [...new Set(rows.flatMap((r) => Object.keys(r)))].sort().join(",").slice(0, 2000) }];

/** 월별급상여수당지급현황(사원마다 한 줄, mon_01_xxx … mon_12_xxx) → 달마다 한 줄 {월, 인원, xxx 합…}.
 *  사원 이름·번호는 버린다. 이름 없는 줄과 소계 줄(cd_code ≠ cd_emp)은 세지 않는다(예전 프로그램 screen_tax.py 와 같은 규칙).
 *  인원 = 그 달에 0 이 아닌 값이 하나라도 있는 사원 수. */
export function payrollMonthly(rows) {
  const by = new Map();
  for (const r of rows) {
    if (!String(r.nm_krname ?? "").trim() || (r.cd_code && r.cd_emp && r.cd_code !== r.cd_emp)) continue;
    const had = new Set();
    for (const [k, v] of Object.entries(r)) {
      const m = /^mon_(0[1-9]|1[0-2])_([a-z0-9_]+)$/i.exec(k);
      const n = m ? parseAmount(v) : null;
      if (!m || !n) continue;
      const o = by.get(m[1]) ?? by.set(m[1], { 월: m[1], 인원: 0 }).get(m[1]);
      o[m[2]] = (o[m[2]] ?? 0) + n;
      had.add(m[1]);
    }
    for (const mm of had) by.get(mm).인원 += 1;
  }
  const out = [...by.values()].sort((a, b) => a.월.localeCompare(b.월));
  return out.length || !rows.length ? out : shapeOnly(rows);
}

// ── 사원등록 → 사원 코드별 판정(통합고용 세액공제, 조특법 시행령 26조의8 ②·④) ──
const OFFICER_WORDS = ["대표", "이사", "감사", "회장", "사장", "전무", "상무"];   // 직급·직책 이름에 들어가면 임원
const YOUTH_MAX = 34, SENIOR_MIN = 60, MILITARY_MAX = 6;
/** 이 달 뒤로도 계속 해당(끝나는 달을 적으면 나이가 드러나 적지 않는다). */
const STILL = "999912";
const ymd = (v) => { const d = String(v ?? "").replace(/\D/g, ""); return d.length === 8 && !Number.isNaN(Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`)) ? d : ""; };
/** YYYYMM 에 달을 더한다. */
const addYm = (ym, n) => { const t = +ym.slice(0, 4) * 12 + +ym.slice(4, 6) - 1 + n; return `${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, "0")}`; };
/** 주민번호 앞 여섯 자리와 성별 자리 → 생년월일(화면 안 계산에만 쓰고 넘기지 않는다). */
function birthOf(no) {
  const m = /^\s*(\d{6})-?(\d)/.exec(String(no ?? ""));
  return m ? ymd(({ 1: 19, 2: 19, 5: 19, 6: 19, 3: 20, 4: 20, 7: 20, 8: 20, 9: 18, 0: 18 })[m[2]] + m[1]) : "";
}
const ageOn = (birth, day) => +day.slice(0, 4) - +birth.slice(0, 4) - (day.slice(4) < birth.slice(4) ? 1 : 0);
/** 청년으로 세는 마지막 달: 월말에 34세 이하인 달까지, 채용 때 34세 이하면 채용일부터 4년(2025년에 뽑은 사람은 3년, 대통령령 36127호 부칙 11조②)까지. */
function youthEnd(birth, enter, year) {
  const byAge = addYm(birth.slice(0, 6), (YOUTH_MAX + 1) * 12 - 1);
  const byHire = ageOn(birth, enter) <= YOUTH_MAX ? addYm(enter.slice(0, 6), (enter.slice(0, 4) === "2025" ? 3 : 4) * 12 - 1) : "";
  const end = byAge > byHire ? byAge : byHire;
  return end < enter.slice(0, 6) ? "" : end > `${year}12` ? STILL : end;
}
/**
 * 사원등록 응답 {emp, rank, position} → 사원마다 {사원코드, 일년된달, 마지막달, 임원, 청년끝, 고령, 병역확인}. 이름·주민번호·생년월일·입사일·부서는 버린다.
 *  일년된달 = 월말에 근로기간 1년을 채운 첫 달, 마지막달 = 월말에 근무한 마지막 달(재직 중 ""), 청년끝 = 청년으로 세는 마지막 달(아니면 "", 모르면 null),
 *  고령 = 채용 때 60세 이상, 병역확인 = 채용 때 35~40세라 군 복무 기간을 빼면 청년일 수 있음.
 */
export function staffFacts(o, now = new Date()) {
  const rows = o.emp.filter(isObj), people = rows.filter((e) => String(e.nm_krname ?? "").trim() && String(e.cd_emp ?? "").trim());
  const has = (k) => people.some((e) => k in e);
  if (rows.length && !(people.length && has("da_enter") && has("da_retire") && has("no_social"))) return shapeOnly(rows);
  // 직급(rank)과 직책(position) 표는 번호 칸 이름이 같다: 제 표에서 먼저 찾고(번호가 겹쳐도 섞이지 않게) 없으면 다른 표.
  const names = (list) => new Map((list ?? []).filter(isObj).map((x) => [String(x.position_rank_no), String(x.position_rank_name ?? "")]));
  const rank = names(o.rank), position = names(o.position);
  const titles = (e) => [rank.get(String(e.rank_no)) ?? position.get(String(e.rank_no)), position.get(String(e.position_rank_no)) ?? rank.get(String(e.position_rank_no))];
  return people.map((e) => {
    const enter = ymd(e.da_enter), out = ymd(e.da_retire), birth = birthOf(e.no_social), known = !!enter && !!birth, age = known ? ageOn(birth, enter) : NaN;
    const monthEnd = out && new Date(Date.UTC(+out.slice(0, 4), +out.slice(4, 6), 0)).getUTCDate() === +out.slice(6);
    return {
      사원코드: String(e.cd_emp).trim(),
      일년된달: enter ? addYm(enter.slice(0, 6), enter.endsWith("01") ? 11 : 12) : "",
      마지막달: !out ? "" : monthEnd ? out.slice(0, 6) : addYm(out.slice(0, 6), -1),
      임원: titles(e).some((t) => OFFICER_WORDS.some((w) => (t ?? "").includes(w))) ? 1 : 0,
      청년끝: known ? youthEnd(birth, enter, seoulYear(now)) : null,
      고령: age >= SENIOR_MIN ? 1 : 0,
      병역확인: age > YOUTH_MAX && age <= YOUTH_MAX + MILITARY_MAX ? 1 : 0,
    };
  });
}

// 소득자를 가리키는 칸(같은 사람이 한 달에 두 번 받으면 한 명으로 세려고 화면 안에서만 쓴다. 저장하지 않음).
const EARNER_KEY = /^(cd_emp|cd_sodukja|cd_soduk|cd_earner|cd_code|no_emp|nm_krname|nm_soduk|nm_sodukja|nm_name)$/i;
const AMOUNT_KEY = /^(am_|mn_|amt_)/i;
/** 사업소득조회·기타소득조회(지급 건마다 한 줄) → 지급 달마다 한 줄 {ym, 건수, 인원, 인원기준, am_… 합}. 소득자 이름·번호는 버린다. */
export function incomeMonthly(rows) {
  const by = new Map(), who = new Map();
  const missing = new Set();
  let keyed = false;
  for (const r of rows) {
    const ym = String(r.ym_pay ?? r.ym_rvrs ?? "").replace(/\D/g, "").slice(0, 6);
    if (!/^\d{4}(0[1-9]|1[0-2])$/.test(ym)) continue;
    const o = by.get(ym) ?? by.set(ym, { ym, 건수: 0, 인원: 0, 인원기준: "건수" }).get(ym);
    o.건수 += 1;
    const id = Object.keys(r).filter((k) => EARNER_KEY.test(k) && String(r[k] ?? "").trim()).sort().map((k) => String(r[k]).trim()).join("|");
    if (id) { keyed = true; (who.get(ym) ?? who.set(ym, new Set()).get(ym)).add(id); }
    else missing.add(ym);
    for (const [k, v] of Object.entries(r)) {
      const n = AMOUNT_KEY.test(k) ? parseAmount(v) : null;
      if (n) o[k] = (o[k] ?? 0) + n;
    }
  }
  for (const o of by.values()) {
    // 일부 지급 건에만 식별자가 있으면 해당 월은 명수도 건수도 확정 인원으로 쓸 수 없다.
    if (keyed && missing.has(o.ym)) { o.인원 = null; o.인원기준 = "미확인"; }
    else if (keyed) { o.인원 = who.get(o.ym).size; o.인원기준 = "소득자"; }
    else o.인원 = o.건수;
  }
  const out = [...by.values()].sort((a, b) => a.ym.localeCompare(b.ym));
  return out.length || !rows.length ? out : shapeOnly(rows);
}

const FILING_KEY = /^(ym_|am_|mn_|da_|dt_|cnt_|ty_|yn_|no_seq)|_gu$/i;
/** 원천세 신고 목록(저장된 원천징수이행상황신고서): 기간·금액·구분 칸만 남긴다. */
export const filingRows = (rows) => rows.map((r) => scrub(Object.fromEntries(Object.entries(r).filter(([k, v]) => FILING_KEY.test(k) && (typeof v === "string" || typeof v === "number")))));
const REDUCE = { wehago_payroll: payrollMonthly, wehago_biz_income: incomeMonthly, wehago_other_income: incomeMonthly, wehago_wht_filings: filingRows };

/** 객체 안에서 처음 나오는 '객체 줄 목록' 칸(응답 모양을 아직 모르는 계정별 거래처 값용). 없으면 빈 목록. */
function firstObjArray(o) {
  if (!isObj(o)) return null;
  for (const v of Object.values(o)) if (Array.isArray(v) && v.some(isObj)) return v;
  return [];
}

/** 이익잉여금처분계산서 응답 → 과목 줄(g_list). 줄마다 전기 연도(g_date 첫 줄 da_tdatey)를 붙인다. 모양이 다르면 칸 이름만 남긴 진단 줄. */
function surplusRows(o) {
  if (!isObj(o)) return null;
  if (!Array.isArray(o.g_list)) return [{ 진단: 1, 줄수: 0, 칸: Object.keys(o).sort().join(",").slice(0, 2000) }];
  const date = Array.isArray(o.g_date) && isObj(o.g_date[0]) ? String(o.g_date[0].da_tdatey ?? "") : "";
  return o.g_list.filter(isObj).map((r) => scrub({ ...r, da_tdatey: date }));
}

/** 위하고 응답 글 → 줄 목록. {data:[...]} 또는 [...] 모양(시산표·차입금은 그 칸)만 받는다. */
export function wehagoRows(text, source) {
  let j;
  try { j = JSON.parse(text); } catch { return null; }
  if (source === "wehago_surplus") return surplusRows(inner(j));
  if (source === "wehago_staff") { const o = inner(j); return Array.isArray(o?.emp) ? staffFacts(o) : isObj(o) ? shapeOnly([o]) : null; }
  const field = ROWS_FIELD[source];
  const rows = field ? (Array.isArray(inner(j)?.[field]) ? inner(j)[field] : null)
    : Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data
    : source === "wehago_opening_trade" ? firstObjArray(inner(j)) : null;
  if (!rows) return null;
  const objs = rows.filter((r) => r && typeof r === "object" && !Array.isArray(r));
  return REDUCE[source] ? REDUCE[source](objs) : objs.map(scrub);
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

/** 요청의 두 글자: 본문(글자일 때)과 주소의 물음표 뒤. 요청 값을 읽는 곳이 모두 이 차례로 본다(중복 계산 묶음 12-다). */
const reqTexts = (url, body) => [typeof body === "string" ? body : "", String(url).split("?")[1] || ""];
/** 본문·주소 쿼리를 각각 이름=값 묶음으로(JSON 본문은 글자·숫자 값만). */
function reqSources(url, body) {
  const fromJson = (t) => {
    try {
      const j = JSON.parse(t);
      if (!isObj(j)) return null;
      return new URLSearchParams(Object.entries(j).filter(([, v]) => typeof v === "string" || typeof v === "number").map(([k, v]) => [k, String(v)]));
    } catch { return null; }
  };
  return reqTexts(url, body).map((src) => (src.trim().startsWith("{") && fromJson(src)) || new URLSearchParams(src));
}
/** 요청 글자(쿼리·JSON)와 주소 쿼리의 [이름, 값] (본문 먼저). */
const reqParams = (url, body) => reqSources(url, body).flatMap((p) => [...p]);

const DATE_NAME = /(date|^da_|^dt_|ym|month|year|^yy)/i;
/** 날짜 값(4·6·8자리)만 남긴 열쇠. 세션 값은 버린다. */
function dateKey(url, body) {
  const got = new Map();
  for (const [k, v] of reqParams(url, body)) {
    if (DATE_NAME.test(k) && !SESSION_KEY.test(k) && /^(\d{4}|\d{6}|\d{8})$/.test(v) && !got.has(k)) got.set(k, v);
  }
  return [...got].map(([k, v]) => `${k}=${v}`).join("&") || "전체";
}

const OPENING_DROP = /^(timestamp|cno|cno_\w+|ccode|user_id|ym_insa|cd_com|no_biz\w*|wehago_\w+|locale|menu_type|oldview)$/i;

// 초기이월 거래처 열쇠와 조회 조건 진단은 같은 조건만 남긴다. 본문과 주소에 같은 이름이 있으면 본문 값이 먼저다.
function queryConditions(url, body) {
  const seen = new Set();
  return reqParams(url, body)
    .filter(([k, v]) => !SESSION_KEY.test(k) && !OPENING_DROP.test(k) && String(v).length <= 40 && !seen.has(k) && seen.add(k))
    .map(([k, v]) => `${k}=${v}`);
}

/** 요청의 조회 조건 요약(진단용, 0.11.7): 세션·회사·사용자·시각 값과 긴 값은 버리고 이름=값만. 400자까지. */
export function condNote(url, body) {
  return queryConditions(url, body).join("&").slice(0, 400);
}

/** 진단용 요청 모양(0.11.12): 경로(물음표 앞)와 주소·본문의 값 이름만. 값은 남기지 않는다(세션·회사 값이 섞이지 않게). */
export function reqShape(url, body) {
  const path = String(url).split("?")[0].replace(/^https?:\/\/[^/]+/, "");
  const names = [...new Set(reqParams(url, body).map(([k]) => k))].join(",");
  return `${path} ? ${names}`.slice(0, 600);
}

/** 요청에 실린 한 칸(key)의 값 개수(배열 길이, 「,」「|」로 나눈 개수). 칸이 없거나 비면 0. 묶음 6-2: 소득자를 고른 채 조회됐는지 확인. */
export function reqListCount(url, body, key) {
  const n = (v) => (Array.isArray(v) ? v.reduce((a, x) => a + n(x), 0) : v == null || typeof v === "object" ? 0 : String(v).split(/[,|]/).map((x) => x.trim()).filter(Boolean).length);
  for (const src of reqTexts(url, body)) {
    const t = src.trim();
    if (t.startsWith("{")) {
      try { const j = JSON.parse(t); if (isObj(j) && key in j) return n(j[key]); continue; } catch { /* 아래로 */ }
    }
    const q = new URLSearchParams(t);
    if (q.has(key)) return q.getAll(key).reduce((a, v) => a + n(v), 0);
  }
  return 0;
}
/**
 * 진단용 요청 목록 개수(묶음 6, 2026-12-17): 값 이름과 그 값이 몇 개를 담는지만(쉼표·세로줄로 이은 값, JSON 배열).
 * 하나뿐인 값은 적지 않는다. 값 자체는 남기지 않는다(소득자 번호 등이 섞이지 않게). 사업·기타소득 조회에서 소득자를 몇 명 골랐는지 보려고 쓴다.
 */
export function reqCounts(url, body) {
  const out = [];
  const add = (k, n) => { if (n > 1 && !SESSION_KEY.test(k)) out.push(`${k}:${n}`); };
  for (const src of reqTexts(url, body)) {
    const t = src.trim();
    if (t.startsWith("{")) {
      try {
        const j = JSON.parse(t);
        if (isObj(j)) for (const [k, v] of Object.entries(j)) add(k, Array.isArray(v) ? v.length : typeof v === "string" ? v.split(/[,|]/).filter(Boolean).length : 1);
        continue;
      } catch { /* 아래로 */ }
    }
    for (const [k, v] of new URLSearchParams(t)) add(k, String(v).split(/[,|]/).filter(Boolean).length);
  }
  return [...new Set(out)].join(",").slice(0, 600);
}

/** 인트라넷 목록 표 고르기(묶음 6): 줄마다 고유번호(pro_num)가 붙는 줄이 가장 많은 표. 어디에도 없으면(빈 목록) 칸이 가장 많은 표. 표가 없으면 -1. */
export function listTableIndex(cands) {
  let best = -1;
  cands.forEach((c, i) => {
    const b = cands[best];
    if (!b || c.idRows > b.idRows || (c.idRows === b.idRows && c.cols > b.cols)) best = i;
  });
  return best;
}

/** 받은 응답의 열쇠. 시산표는 조회 날짜(기준일을 알려고), 초기이월은 응답 주소 끝(bsflist_01 등)까지. */
export function captureKey(source, url, body) {
  if (source === "wehago_trial_balance") return dateKey(url, body);
  if (source === "wehago_opening_trade") {
    // 계정마다 다른 조회라 요청 값(세션·서명 값 빼고, 짧은 것만)을 모두 열쇠에 넣는다. 어느 계정인지 이 값으로 알아본다.
    const path = String(url).split("?")[0].replace(/\/+$/, "").split("/sabm0109/").pop();
    return [path, ...queryConditions(url, body)].join("&");
  }
  const base = wehagoKey(url, body);
  if (source === "wehago_opening") {
    const tail = String(url).split("?")[0].replace(/\/+$/, "").split("/").pop();
    return base === "전체" ? tail : `${tail}&${base}`;
  }
  return base;
}

/** 위하고 요청에서 기간·날짜만 뽑아 같은 조회를 알아보는 열쇠로 쓴다(세션·서명 값은 버림). */
export function wehagoKey(url, body) {
  const keep = ["start_date", "end_date", "dt_from", "dt_to", "gisu", "date", "cd_fitem"];
  const got = new Map();
  for (const p of reqSources(url, body)) for (const k of keep) if (p.has(k) && !got.has(k)) got.set(k, p.get(k));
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

// ── 인트라넷 지급 요청 상세(0.5.0) ──
const PREVIEW = /\/preview\/paymentwrite\?pro_num=([0-9]{1,9})&(?:amp;)?quo_num=([0-9]{1,9}(?:,[0-9]{1,9}){0,49})&(?:amp;)?cmd=check(?![&\w])/;

/** 목록 링크(javascript:payment_pop('...') 등) → 보기 쪽 쿼리 "pro_num=..&quo_num=..&cmd=check". 보기(cmd=check)가 아니면 null. */
export function previewQuery(href) {
  const m = String(href ?? "").match(PREVIEW);
  return m ? `pro_num=${m[1]}&quo_num=${m[2]}&cmd=check` : null;
}

/** 계좌 글자 → 은행 이름과 번호 끝 4자리. 번호 원문은 남기지 않는다. 숫자가 4자리 안 되면 둘 다 빈 글자. */
export function splitAccount(text) {
  const t = String(text ?? "");
  const digits = t.replace(/\D/g, "");
  if (digits.length < 4) return { bank: "", tail: "" };
  const bank = (t.replace(/\([^)]*\)/g, " ").match(/[가-힣A-Za-z]+/g) || [])[0] || "";
  return { bank, tail: digits.slice(-4) };
}

/** 자유 입력 글의 계좌 모양 숫자(숫자 10~16자)는 끝 4자리만 남긴다(코덱스 검토 확장 M11).
 *  계좌 모양: 하이픈으로 나뉜 묶음, 빈칸으로 나뉜 세 묶음 이상, 또는 붙은 숫자. 뒤에 마침표·쉼표가 와도 가린다.
 *  그대로 두는 것: 날짜·쉼표 금액·「원」 등이 붙은 금액·빈칸 두 묶음(금액 둘)·사업자번호(3-2-5)·전화번호(0으로 시작 2~3-3~4-4)·주민번호(scrub 이 가림). */
const ACCT_LIKE = /(?<![\d,.])\d{2,16}(?:(?:[-‐‑–—]\d{1,16}){1,4}|(?: \d{1,16}){2,4})?(?!\d|[,.]\d)/g;
const NOT_ACCT = [/^\d{3}[-‐‑–—]\d{2}[-‐‑–—]\d{5}$/, /^0\d{1,2}[-‐‑–—]\d{3,4}[-‐‑–—]\d{4}$/, /^\d{6}[-‐‑–— ]?[1-8]\d{6}$/];
export function maskAccounts(t) {
  const text = String(t);
  return text.replace(ACCT_LIKE, (m, at) => {
    const d = m.replace(/\D/g, "");
    if (d.length < 10 || d.length > 16 || NOT_ACCT.some((re) => re.test(m))) return m;
    if (/^\s*(?:원|만|천|억|KRW)/i.test(text.slice(at + m.length))) return m;   // 금액
    return `****${d.slice(-4)}`;
  });
}

const after = (cells, label) => { const i = cells.findIndex((c) => label.test(String(c).trim())); return i >= 0 ? String(cells[i + 1] ?? "").trim() : ""; };

/** 보기 쪽에서 읽은 입력칸·표 칸·품목 표 → 한 줄. 계좌 원문은 버리고 은행·끝 4자리만 남긴다. */
export function previewRow({ query, inputs, cells, items = [] }) {
  const { bank, tail } = splitAccount(inputs.pay_account);
  const projText = after(cells, /^프로젝트\s*명\s*:?$/);
  const pm = projText.match(/^\s*\[([0-9A-Za-z-]+)\]\s*(.*)$/);
  const q = new URLSearchParams(query);
  const remark = String(inputs.pay_remark ?? "").split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean).map(maskAccounts).join("\n").slice(0, 1000);
  return scrub({
    상세: query, pro_num: q.get("pro_num") ?? "", quo_num: q.get("quo_num") ?? "",
    프로젝트: pm?.[1] ?? "", 프로젝트명: pm ? pm[2].trim() : projText,
    업체명: after(cells, /^업체명$/) || String(inputs.quo_company ?? "").trim(),
    금액: parseLooseAmount(String(inputs.pay_money ?? "")), 지급희망일: String(inputs.pay_date ?? "").trim(), 은행: bank, 번호끝4: tail,
    품목: items, 세부사항: remark,
  });
}

/** 상세를 읽을 지급 요청: 목록 줄의 pro_num·quo_num(rowIds)이 있고 지급 날(지급예정일, 없으면 지급요청일)이 기준일(YYYYMMDD) 90일 전부터(날짜를 모르면 읽음). 같은 주소는 한 번. */
export function pickDetails(rows, today) {
  const t = new Date(Date.UTC(+today.slice(0, 4), +today.slice(4, 6) - 1, +today.slice(6, 8) - 90));
  const from = t.toISOString().slice(0, 10).replace(/-/g, "");
  const out = [];
  for (const r of rows) {
    const q = r?.pro_num && r?.quo_num ? `pro_num=${r.pro_num}&quo_num=${r.quo_num}&cmd=check` : "";
    if (!q || !previewQuery(`/preview/paymentwrite?${q}`) || out.includes(q)) continue;
    const d = payDue(r);   // 지급 날 읽기는 web/src/calc/payreq.ts 한 곳
    if (d && d < from) continue;
    out.push(q);
  }
  return out;
}
