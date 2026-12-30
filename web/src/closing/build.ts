// 모은 자료 + 답 → 결산 칸에 보일 모든 숫자. 계산은 이 브라우저 안에서만 한다.
import { job } from "../slowly";
import type { Captures } from "../localstore";
import { lawNeedsOf, creditLawText } from "./creditlaw";
import { cashStatementOf } from "./cashshare";
import { cashStatement, type CashStatement } from "./cashstmt";
import { pickAsOf, yearBasisDate } from "./basis";
import { inputsFromCaptures } from "../calc/fromCaptures";
import type { CheckFixes } from "../calc/fixes";
import { normalizeJournal, receivedLimit, type JournalLine, type RawRow } from "../calc/journal";
import { journalWithExcel } from "../calc/excelJournal";
import { yearOutlook, type ReportOutlook } from "../calc/outlook";
import { normalizeOpening } from "../calc/ledger";
import { statementsFrom, withoutClosingTransfer, lastYearEnd, trailingYear, type Statements } from "./statements";
import { bookedTo } from "../calc/statement";
import { taxAdjustments, estimateTax, annualFactor, depreciationInput, netWhy, type TaxAnswers, type CarInfo } from "./corptax";
import { taxBook } from "./taxview";
import { smeStatus } from "./sme";
import { chooseDepreciation, monthsIn } from "./fixedassets";
import { priorFrom } from "./oldinput";
import { taxLedger, scheduleFromLedger, interimRow, interimPaidOffBook, paidFromLedger, corpTaxPaid, priorTaxSchedule, settledInterim, settledSum, settledTax, taxToPay, confirmedTax, type TaxDue } from "./schedule";
import { priorYearCaptures } from "./prioryear";
import { closingYears, priorYearNeeded, PRIOR_UNTIL_MONTH } from "../calc/viewyear";
import { employeesFrom, shareholdersFrom, shareholderRowOf, shareholderRows, OWN_WAGE } from "./shareholders";

/** id = 줄 이름(칸 열쇠 sh_<id>_*). saved = 칸으로 저장된 줄(예전 글에서 옮겨 보이는 줄은 아님). */
export interface ShareholderField { id: string; saved: boolean; name: string; share: number | null; minor: string; wage: string; wageAmt: number | null; fin: number | null; other: number | null }
import { isCode } from "../calc/accounts";
import type { PriorReturn, UseMode } from "./credits";
import { coversMonths, joinYears, prev2YearJournal, prevYearJournal } from "../calc/prev";
import { compareCloseScreens } from "./wehagoclose";
import { judgeCredits, foundedOf, type Answers } from "./credits";
import { badDebtHint } from "./baddebt";
import { corpTax, rule, ruleStateText } from "./rules";
import { creditPreview, type NonfinKey } from "./creditrating";
import { loansAt } from "./creditloans";
import { loanBooks } from "../calc/loans";
import { planItems } from "../calc/parts";
import { tradeLinksFor } from "../calc/tradelinks";
import { bookOpeningByTrade } from "../calc/openingtrade";
import { headcountOf, hiredFrom, readStaff, sameEmp, staffPayOf, staffYear } from "./headcount";
import { receivables } from "../calc/receivables";
import { collectionHabits } from "../calc/collection";
import { salesConcentration } from "../calc/sales";

import { surplusInputsFrom, surplusPlan } from "./surplus";
import { surplusBook, dividendLimit } from "./surplusbook";
import { adviseDividend, flowSignals, type DivAnswers, type Signal } from "./divadvice";
import { diagnose, health, type SoonCash } from "./cashread";
import { parseLooseAmount, wonT } from "../calc/money";
import { dividendPayYear, dividendPlan, dividendSplit, type Shareholder } from "./dividend";
import { payoutCompare } from "./payout";
import { budgetPlan, compareBudget, type BudgetStore } from "./teambudget";
import { annualClosingSummary } from "./annual";
import { closingSelfCheck } from "./selfcheck";
import { parseProjects, projectResults } from "../calc/projects";
import { budgetOutlook } from "../calc/budget";
import { cluesOf, gapOf, projectFacts, scopeOf } from "../calc/billed";
import type { Billed } from "../calc/gapclues";
import { cardUses } from "../calc/recurring";
import { applyOldProjects, oldProjectRows } from "../calc/oldintranet";
import { remainingForecast, backtestRows, monthsLeft, type CostBasis } from "./remaining";
import { addMonths, monthOf, toIso } from "../calc/util";
import type { How } from "../calc/how";

export type ClosingAnswers = Answers & TaxAnswers & {
  carryLoss?: number | null;
  /** 신용평가 비재무(cr_age 등), 작년 등급·작년 같은 기간 매출. */
  [k: `cr_${string}`]: string | number | undefined;
  prevRevenue?: number; shareholders?: string;
  /** 예산: 성장률·급여 인상률·물가(%) */
  bg_growth?: number; bg_raise?: number; bg_inflation?: number; cashDividend?: number;
  /** 결산할 해(비우면 오늘까지의 올해). */
  closingYear?: number;
  /** 한 해 감가상각비 직접 입력(그중 차량 몫). */
  depAnnual?: number; depCar?: number;
  /** 업무용 승용차: 차 종류·운행기록부. */
  carKind?: "승용차" | "승용차 아님"; carLog?: "예" | "아니오";
  /** 대손충당금을 결산 때 쌓는가(기본 안 쌓음 — 작년처럼). */
  badDebtBook?: "쌓음" | "안 쌓음";
  /** 연말 어림의 남은 달 원가: 장부에 없는 지급 요청 + 선급금에 남은 실행가까지(기본) 또는 앞의 둘만. */
  remainCost?: CostBasis;
  /** 해별 답(isYearly 열쇠). 키는 결산할 해. */
  byYear?: Record<string, Record<string, unknown>>;
  /** 작년 신고서(pr_*)·감면 공제 고르기(cu_*·ca_*)·주주 칸(sh_<줄 이름>_*)·배당 판단에 쓰는 값(dv_*). */
  [k: `pr_${string}` | `cu_${string}` | `ca_${string}` | `sh_${string}` | `dv_${string}` | `bg_${string}`]: string | number | undefined;
};

const num = (s: string | undefined) => parseLooseAmount(s, ["원", "%"]);

/** 한 줄에 한 명: "이름 / 지분% / 미성년(예·아니오) / 연 근로소득 / 다른 금융소득". 금액 쉼표와 헷갈리지 않게 / 로 나눈다. 빈 칸은 모름(null). */
export function parseShareholders(text: string): Shareholder[] {
  return text.split(/\n/).map((l) => l.split("/").map((x) => x.trim())).filter((c) => c[0])
    .map(([name, share, minor, wage, fin]) => ({
      name: name!, share: (num(share) ?? 0) / 100, minor: minor === "예",
      wage: num(wage), otherFinancial: num(fin), otherIncome: null,
    }));
}

export { pickAsOf, yearBasisDate };

/**
 * 답마다 해별로 둘지(yearly) 해가 바뀌어도 이어 쓸지(shared). 해별 답은 byYear[결산할 해]에 따로 두어 지난해 답이 새 해 계산에 섞이지 않는다.
 * 둘 다 여기 적는다: 어느 쪽에도 없는 칸은 null 이고 values.test.ts 가 막는다(예전엔 빠뜨린 칸이 말없이 이어 쓰였음, 1-6).
 */
const YEARLY = [
  /^(pr_|cu_|ca_|cr_last)/, /^(depAnnual|depCar|carryLoss|cashDividend|prevRevenue|badDebtBook)$/,   // 작년 신고서·공제 고르기·직접 넣은 금액·대손 선택
  /^headcount(Now|Prev)$/, /^hc(Other|Kin|Youth|YouthAdd|YouthPrev|YouthPrev2|PrevPrev|Prev3)$/,
  /^cr_(exp|delinq|tax|suit|ceo)$/,   // 신용평가: 대표 경력 연수·최근 1년 연체·체납·소송·대표 신용점수(연도 넘어갈 때 점검 20)
  /^dv_(netIncome|meet|pay|big|bigAmt|bigDate|payCap)$/,   // 코덱스 검토 결산 H10
  /^dv_(wage|gift)$/, /^bg_/, /^sh_[^_]+_(wageAmt|fin|other)$/,   // 급여·증여 계획, 다음 해 예산, 주주 소득(1-6)
];
const SHARED = [
  /^(closingYear|remainCost|carKind|carLog|officerLoan|shareholders)$/, /^dv_(retire|retireAmt|retireRule)$/, /^sh_[^_]+_(name|share|minor|wage)$/, /^cr_/,
  /^(founded|industry|region|youngFounder|independent|labApproved|venture|wageGrowth|profitShare|winwinPay|videoContent|techIncome|ventureInvest|foreignTax|moved)$/,
];
export const answerScope = (k: string): "yearly" | "shared" | null => (YEARLY.some((r) => r.test(k)) ? "yearly" : SHARED.some((r) => r.test(k)) ? "shared" : null);
export const isYearly = (k: string) => answerScope(k) === "yearly";
/** 해별 칸이 생기기 전(2026년)에 맨 위에 둔 해마다 다른 답은 2026년 것으로 본다. */
const LEGACY_YEAR = 2026;
type Stored = Record<string, unknown> & { byYear?: Record<string, Record<string, unknown>> };
const pick = (o: Record<string, unknown>, yearly: boolean) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== "byYear" && isYearly(k) === yearly));

/** 저장한 답 → 그해 계산에 쓸 답(공통 답 + 그해 답). */
export function answersFor(stored: ClosingAnswers, year: number): ClosingAnswers {
  const s = stored as Stored;
  // 맨 위에 남은 해마다 다른 답은 2026년 것(뒤에 해별로 옮긴 열쇠도). 2026년 칸에 같은 열쇠가 있으면 그 칸이 이긴다.
  const legacy = year === LEGACY_YEAR ? pick(s, true) : {};
  return { ...pick(s, false), ...legacy, ...(s.byYear?.[String(year)] ?? {}) } as ClosingAnswers;
}

/** 맨 위에 남은 해마다 다른 답을 2026년 칸으로 옮긴 모양(뜻은 그대로). 지난 기록과 지금 답을 같은 칸끼리 견줄 때 쓴다. */
export function yearPlaced(stored: ClosingAnswers): ClosingAnswers {
  const s = stored as Stored, legacy = pick(s, true);
  return (Object.keys(legacy).length ? { ...pick(s, false), byYear: { ...(s.byYear ?? {}), [LEGACY_YEAR]: { ...legacy, ...(s.byYear?.[LEGACY_YEAR] ?? {}) } } } : stored) as ClosingAnswers;
}

/** 줄을 빼고 더하는 칸(주주 등)의 답 지우기: clear 의 열쇠와 같거나, 「_」로 끝나는 열쇠로 시작하는 답을 지운다. 칸 저장·예전 파일 가져오기가 함께 쓴다. */
export function dropCleared(answers: Record<string, unknown>, clear: readonly string[]): void {
  for (const k of Object.keys(answers)) if (clear.some((c) => k === c || (c.endsWith("_") && k.startsWith(c)))) delete answers[k];
}

/** 그해 답(flat, answersFor 모양) → 저장할 답. 다른 해 답은 그대로 둔다. */
export function storeAnswers(stored: ClosingAnswers, flat: Record<string, unknown>, year: number): ClosingAnswers {
  const s = stored as Stored;
  const byYear = { ...((year !== LEGACY_YEAR ? (yearPlaced(stored) as Stored) : s).byYear ?? {}) };
  byYear[String(year)] = pick(flat, true);
  // 주주 줄은 모든 해가 함께 쓰므로, 지운 줄의 해별 칸(소득)이 다른 해에 이름 없는 줄로 남지 않게 함께 지운다.
  const gone = shareholderRows(answersFor(stored, year)).filter((id) => !shareholderRows(flat).includes(id)).map((id) => `sh_${id}_`);
  if (gone.length) for (const [y, a] of Object.entries(byYear)) dropCleared((byYear[y] = { ...a }), gone);
  return { ...pick(flat, false), byYear } as ClosingAnswers;
}

/** 결산 밖에서 정한 값: 자금 화면의 최소 보유현금, 자금 전망(본인 확인표가 계산한 값): 6개월 가운데 예상 입출금까지 넣은 가장 낮은 잔액(low), 오늘 잔액과 곧 나갈 금액(soon). */
/** loanDue: 본인 확인표 「자금」에서 직접 넣은 차입처별 만기일(calc/loans.ts readLoanDue). 위하고 차입금현황 만기일보다 우선한다. */
export interface ClosingExt { minCash?: number | null; forecast?: { low: { month: string; balance: number } | null; soon: SoonCash | null } | null; loanDue?: Record<string, string> | null;
  /** 팀 목표(본인 확인표, teamTargets): 해 → { "<팀 id>:rate": 목표 수익률 % }. 확정한 예산(closing-budget): 해 → 확정 예산. */
  teamTargets?: Record<string, Record<string, unknown>> | null; budgetStore?: BudgetStore | null;
  /** 점검에서 직접 이은 프로젝트·거래처와 첫 화면의 계산서 답(checkFixes). 결산 계산(남은 달 예상의 프로젝트별 장부 매출·원가, 매출이 끝난 프로젝트)에도 쓴다(사용자 2026-12-02·28). */
  fixes?: CheckFixes | null;
  /** 「결산할 해」로 고를 수 있는 해(1~5월의 작년·올해, calc/viewyear.ts closingYears). 없으면 분개장에 있는 해. buildClosing 이 넣는다. */
  yearChoices?: number[];
  /** 그해 중간예납 어림(1~8월, 작년 연말 예상으로 셈): 그해 신고서 값·답·장부가 없을 때만 일정과 확정 법인세에 쓴다(연도 넘어갈 때 점검 18). */
  interimGuess?: { year: number; amount: number; how: How };
  /** 법인세를 냈는지·기한이 지났는지 보는 마지막 날 = 지금 장부로 아는 날(receivedLimit). 작년 결산도 올해 장부로 가린다. pickClosing 이 넣는다. */
  taxLimit?: string }

// 같은 자료·같은 답·같은 바깥 값이면 무거운 계산은 한 번만 하고 함께 쓴다(2026-12-04 되풀이 계산 고침).
// 자금 전망(forecast)은 본인 확인표가 결산 뒤에 넘겨 주므로, 그 값에 달린 배당 판단·유동성만 다시 한다.
type Finish = NonNullable<ReturnType<typeof closingBase> extends Generator<void, infer T, void> ? T : never>;
const baseMemo = new WeakMap<object, Map<string, Finish | null>>();
/** 다른 곳에 이미 잡힌 매출(건별 단서 셈이라 무거움): 결산 답과 상관없으니 답을 고칠 때마다 다시 세지 않는다. 열쇠 = 날짜와 점검에서 직접 정한 것. */
const billedMemo = new WeakMap<object, { key: string; billed: ReadonlyMap<string, Billed> }>();
/** 결산 모델 + 해마다 전망(outlooks: 대표 보고가 보고하는 해의 것을 고름)·올해 법인세 예상 기록(thisYearEst)·고른 해인지(yearPicked).
 *  autoYear = 고르지 않았으면 보였을 해(고를 해가 하나뿐이면 null). 직접 고른 해와 다르면 화면이 알리고 한 번에 되돌린다.
 *  todayYear = 오늘의 해(결산할 해와 다르면 화면 글이 「올해」 대신 연도를 쓴다, yearwords.ts).
 *  화면의 결산은 작년일 수 있다(1월 기본·1~5월 작년 고름). 모델 안의 값은 모두 그 한 해로 맞추고, 다른 해 값은 따로 둔다. */
/** 결산 모델을 한 번에 만든다. 화면은 buildClosingParts 를 job(slowly.ts)으로 나눠 돌린다(같은 계산). */
export const buildClosing = (c: Captures, stored: ClosingAnswers, today: string, ext: ClosingExt = {}) => job(buildClosingParts(c, stored, today, ext)).now();
export function* buildClosingParts(c: Captures, stored: ClosingAnswers, today: string, ext: ClosingExt = {}) {
  const cy = Number(today.slice(0, 4));
  const { model, picked, ownNow, auto } = yield* pickClosing(c, stored, today, ext);
  if (!model) return null;
  const cur = model.st.year === cy ? model : ownNow && ownNow.st.year === cy ? ownNow : null;
  const thisYearEst = cur ? estOf(cur) : null;
  // 대표 보고는 보고하는 해의 전망을 고른다(본인 확인표·대표 보고 = 장부의 해. 1월에 여는 작년 12월 보고는 지난 보고라 전망을 넣지 않음). 해마다 하나, 작년 먼저.
  const outlooks = [model, ownNow].filter((x): x is ReturnType<Finish> => !!x).map((x) => x.outlook)
    .filter((o, i, a) => a.findIndex((p) => p.year === o.year) === i).sort((a, b) => a.year - b.year);
  const taxByYear = [model, ownNow].filter((x): x is ReturnType<Finish> => !!x).map((x) => ({ year: x.st.year, payable: x.yearEnd.payable, settled: settledSum(x.schedule, x.st.year), lawNeeds: x.lawNeeds }))
    .filter((o, i, a) => a.findIndex((p) => p.year === o.year) === i);   // 현황 확인표가 보고하는 해의 것을 고른다
  return { ...model, todayYear: cy, thisYearEst, outlooks, taxByYear, yearPicked: picked !== null && picked === model.closingYear, autoYear: auto };
}
/** 법인세 예상 기록(closing-estlog) 한 줄에 넣을 값. 남은 달이 없으면(한 해가 끝난 장부) null. */
function estOf(m: ReturnType<Finish>) {
  if (m.remain.method === "없음") return null;
  return { year: m.st.year, basis: m.remain.to, method: m.remain.method, revenue: m.yearEnd.steps[0]?.amount ?? 0, pretax: m.yearEnd.pretax, base: m.yearEnd.base, payable: m.yearEnd.payable, dep: m.yearEnd.dep.year };
}

function* pickClosing(c: Captures, stored: ClosingAnswers, today: string, ext0: ClosingExt): Generator<void, { model: ReturnType<Finish> | null; picked: number | null; ownNow: ReturnType<Finish> | null; auto: number | null }, void> {
  const cy = Number(today.slice(0, 4)), py = cy - 1, month = Number(today.slice(4, 6));
  const taxLimit = receivedLimit(inputsFromCaptures(c, ext0.fixes ?? null).bookDay, today), ext: ClosingExt = { ...ext0, taxLimit };
  // 1월~올해 중간예납 기한(8/31, 쉬는 날이면 다음 영업일): 작년 분개장으로 작년을 한 번 더 결산한다(보는 해 한 곳, calc/viewyear.ts).
  //   1~5월: 아직 안 낸 작년 법인세·지방소득세를 일정에 더하고(사용자 2026-12-04), 「결산할 해」에서 작년도 고를 수 있다(연도 넘어갈 때 점검 15).
  //   중간예납 기한까지: 올해 신고서·장부에 올해 중간예납 값이 아직 없으면 작년 연말 예상으로 센 올해 중간예납(8/31)을 남긴다(점검 18).
  const pc = priorYearNeeded(today) ? priorYearCaptures(c) : null;
  const ownLines = pc ? normalizeJournal(journalWithExcel(c.wehago_journal, c.upload_journal).rows).lines : [];
  const ownYear = ownLines.some((l) => l.date.startsWith(String(cy))) ? cy : py;
  const choices = pc ? closingYears(today, ownYear) : null;
  const ext2: ClosingExt = choices && choices.length > 1 ? { ...ext, yearChoices: choices } : ext;
  // 1월엔 결산할 해를 고르지 않았으면 작년 결산을 먼저 보인다(올해는 끝난 달이 없음, 사용자 카드 2026-12-17). 올해를 고르면 올해.
  //   고를 수 없는 해(2년 전 등)를 골라 둔 값은 고르지 않은 것으로 본다.
  const picked0 = typeof stored.closingYear === "number" ? stored.closingYear : null;
  const picked = picked0 !== null && (!choices || choices.includes(picked0)) ? picked0 : null;
  const auto = choices && choices.length > 1 ? (month === 1 ? py : cy) : null, wantPrior = auto !== null && (picked ?? auto) === py;
  const prior0 = pc ? yield* buildClosingYear(pc, { ...stored, closingYear: py } as ClosingAnswers, today, ext2) : null;
  const prior = prior0 && prior0.st.year === py ? prior0 : null;
  // 올해 중간예납 어림은 올해 결산에 넘겨 일정과 확정 법인세가 같은 값을 쓰게 한다(나중에 일정에만 붙이면 두 번 셈).
  //   작년 세금이 장부에 확정됐으면 확정 세액에서 센다(사용자 카드 2026-12-29 「확정 금액으로」).
  const pyLines = prior ? normalizeJournal(Object.values(c.wehago_journal_prev?.parts ?? {}).flatMap((p) => p.rows as RawRow[])).lines : [];
  const settled = prior ? settledTax(py, pyLines, ownLines, taxLimit) : null;
  const g0 = prior?.schedule.find((x) => x.id === `tax:corp:interim:${cy}`), g = prior ? settledInterim(py, g0, settled, pyLines, prior.yearEnd.nong ?? 0) : null;
  const extOwn: ClosingExt = g ? { ...ext2, interimGuess: { year: cy, amount: g.amount, how: [...(g.how ?? []), ["근거", settled ? "장부에 확정된 작년 세금" : "작년 연말 예상", `올해 신고서·장부에 ${cy}년 중간예납 값이 아직 없음`]] } } : ext2;
  // 작년을 보일 때도 올해 결산을 한 번 만들어 둔다(대표 보고 「올해 전망」·법인세 예상 기록은 올해 것, buildClosing outlooks·thisYearEst).
  const ownNow = wantPrior ? yield* buildClosingYear(c, withoutYear(stored), today, extOwn) : null;
  const own = wantPrior ? null : yield* buildClosingYear(c, stored, today, extOwn);
  const done = (model: ReturnType<Finish> | null) => ({ model, picked, ownNow, auto });
  if (!pc) return done(own);
  if (own && own.st.year !== cy) return done(own);
  if (!prior) return done(own);
  // 작년을 골랐거나 올해 분개장이 아직 비어 있으면(1월 초) 작년 결산이 화면의 결산이다. 아니면 올해 결산에 작년 세금을 더한다.
  const showPrior = !own;
  const base = own ?? prior;
  const due: TaxDue[] = [];
  if (month <= PRIOR_UNTIL_MONTH) {
    // 올해 장부에서 이미 낸 작년 세금(261 차변)을 법인세·지방소득세로 갈라 낸 것으로 본다(검토 2026-12-04: 서로 넘기지 않음).
    // 올해 장부는 계산과 같은 줄(엑셀로 바꾼 달 포함, excelJournal.ts — 검토 2026-12-11).
    const paidList = corpTaxPaid(cy, ownLines, pyLines, null, taxLimit);
    due.push(...priorTaxSchedule(py, prior.schedule, paidList, settled, today));
  }
  if (showPrior && g && g !== g0) due.push(g);   // 작년 결산 화면의 일정도 같은 금액
  if (!due.length) return done(base);
  // 배당 판단도 같은 일정(작년 세금 포함)으로 다시 한다(코덱스 검토 결산 H11). 무거운 계산은 메모에서 함께 쓴다.
  return done(showPrior ? yield* buildClosingYear(pc, { ...stored, closingYear: py } as ClosingAnswers, today, ext2, due) : yield* buildClosingYear(c, stored, today, extOwn, due));
}
const withoutYear = (a: ClosingAnswers): ClosingAnswers => { const { closingYear: _y, ...rest } = a; return rest as ClosingAnswers; };

function* buildClosingYear(c: Captures, stored: ClosingAnswers, today: string, ext: ClosingExt = {}, extraTaxes: TaxDue[] = []): Generator<void, ReturnType<Finish> | null, void> {
  const { forecast = null, ...rest } = ext;
  const key = JSON.stringify([stored, today, rest]) + ruleStateText() + creditLawText();   // 세법 기준 확인·조문 기록이 바뀌어도 다시
  let byKey = baseMemo.get(c);
  if (!byKey) baseMemo.set(c, (byKey = new Map()));
  let fin = byKey.get(key);
  // 답을 고칠 때마다 쌓이지 않게 가장 오래된 것부터 지운다.
  if (fin === undefined) { if (byKey.size >= 8) byKey.delete(byKey.keys().next().value!); fin = yield* closingBase(c, stored, today, rest); byKey.set(key, fin); }
  return fin ? fin(forecast, extraTaxes) : null;
}

function* closingBase(c: Captures, stored: ClosingAnswers, today: string, ext: ClosingExt) {
  // 점검에서 직접 이은 프로젝트·거래처도 쓴다(사용자 2026-12-02: 결산 계산에도 직접 이은 것을 쓴다).
  const inp = inputsFromCaptures(c, ext.fixes ?? null);
  if (!inp.journalRows.length) return null;
  // 결산이 끝난 해의 분개장에는 손익 대체 전표(계정 400)가 있어 그대로 세면 손익이 0이 된다 → 손익·재무상태 계산에서는 빼고, 이익잉여금 읽기(surplusBook)에만 쓴다.
  const { lines: allLines } = normalizeJournal(inp.journalRows);
  const lines = withoutClosingTransfer(allLines);
  const lineYears = [...new Set(lines.map((l) => Number(l.date.slice(0, 4))))].sort();
  const years = ext.yearChoices ?? lineYears;
  const year = typeof stored.closingYear === "number" && lineYears.includes(stored.closingYear) ? stored.closingYear : null;
  // 장부를 받은 날 뒤는 모르는 날: 기준일도, 달이 끝났는지도 받은 날까지만 본다(2026-12-24).
  const limit = receivedLimit(inp.bookDay, today);
  const asOf = pickAsOf(lines.map((l) => l.date), limit, year);
  yield;
  const opening = inp.opening ? normalizeOpening(inp.opening.rows).entries : [];
  // 지금까지 손익·재무상태 = 장부에 넣은 그해 전표 전부(기준일 뒤 날짜로 미리 넣은 것도, 사용자 카드 2026-12-17). 위하고 결산자료입력·재무상태표와 같게.
  const st = statementsFrom(opening, lines, asOf, undefined, bookedTo(lines, asOf));
  const answers = answersFor(stored, st.year);
  const selfCheck = closingSelfCheck(st, opening, lines, inp.trial);
  // 날짜는 두 가지: 확정·잔액 = 넣은 전표 전부(st.to), 비용 속도(세무조정·감가상각·판관비 직전 달) = 끝난 달까지(stY). 연말 어림 = st + 아직 장부에 없는 남은 몫
  //   (사용자 카드 2026-12-24: 예전엔 연말 어림도 끝난 달까지만 세어, 진행 중인 달에 낸 계산서가 「안 낸 매출」로 남거나 빠졌다).
  const yearBasis = yearBasisDate(asOf, limit);
  const stY = yearBasis.date === asOf && st.to === asOf ? st : statementsFrom(opening, lines, yearBasis.date);
  // 남은 몫 예상(remaining.ts): 확정과 같은 날(st.to)까지 프로젝트별 장부 매출·원가와 장부에 없는 지급 요청을 다시 센다(인트라넷은 견적·실행가·지급 요청만 씀).
  // 작년 분개장은 여기서 한 번만 읽는다(점검 통과한 줄 lines, 마감 전표까지 든 줄 raw — calc/prev.ts).
  yield;
  const prev = prevYearJournal(inp.prevJournalRows ?? null, st.year);
  const projects = parseProjects(inp.projectRows ?? []).items;
  let res = null, budgetRows: ReturnType<typeof budgetOutlook>["projects"] = [], billed: ReadonlyMap<string, Billed> = new Map();
  // 1월처럼 끝난 달이 없어도(closedOnly false) 기준일까지 장부로 남은 달을 예상한다(사용자 카드 2026-12-17: 며칠 치를 12달로 늘리지 않음).
  if (projects.length) {
    // 거래처 연결은 대표 보고와 같은 한 곳에서(본인이 이은 것 + 저절로 이은 것, calc/tradelinks.ts, 사용자 카드 2026-12-16·25).
    const older = prev2YearJournal(inp.prev2JournalRows, prev, st.year).lines;   // 재작년 장부: 세 해에 걸친 프로젝트의 매출·원가(대표 보고와 같게)
    const pays = inp.paymentRows ?? [], plan = planItems(c).items, { links } = tradeLinksFor({ payments: pays, projects, lines, prevLines: prev.lines, plan, links: ext.fixes?.trades ?? {}, year: st.year });
    res = projectResults(lines, projects, pays, st.to, prev.lines, links, undefined, undefined, older);
    applyOldProjects(res, oldProjectRows(c), projects, lines, prev.lines, older);
    budgetRows = budgetOutlook(res, projects, st.to).projects;
    yield;
    // 모자란 매출이 다른 곳에 이미 잡혔는지: 첫 화면과 같은 판정(calc/billed.ts). 결산이 먼저 셈이 끝나야 대표 보고가 전망을 읽으므로 여기서 부른다.
    const key = JSON.stringify([asOf, st.to, { ...ext.fixes, invoices: null }]), kept = billedMemo.get(c);
    // 계산서 답은 이 판정에 쓰지 않아 답만 바꾸면 다시 세지 않고, 남은 달이 없으면(12월 말 기준) 쓸 곳이 없어 세지 않는다.
    if (kept?.key === key) billed = kept.billed;
    else if (monthsLeft(st.year, yearBasis.date) > 0) {
      const closed = new Map(budgetRows.map((b) => [b.code, b.closed])), facts = projectFacts(projects, res);
      const gaps = scopeOf(gapOf({ res, facts, projects, asOf, hasPrev: prev.lines !== null, closedOf: (code) => closed.get(code) }), facts)?.kept ?? [];
      billed = cluesOf({ kept: gaps, res, projects, facts, pays, plan, links, asOf, to: st.to, now: lines, lines: [...(prev.lines ?? []), ...lines], older: older ?? [],
        dupSeen: ext.fixes?.seen ?? {}, cards: inp.cardRows ? cardUses(inp.cardRows, null, st.to) : null }).billed;
      billedMemo.set(c, { key, billed });
    }
  }
  // 남은 달 원가: 기본은 남은 실행가까지(실제 2026-11-30: 끝난 프로젝트 55건의 원가 ÷ 실행가 99.8% — 실행가는 거의 다 쓴다). 「요청」을 고르면 장부에 없는 지급 요청과 선급금만.
  yield;
  const costBasis: CostBasis = answers.remainCost === "요청" ? "요청" : "실행가";
  const remain = remainingForecast({ year: st.year, basis: yearBasis.date, asOf, to: st.to, lines, projects, res, budget: budgetRows, costBasis, open: !yearBasis.closedOnly, prevLines: prev.lines, invoices: ext.fixes?.invoices ?? {}, billed });
  // 올해 전망(제안서 2차 3장, calc/outlook.ts): 확정(넣은 전표 전부) + 확보(위 남은 몫 예상, 인트라넷에 등록된 프로젝트만). 새 일감은 넣지 않는다. 대표 보고가 이 값을 그대로 쓴다.
  const outlook = (() => {
    const tg = ext.teamTargets?.[String(st.year)] ?? null;
    const target = tg ? Object.entries(tg).filter(([k, v]) => !k.includes(":") && typeof v === "number" && v > 0).reduce((n, [, v]) => n + (v as number), 0) || null : null;
    const o: ReportOutlook = { ...yearOutlook({ ytd: { revenue: st.revenue, operating: st.operating }, remain, target }), target, year: st.year, basis: st.to, method: remain.method,
      projects: remain.projects.map((p) => ({ code: p.code, revenue: p.revenue, cost: p.cost })), prev: null, from: { revenue: st.revenue, cogs: st.cogs, sga: st.sga, remain } };
    return o;
  })();
  // 올해 매출 한 값 = 올해 전망의 연말 매출(확정 + 확보). 법인세 예상·감면·중소기업 판단·신용평가가 모두 이것을 쓴다(따로 셈하지 않음).
  const revenueYear = outlook.end.revenue;
  // 법인세 계산은 「중소기업 아님」이 확실할 때만 일반 기업으로 센다(판단 못 함은 중소기업으로).
  const sme = smeStatus(revenueYear, answers.independent, st.year).ok !== false;
  const revenueYearOf = { amount: revenueYear, detail: remain.noIntranet
    ? `1~${st.months}월 매출 ${wonT(st.revenue)}(인트라넷 자료가 없어 남은 매출 예상 없음) = 연 ${wonT(Math.round(revenueYear))}(추정)`
    : `1~${st.months}월 매출 ${wonT(st.revenue)} + 남은 몫 예상 ${wonT(Math.round(remain.revenue))} = 연 ${wonT(Math.round(revenueYear))}(추정)` };
  const carryLoss = typeof answers.carryLoss === "number" ? answers.carryLoss : null;
  const A = answers as Record<string, unknown>;
  const prior = priorFrom(A);
  const prior2 = priorFrom(answersFor(stored, st.year - 1) as Record<string, unknown>);   // 재작년 신고서 = 앞 해 결산의 「작년 신고서」 칸(견주어 보이기만)
  const numA = (k: string) => (typeof A[k] === "number" ? (A[k] as number) : null);

  // 감가상각비 한 해 금액: 직접 입력 > 고정자산관리대장(결산할 해에 받은 것만) > 장부로 계산 > 작년 장부.
  // 작년 분개장(위 prev)은 자산 취득 줄과 작년 상각비를 보는 데만 쓴다(올해 손익에 줄을 합치지 않음).
  const fa = inp.fixedAssets && inp.fixedAssets.year === st.year ? inp.fixedAssets.rows : null;
  yield;
  const depChoice = chooseDepreciation({ year: st.year, manual: numA("depAnnual"), manualCar: numA("depCar"), ledgerRows: fa, lines, prevLines: prev.lines });
  if (prev.check.status === "fail") depChoice.checks.push("작년 분개장이 점검에서 어긋나 계산에 사용하지 않았습니다.");
  // 1월처럼 끝난 달이 없으면 연말 어림의 세무조정·감가상각 속도·주주 급여를 며칠 치 × 12달 대신 최근 1년 장부(작년 분개장 + 올해)로 센다
  //   (사용자 카드 2026-12-17 「최근 1년 장부로」). 작년 분개장이 없거나 점검에서 어긋나면 예전처럼 올해 장부 속도로.
  const pacePrev = !yearBasis.closedOnly && prev.lines?.length ? prev.lines : null;
  //   올해 분개장에 작년 줄이 섞여 있을 수 있어(엑셀로 합친 분개장 등) 올해 쪽은 올해 날짜만 잇는다(두 번 세지 않음, calc/prev.ts joinYears).
  const paceLines = joinYears(pacePrev, lines, st.year);
  //   잔액(차량·가지급금·차입금)은 지금까지(st)와 같은 날. 속도만 끝난 달까지.
  const stP = { ...(pacePrev ? trailingYear(stY, paceLines) : stY), balances: st.balances, officerLoan: st.officerLoan };
  const depNow = depreciationInput(st, lines, depChoice);
  const depY = { ...depNow, pace: depreciationInput(stP, paceLines, depChoice).booked * annualFactor(stP) };

  const carAssets = depChoice.assets.filter((x) => x.account && isCode(x.account, "vehicle"));
  const heldCars = carAssets.filter((x) => monthsIn(x.acquired, st.year) > 0);
  const car: CarInfo = {
    dep: depChoice.car, months: heldCars.map((x) => monthsIn(x.acquired, st.year)), acquired: heldCars.map((x) => x.acquired),
    // 차를 하나씩 알 때만 한도를 차마다 본다.
    // 장부로 계산한 자산은 같은 계정·31일 안 취득을 한 자산으로 묶으므로(차 두 대가 한 줄이 될 수 있음) 고정자산관리대장일 때만.
    ...(carAssets.length && carAssets.every((x) => x.acquired) && depChoice.source === "고정자산관리대장"
      ? { perCar: carAssets.map((x) => ({ dep: x.annual, months: monthsIn(x.acquired, st.year), acquired: x.acquired })).filter((x) => x.months > 0) } : {}),
    // 해마다 남은 금액(한도 넘은 감가상각비)을 차마다 정액으로 센다: 취득가·취득일·내용연수를 아는 차만.
    assets: carAssets.flatMap((x) => (x.cost > 0 && x.acquired ? [{ cost: x.cost, acquired: x.acquired, life: x.life ?? 5 }] : [])),
    kind: answers.carKind ?? null, log: answers.carLog ?? null, carryIn: prior?.carOver ?? null,
    prior: prior?.base !== undefined && prior.bookPretax !== undefined && prior.carOver !== undefined ? { base: prior.base, bookPretax: prior.bookPretax, carOver: prior.carOver } : null,
  };
  // 대손충당금: 기본은 쌓지 않음(작년 결산처럼, 사용자 결정 2026-12-01). 「쌓음」을 고르면 지금까지·연말 어림에서 같은 금액을 뺀다(사용자 2026-12-28).
  const badDebtBook = answers.badDebtBook === "쌓음";
  const bd = badDebtHint(st, 0); // 연말 어림의 확정과 같은 날 매출채권으로
  const badDebtUse = badDebtBook ? bd.amount : 0;
  // 승용차 말고 다른 자산의 감가상각 한도(내용연수 정액). 취득가를 모르는 자산(작년 전에 산 것)은 장부 그대로.
  const depAssets = depChoice.assets.filter((x) => !(x.account && isCode(x.account, "vehicle")))
    .map((x) => ({ name: x.name, cost: x.cost, acquired: x.acquired, life: x.life ?? 0, annual: x.annual, before: x.before ?? 0 }));
  const taxA: TaxAnswers = { sme, officerLoan: answers.officerLoan ?? null, car, dep: { assets: depAssets },
    badDebt: { set: badDebtUse, allowance: bd.allowance, limit: bd.receivables * bd.rate } };
  yield;
  const adjNow = taxAdjustments(st, lines, taxA);
  const adjYear = taxAdjustments(stP, paceLines, taxA, { yearEnd: true, revenueYear, to: st.to });
  // 법인세 예상 조건은 한 벌: 연말 어림(oY)·지금까지(oN). 「장부대로라면」·영업외 뺀 기준도 같은 조건에 세무조정·수익만 달리한다.
  // 장부에 아직 없는 중간예납을 냈다고 직접 확인했으면 더 낼 금액에서 뺀다(납부 일정과 같은 한 줄로 판단).
  const ledger = taxLedger(st.year, lines, prev.lines, prior, ext.taxLimit ?? limit);
  const interim = interimRow(ledger, numA("pr_interim"), ext.interimGuess?.year === st.year ? ext.interimGuess : null);
  const paidOff = interimPaidOffBook(ledger, interim, stored);
  const oY = { yearEnd: true, carryLoss, sme, dep: depY, badDebt: badDebtBook ? badDebtUse : undefined, remain, paidOff }, oN = { carryLoss, sme, dep: depNow, badDebt: badDebtBook ? badDebtUse : undefined, paidOff };
  const plainYear = estimateTax(st, adjYear, oY);
  // 감면·공제는 연말 어림 산출세액으로 판정·계산한다(법인세는 한 해 단위). 고른 것(cu_)·고친 금액(ca_)을 따른다.
  const use: Record<string, { mode?: UseMode; amount?: number | null }> = {};
  for (const [k, v] of Object.entries(A)) {
    const m = /^(cu|ca)_(.+)$/.exec(k);
    if (!m) continue;
    const u = (use[m[2]!] ??= {});
    if (m[1] === "cu" && (v === "넣음" || v === "안 넣음" || v === "자동")) u.mode = v;
    if (m[1] === "ca" && typeof v === "number") u.amount = v;
  }
  // 상시근로자 수(통합고용 세액공제·중소기업 특별감면 한도): 끝난 달까지. 주주는 주주 칸에서 고른 사원 코드로 뺀다(이름으로 잇지 않음).
  const shCodes = Object.entries(A).flatMap(([k, v]) => (shareholderRowOf(k) && k.endsWith("_wage") && typeof v === "string" && /^\d+$/.test(v) ? [v] : []));
  const founded = foundedOf(A.founded);
  const payrollOf = (y: number) => c.wehago_payroll?.parts?.[`year=${y}`]?.rows?.filter((r) => !r.진단) ?? null;
  // 사원등록 판정(1년이 되는 달·청년 등·임원)이 있으면 임원은 근무한 달만 빼고(입사일을 모르면 빼지 않음) 그 밖에 뺄 사람은 답 hcKin, 없으면 답 hcOther(임원까지 든 수).
  // 뺄 사람 수는 작년·올해, 옛 기준·새 기준에서 똑같이 뺀다.
  const facts = readStaff(c.wehago_staff?.parts);
  const officers = (facts ?? []).filter((f) => f.officer && f.since && !shCodes.some((x) => sameEmp(x, f.code))).map((f) => ({ code: f.code, from: hiredFrom(f), last: f.last }));
  const hcArg = { excludeCodes: shCodes, other: numA(facts ? "hcKin" : "hcOther") ?? 0, officers };
  const firstOf = (y: number) => (founded?.y === y ? founded.m : 1), before = (y: number) => !!founded && founded.y > y;
  const closedM = Number(yearBasis.date.slice(4, 6)), Y = st.year;
  const headsOf = (y: number, ls: JournalLine[], upto = 12) => before(y) ? null : headcountOf({ ...hcArg, year: y, lines: ls, payroll: payrollOf(y), uptoMonth: upto, firstMonth: firstOf(y) });
  // 신고서에 적은 인원: 앞 해 결산의 「작년 신고서」 칸까지 거슬러 읽는다([올해(없음), 작년, 재작년, 3년 전]).
  const filedOf = (p: PriorReturn | null) => (p?.heads !== undefined ? { heads: p.heads, youth: p.youth ?? null } : null);
  const hire = yearBasis.closedOnly ? {
    now: headsOf(Y, lines, closedM), prev: headsOf(Y - 1, prev.lines ?? []), prev2: headsOf(Y - 2, []), prev3: headsOf(Y - 3, []),
    filed: [null, filedOf(prior), filedOf(prior2), filedOf(priorFrom(answersFor(stored, Y - 2) as Record<string, unknown>))],
    staff: facts && [0, 1, 2, 3].map((i) => staffYear(facts, { year: Y - i, upto: i ? 12 : closedM, first: firstOf(Y - i), exclude: shCodes })),
    noFact: facts ? staffPayOf(lines, `${Y}0101`, `${Y}${String(closedM).padStart(2, "0")}31`).people().map((p) => p.code).filter((k) => ![...facts.map((f) => f.code), ...shCodes].some((x) => sameEmp(x, k))) : [],
  } : null;
  yield;
  let credits = judgeCredits({ st, lines, answers, computedTax: corpTax(plainYear.base, st.year), prior, use, hire, revenueYear: revenueYearOf });
  // 익금불산입(과세표준에서 뺌)을 넣으면 산출세액이 줄어든다 → 감면율로 세는 감면도 줄어든 산출세액으로 다시 센다(검토 2026-12-16).
  const exclusions = credits.chosen.filter((x) => x.exclusion);
  if (exclusions.length) {
    const ex = estimateTax(st, adjYear, { ...oY, credits: exclusions });
    credits = judgeCredits({ st, lines, answers, computedTax: ex.computed, prior, use, hire, revenueYear: revenueYearOf });
  }
  const oYc = { ...oY, credits: credits.chosen };
  const yearEnd = estimateTax(st, adjYear, oYc);
  const now = estimateTax(st, adjNow, oN);
  // 회계·세법 나란히: 「장부대로라면」 = 같은 조건(이월결손금·감면·공제·감가상각·대손 같게)에서 세무조정만 뺀 값 → 차이는 세무조정 몫뿐.
  const taxBookYear = taxBook(adjYear, yearEnd, estimateTax(st, [], oYc));
  const taxBookNow = taxBook(adjNow, now, estimateTax(st, [], oN));
  // 영업외수익을 뺀 기준(사용자 2026-12-01: 영업외수익은 기획팀 성과가 아님. 옛 프로그램의 「영업외 수익 뺀 세전 이익 기준」 줄).
  // 신고는 장부 그대로(영업외 포함)가 기준이고, 이 값은 같은 세무조정·감면·공제를 두고 영업외수익만 뺀 견줌용이다.
  const ops = (x: typeof st) => ({ ...x, nonOpIn: 0, pretax: x.pretax - x.nonOpIn });
  // 익금불산입(수입배당금)은 영업외수익이라 이 기준에서는 이미 빠졌다 → 다시 빼지 않는다.
  const yearEndOps = estimateTax(ops(st), adjYear, { ...oY, credits: credits.chosen.filter((x) => !x.exclusion) });
  const nowOps = estimateTax(ops(st), adjNow, oN);

  // 이익잉여금: 결산 전표(12/31)가 장부에 있으면 당기순이익 「확정」, 없으면 연말 어림 「예상」(세전이익 − 한 해 세금 모두, corptax.ts netParts). 세무사 예상(답)이 있으면 예상 대신 쓴다.
  yield;
  const estIncome = yearEnd.netIncome;
  const taxAdvised = numA("dv_netIncome");
  const cash = cashStatementOf(inp, yearBasis.date);   // 자금 화면의 현금 보유 개월 수와 같은 계산 결과를 함께 쓴다(cashshare.ts)
  // 신용평가 미리보기: 재무 12항목(현금흐름표·차입금 만기 포함)·비재무 11항목·작년 평가 비교
  const nonfin: Partial<Record<NonfinKey, string>> = {};
  for (const k of ["ceo", "delinq", "tax", "suit", "exp", "cert", "audit", "site"] as NonfinKey[]) {
    const v = answers[`cr_${k}`];
    if (v !== undefined && v !== "") nonfin[k] = String(v);
  }
  const prevPl = prev.lines?.length ? prev.lines : null;
  // 신용평가 증가율은 설립한 해를 「빠진 달 없음」으로 보지 않는다(설립일을 주지 않음): 달 수가 다른 두 기간을 그대로 나누지 않고 creditrating.ts 가 12개월로 환산해 견준다.
  const prevFull = coversMonths(prevPl, String(st.year - 1), 1, +st.asOf.slice(4, 6));
  // 작년 12월 31일 장부: 작년 초 잔액(작년 초기이월) + 작년 분개장으로 센 잔액이 올해 초기이월과 같을 때만 쓴다(statements.ts lastYearEnd).
  yield;
  const lastSt = lastYearEnd(inp.prevOpening ? normalizeOpening(inp.prevOpening.rows).entries : [], prevPl, opening, st.year);
  // 거래처별 초기이월은 대표 보고와 같은 한 함수(bookOpeningByTrade)로 나눈다: 미수 회수 습관·차입금 잔액이 자금 화면과 같은 값.
  const openingAll = bookOpeningByTrade(inp, prev.raw).rows;
  const { companyDays: collectDays } = collectionHabits(receivables(lines, openingAll.length ? openingAll : null, yearBasis.date, prev.lines).trades,
    `${addMonths(monthOf(yearBasis.date), -2)}01`);   // 최근 3달(기준 달 포함), 회사 평균은 collection.ts 한 셈
  // 거래처 쏠림: calc/sales.ts salesConcentration 한 곳(경영 살핌과 같은 값).
  const conc = salesConcentration(lines, `${st.year}0101`, st.to);
  // 신용평가 상시 직원 수: 직원 수 세기 한 곳(headcount.ts, 직원 인건비 802~805 — 다른 화면 인원과 같은 묶음, 사용자 카드 2026-12-23). 임원급여(801)는 뺀다(사용자 카드 2026-12-16).
  const staffPay = staffPayOf(lines, `${st.year}0101`, st.to);
  const staffMonth = staffPay.lastMonth();
  const crS = (k: string) => (typeof answers[`cr_${k}`] === "string" && answers[`cr_${k}`] ? String(answers[`cr_${k}`]) : undefined);
  const crN = (k: string) => (typeof answers[`cr_${k}`] === "number" ? (answers[`cr_${k}`] as number) : undefined);
  const credit = creditPreview(st, {
    revenueYear: revenueYearOf,
    prevYearRevenueSameRange: typeof answers.prevRevenue === "number" ? answers.prevRevenue : null,
    // 매출액증가율은 올해도 작년도 기준일과 같은 날까지(뒤 날짜로 미리 넣은 전표는 올해 몇 건뿐이라 작년 연말과 견줄 수 없다, 2026-12-24).
    revenueToDate: st.to === st.asOf ? st.revenue : statementsFrom([], lines, st.asOf).revenue,
    prevLedgerRevenue: prevFull ? statementsFrom([], prevPl!, `${st.year - 1}${st.asOf.slice(4)}`).revenue : null,
    nonfin, founded: answers.founded ? String(answers.founded) : undefined,
    ocf: cash.Y.op, ocfBasis: `${toIso(cash.from)} ~ ${toIso(cash.to)}`,
    collectDays,
    loans: loansAt(loanBooks({ lines, prevLines: prev.lines, openingRows: openingAll, loanRows: inp.loanRows ?? [], asOf: st.to, dueInput: ext.loanDue ?? null }), st.asOf, st.year),   // 잔액은 센 마지막 날, 만기 지남은 오늘 기준
    conc: conc ? { n: conc.n, top1: 100 * conc.top1, top3: 100 * conc.top3 } : null,
    staff: staffMonth ? { n: staffPay.count(staffMonth), month: staffMonth } : null,
    leaseDeposit: [...st.balances].some(([c, b]) => isCode(c, "leaseDeposit") && b.balance > 0),
    lastYear: { agency: crS("lastAgency"), date: crS("lastDate"), year: crN("lastYear"), grade: crS("lastGrade"), cr: crS("lastCR"), note: crS("lastNote"),
      debt: crN("lastDebt"), equity: crN("lastEquity"), borrow: crN("lastBorrow"), current: crN("lastCurrent"), opm: crN("lastOpm"), icr: crN("lastIcr"), revenue: crN("lastRevenue") },
    lastSt,
  });
  yield;
  const si = surplusInputsFrom(st);
  const book = surplusBook({
    lines: allLines, prevLines: prev.raw, opening, year: st.year, foundedYear: founded?.y ?? null,
    estimate: taxAdvised !== null ? { amount: taxAdvised, why: `세무사 예상 당기순이익(답). 장부 연말 예상은 ${wonT(estIncome)}` }
      : { amount: estIncome, why: `${st.year}년 연말 예상: ${netWhy(yearEnd)}` },
  });
  const netIncome = book.cur.netIncome ?? estIncome;
  // 결산 확정 값: 결산 전표가 들어온 장부 그대로(감가상각비·대손충당금을 더 반영하지 않음). 전표 전에는 확정이 아니라 null(잉여금 「확정」과 같은 판단).
  const booked = book.cur.state === "확정" ? estimateTax(st, adjYear, { yearEnd: true, carryLoss, sme, credits: credits.chosen, paidOff }) : null;
  // 위하고 결산 화면(확장 0.10.0)과 장부 대조. 받은 것이 없으면 빈 목록.
  yield;
  const closeChecks = compareCloseScreens({ c, year: st.year, opening, allLines, books: book.years });
  // 주주: 칸(sh_<줄 이름>_*)으로 넣은 것. 예전 글 한 덩어리(shareholders)만 있으면 그것을 읽는다.
  const employees = employeesFrom(paceLines, st.year, yearBasis.date, annualFactor(stP), stP.from, { lines, to: st.to });
  yield;
  const sh = shareholderRows(A).length ? shareholdersFrom(A, employees)
    : { people: answers.shareholders ? parseShareholders(answers.shareholders) : [], warnings: [] as string[] };
  const people = sh.people;
  // 화면 칸에 채울 주주 줄: 칸 답이 있으면 그것, 예전 글만 있으면 그 글을 칸으로 바꿔 보인다(저장하면 칸 답으로 바뀜).
  const shareholderForm: ShareholderField[] = shareholderRows(A).length
    ? shareholderRows(A).map((i) => ({ id: i, saved: true, name: String(A[`sh_${i}_name`] ?? ""), share: numA(`sh_${i}_share`), minor: String(A[`sh_${i}_minor`] ?? ""), wage: String(A[`sh_${i}_wage`] ?? ""), wageAmt: numA(`sh_${i}_wageAmt`), fin: numA(`sh_${i}_fin`), other: numA(`sh_${i}_other`) }))
    : people.map((p, i) => ({ id: String(i), saved: false, name: p.name, share: Math.round(p.share * 10000) / 100, minor: p.minor ? "예" : "아니오", wage: p.wage === null ? "" : OWN_WAGE, wageAmt: p.wage, fin: p.otherFinancial, other: p.otherIncome }));
  // 배당 한도: 배당액과 그 이익준비금(그해 비율, 자본금의 절반까지)이 미처분이익잉여금 안에 들어가는 최대 금액(옛 div_limit). 전기이월을 모르면 0으로 두고 「보류」로 보인다.
  const divLimit = dividendLimit(book.cur.unappropriated, si.capital, si.legalReserve, st.year);
  const distributable = divLimit ?? 0;
  const payYear = dividendPayYear(st.year, typeof A.dv_pay === "string" ? A.dv_pay : undefined);
  const dividend = people.length ? dividendPlan({ year: payYear, shareholders: people, distributable }) : null;
  const schedule0 = scheduleFromLedger(ledger, yearEnd, interim);
  const strA = (k: string) => (typeof A[k] === "string" && A[k] ? String(A[k]) : undefined);
  const divAnswers: DivAnswers = {
    big: strA("dv_big"), bigAmt: numA("dv_bigAmt"), bigDate: strA("dv_bigDate"),
    retire: strA("dv_retire"), retireAmt: numA("dv_retireAmt"), wage: strA("dv_wage"), gift: strA("dv_gift"),
    meet: strA("dv_meet"), pay: strA("dv_pay"), netIncome: taxAdvised,
  };
  const payout = people.length ? payoutCompare({ year: st.year, payYear, shareholders: people, corpBase: yearEnd.base, dividend: typeof answers.cashDividend === "number" ? answers.cashDividend : dividend?.recommended ?? 0, distributable }) : null;

  // 내년 예산(순서 6): 올해 장부를 부서 코드로 나눠 팀별 성장률·늘릴 인원으로. 확정한 예산은 그해 장부와 견준다.
  // 내년 예산의 올해 1년치 = 올해 전망과 같은 남은 달 예상(remain)·프로젝트 팀(장부 프로젝트 결과 teamCode). 12달로 늘리지 않는다(사용자 카드 2026-12-18).
  yield;
  const teamOfProject = new Map((res?.projects ?? []).map((r) => [r.code, r.teamCode] as const));
  const plan = budgetPlan({ lines, baseYear: st.year, basis: yearBasis.date, to: st.to, answers: answers as Record<string, unknown>, targets: ext.teamTargets?.[String(st.year + 1)] ?? null,
    remain, teamOf: (code) => teamOfProject.get(code) ?? null });
  const planConfirmed = ext.budgetStore?.[String(st.year + 1)] ?? null;
  const thisBudget = ext.budgetStore?.[String(st.year)] ?? null;
  const budgetCompare = thisBudget ? compareBudget(thisBudget, lines, yearBasis.date) : null;

  // 예상과 실제 대조 ①: 작년 분개장에 같은 계산을 돌려 작년 신고서와 견준다(감면·공제 앞까지). 재무상태가 필요한 조정(가지급금 등)은 작년 초기이월이 없어 빠진다.
  yield;
  let backCalc: { pretax: number; base: number; computed: number; local: number } | null = null;
  let stPrev: Statements | null = null;   // 작년 장부 손익(손익계산서의 작년 칸도 이것)
  let cashPrev: CashStatement["Y"] | null = null;   // 작년 한 해 현금흐름(현금흐름표의 작년 칸). 잔액은 올해 기초에서 거꾸로 안다
  if (prev.lines?.length) {
    const pl = prev.lines; // 마감 대체 전표를 뺀 작년 손익 줄
    stPrev = statementsFrom([], pl, `${st.year - 1}1231`);
    cashPrev = cashStatement(null, pl, `${st.year - 1}1231`).Y;
    const eP = estimateTax(stPrev, taxAdjustments(stPrev, pl, { sme }), { sme });
    backCalc = { pretax: eP.pretax, base: eP.base, computed: eP.computed, local: eP.local };
  }
  const back = prior || backCalc ? backtestRows(backCalc, prior, st.year - 1) : [];
  // ③ 이 해의 신고서 값(다음 해 답의 「작년 신고서」 칸)
  const filed = priorFrom(answersFor(stored, st.year + 1) as Record<string, unknown>);
  const badDebt = badDebtHint(st, yearEnd.base + badDebtUse, badDebtBook); // 세금 차이는 빼기 전 과세표준으로
  const todos = [
    ...credits.results.filter((r) => r.verdict === "조건 되면 가능" && r.howTo).slice(0, 2).map((r) => `${r.name} 검토 — ${r.howTo}`),
    ...(badDebt.amount && !badDebtBook ? [`대손충당금 쌓기 검토 — ${badDebt.text}`] : []),
  ];
  yield;
  const dg = diagnose(cash);
  const annual = annualClosingSummary({ credit, todos });
  const flows = flowSignals(lines, prev.lines, yearBasis.date);
  const thisYear = Number(today.slice(0, 4));
  const lawNeeds = lawNeedsOf(st.year, payYear, founded?.y ?? null, thisYear);
  const paidTax = paidFromLedger(ledger);
  return (forecast: ClosingExt["forecast"], extraTaxes: TaxDue[] = []) => {
    const low = forecast?.low ?? null, cashNow = forecast?.soon ?? null;
    // 현금흐름표의 유동성은 보는 해의 것: 지난 해를 보면(undefined) 그 해 말 잔액으로, 올해인데 오늘 잔액을 모르면(null) 보류. 배당 판단은 어느 해든 오늘 잔액으로.
    const soon = (cashNow?.date ?? today).slice(0, 4) === String(st.year) ? cashNow : undefined;
    const hl = health(cash, soon);
    const minCash = ext.minCash ?? null;
    // 1~5월: 작년 결산에서 온 작년 세금(extraTaxes)을 같은 id 의 올해 일정 대신 앞에 둔다. 납부 일정과 배당 판단이 같은 목록을 쓴다.
    const combined = extraTaxes.length ? [...extraTaxes, ...schedule0.filter((x) => !extraTaxes.some((d) => d.id === x.id))].filter((x) => x.amount > 0) : schedule0;
    const schedule = combined.map((x) => confirmedTax(x, stored));
    const signals: Signal[] = [
      low ? { level: low.balance - (minCash ?? 0) < 0 ? "warn" : "ok", name: "예상 포함 여유 자금",
        text: `6개월 자금 전망에서 예상 입출금까지 반영한 가장 낮은 잔액 ${wonT(low.balance)}(${low.month})${minCash ? ` − 최소 보유현금 ${wonT(minCash)} = ${wonT(low.balance - minCash)}` : ""}${low.balance - (minCash ?? 0) < 0 ? " — 부족할 수 있음" : ""}` }
        : { level: "hold", name: "예상 포함 여유 자금", text: "보류: 자금 화면의 6개월 자금 전망이 계산되면 채워집니다." },
      ...flows,
      { level: "hold", name: "예산 대비 매출 · 내년 확정 예산", text: "보류: 「예산·보고」에서 예산을 확정하면 비교합니다." },
    ];
    const advice = adviseDividend({
      year: st.year, unappropriated: book.cur.unappropriated, limit: divLimit, stateOfIncome: book.cur.state,
      now: cashNow, minCash,
      taxes: taxToPay(schedule).map((t) => ({ label: t.label, date: t.date, amount: t.amount })),
      loans: cashNow?.debts ?? [], answers: divAnswers,   // 현금과 같은 날의 차입금 잔액(보는 해 말 잔액이 아님)
      health: { name: dg.name, level: dg.level, healthLevel: hl.level, warns: hl.rows.filter((x) => x.level === "warn").map((x) => x.q.split(" (")[0]!), basis: dg.basis },
      taxBest: dividend ? dividend.recommended : null, signals,
    });
    // 실제로 할 현금배당: 넣은 답 > 판단 제안 금액(이월·보류면 0). 배당과 급여 견주기는 넣은 답이 없으면 배당 세율 선 권장액으로 견준다.
    const cashDividend = typeof answers.cashDividend === "number" ? answers.cashDividend : advice.amount;
    const surplus = surplusPlan({ ...si, carriedForward: book.cur.carried, netIncome, settled: book.cur.state === "확정", interimDividend: book.cur.interim, cashDividend, year: st.year, payYear });
    // 주주마다 얼마인지는 실제로 할 배당으로 보인다. 배당이 0원이면(이월·보류) 세율 선까지 배당할 때로 견줘 본다.
    const holderTotal = cashDividend || (dividend?.recommended ?? 0), holderPay = people.length ? dividendSplit(payYear, people)(holderTotal) : [];
    return {
      cash, soon, cashAsOf: cashNow?.date ?? null,   // 배당 판단에 쓴 잔액의 날
      lawNeeds,
      founded: founded?.ymd ?? null,   // 설립일(YYYYMMDD) — 경영 살핌이 작년 장부의 설립 전 달을 가릴 때 씀
      asOf, years, closingYear: year, sme, st, yearBasis, remain, outlook, back, filed, selfCheck, now, yearEnd, booked, nowOps, yearEndOps, adjNow, adjYear, taxBookYear, taxBookNow, credits, badDebt, badDebtBook, hasOpening: !!inp.opening,
      depChoice, prior, prior2, stPrev, cashPrev, employees, shareholderWarnings: sh.warnings, shareholderForm, schedule, paidTax,
      credit, netIncome, surplus, surplusInputs: si, surplusBook: book, closeChecks, divLimit, advice, divAnswers, cashDividend, cashDividendFrom: (typeof answers.cashDividend === "number" ? "답" : "제안") as "답" | "제안", holderPay, holderTotal, payYear, articleAnswers: { rule: strA("dv_retireRule"), cap: strA("dv_payCap") }, dividend, payout, distributable, plan, planConfirmed, budgetCompare,
      annual,
    };
  };
}
export type ClosingModel = NonNullable<ReturnType<typeof buildClosing>>;
