// 「정한 값」 한 장의 목록(시안 승인 2026-12-28): 결산·세금 계산이 쓰는 값은 모두 여기 한 번씩만 있다.
// 화면(valuesview.ts)·통합 찾기(main.ts)·값 파일의 전과 후(ui.ts)가 이 목록 하나를 읽고, 저장은 setValue 한 길로 한다.
import { yearWords } from "./yearwords";
import { cnt, parseLooseAmount, pctPtT, pctT, wonT } from "../calc/money";
import { toIso } from "../calc/util";
import { findWords, hasWords } from "../find";
import { termShow } from "../termShow";
import { linesOf } from "../calc/how";
import { dropCleared, type ClosingAnswers, type ClosingModel } from "./build";
import { canUse, CREDIT_QUESTIONS } from "./credits";
import { LAST_FIELDS, NONFIN_FIELDS } from "./creditview";
import { DIV_QUESTIONS } from "./divadvice";
import { sameEmp } from "./headcount";
import { goneOption } from "./field";
import { PRIOR_FIELDS } from "./oldinput";
import { agmDay } from "./rules";
import { newShareholderIds, NO_WAGE, OWN_WAGE, shareholderRowOf, shareholderRows } from "./shareholders";
import { NO_SET } from "./teambudget";
import type { Part } from "./view";

type Answers = Record<string, unknown>;
/** ask 앞으로의 계획 · sys 비우면 시스템 값 · fact 회사 사실 · doc 서류에서 옮긴 값. */
export type ValueGroup = "ask" | "sys" | "fact" | "doc";
export const GROUPS: readonly (readonly [ValueGroup, string, string])[] = [
  ["ask", "앞으로의 계획", "본인만 답할 수 있습니다"], ["sys", "비워 두면 시스템 값을 쓰는 것", "다르게 하고 싶을 때만 적습니다"],
  ["fact", "회사 사실", "바뀌었을 때만 고칩니다"], ["doc", "서류에서 옮긴 값", "새 서류를 받을 때 고칩니다"],
];
/** 함께 접히는 묶음의 이름. 열쇠는 주소(#closing/vals/<묶음>)와 서류 줄의 「쓴 값」에도 쓴다. */
export const SETS = {
  use: "감면·공제 직접 정하기", holderPay: "주주별 급여와 다른 소득", budget: "내년 예산 기준", credit: "공제 조건",
  shareholders: "주주", rating: "신용평가 조건", prior: "작년 법인세 신고서", lastRating: "작년 신용평가서",
} as const;
export type ValueSet = keyof typeof SETS;

export interface ValueItem {
  key: string; name: string; group: ValueGroup; set?: ValueSet; part: Part;
  /** 저장된 값(빈 글 = 안 적음)과 그 보이는 글자. */
  value: string; text: string;
  /** 비우면 쓰는 값. 없으면 빈 글. */
  sys: string;
  /** 바꾸면 달라지는 것과 질문. */
  eff: string; q: string;
  /** 고르는 값: [저장 값, 보이는 글자]. 저장 값이 빈 글이면 시스템 값을 쓰겠다는 뜻. */
  options?: [string, string][];
  kind: "text" | "number" | "date"; unit: string;
  /** 꼭 적어야 하는데 비어 있음. */
  need: boolean;
  /** 적은 값이 있을 법하지 않을 때 되묻는 글(oddValue). 막지 않는다. 없으면 빈 글. */
  odd: string;
}

const NUMERIC = new Set(["closingYear", "carryLoss", "headcountNow", "headcountPrev", "hcOther", "hcKin", "hcYouthAdd", "hcYouth", "hcYouthPrev", "hcPrevPrev", "hcPrev3", "hcYouthPrev2", "cr_exp", "prevRevenue", "bg_growth", "bg_raise", "bg_inflation", "cashDividend", "depAnnual", "depCar"]);
/** 숫자 칸: 위 목록, 작년 신고서(pr_*)·고친 공제 금액(ca_*)·주주 숫자 칸. */
export const isNumeric = (k: string) => NUMERIC.has(k) || /^(pr_|ca_)/.test(k) || /^sh_[^_]+_(share|wageAmt|fin|other)$/.test(k) || /^dv_(bigAmt|retireAmt|netIncome)$/.test(k) || /^bg_(g|h|hm)_/.test(k) || /^cr_last(Year|Debt|Equity|Borrow|Current|Opm|Icr|Revenue)$/.test(k);

const unitOf = (k: string): string => !isNumeric(k) || k === "cr_lastYear" ? "" : /^(pr_heads|pr_youth|headcount.*|hc.*|bg_h_.*)$/.test(k) ? "명" : /^bg_hm_/.test(k) ? "월" : k === "cr_exp" ? "년" : k === "cr_lastIcr" ? "배"
  : /_share$|^bg_(growth|raise|inflation|g_.*)$|^cr_last(Debt|Equity|Borrow|Current|Opm)$/.test(k) ? "%" : "원";
const UNITS = ["원", "%", "명", "월", "년", "배"];
/** 숫자 칸 글 → 숫자. 못 읽으면 null. */
const numberOf = (raw: string) => parseLooseAmount(raw, UNITS);
/** 숫자를 칸에 보이는 글자로: 쉼표, 소수는 저장된 그대로. 해(연도)에는 쉼표를 찍지 않는다. */
export const showNumber = (k: string, v: string) => { const n = Number(v); return k === "cr_lastYear" || !Number.isFinite(n) ? v : cnt(n, (v.split(".")[1] ?? "").length); };

/** 음수가 될 수 있는 칸: 손익·성장률·기타 소득·지난 평가서의 비율. */
const MAY_MINUS = /^(dv_netIncome|bg_(growth|raise|inflation|[gh]_.*)|pr_bookPretax|cr_last(Equity|Opm|Icr)|sh_[^_]+_other)$/;
/** 회사 전체 금액이라 이보다 작으면 백만원·억 단위로 적은 것으로 보고 되묻는 칸과 금액. */
const BIG_WON = /^(dv_(bigAmt|retireAmt|netIncome)|cashDividend|prevRevenue|depAnnual|cr_lastRevenue|sh_[^_]+_wageAmt)$/, SMALL_WON = 100_000;
/** 적은 값이 있을 법한 범위·단위·해를 벗어나면 되묻는 글, 아니면 빈 글(문제 분석 6-2). 칸마다의 범위는 여기 한 곳. y = 결산할 해. */
export function oddValue(k: string, value: string, y: number): string {
  if (!value) return "";
  if (k === "dv_meet" || k === "dv_pay") return Number(value.slice(0, 4)) === y + 1 ? "" : `${y}년 결산의 ${k === "dv_meet" ? "주주총회" : "배당 지급"}은 보통 ${y + 1}년입니다. 날짜의 해를 확인해 주세요.`;
  if (!isNumeric(k)) return "";
  const n = Number(value), unit = unitOf(k), shown = `${showNumber(k, value)}${unit}`;
  if (!Number.isFinite(n)) return "";
  if (/_share$/.test(k)) return n < 0 || n > 100 ? `지분율은 0%와 100% 사이입니다. 지금 ${shown}로 적혀 있습니다.` : "";
  if (/^bg_hm_/.test(k)) return Number.isInteger(n) && n >= 1 && n <= 12 ? "" : "입사 달은 1월부터 12월 사이의 숫자로 적습니다.";
  if (k === "cr_lastYear") return n >= 2000 && n <= y ? "" : `${y}년보다 앞선 결산 연도를 네 자리로 적습니다.`;
  if (n < 0 && !MAY_MINUS.test(k)) return `음수 ${shown}로 적혀 있습니다. 빼는 금액도 양수로 적습니다.`;
  const tiny = /^bg_(raise|inflation)$/.test(k) ? 0.2 : 1;   // 인상률·물가는 0.5%도 있는 값이다. 0.03처럼 적은 것만 되묻는다
  if (/^bg_(growth|raise|inflation|g_.*)$/.test(k) && n !== 0 && ((n > -tiny && n < tiny) || n < -100 || n > 100)) return `${shown}로 계산합니다. ${n > -tiny && n < tiny ? `${pctT(n, 4)}라면 ${showNumber(k, String(Math.round(n * 1e6) / 1e4))}으로 적습니다.` : "맞는지 확인해 주세요."}`;
  if (BIG_WON.test(k) && n !== 0 && Math.abs(n) < SMALL_WON) return `${shown}으로 계산합니다. 백만원이 아니라 원 단위로 적습니다.`;
  return "";
}

/** 칸 값 → 답. 빈 칸·못 읽는 숫자는 모름(넣지 않음). */
export function parseAnswers(entries: [string, string][]): ClosingAnswers {
  const out: Record<string, string | number> = {};
  for (const [k, raw] of entries) {
    const v = raw.trim();
    if (!v) continue;
    if (isNumeric(k)) {
      const n = numberOf(v);
      if (n !== null) out[k] = n;
    } else out[k] = v;
  }
  return out as ClosingAnswers;
}

/** 칸 하나. edited = 그린 뒤 고침. */
export interface FormCell { key: string; value: string; edited: boolean }
/** 칸 → 답: 고친 칸만 바꾼다(빈 칸·못 읽는 숫자는 지움).
 *  주주 줄은 더하고 뺀다. drawn = 화면을 그릴 때 저장돼 있던 줄 이름(주주 칸이 아니면 없음): 그 가운데 지금 없는 줄만 지우고,
 *  새 줄과 그 사이 다른 곳에서 지운 줄(고쳤을 때만)은 조각이 남지 않게 모든 칸을 적는다. */
export function applyForm(answers: Answers, cells: FormCell[], drawn?: string[]): void {
  const stored = new Set(shareholderRows(answers)), edited = new Set(cells.filter((c) => c.edited).map((c) => shareholderRowOf(c.key)));
  const shown = new Set(cells.map((c) => shareholderRowOf(c.key)));
  if (drawn) dropCleared(answers, ["shareholders", ...drawn.filter((id) => !shown.has(id)).map((id) => `sh_${id}_`)]);
  const whole = (id: string) => !stored.has(id) && (edited.has(id) || !drawn?.includes(id));
  const write = cells.filter((c) => { const id = shareholderRowOf(c.key); return c.edited || (id !== undefined && whole(id)); });
  for (const c of write) delete answers[c.key];
  Object.assign(answers, parseAnswers(write.map((c) => [c.key, c.value])));
}

// ───────── 목록 ─────────

/** 공제 조건 질문의 짧은 이름. 질문 글은 credits.ts 에 있다. */
const CREDIT_NAMES: Record<string, string> = {
  founded: "법인 설립일", industry: "주된 업종", region: "본점 위치", youngFounder: "대표 창업 나이 34세 이하", independent: "대기업 계열", headcountNow: "올해 상시근로자 수", headcountPrev: "작년 상시근로자 수",
  hcOther: "상시근로자에서 뺄 사람", hcKin: "주주 친족·단시간 직원", hcYouthAdd: "늘어난 인원 가운데 장애인 등", hcYouth: "늘어난 청년 등 인원", hcYouthPrev: "작년에 늘어난 청년 등 인원", hcPrevPrev: "재작년 상시근로자 수", hcPrev3: "3년 전 상시근로자 수", hcYouthPrev2: "재작년에 늘어난 청년 등 인원",
  labApproved: "연구소·전담부서 인정", venture: "벤처기업 확인", wageGrowth: "임금 상승률 3년 평균 초과", profitShare: "성과공유 확인", winwinPay: "상생결제 사용", videoContent: "영상콘텐츠 제작",
  techIncome: "특허·기술 소득", ventureInvest: "벤처기업 출자", foreignTax: "해외에서 뗀 세금", moved: "지방 이전",
};
const DIV_NAMES: Record<string, [name: string, group: ValueGroup, eff: string]> = {
  dv_big: ["큰 지출", "ask", "권장 배당"], dv_bigAmt: ["큰 지출 금액", "ask", "권장 배당"], dv_bigDate: ["큰 지출 시기", "ask", "권장 배당"], dv_wage: ["대표 급여 변경", "ask", "권장 배당, 대표 세금"], dv_gift: ["자녀 주식 증여", "ask", "배당 시기"],
  dv_retire: ["대표 퇴직금 유보", "ask", "권장 배당"], dv_retireAmt: ["대표 퇴직금 유보 금액", "ask", "권장 배당"],
  dv_meet: ["정기 주주총회일", "sys", "배당 시기"], dv_pay: ["배당 지급일", "sys", "배당 시기"], dv_netIncome: ["올해 예상 당기순이익", "sys", "권장 배당"],
  dv_retireRule: ["임원퇴직금 규정", "fact", "퇴직금·보수 한도"], dv_payCap: ["임원 보수 한도 결의", "fact", "퇴직금·보수 한도"],
};
const RATING_NAMES: Record<string, string> = {
  cr_ceo: "대표 신용점수", cr_delinq: "최근 1년 연체", cr_tax: "세금·보험 체납", cr_suit: "소송·압류", cr_exp: "대표 업계 경력", cr_cert: "인증", cr_audit: "결산 방식", cr_site: "사업장", prevRevenue: "작년 같은 기간 매출",
  cr_lastAgency: "평가사", cr_lastDate: "평가일", cr_lastYear: "결산 연도", cr_lastGrade: "등급", cr_lastCR: "현금흐름등급", cr_lastDebt: "부채비율", cr_lastEquity: "자기자본비율", cr_lastBorrow: "차입금의존도", cr_lastCurrent: "유동비율",
  cr_lastOpm: "영업이익률", cr_lastIcr: "이자보상배율", cr_lastRevenue: "매출액", cr_lastNote: "평가서의 약점",
};
const HOLDER_NAMES: Record<string, string> = { name: "이름", share: "지분율", minor: "미성년", wage: "회사 급여", wageAmt: "급여 직접 입력", fin: "다른 금융소득", other: "기타 소득" };
/** 금액·시기까지 함께 적어야 하는 답: [고른 답의 열쇠, 금액 열쇠]. */
const WITH_AMOUNT: readonly [string, string][] = [["dv_big", "dv_bigAmt"], ["dv_retire", "dv_retireAmt"]];

const blank = (v: unknown) => v === undefined || v === null || v === "";
const str = (v: unknown) => (blank(v) ? "" : String(v));
type Opt = string | readonly [string, string];
const showOf = (k: string, value: string, options?: [string, string][]) =>
  options ? options.find(([v]) => v === value)?.[1] ?? termShow(value) : value && isNumeric(k) ? `${showNumber(k, value)}${unitOf(k)}` : value;

/** 결산이 쓰는 값 전부. a = 지금 그해 답(build.ts answersFor), m = 그 답으로 계산한 결산. */
export function closingValues(m: ClosingModel, a: Answers): ValueItem[] {
  const out: ValueItem[] = [], y = m.st.year;
  const add = (key: string, name: string, group: ValueGroup, part: Part, eff: string, x: { set?: ValueSet; value?: string; sys?: string; q?: string; options?: readonly Opt[]; kind?: ValueItem["kind"]; need?: boolean } = {}) => {
    const value = x.value ?? str(a[key]), options = x.options?.map((o): [string, string] => (typeof o === "string" ? [o, termShow(o)] : [o[0], termShow(o[1])]));
    if (options && value && value !== x.sys && !options.some(([v]) => v === value)) options.push([...goneOption(value)]);
    out.push({ key, name, group, part, value, text: showOf(key, value, options), sys: termShow(x.sys ?? ""), eff, q: x.q ?? "", ...(x.set ? { set: x.set } : {}), ...(options ? { options } : {}), kind: isNumeric(key) ? "number" : x.kind ?? "text", unit: unitOf(key), need: x.need ?? false, odd: options ? "" : oddValue(key, value, y) });
  };

  // 배당·퇴직금 판단에 쓰는 것(divadvice.ts 질문). 금액·시기는 「있음」일 때만.
  const divSys: Record<string, string> = { dv_meet: toIso(agmDay(y)), dv_pay: `${y + 1}-04-30`, dv_netIncome: wonT(m.yearEnd.netIncome, "모름") };
  const div = (g: ValueGroup) => { for (const q of DIV_QUESTIONS) {
    const [name, group, eff] = DIV_NAMES[q.key]!, asked = q.key.replace(/(Amt|Date)$/, "");
    if (group !== g || (asked !== q.key && a[asked] !== "있음")) continue;
    const sys = divSys[q.key] ?? "";
    add(q.key, name, group, "credit", eff, { sys, q: linesOf(q.label, q.hint, q.key === "dv_bigDate" && !!m.advice.bigPast && "적어 둔 시기가 지났습니다. 나갔으면 「큰 지출」을 「없음」으로 바꾸고, 아직이면 시기를 다시 적습니다."), kind: q.kind === "date" ? "date" : "text", ...(q.options ? { options: q.options.map((o): Opt => (o === sys ? ["", o] : o)) } : {}),
      need: (q.key === "dv_bigDate" && !!m.advice.bigPast) || blank(a[q.key]) && (!!q.need || WITH_AMOUNT.some(([, amt]) => amt === q.key)) });
  } };
  div("ask");

  // 비워 두면 시스템 값
  const d = m.depChoice, typed = d.source === "직접 입력";
  add("remainCost", "원가 기준", "sys", "tax", "법인세", { sys: "실행가", q: "남은 달 원가를 어디까지 넣나요? 완료된 프로젝트는 실행가를 거의 다 썼습니다(원가 ÷ 실행가 99.8%). 그래서 기본은 실행가(지급 요청 + 선급금 + 남은 실행가)입니다. 「지급 요청·선급금만」은 남은 실행가를 넣지 않습니다.", options: [["", "실행가"], ["요청", "지급 요청·선급금만"]] });
  add("depAnnual", "한 해 감가상각비", "sys", "tax", "법인세", { sys: typed ? "자동 계산" : wonT(d.annual, "모름"), q: "세무사에게 받은 금액이 있을 때만 적습니다." });
  add("depCar", "그중 차량", "sys", "tax", "법인세", { sys: typed ? "자동 계산" : wonT(d.car, "모름"), q: "승용차 한도 계산에 씁니다." });
  add("badDebtBook", "대손충당금", "sys", "tax", "법인세", { sys: "안 쌓음", q: "결산 때 쌓나요? 쌓아야 비용이 됩니다.", options: [["", "안 쌓음"], "쌓음"] });
  add("carryLoss", "앞 해 결손금", "sys", "tax", "법인세", { sys: "0원", q: "앞 해에서 넘어온 결손금입니다. 과세표준에서 뺍니다(법인세법 13조)." });
  add("pr_interim", "중간예납세액", "sys", "tax", "더 낼 세금", { sys: wonT(blank(a.pr_interim) ? m.schedule.find((x) => x.id === `tax:corp:interim:${y}`)?.amount : null, "작년 신고서로 계산"), q: `${y}년 8월에 내는 금액입니다. 장부에 낸 전표가 있으면 전표 금액을 씁니다.` });
  div("sys");
  add("cashDividend", "실제로 할 현금배당", "sys", "credit", "처분계산서, 주주별 세금", { sys: m.advice.verdict === "보류" ? "보류" : wonT(m.advice.amount), q: "비우면 권장 배당으로 계산합니다." });
  for (const r of m.credits.results.filter(canUse)) {
    const auto = `자동(${termShow(r.autoIn ? "넣음" : "안 넣음")})`;   // 지금 고른 것이 아니라 「자동」을 골랐을 때의 결과
    add(`cu_${r.id}`, `${r.name} 계산에`, "sys", "credits", "법인세", { set: "use", sys: auto, q: r.plain, options: [["", auto], "넣음", "안 넣음"] });
    add(`ca_${r.id}`, `${r.name} 금액`, "sys", "credits", "법인세", { set: "use", sys: wonT(r.amount, "미확인"), q: "비우면 계산한 금액을 씁니다." });
  }
  const holders = m.shareholderForm, no = (i: number) => `주주 ${i + 1}`;
  holders.forEach((h, i) => { for (const f of ["wageAmt", "fin", "other"] as const) add(`sh_${h.id}_${f}`, `${no(i)} ${HOLDER_NAMES[f]}`, "sys", "credit", "주주별 세금", { set: "holderPay", value: str(h[f]), sys: f === "wageAmt" ? "장부 급여" : "0원",
    q: f === "wageAmt" ? "회사 급여를 「직접 입력」으로 골랐을 때 쓰는 한 해 금액입니다." : f === "fin" ? "이 회사 배당을 뺀 이자와 배당입니다." : "사업·연금·임대 등 급여 말고 종합소득에 들어가는 소득입니다." }); });
  const rating = ([k, label, options, kind, hint]: (typeof NONFIN_FIELDS)[number], group: ValueGroup, set?: ValueSet, sys = "") =>
    add(k, RATING_NAMES[k] ?? label, group, "credit", "신용등급 예상", { ...(set ? { set } : {}), sys, q: hint ? `${label}. ${hint}` : label, ...(options ? { options } : {}), kind: kind === "date" ? "date" : "text" });
  rating(NONFIN_FIELDS.find(([k]) => k === "prevRevenue")!, "sys", undefined, "작년 장부 값");
  const growth = blank(a.bg_growth) ? NO_SET : pctPtT(Number(a.bg_growth), 4);
  add("bg_growth", "매출 성장률", "sys", "budget", "내년 예산", { set: "budget", sys: NO_SET, q: "팀 성장률이 빈 팀에 씁니다." });
  add("bg_raise", "급여 인상률", "sys", "budget", "내년 예산", { set: "budget", sys: NO_SET });
  add("bg_inflation", "물가 상승률", "sys", "budget", "내년 예산", { set: "budget", sys: NO_SET, q: "급여 말고 다른 판매비와관리비에 씁니다." });
  for (const t of m.plan.teams) {
    add(`bg_g_${t.code}`, `${t.name} 성장률`, "sys", "budget", "내년 예산", { set: "budget", sys: growth });
    add(`bg_h_${t.code}`, `${t.name} 늘릴 인원`, "sys", "budget", "내년 예산", { set: "budget", sys: "0명" });
    add(`bg_hm_${t.code}`, `${t.name} 입사 달`, "sys", "budget", "내년 예산", { set: "budget", sys: "1월" });
  }

  // 회사 사실. 인원 질문은 급여 자료로 모를 때만 묻는다(묻고 있거나 이미 답한 것).
  const asked = new Map(m.credits.questions.map((q) => [q.key, q.affects]));
  for (const [k, q] of Object.entries(CREDIT_QUESTIONS)) {
    if (/^(hc|headcount)/.test(k) && !asked.has(k) && blank(a[k])) continue;
    add(k, CREDIT_NAMES[k] ?? q.label, "fact", "credits", "받을 수 있는 공제", { set: "credit", q: linesOf(q.label, q.why, asked.has(k) && `걸린 후보: ${asked.get(k)!.join(", ")}.`), ...(q.options ? { options: q.options } : {}), kind: q.input === "date" ? "date" : "text", need: asked.has(k) && blank(a[k]) });
  }
  add("carKind", "장부의 차량", "fact", "tax", "승용차 한도", { q: "화물차, 9인승 이상 승합차 등은 한도가 없습니다.", options: ["승용차", "승용차 아님"] });
  add("carLog", "운행기록부", "fact", "tax", "승용차 한도", { q: "쓰지 않으면 차 비용이 1대 연 15,000,000원까지만 비용입니다.", options: [["예", "씀"], ["아니오", "안 씀"]] });
  if (m.st.officerLoan > 0 || !blank(a.officerLoan)) add("officerLoan", "대표·임직원 대여금", "fact", "tax", "법인세", { q: "가지급금이 대표·임직원 대여금인가요? 그렇다면 인정이자를 이익에 더합니다.", options: ["예", "아니오"] });
  div("fact");
  const wages: Opt[] = [NO_WAGE, ...m.employees.map((e): Opt => [e.code, `[${e.code}] ${e.name} · 연 ${wonT(e.paid, "모름")}`]), OWN_WAGE];
  holders.forEach((h, i) => { for (const f of ["name", "share", "minor", "wage"] as const) add(`sh_${h.id}_${f}`, `${no(i)} ${HOLDER_NAMES[f]}`, "fact", "credit", "주주별 세금", { set: "shareholders",
    value: f === "wage" && h.wage !== NO_WAGE && h.wage !== OWN_WAGE ? m.employees.find((e) => sameEmp(h.wage, e.code))?.code ?? str(h.wage) : str(h[f]), q: f === "wage" ? "장부 급여 줄의 사원으로 고르면 금액을 장부에서 읽습니다." : "",
    ...(f === "minor" ? { options: ["아니오", "예"] } : f === "wage" ? { options: wages } : {}) }); });
  for (const f of NONFIN_FIELDS) if (f[0] !== "prevRevenue") rating(f, "fact", "rating", f[0] === "cr_site" ? "장부로 판단" : "");

  // 서류에서 옮긴 값
  for (const [k, , label] of PRIOR_FIELDS) add(`pr_${k}`, label, "doc", "tax", "작년 대조, 넘어온 공제", { set: "prior" });
  for (const f of LAST_FIELDS) rating(f, "doc", "lastRating", /^cr_last(Debt|Equity|Borrow|Current|Opm|Icr|Revenue)$/.test(f[0]) ? "작년 장부 값" : "");
  // 지난 해 결산이면 「올해」「작년」을 연도로. 화면·찾기 목록·바꾼 값 목록이 모두 이 목록을 읽는다.
  if (y === m.todayYear) return out;
  const w = (x: string) => yearWords(x, y);
  return out.map((x) => ({ ...x, name: w(x.name), sys: w(x.sys), eff: w(x.eff), q: w(x.q) }));
}

/** 목록에 지금 없는 열쇠(새 주주 줄·「있음」이 아닌 금액 등)의 이름. */
function nameOf(k: string, vs: ValueItem[]): string {
  const holder = /^sh_[^_]+_(\w+)$/.exec(k)?.[1];
  return vs.find((v) => v.key === k)?.name ?? (holder ? `주주 ${HOLDER_NAMES[holder] ?? ""}`.trim() : DIV_NAMES[k]?.[0] ?? CREDIT_NAMES[k] ?? (/^c[ua]_/.test(k) ? "감면·공제 직접 정하기" : k === "shareholders" ? "주주(예전에 적은 글)" : "그 밖의 값"));
}
/** 값 하나를 찾을 글: 이름·질문·묶음·쓰는 곳. 붙여 쓴 말(큰지출)도 찾게 띄어쓰기를 뺀 글까지. 위쪽 찾기도 이 글로 찾는다. */
export function valueText(v: ValueItem): string {
  const t = [v.name, v.q, v.set ? SETS[v.set] : "", v.eff].join(" ");
  return `${t} ${t.replace(/[\s·]/g, "")}`;
}
export const findValues = (vs: ValueItem[], q: string): ValueItem[] => { const words = findWords(q); return words.length ? vs.filter((v) => hasWords(valueText(v), words)) : []; };

// ───────── 바꾸기 ─────────

const holderCells = (vs: ValueItem[], edit?: { key: string; value: string }): FormCell[] =>
  vs.filter((v) => shareholderRowOf(v.key) !== undefined).map((v) => (v.key === edit?.key ? { ...edit, edited: true } : { key: v.key, value: v.value, edited: false }));
const holdersOf = (vs: ValueItem[]) => [...new Set(vs.map((v) => shareholderRowOf(v.key)).filter((x): x is string => !!x))];
/** 화면을 그린 뒤 저장돼 있던 주주 줄(예전 글로만 적힌 주주는 아직 칸 답이 없으므로 빠진다). */
const drawnOf = (answers: Answers, vs: ValueItem[]) => (blank(answers.shareholders) || shareholderRows(answers).length ? holdersOf(vs) : []);

/** 값 하나를 바꾼다(비우면 지움). 숫자를 못 읽으면 아무것도 바꾸지 않고 false. */
export function setValue(answers: Answers, vs: ValueItem[], key: string, raw: string): boolean {
  const t = raw.trim();
  if (t && isNumeric(key) && numberOf(t) === null) return false;
  if (shareholderRowOf(key) !== undefined) applyForm(answers, holderCells(vs, { key, value: t }), drawnOf(answers, vs));
  else applyForm(answers, [{ key, value: t, edited: true }]);
  return true;
}
/** 주주 한 명 더하기: 빈 줄 하나. 예전 글로 적은 주주는 이때 칸 답으로 옮긴다. */
export function addHolder(answers: Answers, vs: ValueItem[]): void {
  applyForm(answers, holderCells(vs), drawnOf(answers, vs));
  answers[`sh_${newShareholderIds(1)[0]!}_minor`] = "아니오";
}
export const dropHolder = (answers: Answers, vs: ValueItem[], id: string): void =>
  applyForm(answers, holderCells(vs).filter((c) => shareholderRowOf(c.key) !== id), drawnOf(answers, vs));

/** 「있음」을 골랐는데 금액이 빈 칸. */
export const missingAmount = (a: Answers): string | null => WITH_AMOUNT.find(([k, amt]) => a[k] === "있음" && blank(a[amt]))?.[1] ?? null;

export interface ValueChange { key: string; name: string; now: string; next: string; /** 넣을 값을 되묻는 글(oddValue) */ odd?: string }
/** 두 답에서 다른 값만(목록 차례, 목록에 없는 열쇠는 뒤에). */
export function valuesDiff(before: Answers, after: Answers, vs: ValueItem[], year?: number): ValueChange[] {
  const keys = [...new Set([...vs.map((v) => v.key), ...Object.keys(before), ...Object.keys(after)])].filter((k) => k !== "byYear" && str(before[k]) !== str(after[k]));
  const text = (k: string, a: Answers) => showOf(k, str(a[k]), vs.find((v) => v.key === k)?.options) || "—";
  return keys.map((k) => ({ key: k, name: nameOf(k, vs), now: text(k, before), next: text(k, after), ...(year && oddValue(k, str(after[k]), year) ? { odd: oddValue(k, str(after[k]), year) } : {}) }));
}
