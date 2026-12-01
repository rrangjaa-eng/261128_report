// 예전 프로그램 입력 파일(입력/법인세신고.csv·주주.csv·고정자산.csv)을 결산 답 칸으로 옮긴다.
// 파일은 이 브라우저에서만 읽고 답(이 브라우저 저장소)에만 넣는다. 저장소(코드)에는 회사 숫자를 두지 않는다.
import type { PriorReturn } from "./credits";

/** 따옴표를 아는 간단한 CSV 읽기. 맨 앞 BOM 은 뺀다. */
export function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const t = text.replace(/^﻿/, "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]!;
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && t[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  if (!head) return [];
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.trim(), (r[i] ?? "").trim()])));
}

const n = (v: string | undefined) => {
  const t = (v ?? "").replace(/[,\s원]/g, "");
  return t !== "" && Number.isFinite(Number(t)) ? Number(t) : undefined;
};

/** 신고서 칸 이름 → 답 열쇠(pr_*). */
export const PRIOR_FIELDS: [keyof PriorReturn, string, string][] = [
  ["base", "과세표준", "과세표준"], ["bookPretax", "장부세전이익", "장부 세전이익(결산서)"], ["computed", "산출세액", "산출세액"],
  ["reduction", "특별감면", "중소기업 특별세액감면"], ["empCredit", "고용공제", "고용 세액공제(쓴 것)"], ["carry", "공제이월", "다음 해로 넘긴 공제(공제 이월)"],
  ["nong", "농특세", "농어촌특별세"], ["total", "총부담세액", "총부담세액"], ["paid", "기납부세액", "기납부세액(원천징수 등)"],
  ["local", "지방소득세", "지방소득세"], ["carDep", "승용차상각비", "승용차 감가상각비"], ["carOver", "승용차상각초과", "승용차 감가상각 한도 초과(누계)"],
];

/**
 * 법인세신고.csv → 답. year = 결산할 해. (year−1) 해의 '확정' 줄을 작년 신고서 칸(pr_*)으로, year 해 '중간예납' 줄의 실제납부를 pr_interim 으로.
 * 찾은 것이 없으면 빈 답과 까닭.
 */
export function corpTaxCsvAnswers(text: string, year: number): { answers: Record<string, number>; note: string } {
  const rows = readCsv(text);
  const fin = rows.find((r) => n(r["연도"]) === year - 1 && r["구분"] === "확정");
  const mid = rows.find((r) => n(r["연도"]) === year && r["구분"] === "중간예납");
  const out: Record<string, number> = {};
  if (fin) for (const [k, col] of PRIOR_FIELDS) { const v = n(fin[col]); if (v !== undefined) out[`pr_${k}`] = v; }
  if (mid) { const v = n(mid["실제납부"]) ?? n(mid["차감납부세액"]); if (v !== undefined) out.pr_interim = v; }
  const got = [fin ? `${year - 1}년 확정 신고` : "", mid ? `${year}년 중간예납` : ""].filter(Boolean);
  return { answers: out, note: got.length ? `${got.join("·")}를 넣었습니다.` : `${year - 1}년 '확정' 줄을 찾지 못했습니다.` };
}

/**
 * 주주.csv(이름,지분율,미성년자,회사급여,다른금융소득,그밖소득) → sh_N_* 답. 회사급여가 '예'면 어느 사원인지 이름으로 짐작하지 않고 고르게 비워 둔다.
 */
export function shareholderCsvAnswers(text: string): { answers: Record<string, string | number>; note: string } {
  const rows = readCsv(text).filter((r) => r["이름"]);
  const out: Record<string, string | number> = {};
  let pick = 0;
  rows.forEach((r, i) => {
    out[`sh_${i}_name`] = r["이름"]!;
    const share = n(r["지분율"]); if (share !== undefined) out[`sh_${i}_share`] = share <= 1 ? share * 100 : share;
    if (r["미성년자"]) out[`sh_${i}_minor`] = r["미성년자"] === "예" ? "예" : "아니오";
    if (r["회사급여"] === "아니오") out[`sh_${i}_wage`] = "받지 않음";
    else if (r["회사급여"] === "예") pick++;
    const fin = n(r["다른금융소득"]); if (fin !== undefined) out[`sh_${i}_fin`] = fin;
    const other = n(r["그밖소득"]); if (other !== undefined) out[`sh_${i}_other`] = other;
  });
  return { answers: out, note: `${rows.length}명을 넣었습니다.${pick ? ` 회사 급여를 받는 ${pick}명은 사원 목록에서 골라 주세요.` : ""}` };
}

/** 고정자산.csv(기준연도,자산,계정,취득일,취득가,상각률,…,당기상각) → 그해 감가상각비 합(depAnnual)과 차량운반구 몫(depCar). */
export function fixedAssetCsvAnswers(text: string, year: number): { answers: Record<string, number>; note: string } {
  const rows = readCsv(text).filter((r) => n(r["기준연도"]) === year);
  if (!rows.length) return { answers: {}, note: `${year}년 줄을 찾지 못했습니다.` };
  const sum = (xs: Record<string, string>[]) => xs.reduce((s, r) => s + (n(r["당기상각"]) ?? 0), 0);
  // 계정 칸은 위하고 고정자산관리대장의 계정 이름 그대로라 차량운반구 몫만 이 글자로 나눈다(장부 줄과 잇는 데는 쓰지 않음).
  const car = rows.filter((r) => r["계정"] === "차량운반구");
  return { answers: { depAnnual: sum(rows), depCar: sum(car) }, note: `${year}년 자산 ${rows.length}개의 당기 상각비를 넣었습니다.` };
}

/** 답(pr_*) → 작년 신고서. 하나도 없으면 null. */
export function priorFrom(a: Record<string, unknown>): PriorReturn | null {
  const out: PriorReturn = {};
  for (const [k] of PRIOR_FIELDS) { const v = a[`pr_${k}`]; if (typeof v === "number") out[k] = v; }
  return Object.keys(out).length ? out : null;
}

// ── 예전 프로그램 설정 파일(항목,값): 입력/배당설정.csv · 입력/신용평가.csv ──
const settings = (text: string) => new Map(readCsv(text).filter((r) => r["항목"] && r["값"]).map((r) => [r["항목"]!, r["값"]!]));
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
type Out = { answers: Record<string, string | number>; note: string; store?: Record<string, unknown>; skipped: string[] };

/** 배당설정.csv → 배당 판단 답(dv_*)·감면 물음 답(region·youngFounder·labApproved·venture)·승용차(carKind·carLog)·최소 보유현금(저장 열쇠 minCash). */
export function dividendSettingsAnswers(text: string): Out {
  const s = settings(text), a: Record<string, string | number> = {}, store: Record<string, unknown> = {}, used = new Set<string>();
  const pick = (from: string, to: string, ok: readonly string[]) => { const v = s.get(from); if (v && ok.includes(v)) { a[to] = v; used.add(from); } };
  const amount = (from: string, to: string) => { const v = n(s.get(from)); if (v !== undefined) { a[to] = v; used.add(from); } };
  const date = (from: string, to: string) => { const v = s.get(from); if (v && isDate(v)) { a[to] = v; used.add(from); } };
  pick("큰지출", "dv_big", ["없음", "있음"]); amount("큰지출금액", "dv_bigAmt"); date("큰지출시기", "dv_bigDate");
  pick("대출연장", "dv_loanExtend", ["예", "아니오"]); date("주총일", "dv_meet"); date("지급일", "dv_pay"); amount("예상순이익", "dv_netIncome");
  pick("임원퇴직금규정", "dv_retireRule", ["있음", "없음"]); pick("임원보수한도", "dv_payCap", ["있음", "없음"]);
  pick("급여변경", "dv_wage", ["없음", "올림", "내림"]); pick("주식증여", "dv_gift", ["없음", "있음"]);
  pick("퇴직금계획", "dv_retire", ["없음", "있음"]); amount("퇴직금유보", "dv_retireAmt");
  // 본점 위치: 과밀억제권역 '예' → 그 안, 수도권 '아니오' → 밖, 과밀억제 '아니오'이고 수도권 '예' → 수도권 안(과밀억제권역 밖). '모름'은 넣지 않는다.
  const dense = s.get("과밀억제"), capital = s.get("수도권");
  const region = dense === "예" ? "수도권 과밀억제권역" : capital === "아니오" ? "수도권 밖" : dense === "아니오" && capital === "예" ? "수도권 안(과밀억제권역 밖)" : null;
  if (region) { a.region = region; used.add("과밀억제"); used.add("수도권"); }
  pick("청년창업", "youngFounder", ["예", "아니오"]); pick("연구전담", "labApproved", ["예", "아니오"]); pick("벤처", "venture", ["예", "아니오"]);
  const car = s.get("승용차기록");
  if (car === "씀" || car === "안 씀") { a.carKind = "승용차"; a.carLog = car === "씀" ? "예" : "아니오"; used.add("승용차기록"); }
  else if (car === "승용차 없음") { a.carKind = "승용차 아님"; used.add("승용차기록"); }
  const min = n(s.get("최소보유현금")); if (min !== undefined) { store.minCash = min; used.add("최소보유현금"); }
  const skipped = [...s.keys()].filter((k) => !used.has(k));
  return { answers: a, store, skipped, note: `배당설정 ${used.size}개 항목을 넣었습니다.${skipped.length ? ` 넣지 않은 항목: ${skipped.join("·")}(장부·정관·작년 신고서 칸에서 읽거나 「모름」).` : ""}` };
}

const CREDIT_PICK: [string, string, readonly string[]][] = [
  ["대표신용점수", "cr_ceo", ["900 이상", "800~899", "800 미만"]], ["금융연체", "cr_delinq", ["없음", "있음"]], ["체납", "cr_tax", ["없음", "있음"]],
  ["소송압류", "cr_suit", ["없음", "있음"]], ["결산방식", "cr_audit", ["세무사 결산", "외부감사"]], ["사업장", "cr_site", ["임차", "자가"]],
];
const CREDIT_TEXT: [string, string][] = [["인증", "cr_cert"], ["작년_평가사", "cr_lastAgency"], ["작년_등급", "cr_lastGrade"], ["작년_현금흐름등급", "cr_lastCR"], ["작년_지적사항", "cr_lastNote"]];
const CREDIT_NUM: [string, string][] = [["대표동종경력", "cr_exp"], ["작년_결산연도", "cr_lastYear"], ["작년_부채비율", "cr_lastDebt"], ["작년_자기자본비율", "cr_lastEquity"],
  ["작년_차입금의존도", "cr_lastBorrow"], ["작년_유동비율", "cr_lastCurrent"], ["작년_영업이익률", "cr_lastOpm"], ["작년_이자보상배율", "cr_lastIcr"], ["작년_매출액", "cr_lastRevenue"]];

/** 신용평가.csv → 신용평가 답(cr_*)·설립일(founded). 대출만기일은 차입처를 알 수 없어 넣지 않는다(본인 확인표 「자금」에서 차입처별로 넣음). */
export function creditSettingsAnswers(text: string): Out {
  const s = settings(text), a: Record<string, string | number> = {}, used = new Set<string>();
  const num = (v: string | undefined) => n((v ?? "").replace(/[%배년]/g, ""));
  for (const [from, to, ok] of CREDIT_PICK) { const v = s.get(from); if (v && ok.includes(v)) { a[to] = v; used.add(from); } }
  for (const [from, to] of CREDIT_TEXT) { const v = s.get(from); if (v) { a[to] = v; used.add(from); } }
  for (const [from, to] of CREDIT_NUM) { const v = num(s.get(from)); if (v !== undefined) { a[to] = v; used.add(from); } }
  for (const [from, to] of [["설립일", "founded"], ["작년_평가일", "cr_lastDate"]] as const) { const v = s.get(from); if (v && isDate(v)) { a[to] = v; used.add(from); } }
  const skipped = [...s.keys()].filter((k) => !used.has(k));
  return { answers: a, skipped, note: `신용평가 ${used.size}개 항목을 넣었습니다.${skipped.length ? ` 넣지 않은 항목: ${skipped.join("·")}.` : ""}` };
}

// ── 그 밖의 예전 입력 파일: 설정.csv · 대출만기.csv · 감가상각비.csv · 팀목표.csv · 예산값.csv ──
/** 저장 열쇠 값을 고쳐 쓰는 방법(지금 값 → 새 값). 이미 든 값과 합쳐야 하는 것(차입처별 만기일·팀 목표)에 쓴다. */
export type Patch = [key: string, next: (cur: unknown) => unknown];
type Out2 = { answers: Record<string, string | number>; note: string; store?: Record<string, unknown>; patch?: Patch[] };
/** 부서(팀) 코드와 장부의 부서 이름. 예전 파일에는 팀 이름만 있어, 장부 부서 하나와 글자 그대로 같을 때만 그 코드로 옮긴다. */
export type Dept = { code: string; name: string };
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const deptOf = (depts: Dept[], name: string) => { const hit = depts.filter((d) => d.name === name); return hit.length === 1 ? hit[0]!.code : null; };

/** 설정.csv(항목,값) → 최소 보유현금(저장 열쇠 minCash). 나머지 기준 값은 새 사이트가 정한 기준을 쓴다. */
export function generalSettingsAnswers(text: string): Out2 {
  const s = settings(text), min = n(s.get("위험_최소보유현금"));
  const rest = [...s.keys()].filter((k) => k !== "위험_최소보유현금" && k !== "회사명");
  return { answers: {}, store: min !== undefined ? { minCash: min } : {},
    note: `${min !== undefined ? "최소 보유현금을 넣었습니다." : "최소 보유현금 줄이 없습니다."}${rest.length ? ` 넣지 않은 항목: ${rest.join("·")}(화면 표시 수·경고 기준은 이 사이트 기준을 씁니다).` : ""}` };
}

/** 대출만기.csv(거래처코드,차입처,새만기일,매년연장,메모) → 차입처별 만기일(저장 열쇠 loanDue, 거래처코드로). 새만기일이 빈 줄은 위하고 값 그대로라 넣지 않는다. */
export function loanDueCsvAnswers(text: string): Out2 {
  const rows = readCsv(text), add: Record<string, string> = {};
  let noCode = 0, noDate = 0;
  for (const r of rows) {
    const code = (r["거래처코드"] ?? "").replace(/^0+/, ""), d = r["새만기일"] ?? "";
    if (!/^\d+$/.test(code)) { noCode++; continue; }
    if (!isDate(d)) { noDate++; continue; }
    add[code] = d.replace(/-/g, "");
  }
  const k = Object.keys(add).length;
  return { answers: {}, patch: k ? [["loanDue", (cur) => ({ ...obj(cur), ...add })]] : [],
    note: `차입처 ${k}곳의 만기일을 넣었습니다.${noDate ? ` 새 만기일이 빈 ${noDate}곳은 위하고 차입금현황 값을 그대로 씁니다.` : ""}${noCode ? ` 거래처코드가 없는 ${noCode}줄은 넣지 않았습니다(이름으로 잇지 않음).` : ""}` };
}

/** 감가상각비.csv(연도,연간감가상각비) → 그해 직접 넣은 감가상각비(depAnnual). */
export function depCsvAnswers(text: string, year: number): Out2 {
  const row = readCsv(text).find((r) => n(r["연도"]) === year), v = row ? n(row["연간감가상각비"]) : undefined;
  return v !== undefined ? { answers: { depAnnual: v }, note: `${year}년 감가상각비 직접 입력 값을 넣었습니다.` } : { answers: {}, note: `${year}년 줄을 찾지 못했습니다.` };
}

/** 팀목표.csv(연도,팀,매출목표,목표수익률) → 팀 목표(저장 열쇠 teamTargets: 해 → d<부서코드> 매출 목표, d<부서코드>:rate 목표 수익률). */
export function teamTargetCsvAnswers(text: string, depts: Dept[]): Out2 {
  const add: Record<string, Record<string, number>> = {}, miss = new Set<string>();
  let k = 0;
  for (const r of readCsv(text)) {
    const y = r["연도"] ?? "", code = deptOf(depts, r["팀"] ?? "");
    if (!/^\d{4}$/.test(y) || !r["팀"]) continue;
    if (!code) { miss.add(r["팀"]!); continue; }
    const id = `d${code}`.replace(/[^\w가-힣-]/g, "_"), rev = n(r["매출목표"]), rate = n((r["목표수익률"] ?? "").replace("%", ""));
    const t = (add[y] ??= {});
    if (rev !== undefined) { t[id] = rev; k++; }
    if (rate !== undefined && rate >= 0 && rate <= 100) { t[`${id}:rate`] = rate; k++; }
  }
  return { answers: {}, patch: k ? [["teamTargets", (cur) => { const o = { ...obj(cur) }; for (const [y, t] of Object.entries(add)) o[y] = { ...obj(o[y]), ...t }; return o; }]] : [],
    note: `팀 목표 ${k}칸을 넣었습니다.${miss.size ? ` 장부 부서 이름과 글자 그대로 같지 않아 넣지 않은 팀: ${[...miss].join("·")}(본인 확인표 팀 목표 칸에서 직접 넣어 주세요).` : ""}` };
}

/** 예산값.csv(연도,구분,대상,값) → 내년 예산 기준 답. budgetYear = 예산을 짜는 해(결산할 해 + 1). 팀 값은 장부 부서 이름과 글자 그대로 같을 때만. */
export function budgetValuesCsvAnswers(text: string, budgetYear: number, depts: Dept[]): Out2 {
  const a: Record<string, number> = {}, miss = new Set<string>();
  const co: Record<string, string> = { 급여인상률: "bg_raise", 물가인상률: "bg_inflation" }, team: Record<string, string> = { 성장률: "bg_g_", 늘릴인원: "bg_h_", 입사월: "bg_hm_" };
  for (const r of readCsv(text)) {
    if (n(r["연도"]) !== budgetYear) continue;
    const kind = r["구분"] ?? "", who = r["대상"] ?? "", v = n((r["값"] ?? "").replace(/[%명월+]/g, ""));
    if (v === undefined) continue;
    if (co[kind]) a[co[kind]!] = v;
    else if (team[kind]) { const code = deptOf(depts, who); if (code) a[`${team[kind]}${code}`] = v; else miss.add(who); }
  }
  const k = Object.keys(a).length;
  return { answers: a, note: k ? `${budgetYear}년 예산 기준 ${k}칸을 넣었습니다.${miss.size ? ` 장부 부서 이름과 같지 않아 넣지 않은 팀: ${[...miss].join("·")}.` : ""}` : `${budgetYear}년 줄을 찾지 못했습니다.` };
}

/** 파일 이름 → 종류. 가져오지 않는 파일은 까닭을 돌려준다. */
export function oldFileKind(name: string): { kind: string } | { why: string } {
  const base = name.replace(/^.*[\\/]/, "").replace(/\.csv$/i, "");
  const kinds: Record<string, string> = { 법인세신고: "corptax", 고정자산: "fixedassets", 주주: "shareholders", 배당설정: "divset", 신용평가: "creditset",
    설정: "general", 대출만기: "loandue", 감가상각비: "dep", 팀목표: "teamtarget", 예산값: "budgetvalues" };
  if (kinds[base]) return { kind: kinds[base]! };
  if (/^(사원|사원급여|급여명세|연말정산)$/.test(base)) return { why: "사람별 자료라 저장하지 않습니다(상시근로자 수는 장부 급여 전표의 사원 코드와 급여 달별 인원으로 셉니다)" };
  if (base === "세법기준") return { why: "세법 값은 「세법 기준」에서 조문을 직접 받아 견줍니다" };
  if (base === "예산확정") return { why: "예산 계산 기준이 바뀌어(매출 총이익 = 매출 − 원가 − 프로젝트 판관비) 「내년 예산」에서 다시 확정해야 실적 비교가 맞습니다. 기준 값은 예산값.csv 로 가져옵니다" };
  if (base === "거래처계좌") return { why: "「지급」 화면의 「예전 거래처계좌.csv 한 번 가져오기」에서 가져옵니다" };
  if (base === "카드결제일") return { why: "카드사별 결제일은 이미 이 사이트에 들어 있습니다" };
  if (base === "프로젝트연결") return { why: "프로젝트 원가는 장부의 프로젝트 코드만 씁니다(사용자 결정). 코드가 없는 전표는 위하고에서 코드를 넣어야 합니다" };
  if (base === "확인결정") return { why: "예전 점검 항목 번호가 이 사이트 점검과 달라 옮길 수 없습니다. 이 사이트 점검에서 다시 정합니다" };
  if (/^(자금일정|자금일정_지난기록|지급계획|출금상세|통장잔액|계좌잔액|이체기록|변경내역|자료기준일)$/.test(base)) return { why: "그때그때의 기록입니다. 지금 값은 장부·자금계획·지급 요청에서 다시 읽습니다" };
  return { why: "예전 프로그램이 장부에서 만든 계산 결과입니다. 이 사이트가 장부에서 직접 계산합니다" };
}
