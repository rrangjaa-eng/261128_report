// 법인세 감면·공제 판정. 고정 목록이 아니라 넓은 후보 목록을 지금 회사 자료와 답에 맞춰 판정한다(사용자 2026-11-30).
// 판정: 해당(조건이 모두 맞음) · 확인 필요(모르는 조건이 있음 → 질문) · 해당 없음 · 조건 되면 가능(바꿀 수 있는 조건만 안 맞음).
// 결과마다 근거(자료 줄·답)와 조문을 붙인다. 감면율·공제율은 간이 계산이며 모두 세무사 확인이 필요하다.
import { creditLawState, CREDIT_NUM, smeMediumCapital, smeRates as smeRatesOf } from "./creditlaw";
import { confirmedOf, rule } from "./rules";
import type { JournalLine } from "../calc/journal";
import { plValue } from "../calc/profit";
import { inAny, isCode, isFixedAsset, type CodeSet } from "../calc/accounts";
import type { ArticleRef } from "./lawcheck";
import type { Statements } from "./statements";
import { taxLineRef, type CreditUse, type LineRef } from "./corptax";
import { cnt, pct, pctT, wonT } from "../calc/money";
import { freshBase, headText, hireCredit, type Headcount, type HireLine, type HireYear, type StaffYear } from "./headcount";
import { smeStatus } from "./sme";
import { normDate } from "../calc/journal";

/** 설립일 답 → 날짜(YYYYMMDD)·해·달. 감면 기간·신용평가 업력·잉여금 첫 해·상시근로자 첫 달이 모두 이것을 쓴다. */
export function foundedOf(v: unknown): { ymd: string; y: number; m: number } | null {
  const ymd = normDate(v);
  return ymd ? { ymd, y: Number(ymd.slice(0, 4)), m: Number(ymd.slice(4, 6)) } : null;
}

/** 비율 → 「25%」. */

export type Verdict = "해당" | "확인 필요" | "해당 없음" | "조건 되면 가능";
export type Source = "자료" | "답" | "모름";

export const REGIONS = ["수도권 과밀억제권역", "수도권 안(과밀억제권역 밖)", "수도권 밖"] as const;
// 업종: 창업감면(6조)·중소기업 특별감면(7조) 대상 여부, 소기업 매출 기준(원). null = 세부 업종에 따라 다름 → 확인 필요.
export const INDUSTRIES: Record<string, { s6: boolean | null; s7: boolean | null; smallLimit: number | null; retail?: boolean; knowledge?: boolean }> = {
  "전시·행사 대행업": { s6: true, s7: true, smallLimit: 30e8 },
  "제조업": { s6: true, s7: true, smallLimit: 80e8 },
  "건설업": { s6: true, s7: true, smallLimit: 80e8 },
  "도매·소매업": { s6: false, s7: true, smallLimit: 50e8, retail: true },
  "정보통신업(소프트웨어 등)": { s6: true, s7: true, smallLimit: 50e8, knowledge: true },
  "광고업": { s6: null, s7: null, smallLimit: 30e8 },
  "전문·과학·기술 서비스업": { s6: null, s7: null, smallLimit: 30e8 },
  "음식점업": { s6: true, s7: null, smallLimit: 10e8 },
  "그 밖의 업종": { s6: null, s7: null, smallLimit: null },
};

export interface Question { key: string; label: string; why: string; options?: readonly string[]; input?: "date" | "number"; affects: string[] }
/** 감면·공제 조건 질문 모두(「정한 값」 목록이 읽는다). */
export const CREDIT_QUESTIONS: Record<string, Omit<Question, "key" | "affects">> = {
  founded: { label: "회사를 세운 날(법인 설립일)", why: "창업 뒤 몇 해째인지로 창업감면·벤처감면 기간을 봅니다.", input: "date" },
  industry: { label: "주된 업종", why: "업종마다 받을 수 있는 감면이 다릅니다.", options: Object.keys(INDUSTRIES) },
  region: { label: "본점(사업장) 위치", why: "수도권 과밀억제권역 안팎으로 감면율이 다릅니다.", options: REGIONS },
  youngFounder: { label: "창업할 때 대표가 만 34세 이하였나요? (군 복무 기간은 최대 6년 제외하고 셈)", why: "청년 창업이면 창업감면율이 커집니다.", options: ["예", "아니오"] },
  independent: { label: "대기업 계열이거나 다른 회사가 지분 30% 이상을 가진 회사인가요?", why: "그렇다면 중소기업 혜택을 못 받을 수 있습니다.", options: ["아니오", "예"] },
  headcountNow: { label: "올해 상시근로자 수(월평균, 명)", why: "작년보다 늘면 통합고용 세액공제를 받습니다. 급여 자료가 있으면 자동으로 계산합니다.", input: "number" },
  headcountPrev: { label: "작년 상시근로자 수(월평균, 명)", why: "올해와 비교합니다. 작년 급여 월별 인원을 수집하면 자동으로 계산합니다.", input: "number" },
  hcOther: { label: "급여를 수령인 가운데 주주가 아닌 임원, 계약 기간 1년 미만, 1주 15시간 미만 근로자는 몇 명인가요? (없으면 0)", why: "상시근로자 수에서 빼야 합니다. 주주는 주주 항목의 사원 코드로 이미 제외했습니다.", input: "number" },
  hcKin: { label: "주주의 배우자·부모·자녀·친족이거나 1주 15시간 미만으로 일하는 직원은 몇 명인가요? (없으면 0)", why: "통합고용 세액공제의 상시근로자에서 빼야 합니다. 주주 본인·임원·1년이 안 된 직원은 자동으로 제외했습니다.", input: "number" },
  hcYouthAdd: { label: "올해 늘어난 인원 가운데 장애인·경력단절·북한이탈주민이거나, 군 복무 기간을 빼면 채용 때 34세 이하인 직원은 몇 명인가요? (없으면 0)", why: "사원등록에 없는 조건이라 묻습니다. 이 인원은 공제 금액이 더 큽니다.", input: "number" },
  hcYouth: { label: "올해 늘어난 인원 가운데 청년(15~34세)·장애인·60세 이상·경력단절 근로자는 몇 명인가요? (없으면 0)", why: "이 인원은 통합고용 세액공제 금액이 더 큽니다.", input: "number" },
  hcYouthPrev: { label: "작년에 늘어난 인원 가운데 청년(15~34세)·장애인·60세 이상·경력단절 근로자는 몇 명인가요? (없으면 0)", why: "작년에 늘어난 인원의 2년차 공제 금액이 더 큽니다.", input: "number" },
  hcPrevPrev: { label: "재작년 상시근로자 수(월평균, 명)", why: "작년에 늘어난 인원의 2년차 공제를 계산합니다.", input: "number" },
  hcPrev3: { label: "3년 전 상시근로자 수(월평균, 명)", why: "재작년에 늘어난 인원의 3년차 공제를 계산합니다.", input: "number" },
  hcYouthPrev2: { label: "재작년에 늘어난 인원 가운데 청년(15~34세)·장애인·60세 이상·경력단절 근로자는 몇 명인가요? (없으면 0)", why: "재작년에 늘어난 인원의 3년차 공제 금액이 더 큽니다.", input: "number" },
  labApproved: { label: "기업부설연구소나 연구개발전담부서를 인정받았나요?", why: "인정받아야 연구개발비 세액공제를 받습니다.", options: ["예", "아니오"] },
  venture: { label: "벤처기업 확인을 받았나요?", why: "창업 3년 안에 받으면 벤처 창업감면을 받습니다.", options: ["예", "아니오"] },
  wageGrowth: { label: "올해 직원 평균 임금 상승률이 지난 3년 평균보다 높나요?", why: "근로소득 증대 세액공제 조건입니다.", options: ["예", "아니오"] },
  profitShare: { label: "직원에게 경영성과급을 주고 성과공유 중소기업 확인을 받았나요?", why: "성과공유 세액공제 조건입니다.", options: ["예", "아니오"] },
  winwinPay: { label: "협력사 대금을 상생결제(또는 어음 대신 현금성 결제)로 줬나요?", why: "상생결제 지급금액 세액공제 조건입니다.", options: ["예", "아니오"] },
  videoContent: { label: "영상콘텐츠(방송·영화·OTT 등)를 직접 제작했나요?", why: "영상콘텐츠 제작비 세액공제 조건입니다.", options: ["예", "아니오"] },
  techIncome: { label: "특허·기술을 양도하거나 대여해 얻은 소득이 있나요?", why: "기술이전 소득 감면 조건입니다.", options: ["예", "아니오"] },
  ventureInvest: { label: "벤처기업에 투자(출자)했나요?", why: "벤처투자 세액공제 조건입니다.", options: ["예", "아니오"] },
  foreignTax: { label: "해외에서 세금이 원천징수된 소득이 있나요?", why: "외국납부세액공제 조건입니다.", options: ["예", "아니오"] },
  moved: { label: "수도권 과밀억제권역에서 2년 넘게 사업하다 지방으로 옮겼나요?", why: "지방이전 감면 조건입니다.", options: ["예", "아니오"] },
};

export type Answers = Partial<Record<keyof typeof CREDIT_QUESTIONS, string | number>>;
/** soft: 답이 없어도 판정은 막지 않지만(밝힌 가정으로 계산) 물음에는 올린다. */
export interface Check { label: string; ok: boolean | null; fixable?: boolean; source: Source; detail: string; ask?: string[]; soft?: boolean }
export interface CreditResult {
  id: string; name: string; plain: string; kind: "감면" | "공제" | "과세표준" | "익금불산입";
  verdict: Verdict; checks: Check[]; ref: ArticleRef;
  amount: number | null; amountNote: string; minTax: boolean; howTo?: string; lines: LineRef[];
  /** 사원 코드별 판정(통합고용 세액공제). */
  staff?: StaffYear;
  /** 늘어난 해마다의 공제(통합고용 세액공제). */
  hire?: HireLine[];
  /** 사용자가 고른 것(자동·넣음·안 넣음)과 계산에 들어갔는지. */
  use?: UseMode; inCalc?: boolean;
  /** 이 후보를 「자동」으로 두면 계산에 들어가는지(지금 무엇을 골라 두었든, 다른 후보는 고른 그대로). */
  autoIn?: boolean;
}

/** 계산에 넣을지·금액을 정할 수 있는 후보: 종류와 상관없이 「해당 없음」만 뺀다(그 답은 계산에 쓰지 않는다). */
export const canUse = (r: Pick<CreditResult, "verdict">) => r.verdict !== "해당 없음";
export const useKeys = (id: string) => [`cu_${id}`, `ca_${id}`];

export type UseMode = "자동" | "넣음" | "안 넣음";
/** 작년 법인세 신고서(확정) 칸. 예전 프로그램 입력/법인세신고.csv 와 같은 칸. */
export interface PriorReturn {
  base?: number; bookPretax?: number; computed?: number; reduction?: number; empCredit?: number;
  carry?: number; nong?: number; total?: number; paid?: number; local?: number; carDep?: number; carOver?: number;
  /** 신고한 상시근로자 수와 그 가운데 청년 등(통합고용 세액공제 공제세액계산서). */
  heads?: number; youth?: number;
}
interface Ctx {
  st: Statements; lines: JournalLine[]; answers: Answers; computedTax: number;
  prior?: PriorReturn | null;
  /** 후보별 넣음/안 넣음·금액 고침(답 cu_<id>·ca_<id>). */
  use?: Record<string, { mode?: UseMode; amount?: number | null }>;
  /** 급여 자료로 센 상시근로자 수(headcount.ts). now·prev 가 null 이면 답(headcountNow·headcountPrev)을 쓴다. */
  hire?: { now: Headcount | null; prev: Headcount | null; prev2?: Headcount | null; prev3?: Headcount | null;
    /** [올해, 작년, 재작년, 3년 전] 신고서에 적은 인원(그해 신고 기준). 급여로 센 인원보다 먼저 쓴다. */
    filed?: ({ heads: number; youth: number | null } | null)[];
    /** [올해, 작년, …] 위하고 사원등록 판정으로 센 근로기간 1년 이상 인원. 받지 않았으면 없음. */
    staff?: StaffYear[] | null;
    /** 올해 장부에서 급여를 받았지만 사원등록 명단에 없는 사원 코드. */
    noFact?: string[] } | null;
  /** 결산의 한 해 매출 예상(확정 + 확보)과 그 설명 — build.ts 한 곳에서 셈. 매출을 12달로 늘리지 않는다
   *  (늘리면 인트라넷에 등록되지 않은 일감까지 넣는 셈, 사용자 2026-12-17). */
  revenueYear: { amount: number; detail: string };
}
/** 쓴 금액에 농어촌특별세(기준표 「농어촌특별세율」)가 붙는 것(농특세법 5조·비과세 4조: 중소기업 특별감면·창업감면·연구개발비 공제는 붙지 않음). */
const NONG = new Set(["employment", "carry", "investment", "wage", "profit-share", "winwin", "video", "venture-invest"]);
const REDUCTIONS = ["startup", "venture", "sme-special", "relocate", "tech"];

function verdictOf(checks: Check[]): Verdict {
  if (checks.some((c) => c.ok === false && !c.fixable)) return "해당 없음";
  if (checks.some((c) => c.ok === false)) return "조건 되면 가능";
  if (checks.some((c) => c.ok === null)) return "확인 필요";
  return "해당";
}

export function judgeCredits(ctx: Ctx) {
  const { st, lines, answers: A, computedTax } = ctx;
  const ans = (k: keyof typeof CREDIT_QUESTIONS) => (A[k] === undefined || A[k] === "" ? null : A[k]!);
  const yes = (k: keyof typeof CREDIT_QUESTIONS): boolean | null => { const v = ans(k); return v === null ? null : v === "예"; };
  const said = (k: keyof typeof CREDIT_QUESTIONS, label: string, ok: boolean | null, detail: string, fixable = false): Check =>
    ({ label, ok, fixable, source: ans(k) === null ? "모름" : "답", detail: ans(k) === null ? "모름 — 답해 주세요" : `${detail}(답: ${ans(k)})`, ask: [k] });

  // ── 회사 자료에서 바로 읽는 값 ──
  const year = st.year;
  const nongRate = rule<number>("농어촌특별세율", year).value;
  const revenueYear = Math.round(ctx.revenueYear.amount);
  const revenueDetail = ctx.revenueYear.detail;
  const ind = ans("industry") === null ? null : INDUSTRIES[String(ans("industry"))] ?? INDUSTRIES["그 밖의 업종"]!;
  const region = ans("region") as (typeof REGIONS)[number] | null;
  const foundedYear = foundedOf(ans("founded"))?.y ?? null;
  const age = foundedYear === null ? null : year - foundedYear; // 0 = 창업한 해

  const smeCheck = ((): Check => {
    const v = smeStatus(revenueYear, ans("independent"), year);
    return { label: v.label, ok: v.ok, source: v.label === "중소기업(독립성)" ? "답" : "자료", detail: v.label === "중소기업(독립성)" ? v.why : `${revenueDetail} — ${v.why}`, ...(v.ok === null && v.label === "중소기업" ? { ask: ["independent"] } : {}) };
  })();
  const smallCheck = ((): Check => {
    if (!ind) return { label: "소기업(매출 기준)", ok: null, source: "모름", detail: "업종을 알아야 소기업 기준을 압니다", ask: ["industry"] };
    if (ind.smallLimit === null) return { label: "소기업(매출 기준)", ok: null, source: "자료", detail: `${revenueDetail} — 이 업종은 세부 업종별 기준(1,000,000,000원~12,000,000,000원) 확인 필요` };
    return { label: "소기업(매출 기준)", ok: revenueYear <= ind.smallLimit, source: "자료", detail: `${revenueDetail} ${revenueYear <= ind.smallLimit ? "≤" : ">"} 소기업 기준 ${wonT(ind.smallLimit)}` };
  })();

  const thisYear = lines.filter((l) => l.date >= `${year}0101` && l.date <= st.to);
  const rndLines = thisYear.filter((l) => isCode(l.account, "rnd"));
  const rndSpend = Math.round(rndLines.reduce((n, l) => n + plValue(l), 0));
  const assetLines = thisYear.filter((l) => {
    return isFixedAsset(l.account) && l.debit > 0 && !isCode(l.account, "accumDep") && !isCode(l.account, "allowance");
  });
  const carLines = assetLines.filter((l) => isCode(l.account, "vehicle"));
  // 통합투자 공제 대상이 아닌 자산은 금액에서 뺀다: 토지 201·건물 202·차량 208·공구와기구 210·비품 212(조특법 시행령 21조, 시행규칙 12조).
  const NOT_ELIGIBLE: readonly CodeSet[] = ["land", "building", "vehicle", "tools", "fixtures"];
  const investLines = assetLines.filter((l) => !inAny(l.account, NOT_ELIGIBLE));
  const excludedLines = assetLines.filter((l) => inAny(l.account, NOT_ELIGIBLE) && !isCode(l.account, "vehicle"));
  const invest = investLines.reduce((n, l) => n + l.debit, 0);
  const divLines = thisYear.filter((l) => isCode(l.account, "dividendIncome"));

  // 상시근로자 수: 급여 자료(장부 급여 전표의 사원 코드 → 위하고 급여 화면 달별 인원)가 먼저, 없으면 답.
  const hNow = ctx.hire?.now ?? null, hPrev = ctx.hire?.prev ?? null;
  const foundedThisYear = foundedYear === year;
  const hcNow: number | null = hNow ? hNow.avg : ans("headcountNow") === null ? null : Number(ans("headcountNow"));
  // 작년에 신고한 인원이 있으면 그것이 확정 값이다(급여 화면 인원은 월말이 아니라 그달 급여를 받은 사람이라 신고와 다를 수 있음).
  const filed = ctx.hire?.filed ?? [], staff = ctx.hire?.staff ?? null;
  // 2026년부터의 신고 인원은 새 기준(근로기간 1년 이상)이라 옛 기준 인원 자리에는 쓰지 않는다.
  const filedOld = (back: number) => (year - back <= 2025 ? filed[back] ?? null : null), filedPrev = filedOld(1);
  // 2026년부터의 신고 인원(1년 이상만 센 것)도 급여 자료가 없으면 쓴다(묻지 않게).
  const filedLate = (back: number) => (filedOld(back) ? null : filed[back] ?? null), filedPrev1 = filedPrev ?? (hPrev ? null : filedLate(1));
  const hcPrev: number | null = foundedThisYear ? 0 : filedPrev1 ? filedPrev1.heads : hPrev ? hPrev.avg : ans("headcountPrev") === null ? null : Number(ans("headcountPrev"));
  const hcNowText = hNow ? headText(hNow) : `올해 ${cnt(hcNow)}명(답)`;
  const hcPrevText = foundedThisYear ? "올해 설립이라 작년 0명" : filedPrev1 ? `작년 신고서 ${cnt(filedPrev1.heads, 2)}명` : hPrev ? headText(hPrev) : `작년 ${cnt(hcPrev)}명(답)`;
  const hcUp: Check = hcNow === null || hcPrev === null
    ? { label: "상시근로자 증가", ok: null, source: "모름", detail: hcNow === null ? "올해·작년 상시근로자 수를 답해 주세요(급여 자료를 모으면 자동으로 셉니다)"
      : `${hcNowText}. 작년 인원을 알 수 없습니다 — 작년 급여 월별 인원을 모으거나 작년 월평균 인원을 답해 주세요`, ask: hcNow === null ? ["headcountNow", "headcountPrev"] : ["headcountPrev"] }
    : { label: "상시근로자 증가", ok: hcNow > hcPrev, fixable: true, source: hNow ? "자료" : "답", detail: `${hcPrevText} → ${hcNowText}` };
  const hcDown = hcNow !== null && hcPrev !== null && hcNow < hcPrev ? hcPrev - hcNow : 0;

  const regionCheck = (label: string, ok: (r: (typeof REGIONS)[number]) => boolean | null, fixable = false): Check =>
    region === null ? { label, ok: null, source: "모름", detail: "본점 위치를 답해 주세요", ask: ["region"] }
      : { label, ok: ok(region), fixable, source: "답", detail: `본점: ${region}` };
  const indCheck = (label: string, key: "s6" | "s7"): Check =>
    !ind ? { label, ok: null, source: "모름", detail: "업종을 답해 주세요", ask: ["industry"] }
      : { label, ok: ind[key], source: "답", detail: `업종: ${ans("industry")}${ind[key] === null ? " — 세부 업종(한국표준산업분류)에 따라 다름" : ""}` };

  const R: CreditResult[] = [];
  const early: string[] = [];
  // 조문 대조(creditlaw.ts): 조문을 못 받았거나 계산에 쓰는 값이 조문에 안 보이면 「확인 필요」로 낮춰 법인세 예상에 스스로 넣지 않는다.
  const push = (r: Omit<CreditResult, "verdict"> & { verdict?: Verdict }) => {
    const law = creditLawState(r.id, year, foundedYear);
    const checks = law ? [...r.checks, { label: law.confirmed ? "조문 대조 · 확인함(근거)" : "조문 대조", ok: law.ok ? true : null, source: "자료" as const, detail: law.text }] : r.checks;
    const v = r.verdict ?? verdictOf(r.checks);
    R.push({ ...r, checks, verdict: law && !law.ok && v === "해당" ? "확인 필요" : v });
  };

  // 1. 창업중소기업 세액감면(6조①)
  {
    const young = yes("youngFounder");
    const dense = region === "수도권 과밀억제권역";
    const S = CREDIT_NUM.startup;
    const rate = region === null || young === null ? null : young ? (dense ? S.half : S.full) : dense ? 0 : S.half;
    const period: Check = age === null ? { label: "창업 뒤 감면 기간(첫 소득 해부터 5년)", ok: null, source: "모름", detail: "설립일을 답해 주세요", ask: ["founded"] }
      : age <= 4 ? { label: "창업 뒤 감면 기간(첫 소득 해부터 5년)", ok: true, source: "답", detail: `${foundedYear}년 설립 → 올해 ${age + 1}년째` }
      : age <= 9 ? { label: "창업 뒤 감면 기간(첫 소득 해부터 5년)", ok: null, source: "답", detail: `${foundedYear}년 설립 → 올해 ${age + 1}년째. 처음 이익 난 해가 언제인지 세무사 확인` }
      : { label: "창업 뒤 감면 기간", ok: false, source: "답", detail: `${foundedYear}년 설립 → 기간 지남` };
    const checks = [period, smeCheck, indCheck("감면 대상 업종", "s6"),
      regionCheck("지역·청년 조건에 맞는 감면율", () => (rate === null ? null : rate > 0)),
      said("youngFounder", "창업 당시 청년 대표 여부", young === null ? null : true, young ? "청년 창업" : "청년 아님")];
    push({ id: "startup", name: "창업중소기업 세액감면", kind: "감면", plain: `창업 뒤 5년 동안 법인세를 ${pctT(CREDIT_NUM.startup.half, 4)}~${pctT(CREDIT_NUM.startup.full, 4)} 감면합니다.`,
      checks, ref: { law: "조세특례제한법", jo: 6 }, minTax: true, lines: [],
      amount: rate ? Math.round(computedTax * rate) : null,
      amountNote: rate ? `산출세액 × ${pctT(rate, 4)}(창업 당시 기준, 소득 전부 감면 대상으로 본 추정)` : "감면율을 알면 계산합니다",
    });
  }
  // 2. 벤처 창업감면(6조②)
  {
    const v = yes("venture");
    const within = age === null ? null : age <= 2;
    const checks: Check[] = [
      age === null ? { label: "창업 3년 안 벤처 확인", ok: null, source: "모름", detail: "설립일을 답해 주세요", ask: ["founded"] }
        : { label: "창업 3년 안", ok: within, source: "답", detail: `${foundedYear}년 설립 → 올해 ${age + 1}년째` },
      said("venture", "벤처기업 확인", v === null ? null : v, v ? "받음" : "아직 안 받음", true),
      smeCheck,
    ];
    push({ id: "venture", name: "창업벤처중소기업 세액감면", kind: "감면", plain: `창업 3년 안에 벤처 확인을 받으면 5년 동안 법인세 ${pctT(CREDIT_NUM.venture, 4)}를 감면합니다.`,
      checks, ref: { law: "조세특례제한법", jo: 6 }, minTax: true, lines: [], amount: Math.round(computedTax * CREDIT_NUM.venture),
      amountNote: `산출세액 × ${pctT(CREDIT_NUM.venture, 4)}`, howTo: "창업 3년 안에 벤처기업 확인을 받으면 됩니다." });
  }
  // 3. 중소기업 특별세액감면(7조)
  {
    const small = smallCheck.ok, capital = region === null ? null : region !== "수도권 밖";
    let rate: number | null = null;
    if (ind && small !== null && capital !== null) {
      const { small: sm, medium: md } = CREDIT_NUM.sme;
      if (small) rate = ind.retail ? sm.retail : capital ? sm.capital : sm.local;
      // 2027년부터 수도권 중기업은 출판업 등만 받는다: 정보통신업 답만으로는 출판업(소프트웨어 개발 포함 여부)을 알 수 없어 비워 두고 확인 필요로 둔다.
      else rate = capital ? (!ind.knowledge ? 0 : year >= 2027 ? null : smeMediumCapital(year).rate) : ind.retail ? md.retailLocal : md.local;
    }
    // 소기업 기준은 감면율을 고르는 데만 쓴다: 넘으면 중기업 감면율(코덱스 검토 M01, 예전엔 중기업이면 「해당 없음」이 됨).
    const sizeCheck: Check = small === null ? smallCheck
      : { label: "규모(소기업·중기업)", ok: true, source: "자료", detail: `${smallCheck.detail} → ${small ? "소기업" : "중기업"} 감면율` };
    const checks = [smeCheck, indCheck("감면 대상 업종", "s7"), sizeCheck,
      regionCheck("규모·지역에 맞는 감면율", () => (rate === null ? null : rate > 0))];
    // 한도(CREDIT_NUM.sme.limit). 상시근로자가 작년보다 줄면 줄어든 1명당 cutPerHead 씩 한도가 준다(7조 ③).
    const { limit: cap, cutPerHead } = CREDIT_NUM.sme;
    const smeRates = smeRatesOf(year);
    const smePlain = `중소기업이면 업종·규모·지역에 따라 법인세를 ${pctT(Math.min(...smeRates), 4)}~${pctT(Math.max(...smeRates), 4)} 감면합니다(한도 ${wonT(cap)}).`;
    const limit = Math.max(0, cap - Math.round(hcDown * cutPerHead));
    const limitNote = hcDown > 0 ? `한도 ${wonT(limit)}(상시근로자 ${cnt(hcDown, 2)}명 감소 × ${wonT(cutPerHead)}을 ${wonT(cap)}에서 뺌)` : `한도 ${wonT(cap)}`;
    const amt = rate ? Math.min(Math.round(computedTax * rate), limit) : null;
    const pr = ctx.prior;
    const prRate = pr?.reduction && pr.computed ? pr.reduction / pr.computed : null;
    // 작년 신고서에 이 감면이 있으면 그 실제 비율(감면 ÷ 산출세액)로 센다(예전 프로그램과 같음): 감면 대상 소득 비율까지 반영돼 업종 표 비율보다 정확하다.
    if (prRate !== null && !checks.some((c) => c.ok === false && !c.fixable)) {
      const unknown = checks.filter((c) => c.ok === null).map((c) => c.label);
      if (unknown.length) early.push(`작년엔 중소기업 특별세액감면을 받았지만 올해 ${unknown.join(", ")}을(를) 몰라 법인세 계산에 넣지 않았습니다. 확인되면 답하거나 감면·공제 표에서 「넣음」을 고르세요.`);
      push({ id: "sme-special", name: "중소기업 특별세액감면", kind: "감면", plain: smePlain,
        // 판정은 올해 조건으로 한다: 작년에 받았다고 「해당」으로 고정하거나 모르는 조건을 지우지 않는다(땜빵 조사 묶음 5).
        checks: [{ label: "작년 신고서에 이 감면을 받음", ok: true, source: "자료", detail: `작년 감면 ${wonT(pr!.reduction!)} ÷ 산출세액 ${wonT(pr!.computed!)} = ${pct(prRate, 2)}` }, ...checks],
        ref: { law: "조세특례제한법", jo: 7 }, minTax: true, lines: [],
        amount: Math.min(Math.round(computedTax * prRate), limit),
        amountNote: `올해 산출세액 × 작년 실제 감면 비율 ${pct(prRate, 2)}(${limitNote}). 업종·규모·지역이 바뀌었으면 수정해 넣으세요` });
    } else {
      if (prRate !== null) early.push(`작년엔 중소기업 특별세액감면을 받았지만 올해는 ${checks.filter((c) => c.ok === false).map((c) => c.label).join(", ")} 조건이 맞지 않아 작년 감면율을 사용하지 않았습니다. 세무사와 확인하세요.`);
      push({ id: "sme-special", name: "중소기업 특별세액감면", kind: "감면", plain: smePlain,
      checks, ref: { law: "조세특례제한법", jo: 7 }, minTax: true, lines: [], amount: amt,
      amountNote: rate ? `산출세액 × ${pctT(rate, 4)}, ${limitNote}` : "감면율을 알면 계산합니다" });
    }
  }
  // 4. 통합고용 세액공제(29조의8): 급여 자료로 센 월평균 인원으로 올해 늘어난 몫(1년차)과 작년에 늘어난 몫(2년차)을 계산한다.
  {
    const zone = region === null ? null : region === "수도권 밖" ? "지방" as const : "수도권" as const;
    const num0 = (k: "hcYouth" | "hcYouthPrev" | "hcYouthPrev2" | "hcPrevPrev" | "hcPrev3" | "hcKin" | "hcYouthAdd") => (ans(k) === null ? null : Number(ans(k)));
    // 재작년·3년 전 인원: 그 해 뒤에 설립했으면 0, 아니면 신고서·급여 자료·답. 모르면 그 해에 늘어난 몫(2·3년차)을 세지 않는다.
    const none = (back: number) => foundedYear !== null && foundedYear > year - back;
    const prevPrev = none(2) ? 0 : filedOld(2)?.heads ?? ctx.hire?.prev2?.avg ?? filedLate(2)?.heads ?? num0("hcPrevPrev");
    const prev3 = none(3) ? 0 : filedOld(3)?.heads ?? ctx.hire?.prev3?.avg ?? filedLate(3)?.heads ?? num0("hcPrev3");
    // 해마다 옛 기준·새 기준 인원. 새 기준: 신고서(2026년 뒤 신고) → 사원등록 판정 → (급여 자료가 없어 인원을 답으로 넣은 해면) 답.
    const kin = num0("hcKin") ?? 0;
    const heads = [hcNow, hcPrev, prevPrev, prev3].map((old, i): HireYear | null => {
      if (none(i)) return { old: 0, fresh: 0, oldYouth: 0, freshYouth: 0 };
      const f = filed[i] ?? null, s = staff?.[i] ?? null, counted = [hNow, hPrev, ctx.hire?.prev2, ctx.hire?.prev3][i];
      if (old === null && !s) return null;
      if (f && year - i >= 2026) return { old, fresh: f.heads, oldYouth: f.youth, freshYouth: f.youth };
      return { old, oldYouth: f?.youth ?? s?.oldYouth ?? null, fresh: s ? Math.max(0, s.avg - kin) : counted || f ? null : old, freshYouth: s ? Math.min(s.youth, Math.max(0, s.avg - kin)) : null };
    });
    const hc = hcNow !== null && hcPrev !== null && zone ? hireCredit({ year, zone, heads, youthUp: [num0("hcYouth"), num0("hcYouthPrev"), num0("hcYouthPrev2")], youthAdd: staff ? num0("hcYouthAdd") : null }) : null;
    // 사원등록을 받았으면 「늘었나」도 1년 이상 인원으로 본다.
    const now0 = staff?.[0], base1 = heads[1] ? freshBase(heads[1], year - 1) : null;
    const up: Check = now0 && base1 && hcNow !== null && hcPrev !== null ? { label: "상시근로자 증가", ok: heads[0]!.fresh! > base1.n, fixable: true, source: "자료",
      detail: `견주는 작년 인원 ${cnt(base1.n, 2)}명(${hcPrevText}${Math.abs(base1.n - hcPrev) > 1e-9 ? ", 근로기간 1년 이상으로 센 인원이 달라 그 인원으로 견줌" : ""}) → 올해 근로기간 1년 이상 월평균 ${cnt(heads[0]!.fresh!, 2)}명(위하고 사원등록, 1년이 안 된 직원까지 세면 ${cnt(hcNow, 2)}명)` } : hcUp;
    // 올해 늘지 않아도 작년·재작년에 늘어난 인원을 유지하면 2·3년차 공제는 받는다.
    const carried = !!hc && hc.amount > 0 && up.ok === false;
    const checks: Check[] = [carried ? { ...up, ok: true, detail: `${up.detail}. 올해는 늘지 않았지만 작년·재작년에 늘어난 인원을 유지해 2·3년차 공제를 받습니다` } : up];
    if (zone === null) checks.push({ label: "본점 위치(1명당 금액)", ok: null, source: "모름", detail: "본점 위치를 답해 주세요", ask: ["region"] });
    if (now0) {
      const lost = ctx.hire?.noFact ?? [];
      checks.push({ label: "근로기간 1년 이상", ok: true, source: "자료", detail: `사원등록에서 사원마다 확인했습니다(아래 표). 2026년부터는 계약 기간이 아니라 실제 근무한 기간이 1년이 된 달부터 셉니다${lost.length ? `. 급여는 받았지만 사원등록 명단에 없어 세지 못한 사원 코드: ${lost.join(", ")}` : ""}` });
      checks.push({ label: "상시근로자에서 뺄 사람", ok: true, soft: true, source: num0("hcKin") === null ? "자료" : "답", ask: ["hcKin"],
        detail: num0("hcKin") === null ? "주주(주주 칸의 사원 코드)·임원·1년이 안 된 직원은 제외했습니다. 주주 가족·친족과 단시간 직원은 0명으로 보았습니다" : `주주·임원·1년이 안 된 직원과 답한 ${cnt(kin)}명을 제외했습니다(작년에도 있던 사람으로 보고 작년 인원에서도 뺌)` });
    } else {
      if (hc?.freshUnknown) checks.push({ label: "근로기간 1년 이상", ok: hc.lines.length ? true : null, source: "모름", detail: "올해 늘어난 몫은 실제 근무한 기간이 1년이 된 직원만 셀 수 있어 아직 넣지 않았습니다. 자료에서 「위하고 인사 5종」을 받으면 사원등록으로 자동 확인합니다" });
      if (hNow || hPrev) checks.push({ label: "상시근로자에서 뺄 사람", ok: true, soft: true, source: ans("hcOther") === null ? "자료" : "답", ask: ["hcOther"],
        detail: ans("hcOther") === null ? "주주(주주 칸의 사원 코드)와 임원급여 계정은 제외했습니다. 주주가 아닌 임원·계약 1년 미만·단시간 근로자는 0명으로 보았습니다" : `주주와 답한 ${cnt(Number(ans("hcOther")))}명을 제외했습니다` });
    }
    if (hc && hc.lines.length) {
      // 청년 등: 사원등록·신고서로 아는 해는 묻지 않는다.
      const has = (nth: number) => hc.lines.some((x) => x.nth === nth), knownY = (i: number) => (year - i <= 2025 ? heads[i]?.oldYouth : heads[i]?.freshYouth) != null;
      const askY = [...(!now0 && !hc.freshUnknown && has(1) ? ["hcYouth"] : []), ...(has(2) && !knownY(1) ? ["hcYouthPrev"] : []), ...(has(3) && !knownY(2) ? ["hcYouthPrev2"] : [])];
      if (now0) checks.push({ label: "청년 등 우대 금액", ok: true, soft: true, source: "자료", ask: [...(has(1) ? ["hcYouthAdd"] : []), ...askY],
        detail: `사원등록의 나이로 셌습니다(올해 청년·60세 이상 월평균 ${cnt(now0.youth, 2)}명). 장애인·경력단절·군 복무 기간은 사원등록에 없어 ${num0("hcYouthAdd") === null ? "일반 금액으로 계산했습니다" : `답한 ${cnt(num0("hcYouthAdd"))}명을 더했습니다`}${askY.some((k) => ans(k as keyof typeof CREDIT_QUESTIONS) === null) ? ". 청년 등 인원을 모르는 해는 일반 금액(작은 쪽)으로 계산했습니다" : ""}` });
      else checks.push({ label: "청년 등 우대 금액", ok: true, soft: true, source: hc.lines.some((x) => x.youth > 0) ? "답" : "자료", ask: askY,
        detail: hc.lines.map((x) => `${x.cohort}년에 늘어난 인원 중 청년 등 ${cnt(x.youth, 2)}명`).join(", ") + (askY.some((k) => ans(k as keyof typeof CREDIT_QUESTIONS) === null) ? ". 모르는 해는 모두 일반 금액(작은 쪽)으로 계산했습니다" : "") });
      checks.push({ label: "1명당 금액 기준", ok: hc.ruleOk ? true : null, source: "자료", detail: hc.ruleNote || `${year}년 기준` });
      if (hc.youthFell) checks.push({ label: "청년 등 인원 유지", ok: true, source: "자료", detail: "청년 등이 처음 공제받은 해보다 줄어 그해에 늘어난 청년 등 몫은 넣지 않았습니다(종전 조세특례제한법 29조의8 ②). 나이로만 센 인원이라 장애인·경력단절 직원이 있으면 달라지니 신고 전에 세무사에게 확인해 주세요" });
      if (!hc.kept) checks.push({ label: "작년에 늘어난 인원 유지", ok: true, source: "자료", detail: "올해 인원이 작년보다 줄어 2025년까지 늘어난 몫은 반영하지 않았습니다" });
      if (now0 && year - 1 === 2025 && has(1) && has(2)) checks.push({ label: "작년 입사자가 올해 1년이 된 몫", ok: true, source: "자료", detail: "작년에 늘어난 인원으로 이미 공제받은 사람이라 올해 다시 늘어난 인원으로 세지 않았습니다(작게 잡은 값). 두 번 셀 수 있는지는 조문에 없어 세무사와 확인하세요" });
    }
    // 재작년·3년 전 인원은 올해 늘었는지와 상관없이 묻는다(올해 그대로여도 2·3년차 몫이 있을 수 있음).
    if (hc && prevPrev === null && !foundedThisYear) checks.push({ label: "작년에 늘어난 몫(2년차)", ok: true, source: "모름", ask: ["hcPrevPrev"], detail: "재작년 인원을 몰라 넣지 않았습니다. 재작년 월평균 인원을 답하면 계산합니다" });
    if (hc && prev3 === null) checks.push({ label: "재작년에 늘어난 몫(3년차)", ok: true, source: "모름", ask: prevPrev === null ? ["hcPrevPrev", "hcPrev3"] : ["hcPrev3"], detail: "재작년·3년 전 인원을 몰라 넣지 않았습니다. 두 해 월평균 인원을 답하면 계산합니다" });
    checks.push(smeCheck);
    push({ id: "employment", name: "통합고용 세액공제", kind: "공제", plain: "상시근로자가 작년보다 늘면 늘어난 1명당 정해진 금액을 공제합니다(청년 등은 더 큼). 늘어난 인원을 유지하면 3년 동안 받습니다.",
      checks, ref: { law: "조세특례제한법", jo: 29, sub: 8 }, minTax: true, lines: [], ...(now0 ? { staff: now0 } : {}), ...(hc?.lines.length ? { hire: hc.lines } : {}), amount: hc && hc.amount > 0 ? hc.amount : null,
      amountNote: hc && hc.lines.length ? `${hc.lines.map((x) => x.text).join(" / ")}. 마감 월까지의 월평균으로 산출한 추정이라 12월까지 인원이 바뀌면 달라집니다. 사용액의 ${pctT(nongRate, 4)} 농어촌특별세`
        : "늘어난 인원 1명당 금액(청년 등은 더 큼). 급여 자료가 모이면 자동으로 계산합니다", howTo: "직원을 늘리면 받습니다." });
  }
  // 4-2. 넘어온 세액공제(조특법 144조): 작년까지 최저한세 때문에 못 쓴 공제는 10년 안에 쓴다. 작년 신고서 공제이월 칸.
  if (ctx.prior?.carry) push({ id: "carry", name: "넘어온 세액공제(이월)", kind: "공제", plain: "작년까지 최저한세 때문에 못 쓰고 넘어온 공제를 올해 사용합니다.",
    checks: [{ label: "작년 신고서 공제 이월액", ok: true, source: "자료", detail: wonT(ctx.prior.carry) }],
    verdict: "해당", ref: { law: "조세특례제한법", jo: 144 }, minTax: true, lines: [], amount: ctx.prior.carry,
    amountNote: `작년 신고서 공제이월(통합고용 세액공제 등). 최저한세까지만 쓰고 남으면 다시 다음 해로. 사용액의 ${pctT(nongRate, 4)} 농어촌특별세` });
  // 5. 연구·인력개발비 세액공제(10조)
  {
    const lab = yes("labApproved");
    const checks: Check[] = [
      { label: "연구개발비 지출", ok: rndSpend > 0, fixable: true, source: "자료", detail: rndSpend > 0 ? `연구·개발 계정 ${cnt(rndLines.length)}줄 ${wonT(rndSpend)}` : "장부에 연구·개발 계정 지출이 없음" },
      said("labApproved", "연구소·전담부서 인정", lab, lab ? "인정받음" : "인정 안 받음", true), smeCheck,
    ];
    push({ id: "rnd", name: "연구·인력개발비 세액공제", kind: "공제", plain: `연구소·전담부서의 연구 인건비 등을 쓰면 중소기업은 그 ${pctT(CREDIT_NUM.rnd, 4)}를 공제합니다.`,
      checks, ref: { law: "조세특례제한법", jo: 10 }, minTax: false, lines: rndLines.map((l) => taxLineRef(l, plValue(l))),
      amount: rndSpend > 0 ? Math.round(rndSpend * CREDIT_NUM.rnd) : null, amountNote: `올해 연구개발비 × ${pctT(CREDIT_NUM.rnd, 4)}(중소기업 당기분 방식, 증가분 방식이 더 클 수 있음). 중소기업은 최저한세를 적용하지 않음`,
      howTo: "기업부설연구소나 연구개발전담부서를 인정받고, 연구원 인건비 등을 장부에서 연구개발비 계정으로 나눠 입력하세요. 그러면 자동으로 계산합니다(지금은 급여 계정에 섞여 있으면 셀 수 없습니다)." });
  }
  // 6. 통합투자 세액공제(24조)
  {
    const checks: Check[] = [
      { label: "사업용 자산 투자", ok: invest > 0, fixable: true, source: "자료", detail: invest > 0 ? `유형·무형자산 취득 ${cnt(investLines.length)}줄 ${wonT(invest)}(토지·건물·차량·공구·기구·비품 뺌)` : "올해 산 공제 대상 자산이 장부에 없음(토지·건물·차량·공구·기구·비품은 대상 아님)" },
      smeCheck,
    ];
    // 자산 종류(기계장치·업종별 사업용 자산 등)가 공제 대상인지는 장부 코드만으로 정할 수 없어 늘 사람이 확인한다 → 자동으로 '해당'이 되지 않음.
    if (invest > 0) checks.push({ label: "산 자산이 공제 대상 자산인지", ok: null, source: "자료", detail: "기계장치 등 사업용 유형자산과 일부 무형자산만 대상 — 세무사 확인" });
    if (excludedLines.length) checks.push({ label: "대상 아닌 자산은 제외", ok: true, source: "자료", detail: `토지·건물·공구·기구·비품 취득 ${cnt(excludedLines.length)}행 ${wonT(excludedLines.reduce((n, l) => n + l.debit, 0))}은 금액에서 제외` });
    if (carLines.length) checks.push({ label: "차량은 승용차가 아닌지", ok: null, source: "자료", detail: `차량 취득 ${cnt(carLines.length)}행 — 승용차는 공제 안 됨, 금액에서 제외` });
    push({ id: "investment", name: "통합투자 세액공제", kind: "공제", plain: `사업용 설비·장비를 사면 중소기업은 산 금액의 ${pctT(CREDIT_NUM.investment, 4)}를 공제합니다.`,
      checks, ref: { law: "조세특례제한법", jo: 24 }, minTax: true, lines: [...investLines, ...carLines].map((l) => taxLineRef(l, l.debit)),
      amount: invest > 0 ? Math.round(invest * CREDIT_NUM.investment) : null, amountNote: `취득액 × ${pctT(CREDIT_NUM.investment, 4)}(중소기업 기본, 3년 평균보다 늘면 추가 공제 있음). 농어촌특별세 ${pctT(nongRate, 4)} 따로`,
      howTo: "업무용 설비·장비·소프트웨어를 사면 됩니다(토지·건물·승용차 제외)." });
  }
  // 7. 근로소득 증대 세액공제(29조의4): 직전 3년 평균 임금 증가율이 있어야 해 설립 뒤 3년이 지나야 한다.
  {
    const tooYoung = foundedYear !== null && year < foundedYear + 3;
    const keep: Check = { ...hcUp, label: "상시근로자가 줄지 않음", ok: hcNow === null || hcPrev === null ? null : hcNow >= hcPrev };
    push({ id: "wage", name: "근로소득 증대 세액공제", kind: "공제", plain: `직원 평균 임금을 지난 3년 평균보다 더 올리면 초과분의 ${pctT(CREDIT_NUM.wage, 4)}(중소기업)를 공제합니다.`,
      checks: tooYoung ? [{ label: "직전 3년 평균 임금 자료", ok: false, source: "답", detail: `${foundedYear}년 설립 → 직전 3년 평균 임금 증가율이 생기는 ${foundedYear! + 3}년부터 가능` }]
        : [said("wageGrowth", "평균 임금 상승률 > 3년 평균", yes("wageGrowth"), "", true), keep],
      ref: { law: "조세특례제한법", jo: 29, sub: 4 }, minTax: true, lines: [], amount: null, amountNote: "임금 자료로 세무사 계산", howTo: "올해 임금 인상률을 지난 3년 평균보다 높이면 됩니다." });
  }
  // 8. 성과공유 중소기업 경영성과급(19조)
  push({ id: "profit-share", name: "성과공유 중소기업 경영성과급 세액공제", kind: "공제", plain: "직원에게 경영성과급을 주면 그 일부를 공제합니다.",
    checks: [said("profitShare", "경영성과급 지급·성과공유 확인", yes("profitShare"), "", true), smeCheck],
    ref: { law: "조세특례제한법", jo: 19 }, minTax: true, lines: [], amount: null, amountNote: "성과급 금액으로 세무사 계산", howTo: "성과공유 중소기업 확인을 받고 경영성과급을 주면 됩니다." });
  // 9. 상생결제 지급금액(7조의4)
  push({ id: "winwin", name: "상생결제 지급금액 세액공제", kind: "공제", plain: "협력사 대금을 상생결제로 빨리 주면 지급액의 일부를 공제합니다.",
    checks: [said("winwinPay", "상생결제로 대금 지급", yes("winwinPay"), "", true), smeCheck],
    ref: { law: "조세특례제한법", jo: 7, sub: 4 }, minTax: true, lines: [], amount: null, amountNote: "결제 금액·기간으로 세무사 계산", howTo: "협력사 대금을 상생결제 시스템으로 주면 됩니다." });
  // 10. 영상콘텐츠 제작비(25조의6)
  push({ id: "video", name: "영상콘텐츠 제작비용 세액공제", kind: "공제", plain: "방송·영화·OTT 영상을 직접 만들면 제작비의 일부를 공제합니다.",
    checks: [said("videoContent", "영상콘텐츠 직접 제작", yes("videoContent"), "")],
    ref: { law: "조세특례제한법", jo: 25, sub: 6 }, minTax: true, lines: [], amount: null, amountNote: "제작비로 세무사 계산" });
  // 11. 기술이전 소득 감면(12조)
  push({ id: "tech", name: "기술이전·대여 소득 세액감면", kind: "감면", plain: "특허·기술을 양도하거나 대여하고 얻은 소득의 세금을 감면합니다.",
    checks: [said("techIncome", "기술이전·대여 소득", yes("techIncome"), ""), smeCheck],
    ref: { law: "조세특례제한법", jo: 12 }, minTax: true, lines: [], amount: null, amountNote: "기술 소득으로 세무사 계산" });
  // 12. 벤처투자 세액공제(13조의2)
  push({ id: "venture-invest", name: "내국법인의 벤처기업 등 출자 세액공제", kind: "공제", plain: "벤처기업에 출자하면 출자액의 일부를 공제합니다.",
    checks: [said("ventureInvest", "벤처기업 출자", yes("ventureInvest"), "", true)],
    ref: { law: "조세특례제한법", jo: 13, sub: 2 }, minTax: true, lines: [], amount: null, amountNote: "출자액으로 세무사 계산", howTo: "벤처기업 신주를 사면 됩니다." });
  // 13. 지방이전 중소기업 감면(63조)
  push({ id: "relocate", name: "수도권 밖으로 이전한 중소기업 세액감면", kind: "감면", plain: "과밀억제권역에서 2년 넘게 사업하다 지방으로 옮기면 법인세를 감면합니다.",
    checks: [said("moved", "과밀억제권역 → 지방 이전", yes("moved"), ""), smeCheck], ref: { law: "조세특례제한법", jo: 63 }, minTax: true, lines: [],
    amount: null, amountNote: "이전 시기·지역으로 세무사 계산" });
  // 14. 외국납부세액공제(법인세법 57조)
  push({ id: "foreign", name: "외국납부세액공제", kind: "공제", plain: "해외에서 이미 떼인 세금을 우리 법인세에서 빼 줍니다.",
    checks: [said("foreignTax", "해외 원천징수 소득", yes("foreignTax"), "")], ref: { law: "법인세법", jo: 57 }, minTax: false, lines: [],
    amount: null, amountNote: "해외 납부 증빙으로 계산" });
  // 15. 수입배당금 익금불산입(법인세법 18조의2)
  push({ id: "dividend-in", name: "수입배당금 익금불산입", kind: "익금불산입", plain: "다른 회사에서 받은 배당금 일부는 이익에서 제외합니다(지분율별).",
    checks: [{ label: "받은 배당금", ok: divLines.length ? null : false, source: "자료", detail: divLines.length ? `배당금수익 ${cnt(divLines.length)}줄 — 지분율 확인 필요` : "장부에 배당금수익 없음" }],
    ref: { law: "법인세법", jo: 18, sub: 2 }, minTax: false, lines: divLines.map((l) => taxLineRef(l, plValue(l))), amount: null, amountNote: "지분율에 따라 30~100%" });

  // ── 고르기: 감면(6조·7조·63조 등)은 하나만, 감면과 통합투자 공제는 같은 해 함께 못 받음(조특법 127조) ──
  const ok = R.filter((r) => r.verdict === "해당" && r.amount !== null && r.amount > 0);
  const reductions = ok.filter((r) => REDUCTIONS.includes(r.id));
  const bestRed = reductions.reduce<CreditResult | null>((m, r) => (!m || r.amount! > m.amount! ? r : m), null);
  const inv = ok.find((r) => r.id === "investment");
  const rest = ok.filter((r) => !reductions.includes(r) && r !== inv);
  const notes: string[] = [...early];
  let picks = rest;
  let autoInv = "", autoRed = "";   // 자동 고르기 알림. 손으로 고른 것 때문에 다시 고르면 그 알림으로 바꾼다(서로 어긋나지 않게).
  const drop = (n: string) => { const k = notes.indexOf(n); if (n && k >= 0) notes.splice(k, 1); };
  if (bestRed && inv) {
    picks = bestRed.amount! >= inv.amount! ? [bestRed, ...rest] : [inv, ...rest];
    autoInv = `${bestRed.name}과 통합투자 세액공제는 같은 해에 함께 받을 수 없어(조세특례제한법 127조) 큰 쪽(${picks[0]!.name})만 반영했습니다.`;
    notes.push(autoInv);
  } else picks = [...(bestRed ? [bestRed] : []), ...(inv ? [inv] : []), ...rest];
  // 통합투자 공제는 자산 확인 전이라 자동으로 넣지 않는다. 감면과 같이 후보일 때는 함께 못 받는다는 것만 알린다.
  const invMaybe = R.find((r) => r.id === "investment" && r.verdict === "확인 필요" && (r.amount ?? 0) > 0);
  if (bestRed && invMaybe) notes.push(`${bestRed.name}과 통합투자 세액공제는 같은 해에 함께 받을 수 없습니다(조세특례제한법 127조). 통합투자 공제(${wonT(invMaybe.amount!)}, 자산 확인 필요)가 더 크면 세무사와 바꿔 선택하세요.`);
  if (reductions.length > 1) notes.push(autoRed = `감면은 한 해에 하나만 받을 수 있어 ${reductions.map((r) => r.name).join(", ")} 중 가장 큰 ${bestRed!.name}을 골랐습니다.`);
  notes.push(`감면은 최저한세 때문에 못 쓰면 사라지고, 공제는 다음 해로 넘어갑니다(조세특례제한법 144조). 고용·투자 공제 등은 사용액의 ${pctT(nongRate, 4)}를 농어촌특별세로 납부합니다. 모두 세무사 확인이 필요합니다.`);
  // 사용자가 고른 것: 넣음(금액이 있어야) · 안 넣음 · 금액 고침.
  const use = ctx.use ?? {};
  const final = new Map<string, number>(picks.map((r) => [r.id, r.amount!]));
  const forced = new Set<string>();   // 사용자가 「넣음」으로 고른 것
  for (const r of R) {
    const u = use[r.id] ?? {};
    r.use = u.mode ?? "자동";
    const amt = typeof u.amount === "number" ? u.amount : null;
    if (u.mode === "안 넣음") final.delete(r.id);
    else if (u.mode === "넣음" && r.verdict === "해당 없음") {
      // 조건이 맞지 않는 후보는 예전에 고른 「넣음」·금액이 남아 있어도 넣지 않는다(코덱스 검토 H07: 그 칸은 화면에서 숨어 고칠 수 없다).
      notes.push(`${r.name}: 예전에 「넣음」으로 골랐지만 지금은 조건이 맞지 않아(해당 없음) 계산에 넣지 않았습니다.`);
    } else if (u.mode === "넣음") {
      const a = amt ?? r.amount;
      if (a !== null && a > 0) { final.set(r.id, a); forced.add(r.id); }
      else notes.push(`${r.name}: 반영으로 골랐지만 금액을 알 수 없어 계산에 넣지 못했습니다. 금액을 입력하세요.`);
    } else if (amt !== null && final.has(r.id)) final.set(r.id, amt);
  }
  // 손으로 고른 뒤에도 감면은 하나만, 감면과 통합투자 공제는 함께 넣지 않는다(조특법 127조, 코덱스 검토 H06). 「넣음」으로 고른 것 먼저, 그다음 큰 금액.
  const keepOne = (ids: string[]) => [...ids].sort((a, b) => Number(forced.has(b)) - Number(forced.has(a)) || final.get(b)! - final.get(a)!)[0]!;
  const why = (k: string, ids: string[]) => (forced.has(k) && ids.filter((i) => forced.has(i)).length === 1 ? "「넣음」으로 고른" : "가장 큰");
  const nameOf = (id: string) => R.find((r) => r.id === id)!.name;
  /** 같은 해에 함께 받을 수 없는 둘(조특법 127조). */
  const clash = (x: string, y: string) => (REDUCTIONS.includes(x) && (REDUCTIONS.includes(y) || y === "investment")) || (x === "investment" && REDUCTIONS.includes(y));
  const reds = [...final.keys()].filter((id) => REDUCTIONS.includes(id));
  if (reds.length > 1) {
    const k = keepOne(reds);
    for (const id of reds) if (id !== k) final.delete(id);
    drop(autoRed);
    notes.push(`감면은 한 해에 하나만 받을 수 있어 ${reds.map(nameOf).join(", ")} 중 ${why(k, reds)} ${nameOf(k)}만 계산에 넣었습니다.`);
  }
  const red = [...final.keys()].find((id) => REDUCTIONS.includes(id));
  if (red && final.has("investment")) {
    const pair = [red, "investment"], k = keepOne(pair);
    final.delete(k === red ? "investment" : red);
    drop(autoInv);
    notes.push(`${nameOf(red)}과 통합투자 세액공제는 같은 해에 함께 받을 수 없어(조세특례제한법 127조) ${why(k, pair)} ${nameOf(k)}만 계산에 넣었습니다.`);
  }
  for (const r of R) {
    const u = use[r.id] ?? {};
    const amt = typeof u.amount === "number" ? u.amount : null;
    r.inCalc = final.has(r.id);
    r.autoIn = picks.includes(r) && ![...forced].some((id) => id !== r.id && clash(id, r.id));
    if (amt !== null && r.inCalc) r.amountNote = `직접 수정한 금액 ${wonT(amt)}(계산 ${r.amount === null ? "미확인" : wonT(r.amount)})`;
  }
  const byId = new Map(R.map((r) => [r.id, r]));
  const chosen: CreditUse[] = [...final].map(([id, amount]) => {
    const r = byId.get(id)!;
    // 조문에 안 보인 값을 화면에서 확인했으면 그 근거를 이름 옆에 적어 법인세 예상 근거(보고서 근거 서랍)에도 보인다.
    const conf = creditLawState(id, year, foundedYear)?.confirmed ? confirmedOf(year, `credit:${id}`) : undefined;
    const tagged = conf ? `${r.name}(${conf.by === "세무사" ? "세무사 확인" : "자료로 확인"} ${conf.at.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3")})` : r.name;
    return { id, amount, minTax: r.minTax, name: tagged, reduction: r.kind === "감면", nong: NONG.has(id), ...(r.kind === "익금불산입" ? { exclusion: true } : {}) };
  });

  // ── 질문: 해당 없음이 아닌 후보의 모르는 조건만, 많이 걸린 순 ──
  const affects = new Map<string, Set<string>>();
  for (const r of R) {
    if (r.verdict === "해당 없음") continue;
    for (const c of r.checks) if (c.ok === null || c.soft) for (const k of c.ask ?? []) {
      if (ans(k as keyof typeof CREDIT_QUESTIONS) !== null) continue;
      (affects.get(k) ?? affects.set(k, new Set()).get(k)!).add(r.name);
    }
  }
  const questions: Question[] = [...affects].map(([key, s]) => ({ key, ...CREDIT_QUESTIONS[key]!, affects: [...s] }))
    .sort((a, b) => b.affects.length - a.affects.length);

  const order: Verdict[] = ["해당", "확인 필요", "조건 되면 가능", "해당 없음"];
  R.sort((a, b) => order.indexOf(a.verdict) - order.indexOf(b.verdict));
  return { results: R, questions, chosen, notes };
}
