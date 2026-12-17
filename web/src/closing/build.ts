// 모은 자료 + 답 → 결산 칸에 보일 모든 숫자. 계산은 이 브라우저 안에서만 한다.
import type { Captures } from "../localstore";
import { creditNeedsConfirm, creditLawText } from "./creditlaw";
import { cashStatementOf } from "./cashshare";
import { pickAsOf, yearBasisDate } from "./basis";
import { inputsFromCaptures } from "../calc/fromCaptures";
import type { CheckFixes } from "../calc/fixes";
import { normalizeJournal, type RawRow } from "../calc/journal";
import { journalWithExcel } from "../calc/excelJournal";
import { newWorkShare, yearOutlook, type ReportOutlook } from "../calc/outlook";
import { normalizeOpening } from "../calc/ledger";
import { statementsFrom, withoutClosingTransfer, lastYearEnd, trailingYear } from "./statements";
import { taxAdjustments, estimateTax, annualFactor, depreciationInput, won, type TaxAnswers, type CarInfo } from "./corptax";
import { taxBook } from "./taxview";
import { smeStatus } from "./sme";
import { chooseDepreciation, monthsIn } from "./fixedassets";
import { priorFrom } from "./oldinput";
import { corpTaxSchedule, corpTaxPaid, taxToPay, type TaxDue } from "./schedule";
import { priorYearCaptures, priorTaxPaid } from "./prioryear";
import { closingYears, priorYearNeeded, PRIOR_UNTIL_MONTH } from "../calc/viewyear";
import { employeesFrom, shareholdersFrom, shareholderRows, OWN_WAGE } from "./shareholders";

export interface ShareholderField { name: string; share: number | null; minor: string; wage: string; wageAmt: number | null; fin: number | null; other: number | null }
import { isCode } from "../calc/accounts";
import type { UseMode } from "./credits";
import { prevYearJournal } from "../calc/prev";
import { compareCloseScreens } from "./wehagoclose";
import { judgeCredits, answeredQuestions, type Answers } from "./credits";
import { badDebtHint } from "./baddebt";
import { corpTax, rule, RULE_KEYS, ruleStateText } from "./rules";
import { creditPreview, type NonfinKey } from "./creditrating";
import { loansAt } from "./creditloans";
import { loanBooks } from "../calc/loans";
import { bookOpeningByTrade } from "../calc/openingtrade";
import { headcountOf } from "./headcount";
import { receivables } from "../calc/receivables";
import { collectionHabits } from "../calc/collection";
import { tradeKey } from "../calc/keys";

import { surplusInputsFrom, surplusPlan } from "./surplus";
import { surplusBook, dividendLimit } from "./surplusbook";
import { adviseDividend, flowSignals, type DivAnswers, type Signal } from "./divadvice";
import { diagnose, health } from "./cashread";
import { parseAmount } from "../calc/money";
import { normDate } from "../calc/journal";
import { dividendPlan, type Shareholder } from "./dividend";
import { payoutCompare } from "./payout";
import { budgetPlan, compareBudget, type BudgetStore } from "./teambudget";
import { annualClosingSummary } from "./annual";
import { groupOf } from "./classify";
import { closingSelfCheck } from "./selfcheck";
import { parseProjects, projectResults } from "../calc/projects";
import { budgetOutlook } from "../calc/budget";
import { applyOldProjects, oldProjectRows } from "../calc/oldintranet";
import { remainingForecast, backtestRows, type CostBasis } from "./remaining";
import { toIso } from "../calc/util";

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
  /** 연말 어림의 남은 달 원가: 장부에 없는 지급 요청만(기본) 또는 남은 실행가까지. */
  remainCost?: CostBasis;
  /** 해별 답(isYearly 열쇠). 키는 결산할 해. */
  byYear?: Record<string, Record<string, unknown>>;
  /** 작년 신고서(pr_*)·감면 공제 고르기(cu_*·ca_*)·주주 칸(sh_N_*)·배당 판단에 쓰는 값(dv_*). */
  [k: `pr_${string}` | `cu_${string}` | `ca_${string}` | `sh_${string}` | `dv_${string}` | `bg_${string}`]: string | number | undefined;
};

const num = (s: string | undefined) => {
  const t = (s ?? "").replace(/[,\s원%]/g, "");
  return t !== "" && Number.isFinite(Number(t)) ? Number(t) : null;
};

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
 * 해마다 다른 답: 작년 신고서(pr_*)·감면 공제 고르기(cu_*·ca_*)·직접 넣은 감가상각비·이월결손금·실제로 할 현금배당.
 * 저장할 때 byYear[결산할 해]에 따로 두어, 해가 바뀌면 지난해 답이 새 해 계산에 섞이지 않는다.
 */
export const isYearly = (k: string) => /^(pr_|cu_|ca_|cr_last)/.test(k) || k === "depAnnual" || k === "depCar" || k === "carryLoss" || k === "cashDividend" || /^hc(Other|Youth|YouthPrev|YouthPrev2|PrevPrev|Prev3)$/.test(k)
  // 신용평가 답 가운데 해마다 바뀌는 것(연도 넘어갈 때 점검 20): 대표 경력 연수·최근 1년 연체·체납·소송·대표 신용점수. 인증·결산 방식·사업장은 그대로 둔다.
  || /^cr_(exp|delinq|tax|suit|ceo)$/.test(k)
  // 그해에 매인 답(코덱스 검토 결산 H10): 세무사 예상 순이익·주총일·배당 지급일·큰 지출·임원 보수 한도·인원·대손 선택·작년 같은 기간 매출.
  || YEARLY_KEYS.has(k);
const YEARLY_KEYS = new Set(["dv_netIncome", "dv_meet", "dv_pay", "dv_big", "dv_bigAmt", "dv_bigDate", "dv_payCap", "headcountNow", "headcountPrev", "badDebtBook", "prevRevenue"]);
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

/** 그해 답(flat, answersFor 모양) → 저장할 답. 다른 해 답은 그대로 둔다. */
export function storeAnswers(stored: ClosingAnswers, flat: Record<string, unknown>, year: number): ClosingAnswers {
  const s = stored as Stored;
  const byYear = { ...(s.byYear ?? {}) };
  const legacy = pick(s, true);
  if (Object.keys(legacy).length && year !== LEGACY_YEAR) byYear[String(LEGACY_YEAR)] = { ...legacy, ...(byYear[String(LEGACY_YEAR)] ?? {}) };
  byYear[String(year)] = pick(flat, true);
  return { ...pick(flat, false), byYear } as ClosingAnswers;
}

/** 결산 밖에서 정한 값: 자금 화면의 최소 보유현금, 6개월 자금 전망에서 예상 입출금까지 넣은 가장 낮은 잔액(본인 확인표가 계산한 값). */
/** loanDue: 본인 확인표 「자금」에서 직접 넣은 차입처별 만기일(calc/loans.ts readLoanDue). 위하고 차입금현황 만기일보다 우선한다. */
export interface ClosingExt { minCash?: number | null; forecastLow?: { month: string; balance: number } | null; loanDue?: Record<string, string> | null;
  /** 팀 목표(본인 확인표, teamTargets): 해 → { "<팀 id>:rate": 목표 수익률 % }. 확정한 예산(closing-budget): 해 → 확정 예산. */
  teamTargets?: Record<string, Record<string, unknown>> | null; budgetStore?: BudgetStore | null;
  /** 점검에서 직접 이은 프로젝트·거래처(checkFixes). 결산 계산(남은 달 예상의 프로젝트별 장부 매출·원가)에도 쓴다(사용자 2026-12-02). */
  fixes?: CheckFixes | null;
  /** 「결산할 해」로 고를 수 있는 해(1~5월의 작년·올해, calc/viewyear.ts closingYears). 없으면 분개장에 있는 해. buildClosing 이 넣는다. */
  yearChoices?: number[];
  /** 그해 중간예납 어림(1~8월, 작년 연말 추정으로 셈): 그해 신고서 값·답·장부가 없을 때만 일정과 확정 법인세에 쓴다(연도 넘어갈 때 점검 18). */
  interimGuess?: { year: number; amount: number; how: string } }

// 같은 자료·같은 답·같은 바깥 값이면 무거운 계산은 한 번만 하고 함께 쓴다(2026-12-04 되풀이 계산 고침).
// 6개월 자금 전망의 가장 낮은 잔액(forecastLow)은 본인 확인표가 결산 뒤에 넘겨 주므로, 그 값에 달린 배당 판단만 다시 한다.
type Finish = NonNullable<ReturnType<typeof closingBase>>;
const baseMemo = new WeakMap<object, Map<string, Finish | null>>();
/** 결산 모델 + 해마다 전망(outlooks: 대표 보고가 보고하는 해의 것을 고름)·올해 법인세 예상 기록(thisYearEst)·고른 해인지(yearPicked).
 *  화면의 결산은 작년일 수 있다(1월 기본·1~5월 작년 고름). 모델 안의 값은 모두 그 한 해로 맞추고, 다른 해 값은 따로 둔다. */
export function buildClosing(c: Captures, stored: ClosingAnswers, today: string, ext: ClosingExt = {}) {
  const cy = Number(today.slice(0, 4));
  const { model, picked, ownNow } = pickClosing(c, stored, today, ext);
  if (!model) return null;
  const cur = model.st.year === cy ? model : ownNow && ownNow.st.year === cy ? ownNow : null;
  const thisYearEst = cur ? estOf(cur) : null;
  // 대표 보고는 보고하는 해의 전망을 고른다(본인 확인표·대표 보고 = 장부의 해. 1월에 여는 작년 12월 보고는 지난 보고라 전망을 넣지 않음). 해마다 하나, 작년 먼저.
  const outlooks = [model, ownNow].filter((x): x is ReturnType<Finish> => !!x).map((x) => x.outlook)
    .filter((o, i, a) => a.findIndex((p) => p.year === o.year) === i).sort((a, b) => a.year - b.year);
  return { ...model, thisYearEst, outlooks, yearPicked: picked !== null && picked === model.closingYear };
}
/** 법인세 예상 기록(closing-estlog) 한 줄에 넣을 값. 남은 달이 없으면(한 해가 끝난 장부) null. */
function estOf(m: ReturnType<Finish>) {
  if (m.remain.method === "없음") return null;
  return { year: m.st.year, basis: m.remain.basis, method: m.remain.method, revenue: m.yearEnd.steps[0]?.amount ?? 0, pretax: m.yearEnd.pretax, base: m.yearEnd.base, payable: m.yearEnd.payable, dep: m.yearEnd.dep.year };
}

function pickClosing(c: Captures, stored: ClosingAnswers, today: string, ext: ClosingExt): { model: ReturnType<Finish> | null; picked: number | null; ownNow: ReturnType<Finish> | null } {
  const cy = Number(today.slice(0, 4)), py = cy - 1, month = Number(today.slice(4, 6));
  // 1월~올해 중간예납 기한(8/31, 쉬는 날이면 다음 영업일): 작년 분개장으로 작년을 한 번 더 결산한다(보는 해 한 곳, calc/viewyear.ts).
  //   1~5월: 아직 안 낸 작년 법인세·지방소득세를 일정에 더하고(사용자 2026-12-04), 「결산할 해」에서 작년도 고를 수 있다(연도 넘어갈 때 점검 15).
  //   중간예납 기한까지: 올해 신고서·장부에 올해 중간예납 값이 아직 없으면 작년 연말 추정으로 센 올해 중간예납(8/31)을 남긴다(점검 18).
  const pc = priorYearNeeded(today) ? priorYearCaptures(c) : null;
  const ownLines = pc ? normalizeJournal(journalWithExcel(c.wehago_journal, c.upload_journal).rows).lines : [];
  const ownYear = ownLines.some((l) => l.date.startsWith(String(cy))) ? cy : py;
  const choices = pc ? closingYears(today, ownYear) : null;
  const ext2: ClosingExt = choices && choices.length > 1 ? { ...ext, yearChoices: choices } : ext;
  // 1월엔 결산할 해를 고르지 않았으면 작년 결산을 먼저 보인다(올해는 끝난 달이 없음, 사용자 카드 2026-12-17). 올해를 고르면 올해.
  //   고를 수 없는 해(2년 전 등)를 골라 둔 값은 고르지 않은 것으로 본다.
  const picked0 = typeof stored.closingYear === "number" ? stored.closingYear : null;
  const picked = picked0 !== null && (!choices || choices.includes(picked0)) ? picked0 : null;
  const wantPrior = !!choices && choices.length > 1 && (picked === py || (picked === null && month === 1));
  const prior0 = pc ? buildClosingYear(pc, { ...stored, closingYear: py } as ClosingAnswers, today, ext2) : null;
  const prior = prior0 && prior0.st.year === py ? prior0 : null;
  // 올해 중간예납 어림은 올해 결산에 넘겨 일정과 확정 법인세가 같은 값을 쓰게 한다(나중에 일정에만 붙이면 두 번 셈).
  const g = prior?.schedule.find((x) => x.id === `tax:corp:interim:${cy}`);
  const extOwn: ClosingExt = g ? { ...ext2, interimGuess: { year: cy, amount: g.amount, how: `${g.how}. 올해 신고서·장부에 ${cy}년 중간예납 값이 아직 없어 작년 연말 추정으로 계산` } } : ext2;
  // 작년을 보일 때도 올해 결산을 한 번 만들어 둔다(대표 보고 「올해 전망」·법인세 예상 기록은 올해 것, buildClosing outlooks·thisYearEst).
  const ownNow = wantPrior ? buildClosingYear(c, withoutYear(stored), today, extOwn) : null;
  const own = wantPrior ? null : buildClosingYear(c, stored, today, extOwn);
  const done = (model: ReturnType<Finish> | null) => ({ model, picked, ownNow });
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
    const paid = priorTaxPaid(cy, ownLines, normalizeJournal(Object.values(c.wehago_journal_prev?.parts ?? {}).flatMap((p) => p.rows as RawRow[])).lines, today);
    due.push(...prior.schedule.filter((x) => x.id === `tax:corp:final:${py}` || x.id === `tax:corp:local:${py}`).map((x) => {
      if (x.direction === "in") return x;   // 환급(받을 돈)은 낸 세금으로 줄이지 않는다
      const got = x.id.includes(":final:") ? paid.corp : paid.local;
      if (got >= x.amount - 0.5) return { ...x, paid: true, how: `${x.how}. 올해 장부 미지급세금(261) 납부 전표로 납부한 것으로 봄` };
      if (x.paid || got <= 0) return x;   // 납부일이 지난 것은 예전처럼 낸 것으로 본다
      return { ...x, amount: Math.round(x.amount - got), how: `${x.how}. 올해 장부에서 기납부 ${Math.round(got).toLocaleString("ko-KR")}원을 제외` };
    }));
  }
  if (!due.length) return done(base);
  // 배당 판단도 같은 일정(작년 세금 포함)으로 다시 한다(코덱스 검토 결산 H11). 무거운 계산은 메모에서 함께 쓴다.
  return done(showPrior ? buildClosingYear(pc, { ...stored, closingYear: py } as ClosingAnswers, today, ext2, due) : buildClosingYear(c, stored, today, extOwn, due));
}
const withoutYear = (a: ClosingAnswers): ClosingAnswers => { const { closingYear: _y, ...rest } = a; return rest as ClosingAnswers; };

function buildClosingYear(c: Captures, stored: ClosingAnswers, today: string, ext: ClosingExt = {}, extraTaxes: TaxDue[] = []): ReturnType<Finish> | null {
  const { forecastLow = null, ...rest } = ext;
  const key = JSON.stringify([stored, today, rest]) + ruleStateText() + creditLawText();   // 세법 기준 확인·조문 기록이 바뀌어도 다시
  let byKey = baseMemo.get(c);
  if (!byKey) baseMemo.set(c, (byKey = new Map()));
  let fin = byKey.get(key);
  // 답을 고칠 때마다 쌓이지 않게 가장 오래된 것부터 지운다.
  if (fin === undefined) { if (byKey.size >= 8) byKey.delete(byKey.keys().next().value!); fin = closingBase(c, stored, today, rest); byKey.set(key, fin); }
  return fin ? fin(forecastLow, extraTaxes) : null;
}

function closingBase(c: Captures, stored: ClosingAnswers, today: string, ext: ClosingExt) {
  // 점검에서 직접 이은 프로젝트·거래처도 쓴다(사용자 2026-12-02: 결산 계산에도 직접 이은 것을 쓴다).
  const inp = inputsFromCaptures(c, ext.fixes ?? null);
  if (!inp.journalRows.length) return null;
  // 결산이 끝난 해의 분개장에는 손익 대체 전표(계정 400)가 있어 그대로 세면 손익이 0이 된다 → 손익·재무상태 계산에서는 빼고, 이익잉여금 읽기(surplusBook)에만 쓴다.
  const { lines: allLines } = normalizeJournal(inp.journalRows);
  const lines = withoutClosingTransfer(allLines);
  const lineYears = [...new Set(lines.map((l) => Number(l.date.slice(0, 4))))].sort();
  const years = ext.yearChoices ?? lineYears;
  const year = typeof stored.closingYear === "number" && lineYears.includes(stored.closingYear) ? stored.closingYear : null;
  const asOf = pickAsOf(lines.map((l) => l.date), today, year);
  const opening = inp.opening ? normalizeOpening(inp.opening.rows).entries : [];
  const st = statementsFrom(opening, lines, asOf);
  const answers = answersFor(stored, st.year);
  const selfCheck = closingSelfCheck(st, opening, lines, inp.trial);
  // 연말 어림은 끝난 달까지의 손익·잔액(stY)으로. 지금까지(now)와 재무상태는 기준일(st) 그대로.
  const yearBasis = yearBasisDate(asOf);
  const stY = yearBasis.date === asOf ? st : statementsFrom(opening, lines, yearBasis.date);
  // 남은 달 예상(remaining.ts): 끝난 달 말일 기준으로 프로젝트별 장부 매출·원가와 장부에 없는 지급 요청을 다시 센다(인트라넷은 견적·실행가·지급 요청만 씀).
  const prevForProj = prevYearJournal(inp.prevJournalRows ?? null, st.year);
  const projects = parseProjects(inp.projectRows ?? []).items;
  let res = null, budgetRows: ReturnType<typeof budgetOutlook>["projects"] = [];
  // 1월처럼 끝난 달이 없어도(closedOnly false) 기준일까지 장부로 남은 달을 예상한다(사용자 카드 2026-12-17: 며칠 치를 12달로 늘리지 않음).
  if (projects.length) {
    // 점검에서 직접 이은 거래처도 쓴다(대표 보고와 같은 맞추기, 사용자 카드 2026-12-16).
    res = projectResults(lines, projects, inp.paymentRows ?? [], yearBasis.date, prevForProj.lines, ext.fixes?.trades ?? {});
    applyOldProjects(res, oldProjectRows(c), projects, lines, prevForProj.lines);
    budgetRows = budgetOutlook(res, projects, yearBasis.date).projects;
  }
  // 남은 달 원가: 기본은 남은 실행가까지(실제 2026-11-30: 끝난 프로젝트 55건의 원가 ÷ 실행가 99.8% — 실행가는 거의 다 쓴다). 「요청」을 고르면 장부에 없는 지급 요청만.
  const costBasis: CostBasis = answers.remainCost === "요청" ? "요청" : "실행가";
  const remain = remainingForecast({ year: st.year, basis: yearBasis.date, lines, projects, res, budget: budgetRows, costBasis, open: !yearBasis.closedOnly, prevLines: prevForProj.lines ? withoutClosingTransfer(prevForProj.lines) : null });
  const revenueYear = remain.method === "늘림" ? stY.revenue * annualFactor(stY) : stY.revenue + remain.revenue;
  // 올해 전망(제안서 2차 3장, calc/outlook.ts): 확정(끝난 달까지 장부) + 확보(위 남은 달 예상) + 가정(작년 패턴·팀 목표). 대표 보고가 이 값을 그대로 쓴다.
  const outlook = (() => {
    const f = remain.method === "늘림" ? annualFactor(stY) - 1 : 0;
    const rm = remain.method === "늘림" ? { revenue: stY.revenue * f, cogs: stY.cogs * f, sga: stY.sga * f } : remain;
    const tg = ext.teamTargets?.[String(st.year)] ?? null;
    const target = tg ? Object.entries(tg).filter(([k, v]) => !k.includes(":") && typeof v === "number" && v > 0).reduce((n, [, v]) => n + (v as number), 0) || null : null;
    const pattern = newWorkShare(withoutClosingTransfer(prevForProj.lines ?? []), yearBasis.date.slice(4, 8));
    const grossMargin = stY.revenue > 0 ? (stY.revenue - stY.cogs) / stY.revenue : null;
    return { ...yearOutlook({ ytd: { revenue: stY.revenue, operating: stY.operating }, remain: rm, grossMargin, share: pattern.share, target }), pattern: { share: pattern.share, cutoff: pattern.cutoff }, target, grossMargin, year: st.year, basis: yearBasis.date, method: remain.method,
      projects: remain.method === "늘림" ? [] : remain.projects.map((p) => ({ code: p.code, revenue: p.revenue, cost: p.cost })), prev: null } as ReportOutlook;
  })();
  // 법인세 계산은 「중소기업 아님」이 확실할 때만 일반 기업으로 센다(판단 못 함은 중소기업으로).
  const sme = smeStatus(revenueYear, answers.independent).ok !== false;
  const revenueYearOf = { amount: revenueYear, detail: remain.method === "늘림" ? `1~${stY.months}월 매출 ${won(stY.revenue)}을 1년으로 늘림 = 연 ${won(Math.round(revenueYear))}(추정)` : `1~${stY.months}월 매출 ${won(stY.revenue)} + 남은 달 예상 ${won(Math.round(remain.revenue))} = 연 ${won(Math.round(revenueYear))}(추정)` };
  const carryLoss = typeof answers.carryLoss === "number" ? answers.carryLoss : null;
  const A = answers as Record<string, unknown>;
  const prior = priorFrom(A);
  const numA = (k: string) => (typeof A[k] === "number" ? (A[k] as number) : null);

  // 감가상각비 한 해 금액: 직접 입력 > 고정자산관리대장(결산할 해에 받은 것만) > 장부로 계산 > 작년 장부.
  // 작년 분개장은 자산 취득 줄과 작년 상각비를 보는 데만 쓴다(올해 손익에 줄을 합치지 않음).
  const prev = prevYearJournal(inp.prevJournalRows ?? null, st.year);
  const fa = inp.fixedAssets && inp.fixedAssets.year === st.year ? inp.fixedAssets.rows : null;
  const depChoice = chooseDepreciation({ year: st.year, manual: numA("depAnnual"), manualCar: numA("depCar"), ledgerRows: fa, lines, prevLines: prev.lines });
  if (prev.check.status === "fail") depChoice.checks.push("작년 분개장이 점검에서 어긋나 계산에 사용하지 않았습니다.");
  // 1월처럼 끝난 달이 없으면 연말 어림의 세무조정·감가상각 속도·주주 급여를 며칠 치 × 12달 대신 최근 1년 장부(작년 분개장 + 올해)로 센다
  //   (사용자 카드 2026-12-17 「최근 1년 장부로」). 작년 분개장이 없거나 점검에서 어긋나면 예전처럼 올해 장부 속도로.
  const pacePrev = !yearBasis.closedOnly && prev.lines?.length && prev.check.status !== "fail" ? withoutClosingTransfer(prev.lines) : null;
  //   올해 분개장에 작년 줄이 섞여 있을 수 있어(엑셀로 합친 분개장 등) 올해 쪽은 올해 날짜만 잇는다(두 번 세지 않음).
  const paceLines = pacePrev ? [...pacePrev.filter((l) => l.date < `${st.year}0101`), ...lines.filter((l) => l.date >= `${st.year}0101`)] : lines;
  const stP = pacePrev ? trailingYear(stY, paceLines) : stY;
  const depY = { ...depreciationInput(stY, lines, depChoice), ...(pacePrev ? { pace: depreciationInput(stP, paceLines, depChoice).booked } : {}) };
  const depNow = depreciationInput(st, lines, depChoice);

  const carAssets = depChoice.assets.filter((x) => x.account && isCode(x.account, "vehicle"));
  const car: CarInfo = {
    dep: depChoice.car, months: carAssets.map((x) => monthsIn(x.acquired, st.year)).filter((m) => m > 0),
    // 차를 하나씩 알 때만 한도를 차마다 본다.
    // 장부로 계산한 자산은 같은 계정·31일 안 취득을 한 자산으로 묶으므로(차 두 대가 한 줄이 될 수 있음) 고정자산관리대장일 때만.
    ...(carAssets.length && carAssets.every((x) => x.acquired) && depChoice.source === "고정자산관리대장"
      ? { perCar: carAssets.map((x) => ({ dep: x.annual, months: monthsIn(x.acquired, st.year) })).filter((x) => x.months > 0) } : {}),
    // 해마다 남은 금액(한도 넘은 감가상각비)을 차마다 정액으로 센다: 취득가·취득일·내용연수를 아는 차만.
    assets: carAssets.flatMap((x) => (x.cost > 0 && x.acquired ? [{ cost: x.cost, acquired: x.acquired, life: x.life ?? 5 }] : [])),
    kind: answers.carKind ?? null, log: answers.carLog ?? null, carryIn: prior?.carOver ?? null,
    prior: prior?.base !== undefined && prior.bookPretax !== undefined && prior.carOver !== undefined ? { base: prior.base, bookPretax: prior.bookPretax, carOver: prior.carOver } : null,
  };
  // 대손충당금: 기본은 쌓지 않음(작년 결산처럼, 사용자 결정 2026-12-01). 「쌓음」을 고르면 연말 어림에서 뺀다.
  const badDebtBook = answers.badDebtBook === "쌓음";
  const bd = badDebtHint(stY, 0); // 연말 어림과 같이 끝난 달 기준 매출채권으로
  const badDebtUse = badDebtBook ? bd.amount : 0;
  // 승용차 말고 다른 자산의 감가상각 한도(내용연수 정액). 취득가를 모르는 자산(작년 전에 산 것)은 장부 그대로.
  const depAssets = depChoice.assets.filter((x) => !(x.account && isCode(x.account, "vehicle")))
    .map((x) => ({ name: x.name, cost: x.cost, acquired: x.acquired, life: x.life ?? 0, annual: x.annual, before: x.before ?? 0 }));
  const taxA: TaxAnswers = { sme, officerLoan: answers.officerLoan ?? null, car, dep: { assets: depAssets },
    badDebt: { set: badDebtUse, allowance: bd.allowance, limit: bd.receivables * bd.rate } };
  const adjNow = taxAdjustments(st, lines, taxA);
  const adjYear = taxAdjustments(stP, paceLines, taxA, { yearEnd: true });
  const plainYear = estimateTax(stY, adjYear, { yearEnd: true, carryLoss, sme, dep: depY, badDebt: badDebtUse, remain });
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
  const shCodes = Object.entries(A).flatMap(([k, v]) => (/^sh_\d+_wage$/.test(k) && typeof v === "string" && /^\d+$/.test(v) ? [v] : []));
  const founded = typeof A.founded === "string" && /^\d{4}-\d{2}/.test(A.founded) ? { y: Number(A.founded.slice(0, 4)), m: Number(A.founded.slice(5, 7)) } : null;
  const payrollOf = (y: number) => c.wehago_payroll?.parts?.[`year=${y}`]?.rows?.filter((r) => !r.진단) ?? null;
  const hcArg = { excludeCodes: shCodes, other: numA("hcOther") ?? 0 };
  const hire = yearBasis.closedOnly ? {
    now: headcountOf({ ...hcArg, year: st.year, lines, payroll: payrollOf(st.year), uptoMonth: Number(yearBasis.date.slice(4, 6)), firstMonth: founded?.y === st.year ? founded.m : 1 }),
    prev: founded && founded.y >= st.year ? null
      : headcountOf({ ...hcArg, year: st.year - 1, lines: prev.lines ?? [], payroll: payrollOf(st.year - 1), uptoMonth: 12, firstMonth: founded?.y === st.year - 1 ? founded.m : 1 }),
  } : null;
  let credits = judgeCredits({ st: stY, lines, answers, computedTax: corpTax(plainYear.base, st.year), prior, use, hire, revenueYear: revenueYearOf });
  // 익금불산입(과세표준에서 뺌)을 넣으면 산출세액이 줄어든다 → 감면율로 세는 감면도 줄어든 산출세액으로 다시 센다(검토 2026-12-16).
  const exclusions = credits.chosen.filter((x) => x.exclusion);
  if (exclusions.length) {
    const ex = estimateTax(stY, adjYear, { yearEnd: true, carryLoss, credits: exclusions, sme, dep: depY, badDebt: badDebtUse, remain });
    credits = judgeCredits({ st: stY, lines, answers, computedTax: ex.computed, prior, use, hire, revenueYear: revenueYearOf });
  }
  const yearEnd = estimateTax(stY, adjYear, { yearEnd: true, carryLoss, credits: credits.chosen, sme, dep: depY, badDebt: badDebtUse, remain });
  const now = estimateTax(st, adjNow, { carryLoss, sme, dep: depNow });
  // 회계·세법 나란히: 세무조정·이월결손금 없이 장부대로 센 값(「장부대로라면」 칸)과 견준다. 그 밖(감면·공제·감가상각·대손)은 같게.
  const taxBookYear = taxBook(adjYear, yearEnd, estimateTax(stY, [], { yearEnd: true, carryLoss: 0, credits: credits.chosen, sme, dep: depY, badDebt: badDebtUse, remain }));
  const taxBookNow = taxBook(adjNow, now, estimateTax(st, [], { carryLoss: 0, sme, dep: depNow }));
  // 영업외수익을 뺀 기준(사용자 2026-12-01: 영업외수익은 기획팀 성과가 아님. 옛 프로그램의 「영업외 수익 뺀 세전 이익 기준」 줄).
  // 신고는 장부 그대로(영업외 포함)가 기준이고, 이 값은 같은 세무조정·감면·공제를 두고 영업외수익만 뺀 견줌용이다.
  const ops = (x: typeof st) => ({ ...x, nonOpIn: 0, pretax: x.pretax - x.nonOpIn });
  // 익금불산입(수입배당금)은 영업외수익이라 이 기준에서는 이미 빠졌다 → 다시 빼지 않는다.
  const yearEndOps = estimateTax(ops(stY), adjYear, { yearEnd: true, carryLoss, credits: credits.chosen.filter((x) => !x.exclusion), sme, dep: depY, badDebt: badDebtUse, remain });
  const nowOps = estimateTax(ops(st), adjNow, { carryLoss, sme, dep: depNow });

  // 이익잉여금: 결산 전표(12/31)가 장부에 있으면 당기순이익 「확정」, 없으면 연말 어림 「예상」(세전이익 − 법인세 − 지방소득세). 세무사 예상(답)이 있으면 예상 대신 쓴다.
  const w = (n: number) => `${(Math.round(n) || 0).toLocaleString("ko-KR")}원`;
  const estIncome = yearEnd.netIncome;
  const taxAdvised = numA("dv_netIncome");
  const cash = cashStatementOf(inp, yearBasis.date);   // 자금 현황의 현금 보유 개월 수와 같은 계산 결과를 함께 쓴다(cashshare.ts)
  // 신용평가 미리보기: 재무 12항목(현금흐름표·차입금 만기 포함)·비재무 11항목·작년 평가 비교
  const nonfin: Partial<Record<NonfinKey, string>> = {};
  for (const k of ["ceo", "delinq", "tax", "suit", "exp", "cert", "audit", "site"] as NonfinKey[]) {
    const v = answers[`cr_${k}`];
    if (v !== undefined && v !== "") nonfin[k] = String(v);
  }
  const prevPl = prev.lines?.length && prev.check.status !== "fail" ? withoutClosingTransfer(prev.lines) : null;
  const mm = (n: number) => String(n).padStart(2, "0");
  const prevMonths = new Set((prevPl ?? []).map((l) => l.date.slice(0, 6)));
  const prevFull = !!prevPl && Array.from({ length: st.months }, (_, k) => `${st.year - 1}${mm(k + 1)}`).every((m) => prevMonths.has(m));
  // 작년 12월 31일 장부: 작년 초 잔액(작년 초기이월) + 작년 분개장으로 센 잔액이 올해 초기이월과 같을 때만 쓴다(statements.ts lastYearEnd).
  const lastSt = lastYearEnd(inp.prevOpening ? normalizeOpening(inp.prevOpening.rows).entries : [], prevPl, opening, st.year);
  const month3 = new Date(Date.UTC(st.year, Number(yearBasis.date.slice(4, 6)) - 3, 1));
  // 거래처별 초기이월은 대표 보고와 같은 한 함수(bookOpeningByTrade)로 나눈다: 미수 회수 습관·차입금 잔액이 자금 현황과 같은 값.
  const openingAll = bookOpeningByTrade(inp, prev.lines).rows;
  const habits = collectionHabits(receivables(lines, openingAll.length ? openingAll : null, yearBasis.date, prev.lines).trades,
    `${month3.getUTCFullYear()}${mm(month3.getUTCMonth() + 1)}01`).habits;
  const habitAmt = habits.reduce((n, h) => n + h.amount, 0);
  const revBy = new Map<string, number>(), staffBy = new Map<string, Set<string>>();
  for (const l of lines) {
    if (l.date < `${st.year}0101` || l.date > st.asOf) continue;
    if (groupOf(l.account, l.accountName) === "매출" && tradeKey(l.tradeCode)) revBy.set(tradeKey(l.tradeCode), (revBy.get(tradeKey(l.tradeCode)) ?? 0) + l.credit - l.debit);
    // 신용평가 상시 직원 수: 직원급여(802)만. 임원급여(801)는 뺀다(사용자 카드 2026-12-16). 잡급 일용직·상여만 받은 사람은 세지 않는다.
    if (l.empCode && isCode(l.account, "staffPay")) (staffBy.get(l.date.slice(0, 6)) ?? staffBy.set(l.date.slice(0, 6), new Set()).get(l.date.slice(0, 6))!).add(l.empCode);
  }
  const revTop = [...revBy.values()].filter((x) => x > 0).sort((a, b) => b - a), revSum = revTop.reduce((a, b) => a + b, 0);
  const staffMonth = [...staffBy.keys()].sort().pop();
  const crS = (k: string) => (typeof answers[`cr_${k}`] === "string" && answers[`cr_${k}`] ? String(answers[`cr_${k}`]) : undefined);
  const crN = (k: string) => (typeof answers[`cr_${k}`] === "number" ? (answers[`cr_${k}`] as number) : undefined);
  const credit = creditPreview(st, {
    prevYearRevenueSameRange: typeof answers.prevRevenue === "number" ? answers.prevRevenue : null,
    prevLedgerRevenue: prevFull ? statementsFrom([], prevPl!, `${st.year - 1}${st.asOf.slice(4)}`).revenue : null,
    nonfin, founded: answers.founded ? String(answers.founded) : undefined,
    ocf: cash.Y.op, ocfBasis: `${toIso(cash.from)} ~ ${toIso(cash.to)}`,
    collectDays: habitAmt > 0 ? Math.round(habits.reduce((n, h) => n + h.avgDays * h.amount, 0) / habitAmt) : null,
    loans: loansAt(loanBooks({ lines, openingRows: openingAll, loanRows: inp.loanRows ?? [], asOf: st.asOf, dueInput: ext.loanDue ?? null }), st.asOf, st.year),
    conc: revSum > 0 ? { n: revTop.length, top1: (100 * revTop[0]!) / revSum, top3: (100 * revTop.slice(0, 3).reduce((a, b) => a + b, 0)) / revSum } : null,
    staff: staffMonth ? { n: staffBy.get(staffMonth)!.size, month: staffMonth } : null,
    leaseDeposit: [...st.balances].some(([c, b]) => isCode(c, "leaseDeposit") && b.balance > 0),
    lastYear: { agency: crS("lastAgency"), date: crS("lastDate"), year: crN("lastYear"), grade: crS("lastGrade"), cr: crS("lastCR"), note: crS("lastNote"),
      debt: crN("lastDebt"), equity: crN("lastEquity"), borrow: crN("lastBorrow"), current: crN("lastCurrent"), opm: crN("lastOpm"), icr: crN("lastIcr"), revenue: crN("lastRevenue") },
    lastSt,
  });
  const si = surplusInputsFrom(st);
  const foundedYear = answers.founded ? Number(String(answers.founded).slice(0, 4)) : null;
  const book = surplusBook({
    lines: allLines, prevLines: prev.lines, opening, year: st.year, foundedYear: Number.isFinite(foundedYear) ? foundedYear : null,
    estimate: taxAdvised !== null ? { amount: taxAdvised, why: `세무사 예상 당기순이익(답). 장부 연말 추정은 ${w(estIncome)}` }
      : { amount: estIncome, why: `${st.year}년 연말 추정: 세전이익 ${w(yearEnd.pretax)} − 법인세 ${w(yearEnd.afterCredits)} − 법인지방소득세 ${w(yearEnd.local)}` },
  });
  const netIncome = book.cur.netIncome ?? estIncome;
  // 위하고 결산 화면(확장 0.10.0)과 장부 대조. 받은 것이 없으면 빈 목록.
  const closeChecks = compareCloseScreens({ c, year: st.year, opening, allLines, prevAllLines: prev.lines, books: book.years });
  // 주주: 칸(sh_N_*)으로 넣은 것. 예전 글 한 덩어리(shareholders)만 있으면 그것을 읽는다.
  const employees = employeesFrom(paceLines, st.year, yearBasis.date, annualFactor(stP), stP.from);
  const sh = shareholderRows(A).length ? shareholdersFrom(A, employees)
    : { people: answers.shareholders ? parseShareholders(answers.shareholders) : [], warnings: [] as string[] };
  const people = sh.people;
  // 화면 칸에 채울 주주 줄: 칸 답이 있으면 그것, 예전 글만 있으면 그 글을 칸으로 바꿔 보인다(저장하면 칸 답으로 바뀜).
  const shareholderForm: ShareholderField[] = shareholderRows(A).length
    ? shareholderRows(A).map((i) => ({ name: String(A[`sh_${i}_name`] ?? ""), share: numA(`sh_${i}_share`), minor: String(A[`sh_${i}_minor`] ?? ""), wage: String(A[`sh_${i}_wage`] ?? ""), wageAmt: numA(`sh_${i}_wageAmt`), fin: numA(`sh_${i}_fin`), other: numA(`sh_${i}_other`) }))
    : people.map((p) => ({ name: p.name, share: Math.round(p.share * 10000) / 100, minor: p.minor ? "예" : "아니오", wage: p.wage === null ? "" : OWN_WAGE, wageAmt: p.wage, fin: p.otherFinancial, other: p.otherIncome }));
  // 배당 한도: 배당액과 그 이익준비금(그해 비율, 자본금의 절반까지)이 미처분이익잉여금 안에 들어가는 최대 금액(옛 div_limit). 전기이월을 모르면 0으로 두고 「보류」로 보인다.
  const divLimit = dividendLimit(book.cur.unappropriated, si.capital, si.legalReserve, st.year);
  const distributable = divLimit ?? 0;
  const dividend = people.length ? dividendPlan({ year: st.year, shareholders: people, distributable }) : null;
  const schedule0 = corpTaxSchedule(st.year, yearEnd, prior, numA("pr_interim"), today, lines, ext.interimGuess?.year === st.year ? ext.interimGuess : null);
  // 배당 판단의 차입금 만기: 신용평가와 같은 값(장부 잔액, 만기는 직접 넣은 날 → 차입금현황).
  const loans = credit.loans.filter((l) => l.due).map((l) => ({ name: l.name || "차입처", due: l.due!, amount: l.balance }));
  const strA = (k: string) => (typeof A[k] === "string" && A[k] ? String(A[k]) : undefined);
  const divAnswers: DivAnswers = {
    big: strA("dv_big"), bigAmt: numA("dv_bigAmt"), bigDate: strA("dv_bigDate"), loanExtend: strA("dv_loanExtend"),
    retire: strA("dv_retire"), retireAmt: numA("dv_retireAmt"), wage: strA("dv_wage"), gift: strA("dv_gift"),
    meet: strA("dv_meet"), pay: strA("dv_pay"), netIncome: taxAdvised,
  };
  const payout = people.length ? payoutCompare({ year: st.year, shareholders: people, corpBase: yearEnd.base, dividend: typeof answers.cashDividend === "number" ? answers.cashDividend : dividend?.recommended ?? 0, distributable }) : null;

  // 내년 예산(순서 6): 끝난 달까지 장부를 부서 코드로 나눠 팀별 성장률·늘릴 인원으로. 확정한 예산은 그해 장부와 견준다.
  const plan = budgetPlan({ lines, baseYear: st.year, basis: yearBasis.date, answers: answers as Record<string, unknown>, targets: ext.teamTargets?.[String(st.year + 1)] ?? null });
  const planConfirmed = ext.budgetStore?.[String(st.year + 1)] ?? null;
  const thisBudget = ext.budgetStore?.[String(st.year)] ?? null;
  const budgetCompare = thisBudget ? compareBudget(thisBudget, lines, yearBasis.date) : null;

  // 예상과 실제 대조 ①: 작년 분개장에 같은 계산을 돌려 작년 신고서와 견준다(감면·공제 앞까지). 재무상태가 필요한 조정(가지급금 등)은 작년 초기이월이 없어 빠진다.
  let backCalc: { pretax: number; base: number; computed: number; local: number } | null = null;
  if (prev.lines?.length && prev.check.status !== "fail") {
    const pl = withoutClosingTransfer(prev.lines); // 마감 대체 전표를 빼야 작년 손익이 남는다
    const stP = statementsFrom([], pl, `${st.year - 1}1231`);
    const eP = estimateTax(stP, taxAdjustments(stP, pl, { sme }), { sme });
    backCalc = { pretax: eP.pretax, base: eP.base, computed: eP.computed, local: eP.local };
  }
  const back = prior || backCalc ? backtestRows(backCalc, prior) : [];
  // ③ 이 해의 신고서 값(다음 해 답의 「작년 신고서」 칸)
  const filed = priorFrom(answersFor(stored, st.year + 1) as Record<string, unknown>);
  const badDebt = badDebtHint(stY, yearEnd.base + badDebtUse, badDebtBook); // 세금 차이는 빼기 전 과세표준으로
  const todos = [
    ...credits.results.filter((r) => r.verdict === "조건 되면 가능" && r.howTo).slice(0, 2).map((r) => `${r.name} 검토 — ${r.howTo}`),
    ...(badDebt.amount && !badDebtBook ? [`대손충당금 쌓기 검토 — ${badDebt.text}`] : []),
  ];
  const dg = diagnose(cash), hl = health(cash);
  const annual = annualClosingSummary({ credit, todos });
  const flows = flowSignals(lines, prev.lines ? withoutClosingTransfer(prev.lines) : null, yearBasis.date);
  const lawNeeds = RULE_KEYS.filter((k) => rule(k, st.year).status === "확인 필요").length + creditNeedsConfirm(st.year);
  const paidTax = corpTaxPaid(st.year, lines, prior), answered = answeredQuestions(answers);
  return (low: ClosingExt["forecastLow"], extraTaxes: TaxDue[] = []) => {
    const minCash = ext.minCash ?? null;
    // 1~5월: 작년 결산에서 온 작년 세금(extraTaxes)을 같은 id 의 올해 일정 대신 앞에 둔다. 납부 일정과 배당 판단이 같은 목록을 쓴다.
    const schedule = extraTaxes.length ? [...extraTaxes, ...schedule0.filter((x) => !extraTaxes.some((d) => d.id === x.id))] : schedule0;
    const signals: Signal[] = [
      low ? { level: low.balance - (minCash ?? 0) < 0 ? "warn" : "ok", name: "예상 포함 여유 자금",
        text: `6개월 자금 전망에서 예상 입출금까지 반영한 가장 낮은 잔액 ${w(low.balance)}(${low.month})${minCash ? ` − 최소 보유현금 ${w(minCash)} = ${w(low.balance - minCash)}` : ""}${low.balance - (minCash ?? 0) < 0 ? " — 부족할 수 있음" : ""}` }
        : { level: "hold", name: "예상 포함 여유 자금", text: "보류: 자금 현황의 6개월 자금 전망이 계산되면 채워집니다." },
      ...flows,
      { level: "hold", name: "예산 대비 매출 · 내년 확정 예산", text: "보류: 회사 연간 예산을 확정하면 비교합니다(내년 예산 확정 기능을 만든 뒤)." },
    ];
    const advice = adviseDividend({
      year: st.year, basis: yearBasis.date, unappropriated: book.cur.unappropriated, limit: divLimit, stateOfIncome: book.cur.state,
      cash: cash.end, deposit: cash.deposit, minCash,
      taxes: taxToPay(schedule).map((t) => ({ label: t.label, date: t.date, amount: t.amount })),
      loans, answers: divAnswers,
      health: { name: dg.name, level: dg.level, healthLevel: hl.level, basis: dg.basis },
      taxBest: dividend ? dividend.recommended : null, signals,
    });
    // 실제로 할 현금배당: 넣은 답 > 판단 제안 금액(이월·보류면 0). 배당과 급여 견주기는 넣은 답이 없으면 세율 15.4% 선 권장액으로 견준다.
    const cashDividend = typeof answers.cashDividend === "number" ? answers.cashDividend : advice.amount;
    const surplus = surplusPlan({ ...si, carriedForward: book.cur.carried, netIncome, interimDividend: book.cur.interim, cashDividend, year: st.year });
    return {
      cash,
      lawNeeds,
      asOf, years, closingYear: year, sme, st, yearBasis, remain, outlook, back, filed, selfCheck, now, yearEnd, nowOps, yearEndOps, adjNow, adjYear, taxBookYear, taxBookNow, credits, badDebt, badDebtBook, hasOpening: !!inp.opening,
      depChoice, prior, employees, shareholderWarnings: sh.warnings, shareholderForm, schedule, paidTax,
      credit, netIncome, surplus, surplusInputs: si, surplusBook: book, closeChecks, divLimit, advice, divAnswers, cashDividend, cashDividendFrom: (typeof answers.cashDividend === "number" ? "답" : "제안") as "답" | "제안", articleAnswers: { rule: strA("dv_retireRule"), cap: strA("dv_payCap") }, dividend, payout, distributable, plan, planConfirmed, budgetCompare,
      annual,
      answeredQuestions: answered,
    };
  };
}
export type ClosingModel = NonNullable<ReturnType<typeof buildClosing>>;
