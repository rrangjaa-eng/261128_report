import { cnt } from "../../web/src/calc/money.ts";
// 「지금 모으기」에 쓰는 순수 함수(시험 가능).

const pad = (n) => String(n).padStart(2, "0");

// ── 서울 날짜 한 곳(연도 넘어갈 때 점검 다): 확장이 쓰는 「오늘」·「올해」는 모두 이것으로 센다.
//    PC 시간대가 한국이 아니어도(또는 12/31 밤 9시 뒤 UTC 로 돌아도) 한국 날짜·해를 쓴다.
/** 서울 날짜 { y, m(1~12), d }. */
export const seoulParts = (now = new Date()) => { const s = new Date(now.getTime() + 9 * 3600000).toISOString(); return { y: +s.slice(0, 4), m: +s.slice(5, 7), d: +s.slice(8, 10) }; };
/** 서울 해(숫자). */
export const seoulYear = (now = new Date()) => seoulParts(now).y;
/** 서울 날짜 YYYYMMDD. */
export const seoulYmd8 = (now = new Date()) => { const p = seoulParts(now); return `${p.y}${pad(p.m)}${pad(p.d)}`; };

/** 지난달 + 이번 달부터 ahead개월 → ["YYYYMM", ...] (서울 달 기준) */
export function planMonths(today, ahead) {
  const { y, m } = seoulParts(today), out = [];
  for (let i = -1; i < ahead; i++) {
    const k = y * 12 + (m - 1) + i;
    out.push(`${Math.floor(k / 12)}${pad((k % 12) + 1)}`);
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
export function smartaScreenUrl(fromUrl, screen, year, mod = "account") {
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
  return `${u.origin}/#/smarta/${mod}/${screen}${q}`;   // mod: 인사 화면은 humanresource(0.9.6, 예전 확장과 같은 주소)
}

/**
 * 그해 화면 주소(0.11.12): 열린 위하고 탭이 그해(yminsa)면 예전처럼 주소 그대로(화면 번호만 바꿈),
 * 다른 해면 그해 기수·연도로 바꾼 주소. 연도를 못 읽으면 예전처럼 열린 탭 주소로.
 * 분개장·시산표·차입금·초기이월·고정자산·인사(올해)가 열린 탭의 기수를 따라 작년 화면으로 열리지 않게.
 */
export function yearScreenUrl(fromUrl, screen, year, mod = "account") {
  const base = +((String(fromUrl).match(/[?&]yminsa=(\d{4})/) || [])[1]);
  if (!base || base === year) return smartaScreenUrl(fromUrl, screen, undefined, mod);
  return smartaScreenUrl(fromUrl, screen, year, mod) || smartaScreenUrl(fromUrl, screen, undefined, mod);
}

/** 인트라넷 목록 주소. 두 목록의 page 뜻이 다르다(2026-11-30 실제 자료로 확인).
 *  - 프로젝트(project): page = 건너뛸 줄 수(2쪽 링크 ?page=10). page=1,2,3… 으로 열면 한 줄씩 밀려 같은 줄이 최대 10번 쌓였다.
 *  - 지급 요청(payment): page = 쪽 번호(10줄씩). 0.7.1 이 줄 수로 열어 10쪽 중 1쪽만 받았다(732건 중 80건).
 *  n: 몇째 쪽(1부터), skip: 지금까지 받은 줄 수. 첫 쪽은 page 없이. */
export const INTRANET_PAGING = { project: "offset", payment: "page" };
export function intranetPageUrl(kind, n, skip, gyear) {
  const v = INTRANET_PAGING[kind] === "page" ? (n > 1 ? n : 0) : skip;
  // gyear: 목록의 연도 조건(인트라넷 검색 칸과 같은 이름). 없으면 인트라넷 기본(올해).
  const q = [v ? `page=${v}` : "", gyear ? `gyear=${gyear}` : ""].filter(Boolean).join("&");
  return `https://intranet.plant8.co.kr/${kind}/index/${q ? `?${q}` : ""}`;
}

/** 내년 목록이라고 받은 것이 올해 목록과 같은 것인지: 번호 있는 줄의 pro_num 이 모두 올해 목록에 있으면 같다(0.9.2).
 *  2026-11-30 실제: gyear=2027 로 열었는데 인트라넷이 올해 목록 153줄을 그대로 돌려줬고, 주소만 보고 저장했다. */
/*  idKey: 줄 고유번호 칸. 프로젝트 = pro_num, 지급요청 = quo_num(같은 프로젝트 요청이 두 해 목록에 걸칠 수 있어 pro_num 으로는 못 가림, 0.11.19). */
export function sameAsThisYear(nextRows, thisRows, idKey = "pro_num") {
  const ids = (rows) => rows.filter((r) => listNo(r) !== null).map((r) => String(r[idKey] ?? "").trim()).filter(Boolean);
  const a = new Set(ids(thisRows)), b = ids(nextRows);
  return b.length > 0 && b.every((x) => a.has(x));
}

/** 새 인트라넷 첫 해(2026년 3월 시작). 그 전 프로젝트는 예전 인트라넷 파일로 들어오므로 이보다 앞선 해 목록은 읽지 않는다. */
export const INTRANET_FIRST_YEAR = 2026;
/** 올해 ± 1년(0.11.19, 2026-12-17 사용자): 인트라넷 기본 목록은 올해만 보이므로 내년·작년 목록을 따로 읽는다.
 *  해는 서울 날짜로(12/31 밤에도 한국은 이미 새해일 수 있음). 작년이 새 인트라넷 첫 해보다 앞서면 null. */
export function intranetYears(now = new Date()) {
  const y = seoulYear(now);
  return { prev: y - 1 >= INTRANET_FIRST_YEAR ? y - 1 : null, now: y, next: y + 1 };
}

/** 화면에 연도 고르는 칸이 있는지(그 연도 보기가 없어도): 이름이 gyear 이거나 연도 보기가 둘 이상인 칸. */
export function hasYearSelect(selects) {
  const isYear = (o) => /^\s*20\d{2}/.test(String(o?.value ?? "")) || /^\s*20\d{2}/.test(String(o?.text ?? ""));
  return (selects || []).some((s) => s.name === "gyear" || (s.options || []).filter(isYear).length >= 2);
}

/** 인트라넷 목록 조각 열쇠 = 쪽 열쇠 + 그 목록의 해(gyear=YYYY, 0.11.28). 사이트는 열쇠의 해로 목록을 가른다(받은 시각으로 해를 짐작하지 않음 —
 *  12/31 밤에 시작한 수집이 1/1 에 저장되어도 그 해 목록으로 읽힘). 올해·내년·작년 자리 모두 같다. 이미 붙은 gyear 는 바꾼다. */
export function intranetPartKey(key, year) {
  const rest = String(key ?? "").split("&").filter((x) => x && !/^gyear=\d{4}$/.test(x));
  return [...rest, `gyear=${year}`].join("&");
}

/** 본인이 인트라넷 목록을 볼 때 저절로 저장할 열쇠(0.11.19, 0.11.28). 연도 칸에서 올해가 아닌 해를 골라 둔 화면은
 *  주소가 올해 목록과 같아 올해 목록 자리를 덮어쓰게 되므로 저장하지 않는다(null, 다른 해 목록은 「지금 모으기」가 따로 받음).
 *  저장하는 목록은 그때의 올해(서울)를 열쇠에 붙인다. 목록이 아닌 자료는 열쇠 그대로. */
export function passiveIntranetKey(m, now = new Date()) {
  if (!/^intranet_(projects|payments)$/.test(String(m?.source || ""))) return m?.key;
  const year = intranetYears(now).now;
  const sels = (m.selects || []).filter((x) => hasYearSelect([x]));
  const sel = sels.find((x) => x.name === "gyear") || (sels.length === 1 ? sels[0] : null);
  const cur = sel ? (sel.options || []).find((o) => String(o.value) === String(sel.value)) : null;
  const y = (/^\s*(20\d{2})/.exec(String(cur?.value ?? "")) || /^\s*(20\d{2})/.exec(String(cur?.text ?? "")) || [])[1];
  if (y && Number(y) !== year) return null;
  // 연도 칸을 못 찾았어도 주소에 다른 해가 적혀 있으면 그 해 목록이다(올해 자리에 두지 않음).
  const inKey = /(?:^|&)gyear=(\d{4})(?:&|$)/.exec(String(m.key ?? ""))?.[1];
  if (inKey && Number(inKey) !== year) return null;
  return intranetPartKey(m.key, year);
}

/** 연도 고르는 칸 찾기(0.9.2). 인트라넷 프로젝트 목록은 연도를 주소가 아니라 화면의 고르는 칸으로 바꾼다(2026-12-01 사용자 확인: 2027 조회해도 주소에 ? 없음).
 *  selects: 화면의 select 들 [{name, value, options:[{value,text}]}]. 이름이 gyear 인 칸이 먼저, 없으면 보기 중에 그 연도와 다른 연도가 함께 있는 칸.
 *  돌려줌: {index, value(그 연도 보기의 값), now(지금 고른 연도 숫자 또는 "")} 또는 null. */
export function pickYearSelect(selects, year) {
  const y = String(year);
  const yearOf = (o) => (/^\s*(20\d{2})/.exec(String(o?.value ?? "")) || /^\s*(20\d{2})/.exec(String(o?.text ?? "")) || [])[1] || "";
  const cand = (selects || []).map((s, index) => ({ s, index, years: (s.options || []).map(yearOf) }))
    .filter((c) => c.years.includes(y) && (c.s.name === "gyear" || c.years.filter(Boolean).length >= 2));
  const c = cand.find((x) => x.s.name === "gyear") || (cand.length === 1 ? cand[0] : null);
  if (!c) return null;
  const opt = c.s.options[c.years.indexOf(y)];
  const cur = c.s.options.find((o) => String(o.value) === String(c.s.value));
  return { index: c.index, value: String(opt.value), now: yearOf(cur) };
}

/** 화면 짜임 요약(0.9.3 진단용). 자료 값은 넣지 않는다: 줄 수·번호 범위, 고르는 칸의 이름(연도 칸만 보기까지), 쪽 링크, 양식·단추 이름. */
export function pageShape(m, year) {
  const isYear = (o) => /^\s*20\d{2}/.test(String(o?.value ?? "")) || /^\s*20\d{2}/.test(String(o?.text ?? ""));
  const nos = (m.rows || []).map(listNo).filter((x) => x !== null);
  return {
    주소: String(m.key ?? ""), 다시읽음: !!m.again, 줄수: (m.rows || []).length, 번호: nos.length ? `${nos[0]}~${nos.at(-1)}` : "",
    고른연도: pickYearSelect(m.selects, year)?.now ?? null,
    칸: (m.selects || []).map((s) => {
      const years = (s.options || []).filter(isYear).length >= 2;
      return { 이름: s.name || "", 양식안: !!s.form, 바꾸면동작: !!s.onchange, 보기수: (s.options || []).length, ...(years ? { 값: String(s.value ?? ""), 보기: s.options.map((o) => `${o.value}|${o.text}`) } : {}) };
    }),
    쪽링크: (m.pager || []).slice(0, 15).map((p) => ({ href: String(p.href || "").slice(0, 80), text: String(p.text || "").slice(0, 6) })),
    쪽링크수: (m.pager || []).length,
    양식: m.shape?.forms || [], 단추: m.shape?.buttons || [],
  };
}

/** 다음 쪽으로 가는 링크 찾기(화면에 있는 링크를 그대로 누른다. 주소를 지어내지 않음).
 *  pager: [{href, text}], want: 다음 쪽의 page 값(프로젝트 = 지금까지 받은 줄 수, 지급 요청 = 쪽 번호), n: 다음 쪽 번호.
 *  href 의 page 값이 want 인 링크가 먼저, 없으면 글자가 쪽 번호인 링크. 없으면 -1(끝). */
export function nextPagerIndex(pager, want, n) {
  const pageOf = (h) => (/[?&]page=(\d+)/.exec(String(h || "")) || /\/(\d+)\/?$/.exec(String(h || "").split("?")[0]) || [])[1];
  const byHref = (pager || []).findIndex((p) => pageOf(p.href) === String(want));
  if (byHref >= 0) return byHref;
  return (pager || []).findIndex((p) => String(p.text || "").trim() === String(n) && !pageOf(p.href));
}

/** 목록 줄 번호(1부터의 정수). 맨 위 합계 줄(번호 칸에 '1,234,567,890' 같은 금액)은 null.
 *  합계가 0원이면 합계 줄의 번호 칸이 '0'이다(2026-12-01 실제: 2027년 목록 = 합계 줄 '0' + 프로젝트 1줄). 번호는 1부터라 0 은 줄이 아니다. */
export const listNo = (r) => (/^[1-9]\d*$/.test(String(r?.번호 ?? "").trim()) ? Number(String(r.번호).trim()) : null);

/** 쪽 사이 번호가 이어지는지: 목록은 번호가 큰 것부터 1씩 줄어든다.
 *  prevLast: 앞 쪽 마지막 번호(첫 쪽이면 null). 어긋나면 그 까닭 글, 맞으면 "". 번호 칸이 없는 목록은 보지 않는다. */
export function pageGap(prevLast, rows) {
  const ns = rows.map(listNo);
  if (!rows.length || ns.every((x) => x === null)) return "";
  if (ns.some((x) => x === null)) return "번호가 없는 줄이 있습니다";
  for (let i = 1; i < ns.length; i++) if (ns[i] !== ns[i - 1] - 1) return `쪽 안 번호가 ${ns[i - 1]} 다음 ${ns[i]}입니다`;
  if (prevLast !== null && ns[0] !== prevLast - 1) return `앞 쪽 끝 번호 ${prevLast} 다음이 ${ns[0]}입니다(${ns[0] < prevLast - 1 ? "줄이 빠짐" : "줄이 겹침"})`;
  return "";
}

/** 쪽 내용 표시(같은 줄이 다시 나오면 끝쪽을 지난 것) */
export const pageSig = (rows) => (rows.length ? JSON.stringify(rows) : "");

/**
 * 0.4.0: [조회]만 눌러 받는 위하고 화면(예전 확장의 대조 화면 RECON_SCREENS 중 3개, 화면 번호·응답 주소 같음).
 * 시산표는 분개장 바로 뒤에 받는다: 같은 때 받은 것끼리 맞춰 봐야 그 사이 들어간 전표 때문에 다르게 보이지 않는다
 * (예전 확장 2026-11-13 실제: 재무상태표를 받은 7분 뒤 지급 전표 11건이 들어가 잔액이 달라 보였음).
 */
export const WEHAGO_SCREENS = {
  trial_balance: { code: "SACL0104", source: "wehago_trial_balance", label: "위하고 합계잔액시산표" },
  loans: { code: "SAFM0109", source: "wehago_loans", label: "위하고 차입금현황" },
  opening: { code: "SABM0109", source: "wehago_opening", label: "위하고 거래처별초기이월" },
  // 0.9.5: 법인세 어림의 한 해 감가상각비(화면 기본 = 올해). 예전 확장도 [조회]만 눌러 받았다.
  fixed_assets: { code: "SAAS0107", source: "wehago_fixed_assets", label: "위하고 고정자산관리대장" },
};

/**
 * 0.10.0: 결산 화면 두 개(재무상태표·이익잉여금처분계산서). 올해와 작년을 해마다 따로 열어(기수를 바꾼 주소) [조회]만 누른다.
 * 사이트가 장부(분개장·초기이월)와 줄 단위로 맞춰 본다. 분개장과 같은 때 받도록 시산표 바로 뒤에 받는다.
 */
export const CLOSE_SCREENS = {
  bs: { code: "SACL0105", source: "wehago_bs", label: "위하고 재무상태표" },
  surplus: { code: "SACL0108", source: "wehago_surplus", label: "위하고 이익잉여금처분계산서" },
};
/** 결산 화면을 받을 해: 올해와 작년(작년 것은 확정된 계산서·12/31 재무상태표). */
export const closeYears = (now) => { const y = seoulYear(now); return [y, y - 1]; };
/** 받은 시각(ISO, UTC) → 서울 기준 해(YYYY). 1월 1일 0~9시에 받은 것을 작년으로 보지 않게(코덱스 검토 확장 M02). 읽을 수 없으면 앞 네 자리. */
export const seoulYearOf = (iso) => { const t = Date.parse(String(iso || "")); return Number.isNaN(t) ? String(iso || "").slice(0, 4) : String(seoulYear(new Date(t))); };
/**
 * 받은 결산 화면이 그해 것인지(처분계산서만 날짜가 있음): 처분확정일은 다음 해(정기 총회)이므로 그 해가 year+1 이 아니면 다른 해 화면이다.
 * 날짜가 비어 있으면(올해 처분 전) 볼 수 없으므로 통과. 맞으면 "", 다르면 까닭 글.
 */
export function closeYearMismatch(year, rows) {
  const d = String(rows.find((r) => r && r.da_tdatey)?.da_tdatey ?? "").replace(/\D/g, "");
  if (d.length < 4) return "";
  const y = +d.slice(0, 4);
  return y === year + 1 ? "" : `화면이 다른 해로 열려 ${year}년 자료를 받지 못했습니다(처분확정일 ${d.slice(0, 4)}년)`;
}

/**
 * 0.9.6: 인사 화면 네 개(원천세 신고서를 채울 만큼만). 화면 주소는 #/smarta/humanresource/번호.
 * fill "earners": 귀속년월 1~12월·소득자 전체를 고른 뒤 [조회](사업·기타소득조회). earnerKey: 그 조회 요청에서 고른 소득자가 실리는 칸
 * (2026-12-17 실제 요청 기록 — 사업 cd_buemp, 기타 cd_etemps). 받는 쪽은 이 칸이 비면(0명) 그해를 받지 않는다. tab: 그 탭을 누르면 목록이 온다(원천세신고 「신고리스트」).
 * 소득자별근로소득원천징수부(사원을 한 줄씩 눌러야 함)는 받지 않는다: 근로 소득세는 장부 예수금에서 사업·기타 몫을 빼서 본다.
 */
export const HR_SCREENS = {
  payroll: { code: "SWSA0105", source: "wehago_payroll", label: "위하고 급여 달별 합계" },
  biz_income: { code: "SWBU0103", source: "wehago_biz_income", label: "위하고 사업소득 달별 합계", fill: "earners", earnerKey: "cd_buemp" },
  other_income: { code: "SWET0107", source: "wehago_other_income", label: "위하고 기타소득 달별 합계", fill: "earners", earnerKey: "cd_etemps" },
  wht_filings: { code: "SWTA0101", source: "wehago_wht_filings", label: "위하고 원천세 신고 목록", tab: "신고리스트" },
};
/** 인사 화면을 받을 해: 올해. 1~3월에는 작년도(1월 반기 신고·3월 결산이 작년 몫이라). */
/** 0.9.11: 급여 달별 합계(payroll)만은 늘 작년도 받는다 — 통합고용 세액공제가 작년 월평균 인원과 올해를 견주기 때문(달별 인원만, 이름·번호 없음). */
export const hrYears = (now, id) => { const { y, m } = seoulParts(now); return m <= 3 || id === "payroll" ? [y, y - 1] : [y]; };

/** 「지금 모으기」 단계 순서. wehago: 열린 위하고 회계 탭이 있어야 하는 단계. */
export const STEPS = [
  { id: "journal", label: "위하고 분개장", wehago: true },
  { id: "trial_balance", label: WEHAGO_SCREENS.trial_balance.label, wehago: true },
  { id: "close_bs", label: CLOSE_SCREENS.bs.label, wehago: true },
  { id: "close_surplus", label: CLOSE_SCREENS.surplus.label, wehago: true },
  { id: "loans", label: WEHAGO_SCREENS.loans.label, wehago: true },
  { id: "opening", label: WEHAGO_SCREENS.opening.label, wehago: true },
  { id: "fixed_assets", label: WEHAGO_SCREENS.fixed_assets.label, wehago: true },
  { id: "card", label: "위하고 신용카드(카드사 매입)", wehago: true },
  { id: "journal_prev", label: "위하고 작년 분개장", wehago: true },
  { id: "plan", label: "위하고 자금계획", wehago: true },
  { id: "payroll", label: HR_SCREENS.payroll.label, wehago: true },
  { id: "biz_income", label: HR_SCREENS.biz_income.label, wehago: true },
  { id: "other_income", label: HR_SCREENS.other_income.label, wehago: true },
  { id: "wht_filings", label: HR_SCREENS.wht_filings.label, wehago: true },
  { id: "intranet_projects", label: "인트라넷 프로젝트 목록", wehago: false },
  { id: "intranet_projects_next", label: "인트라넷 프로젝트 목록(내년)", wehago: false },
  { id: "intranet_projects_prev", label: "인트라넷 프로젝트 목록(작년)", wehago: false },
  { id: "intranet_payments", label: "인트라넷 지급 요청", wehago: false },
  { id: "intranet_payments_next", label: "인트라넷 지급 요청(내년)", wehago: false },
  { id: "intranet_payments_prev", label: "인트라넷 지급 요청(작년)", wehago: false },
  { id: "intranet_payment_details", label: "인트라넷 지급 요청 상세", wehago: false },
];

/** 항목별 받기(0.11.0): 사이트가 고른 단계 이름 목록 → 받을 단계(STEPS 순서). 목록이 없으면(null·undefined) 전부. 모르는 이름은 버린다. */
export function pickSteps(only) {
  if (only == null) return STEPS;
  const want = new Set(Array.isArray(only) ? only.map(String) : []);
  return STEPS.filter((s) => want.has(s.id));
}

const realDate = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };

/**
 * 시산표 기준일: 조회 열쇠(captureKey)에 든 날짜 중 가장 늦은 것(끝 날짜). 달(YYYYMM)만 있으면 그 달 마지막 날.
 * 날짜가 없으면 오늘. 나중에 분개장과 맞출 때 쓴다.
 */
export function baseDate(key, now) {
  let best = null;
  for (const [k, v] of new URLSearchParams(key)) {
    let iso = null;
    if (/^\d{8}$/.test(v) && realDate(+v.slice(0, 4), +v.slice(4, 6), +v.slice(6))) iso = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}`;
    else if (/^\d{6}$/.test(v) && +v.slice(4) >= 1 && +v.slice(4) <= 12) {
      const last = new Date(Date.UTC(+v.slice(0, 4), +v.slice(4), 0)).getUTCDate();
      iso = `${v.slice(0, 4)}-${v.slice(4)}-${pad(last)}`;
    }
    if (iso && (!best || iso > best.date)) best = { date: iso, from: `조회 조건(${k})` };
  }
  const t = seoulParts(now);
  return best || { date: `${t.y}-${pad(t.m)}-${pad(t.d)}`, from: "오늘(조회 조건에 날짜 없음)" };
}

/** 받은 화면 조각에 붙여 두는 설명: 받은 시각·줄 수·화면 전체 건수(있으면), 시산표는 기준일과 같은 때 받은 분개장 시각까지. */
export function screenInfo({ id, key, rows, total, at, journalAt, now }) {
  const info = { 받은시각: at, 받은줄수: rows };
  if (total !== null && total !== undefined) info.전체건수 = total;
  if (id === "trial_balance") {
    const b = baseDate(key, now);
    info.기준일 = b.date;
    info.기준일근거 = b.from;
    info.같은때분개장 = journalAt || "";
  }
  if (id === "fixed_assets") info.기준연도 = String(seoulYear(now ?? new Date()));
  return info;
}

/** 신용카드 화면(SAAC0105) 조회 조건: 구분 2.매입, 자료 2.카드사(사용자 2026-11-30: 국세청이 아니라 카드사), 전표상태 전체. */
export const CARD_SCREEN = { code: "SAAC0105", source: "wehago_card", pick: { 구분: /^2\.\s*매입$/, 자료: /^2\.\s*카드사$/ }, trade: "15", excel: /^\d+\.\s*엑셀$/, other: /^1\./, excelValue: "206" };   // excelValue: 엑셀로 올린 카드 목록의 조회 조건 값(2026-12-16 실제 수집 116줄 모두 206)

/** 카드 목록 줄을 받아도 되는가: 줄마다 전표상태(1~6)·카드 거래처코드 칸·날짜가 있어야 매입 카드사 목록. 문제가 없으면 빈 글자. */
const badCardShape = (rows) => {
  if (!rows.length) return "카드 목록이 비었습니다";
  const bad = rows.filter((r) => !/^[1-6]$/.test(String(r.ty_jungstat ?? "")) || !("cd_ctrade" in r) || !/^\d{8}$/.test(String(r.da_sbook ?? "")));
  return bad.length ? `전표상태·카드 거래처코드·날짜가 없는 줄이 ${cnt(bad.length)}줄 있습니다(매입·카드사 목록이 아닐 수 있음)` : "";
};
export function checkCardRows(rows) {
  const shape = badCardShape(rows);
  if (shape) return shape;
  // 줄마다 조회 조건 값(ty_trade)이 있다. 카드사 목록은 15(응답 주소 /saac0105/15/). 다른 값(2026-12-01·12-07 실제: 6, 국세청 자료로 보임)이면 받지 않는다.
  const other = rows.filter((r) => r.ty_trade !== undefined && String(r.ty_trade) !== CARD_SCREEN.trade);
  if (other.length) return `카드사 목록이 아닙니다(조회 조건 값 ${String(other[0].ty_trade)}인 줄 ${cnt(other.length)}줄). 받지 않고 이전 자료를 그대로 둡니다`;
  return "";
}


// ── 엑셀로 올린 카드 자료(0.11.2, 사용자 2026-12-08: 롯데카드는 엑셀로 올림) ──
// 자료 칸에서 「엑셀」 항목을 골라 한 번 더 조회한다(2026-12-08 실제 항목: 4. 엑셀 — 「엑셀(국세청)」「엑셀(화물복지)」는 아님).
// 받는 값으로 고른다(빼는 목록 아님): 조회 조건 값이 모두 엑셀 값(CARD_SCREEN.excelValue)인 목록만.
export function checkExcelCardRows(rows) {
  const shape = badCardShape(rows);
  if (shape) return shape;
  const trades = [...new Set(rows.map((r) => String(r.ty_trade ?? "")))];
  if (trades.length > 1) return `조회 조건 값이 다른 줄이 섞여 있습니다(${trades.join("·")})`;
  if (trades[0] === CARD_SCREEN.trade) return "엑셀 목록이 아니라 카드사 목록입니다";
  if (trades[0] !== CARD_SCREEN.excelValue) return `엑셀 목록이 아닙니다(조회 조건 값 ${trades[0]})`;
  return "";
}
/** 엑셀 항목을 고른 뒤 온 응답 가운데 엑셀 목록인 마지막 것. 없으면 null(엑셀 자료 0줄이면 응답에 줄이 없어 오지 않는다). */
export const pickExcelCapture = (got) => got.findLast((m) => !checkExcelCardRows(m.rows)) ?? null;
/**
 * 엑셀 항목을 고른 뒤 온 응답들 → { capture } 또는 { error }.
 * 엑셀 목록이 오면 그것, 빈 목록만 오면 capture null(0줄). 아무것도 안 오거나 엑셀 목록이 아니면 오류 —
 * 받는 쪽이 단계를 실패로 두어 이전에 받은 카드 자료(엑셀 조각 포함)를 지우지 않는다.
 */
export function excelResult(got) {
  const capture = pickExcelCapture(got);
  if (capture) return { capture };
  if (!got.length) return { error: "엑셀 자료 응답이 오지 않았습니다" };
  const filled = got.filter((m) => m.rows.length);
  return filled.length ? { error: checkExcelCardRows(filled.at(-1).rows) } : { capture: null };
}
// ── 올해 목록만(0.11.4, 2026-12-08: 열린 위하고 탭이 작년 기수여서 2025년 목록이 올해 것 자리에 저장됨) ──
/** 화면을 올해 기수·연도로 맞춘 주소. 열린 탭 주소에서 기수·연도를 못 읽으면 열린 탭 그대로(받은 뒤 기간 확인이 거른다). */
export const thisYearScreenUrl = (fromUrl, screen, now = new Date()) => smartaScreenUrl(fromUrl, screen, seoulYear(now)) || smartaScreenUrl(fromUrl, screen);
/** 카드 목록 응답 열쇠(dt_from=YYYYMMDD…)의 조회 연도. 없으면 null. */
export const cardYearOf = (key) => { const m = String(key ?? "").match(/(?:^|&)dt_from=(\d{4})\d{4}/); return m ? +m[1] : null; };
/** 올해 기간으로 조회한 응답만 고른다. other = 걸러 낸 응답의 연도(오류 글에 씀). */
export function cardCapturesOfYear(got, year) {
  const keep = got.filter((m) => cardYearOf(m.key) === year);
  return { got: keep, other: [...new Set(got.filter((m) => cardYearOf(m.key) !== year).map((m) => cardYearOf(m.key)))] };
}
/** 카드사 조건(15)으로 조회한 빈 응답(그해 카드 자료가 아직 없음, 1월 등): 요청 경로 /saac0105/15/ 로 알아본다. */
const emptyCompanyList = (m) => !(m.rows || []).length && new RegExp(`/saac0105/${CARD_SCREEN.trade}/`).test(String(m.shape ?? ""));
/** 받은 응답 가운데 카드사 목록(조건 값 15)이 있는가. 화면 스크립트가 카드사 목록이 올 때까지 기다리는 데 쓴다. */
export const hasCompanyList = (caps) => caps.some((m) => !checkCardRows(m.rows));
/** 카드사 조건으로 조회한 0줄 응답만 왔는가(줄 있는 목록은 없음). 화면 스크립트는 이때 끝까지 기다린 뒤 0줄 목록으로 받는다. */
export const onlyEmptyCompanyList = (caps) => !hasCompanyList(caps) && caps.some(emptyCompanyList);
/**
 * 받은 카드 응답 나누기(0.11.4). 2026-12-08 실제: 조건 값 6 목록이 먼저 오고 카드사 목록이 늦게 와, 온 자리만으로 나누면 카드사 목록을 놓친다.
 * company = 올해 기간의 카드사 목록인 마지막 응답(언제 왔든). excel = 엑셀 항목을 고른 뒤(cut 자리부터) 온 올해 응답 가운데 카드사 목록이 아닌 것.
 * other = 올해가 아닌 응답의 연도.
 */
export function splitCardCaptures(caps, cut, year) {
  const mine = (m) => cardYearOf(m.key) === year, isCo = (m) => !checkCardRows(m.rows);
  return {
    // 줄 있는 카드사 목록이 먼저, 없을 때만 0줄 카드사 목록(그해 카드 자료가 아직 없음): 잠깐 온 빈 응답이 실제 목록을 밀어내지 않게.
    company: caps.findLast((m) => mine(m) && isCo(m)) ?? caps.findLast((m) => mine(m) && emptyCompanyList(m)) ?? null,
    excel: caps.slice(cut).filter((m) => mine(m) && !isCo(m)),
    other: cardCapturesOfYear(caps, year).other,
  };
}
/** 못 받았을 때 알림에 붙이는 요약: 응답마다 조회 연도·조건 값·줄 수(금액·이름은 담지 않는다). */
export const cardCapturesNote = (caps) => caps.map((m) => {
  const y = cardYearOf(m.key), t = [...new Set(m.rows.map((r) => String(r.ty_trade ?? "없음")))].join("·") || "없음";
  return `${y ? y + "년" : "기간 모름"} 조건 값 ${t} ${cnt(m.rows.length)}줄`;
}).join(" / ") || "없음";
/** 조회 조건 목록에서 고를 값을 못 찾았을 때의 알림: 지금 값과 목록에 보인 항목 이름(조건 이름일 뿐 자료 값이 아니다). */
export function pickFailNote(name, now, items) {
  const list = items.slice(0, 12).map((t) => String(t).slice(0, 30)).join(", ");
  return `'${name}' 목록에서 고를 값을 찾지 못했습니다(지금 값: ${now ?? "못 읽음"} / 목록에 보인 항목: ${list || "없음 — 목록이 열리지 않았을 수 있음"})`;
}
/**
 * 신용카드 화면 전표상태 칸 글자 → 문제 글(없으면 빈 글자). 「전체」가 아니면 걸러진 목록이라 받지 않는다. 칸을 못 읽으면(null) 막지 않는다.
 * options = 전표상태 목록의 낱 항목 수(「전체」 빼고). 「확정가능 외 5 건」처럼 항목을 모두 고른 꼴(외 N 건, N+1 = 항목 수)도 전체로 본다(0.11.8).
 */
export function cardStatusProblem(st, options = 0, strict = false) {
  const t = st === null || st === undefined ? "" : String(st).trim();
  // strict: 확장이 목록을 누른 뒤 — 못 읽거나 빈 글자면 막는다(모두 풀린 채 조회하지 않게)
  if (!t) return strict ? "전표상태를 바꾼 뒤 칸 글자를 읽지 못했습니다" : "";
  if (/^(\d+\.\s*)?전체$/.test(t)) return "";
  const m = t.match(/^\S+\s*외\s*(\d+)\s*건$/);
  if (m && options > 0 && Number(m[1]) + 1 === options) return "";
  return `전표상태가 '${t.slice(0, 40)}'(으)로 걸러져 있습니다. 위하고 신용카드 화면에서 전표상태를 「전체」로 바꿔 조회한 뒤 다시 받아 주세요`;
}
/**
 * 받은 카드 목록이 전표상태 「전체」로 조회한 것인가 → 문제 글(없으면 빈 글자). 받는 쪽(collect.js)의 한 곳 판단.
 * 칸 글자를 읽었으면 그 글자와 위하고 화면에서 센 항목 수로(cardStatusProblem — 위하고 화면 쪽과 같은 함수·같은 값). 못 읽었으면 받은 줄로 본다: 「전체」 목록이면 장부 반영 줄(2 전표확정·4 중복전표)과
 * 미반영 줄(1 확정가능·5 미추천)이 함께 있다. 한쪽만 있으면 걸러진 목록일 수 있어 받지 않는다(이전 자료를 그대로 둠).
 */
export function cardListProblem(status, rows, hadRows = false, options = 0) {
  const t = status === null || status === undefined ? "" : String(status).trim();
  // 0줄(그해 카드 자료가 아직 없음): 이 해 자료가 전에 없었으면 받는다. 있었는데 0줄이면 잠깐 온 빈 응답일 수 있어 받지 않는다.
  if (!rows.length && hadRows) return "카드사 목록이 0줄로 왔습니다(이 해 자료가 전에는 있었음). 받지 않고 이전 자료를 그대로 둡니다";
  if (t) return cardStatusProblem(t, options);   // 「○○ 외 n 건」은 위하고 화면에서 센 항목 수(options)가 있어야 「전체」로 본다(보낸 쪽과 같은 판단)
  if (!rows.length) return "";
  const has = (set) => rows.some((r) => set.includes(String(r.ty_jungstat)));
  if (has(["2", "4"]) && has(["1", "5"])) return "";
  return "전표상태 칸을 읽지 못했고 받은 줄이 장부 반영·미반영 한쪽뿐입니다(걸러진 목록일 수 있음). 받지 않고 이전 자료를 그대로 둡니다";
}
/** 전표상태 목록의 「전체」 항목 글자인가(「전체거래처」 같은 다른 칸 글자는 아니다). */
export const isStatusAllItem = (t) => /^(\d+\.\s*)?전체(\s*선택)?$/.test(String(t ?? "").trim());
/** 전표상태 목록의 낱 항목 글자인가. */
export const isStatusOption = (t) => /^(\d+\.\s*)?(확정가능|전표확정|확정제외|중복전표|미추천|삭제)$/.test(String(t ?? "").trim());
/** 확장이 전표상태를 「전체」로 바꾸지 못했을 때의 알림: 지금 값과 목록에 보인 항목 이름. */
export function statusPickFailNote(now, items) {
  const list = items.slice(0, 12).map((t) => String(t).slice(0, 20)).join(", ");
  return `전표상태를 「전체」로 바꾸지 못했습니다(지금: ${now ?? "못 읽음"} / 목록에 보인 항목: ${list || "없음"}). 위하고 신용카드 화면에서 전표상태를 「전체」로 바꿔 조회한 뒤 다시 받아 주세요`;
}
/**
 * 신용카드를 못 받았을 때 남기는 조각 묶음(0.11.9): 전에 받은 조각은 그대로 두고, 줄 없는 「진단」 조각에 까닭과 한 일을 적는다.
 * 한 일(trail)은 조건 이름·줄 수뿐이다(금액·이름은 담지 않는다). 다음에 제대로 받으면 조각을 통째로 바꾸므로 진단은 사라진다.
 */
export function cardDiagParts(old, { version, error, trail = [] }) {
  const keep = Object.fromEntries(Object.entries(old || {}).filter(([k]) => k !== "진단").map(([k, p]) => [k, { at: p.at, rows: p.rows || [], info: p.info }]));
  return { ...keep, 진단: { rows: [], info: { 버전: version, 오류: String(error), 한일: trail.join(" / ").slice(0, 8000) } } };
}
/** 엑셀 목록 조각 열쇠: 기간이 같은 카드사 목록 조각을 덮지 않게 뒤에 표시를 붙인다. */
export const excelCardKey = (key) => `${key}&자료=엑셀`;

/** 위하고 [조회] 단추 글자인가. 단축키가 붙은 '조회(F12)'·'조회 F12'도 받는다. */
export const isQueryLabel = (t) => /^조회(\s*\(?F\d{1,2}\)?)?$/.test(String(t ?? "").trim());

// ── 작년 분개장(0.7.0): 한 번 받으면 보관하고, 작년 시산표 금액이 그대로면 다시 받지 않는다(사용자 2026-11-30) ──
const fnv = (s) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16).padStart(8, "0"); };
const isNumLike = (v) => typeof v === "number" || (typeof v === "string" && /^-?[\d,]+(\.\d+)?$/.test(v.trim()));

/** 시산표 줄 → 지문 "계정수:해시". 5자리 계정 줄의 숫자 칸만(이름 등 글자는 뺌), 계정 순으로. 계정 줄이 없으면 null. */
export function trialFingerprint(rows) {
  const acc = (rows || []).filter((r) => /^\d{5}$/.test(String(r?.cd_acctit ?? "").trim()))
    .map((r) => [String(r.cd_acctit).trim(), Object.keys(r).filter((k) => k !== "cd_acctit" && isNumLike(r[k])).sort().map((k) => `${k}=${String(r[k]).replace(/,/g, "").trim()}`).join("&")])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1));
  if (!acc.length) return null;
  return `${acc.length}:${fnv(acc.map((x) => x.join("|")).join("\n"))}`;
}

const MAX_AGE_DAYS = 30;
/** 보관한 작년 분개장 조각(stored: {at, rows, info})을 그대로 쓸지. tb: 이번에 읽은 작년 시산표 {fp, asOf} 또는 null. */
export function decidePrevJournal({ stored, tb, prevYear, now }) {
  if (!stored) return { reuse: false, why: "처음 받음" };
  if (!tb?.fp) return { reuse: false, why: "작년 시산표를 읽지 못해 다시 받음" };
  if (tb.asOf !== `${prevYear}-12-31`) return { reuse: false, why: `작년 시산표 기준일이 ${tb.asOf}라 다시 받음` };
  if (stored.info?.지문기준일 !== `${prevYear}-12-31`) return { reuse: false, why: "보관한 것이 다른 해 것" };
  if (stored.info?.지문 !== tb.fp) return { reuse: false, why: "작년 시산표 금액이 바뀜" };
  if (now - new Date(stored.at) > MAX_AGE_DAYS * 86400000) return { reuse: false, why: `받은 지 ${MAX_AGE_DAYS}일이 지남` };
  return { reuse: true, why: "작년 시산표 금액이 그대로라 보관한 것을 씀" };
}

// ── 거래처별초기이월 계정별 거래처 값(0.9.7) ──
// 위하고 화면은 왼쪽 계정 줄을 하나씩 눌러야 그 계정의 거래처별 값이 온다(사용자 2026-12-01). 「지금 모으기」가 계정을 차례로 눌러 받는다.

/** 초기이월 목록 줄 → 누를 계정 [{ code, name, key }] (계정코드가 같은 줄은 한 번, 화면 순서). */
export function openingAccounts(rows) {
  const out = [], seen = new Set();
  for (const r of rows || []) {
    const code = String(r?.cd_acctit ?? "").trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, name: String(r.nm_acctit ?? "").trim(), key: String(r.key_acctit ?? "").trim(), forw: String(r.key_forw ?? "").trim() });
  }
  return out;
}

/** 계정을 누른 뒤 온 응답이 어느 계정 것인지: 요청 값(열쇠)에 그 계정코드·계정 열쇠가 있거나, 줄이 모두 그 계정이면 그 계정. 모르면 "".
 *  0.9.9: 실제 응답(2026-12-01)은 /sabm0109/bsfdetail_01, 요청 bsforw_key = 목록 줄의 key_forw, 줄 칸 cd_trade·nm_trade·mn_tr·key_forw. */
export function openingAccountOf(key, rows, accounts) {
  const ps = String(key || "").split("&").slice(1).map((kv) => [kv.slice(0, kv.indexOf("=")), kv.slice(kv.indexOf("=") + 1).trim()]);
  const forw = ps.find(([k]) => k === "bsforw_key")?.[1];
  if (forw) { const hit = accounts.filter((a) => a.forw && a.forw === forw); if (hit.length === 1) return hit[0].code; }
  const vals = ps.map(([, v]) => v);
  const byVal = accounts.filter((a) => vals.includes(a.code) || (a.key && vals.includes(a.key)));
  if (byVal.length === 1) return byVal[0].code;
  const forws = new Set((rows || []).map((r) => String(r?.key_forw ?? "").trim()).filter(Boolean));
  if (forws.size === 1) { const f = [...forws][0], hit = accounts.filter((a) => a.forw === f); if (hit.length === 1) return hit[0].code; }
  const codes = new Set((rows || []).map((r) => String(r?.cd_acctit ?? "").trim()).filter(Boolean));
  if (codes.size === 1) { const c = [...codes][0]; if (accounts.some((a) => a.code === c)) return c; }
  return "";
}

// 위하고 회사 확인(1단계, 사용자 결정 2026-12-08): 위하고에서 다른 회사로 바꾼 채 모으면 지금 회사 자료가 덮이므로,
// 처음 모은 회사의 위하고 회사 번호(SmartA 주소 cno)를 기억하고 다른 회사 자료는 받지 않는다. 회사 번호는 자료 줄에 넣지 않는다.
/** 기억한 위하고 회사 번호를 두는 확장 저장소 열쇠. */
export const COMPANY_KEY = "wehagoCno";
export const cnoOf = (url) => (String(url || "").match(/[?&]cno=([^&#]+)/) || [])[1] || "";

/** 모을 SmartA 탭: 지금 보고 있는 탭이 SmartA 면 그 탭, 아니면 열린 SmartA 탭이 모두 같은 회사일 때 첫 탭(예전 확장과 같은 규칙). */
/** 응답을 낳은 요청의 위하고 회사 번호: 요청 주소 → 요청 본문(폼·JSON) → 화면 주소 순서(화면 주소는 화면 안에서 옮겨 다니면 빠질 수 있음). */
export function requestCno(url, body, pageUrl) {
  const b = String(body || "");
  return cnoOf(url) || (b.match(/(?:^|&)cno=([^&]+)/) || b.match(/"cno"\s*:\s*"?([^",}\s]+)/) || [])[1] || cnoOf(pageUrl);
}
const screenOk = (url) => { try { return !!smartaScreenUrl(url, "SABK0113"); } catch { return false; } };
export function pickSmartaTab(tabs, activeId) {
  const ok = tabs.filter((t) => cnoOf(t.url) && screenOk(t.url));
  if (!ok.length) return null;
  const mine = ok.find((t) => t.id === activeId);
  if (mine) return mine;
  if (new Set(ok.map((t) => cnoOf(t.url))).size > 1) throw new Error("위하고 회계 화면이 여러 회사로 열려 있습니다. 모을 회사의 화면을 앞에 띄운 뒤 다시 누르세요");
  return ok[0];
}

/** 기억한 회사(saved)와 지금 위하고 회사(now)를 견준다. → {ok, remember?} 또는 {ok:false, error}. */
export function companyCheck(saved, now) {
  if (!now) return { ok: false, error: "위하고 화면 주소에서 회사 번호를 읽지 못해 받지 않았습니다" };
  if (!saved) return { ok: true, remember: now };
  if (saved !== now) return { ok: false, error: `위하고에 다른 회사(회사 번호 ${now})가 열려 있어 받지 않았습니다. 이 확장은 회사 번호 ${saved} 자료만 모읍니다` };
  return { ok: true };
}

/** 받은 위하고 응답(m.cno = 그 화면 주소의 회사 번호)이 기억한 회사 것이 아니면 true(버림). 인트라넷 자료와, 기억한 회사가 없을 때는 예전처럼 받는다. */
export const otherCompany = (saved, m) => !!saved && /^wehago_/.test(String(m.source || "")) && m.cno !== saved;

// 카드 단계 결과 읽기(0.11.13): 엑셀 조회까지 못 갔으면(excel 없음) 받지 않는다 — 늦게 온 카드사 목록만으로 통째로 바꾸면
// 전에 받은 엑셀 조각이 사라진다(0.11.12 검토).
export function cardRunPlan(r) {
  const error = r?.excel ? "" : `엑셀 자료 조회까지 가지 못했습니다${r?.error ? `(${r.error})` : ""}. 받지 않고 이전 자료를 그대로 둡니다`;
  return { how: "목록 고르기", error };
}

/**
 * 계정별 거래처 값(초기이월): 이번에 못 받은 계정은 예전 조각(받은 시각 포함)을 그대로 둔다(코덱스 검토 확장 M03).
 * 예전에는 받은 계정만으로 통째로 바꿔, 못 받은 계정의 예전 거래처 값이 사라졌다. 진단 조각은 예전 것을 쓰지 않는다.
 */
export function keepMissingOpening(parts, oldParts, missing) {
  const out = { ...parts };
  for (const code of missing) {
    const p = oldParts?.[code];
    if (p && !(code in out)) out[code] = { at: p.at, rows: p.rows || [], ...(p.info ? { info: p.info } : {}) };
  }
  return out;
}

// ── 해가 바뀌는 받기(2026-12-17 연도 넘어갈 때 점검 「가」) ──
// 1월 첫 받기는 올해 자리(분개장·시산표·초기이월)를 새해 것으로 통째로 바꾼다. 그때 자리에 있던 작년 것을 잃으면
// 새해 전표가 아직 없을 때 화면이 비고, 위하고가 이월하기 전 초기이월을 셀 수도 없다. 그래서 바꾸기 전에 작년 것을 「작년」 자리로 옮긴다.
// 작년 자리에는 작년·그 앞 해 것만 남긴다(계산은 web/src/calc/yearview.ts 가 열쇠의 해로 가른다).
const yearIn = (k, name) => { const m = new RegExp(`(?:^|&)${name}=(\\d{4})`).exec(k); return m ? +m[1] : null; };
const journalYearOf = (k) => yearIn(k, "start_date");
const trialYearOf = (k, p) => { const d = String(p?.info?.기준일 ?? ""); return /^\d{4}/.test(d) ? +d.slice(0, 4) : yearIn(k, "search_date"); };
const gisuOf = (k) => { const m = /(?:^|&)gisu=(\d+)/.exec(k); return m ? +m[1] : null; };
/** 초기이월 조각의 기수: 열쇠의 gisu, 없으면 줄의 gisu(모두 같을 때만). */
const partGisu = (k, p) => { const g = gisuOf(k); if (g) return g; const gs = [...new Set((p?.rows || []).map((r) => +r.gisu).filter((x) => x > 0))]; return gs.length === 1 ? gs[0] : null; };
const keepPart = (p) => ({ at: p.at, rows: p.rows || [], ...(p.info ? { info: p.info } : {}) });

/** 보관한 작년 분개장 중 그해(year) 조각. 없으면 null. */
export function storedPrevJournal(all, year) {
  const hit = Object.entries(all.wehago_journal_prev?.parts || {}).filter(([k]) => journalYearOf(k) === year).map(([, p]) => p);
  return hit.sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null;
}

/** 저장할 것 → { save: replaceSources 에 넘길 것(작년 자리로 옮긴 것 포함), changed: 올해 자리의 해가 바뀌었는지 }. all = 지금 저장소. */
export function yearSave(all, source, parts) {
  const save = { [source]: parts };
  const old = all[source]?.parts || {};
  const merge = (prevSource, yearOf, newYear, moved) => {
    const out = {};
    for (const [k, p] of Object.entries(all[prevSource]?.parts || {})) { const y = yearOf(k, p); if (y && y < newYear && y >= newYear - 2) out[k] = keepPart(p); }
    for (const [k, p] of moved) out[k] = keepPart(p);
    return out;
  };
  if (source === "wehago_journal" || source === "wehago_trial_balance") {
    const yearOf = source === "wehago_journal" ? journalYearOf : trialYearOf;
    const ny = Math.max(0, ...Object.entries(parts).map(([k, p]) => yearOf(k, p) ?? 0));
    const moved = Object.entries(old).filter(([k, p]) => { const y = yearOf(k, p); return y && y < ny && y >= ny - 2; });
    if (!ny || !moved.length) return { save, changed: false };
    save[`${source}_prev`] = merge(`${source}_prev`, yearOf, ny, moved);
    return { save, changed: true };
  }
  if (source === "wehago_journal_prev" || source === "wehago_trial_balance_prev") {
    const yearOf = source === "wehago_journal_prev" ? journalYearOf : trialYearOf;
    const ny = Math.max(0, ...Object.entries(parts).map(([k, p]) => yearOf(k, p) ?? 0));
    if (!ny) return { save, changed: false };
    // 새로 받은 해의 예전 조각은 새것으로 바뀌고, 그 앞 해 것(1월에 아직 작년 말 기준으로 보는 동안 필요)은 남긴다.
    const keep = {};
    for (const [k, p] of Object.entries(old)) { const y = yearOf(k, p); if (y && y < ny && y >= ny - 1) keep[k] = keepPart(p); }
    save[source] = { ...keep, ...parts };
    return { save, changed: false };
  }
  if (source === "wehago_opening") {
    const gNew = Math.max(0, ...Object.entries(parts).map(([k, p]) => partGisu(k, p) ?? 0));
    const oldMain = Object.keys(old).find((k) => k.split("&")[0] === "bsflist_01");
    const gOld = oldMain ? partGisu(oldMain, old[oldMain]) : null;
    if (!gNew || !gOld || gOld >= gNew) return { save, changed: false };
    save.wehago_opening_prev = Object.fromEntries(Object.entries(old).filter(([k, p]) => partGisu(k, p) === gOld).map(([k, p]) => [k, keepPart(p)]));
    save.wehago_opening_trade_prev = Object.fromEntries(Object.entries(all.wehago_opening_trade?.parts || {}).filter(([k]) => k !== "진단").map(([k, p]) => [k, keepPart(p)]));
    return { save, changed: true };
  }
  return { save, changed: false };
}

// ── 해마다 따로 받기(2026-12-17 연도 넘어갈 때 점검 「마」) ──
// 1월에는 위하고에 새 기수 화면이 아직 없거나 비어 있을 수 있다. 그때 올해 것을 못 받았다고 작년 확정 자료(결산·급여)까지 버리지 않게
// 해마다 따로 받고 따로 실패한다. 받은 응답은 연 화면의 해(기수·연도 칸)와 맞을 때만 쓴다.

/**
 * 해마다 받은 결과 → 저장할 조각. results: [{ year, part }] 또는 [{ year, error }] (받은 순서). old = 예전 조각(열쇠 year=YYYY).
 * keep(year, oldPart): 못 받은 해의 예전 조각을 남길지. 모든 해를 못 받으면 { error }(단계 실패, 아무것도 바꾸지 않음).
 */
export function settleYears(results, old, keep) {
  const parts = {}, bits = [];
  let failed = 0;
  for (const r of results) {
    const k = `year=${r.year}`;
    if (r.part) { parts[k] = r.part; bits.push(`${r.year}년 ${cnt(r.part.rows.length)}줄`); continue; }
    failed += 1;
    const prev = old?.[k];
    const kept = prev && keep(r.year, prev) ? keepPart(prev) : null;
    if (kept) parts[k] = kept;
    bits.push(`${r.year}년 못 받음(${r.error})${kept ? " · 예전 것 그대로" : ""}`);
  }
  if (failed === results.length) return { error: results.map((r) => `${r.year}년 못 받음(${r.error})`).join(" · ") };   // 단계 실패: 예전 것은 모두 그대로
  return { parts, bits, failed };
}

/**
 * 받은 응답이 year 해 것인가 → 문제 글(맞거나 알 수 없으면 빈 글자). url = 확장이 연 화면 주소.
 * 요청의 기수(gisu)가 연 화면의 기수와 다르거나, 요청의 연도 칸(ym_insa·ac_start_date·start_date·dt_from)이 그해가 아니면 다른 해 응답이다.
 */
export function responseYearProblem(key, year, url) {
  const k = String(key ?? "");
  const want = +((String(url ?? "").match(/[?&]gisu=(\d+)/) || [])[1]);
  const got = gisuOf(k);
  if (want && got && want !== got) return `다른 해 화면의 응답(받은 기수 ${got}, 연 화면 기수 ${want})`;
  for (const name of ["ym_insa", "ac_start_date", "start_date", "dt_from"]) {
    const y = yearIn(k, name);
    if (y && y !== year) return `${year}년이 아닌 ${y}년 응답(${name})`;
  }
  return "";
}

/** 0줄 분개장: 같은 해에 줄이 있던 분개장을 0줄로 바꾸지 않는다(새해 첫 0줄은 저장 — 작년 것은 yearSave 가 작년 자리로 옮긴다). */
export function journalEmptyProblem(all, key, rows) {
  if (rows > 0) return "";
  const y = journalYearOf(String(key ?? ""));
  const had = Object.entries(all?.wehago_journal?.parts || {}).some(([k, p]) => journalYearOf(k) === y && (p.rows || []).length > 0);
  return had ? `${y}년 분개장이 0줄로 왔습니다(전에는 줄이 있었음). 받지 않고 예전 것을 그대로 둡니다. 위하고에서 그해 전표를 정말 모두 지웠다면 분개장 화면에서 조회가 0건인지 확인해 주세요` : "";
}
