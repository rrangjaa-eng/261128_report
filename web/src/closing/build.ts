// 모은 자료 + 답 → 결산 칸에 보일 모든 숫자. 계산은 이 브라우저 안에서만 한다.
import type { Captures } from "../localstore";
import { cashStatement } from "./cashstmt";
import { inputsFromCaptures } from "../calc/fromCaptures";
import { normalizeJournal } from "../calc/journal";
import { normalizeOpening } from "../calc/ledger";
import { statementsFrom, withoutClosingTransfer } from "./statements";
import { taxAdjustments, estimateTax, annualFactor, depreciationInput, type TaxAnswers, type CarInfo } from "./corptax";
import { chooseDepreciation, monthsIn } from "./fixedassets";
import { priorFrom } from "./oldinput";
import { corpTaxSchedule, corpTaxPaid } from "./schedule";
import { employeesFrom, shareholdersFrom, shareholderRows, OWN_WAGE } from "./shareholders";

export interface ShareholderField { name: string; share: number | null; minor: string; wage: string; wageAmt: number | null; fin: number | null; other: number | null }
import { isCode } from "../calc/accounts";
import type { UseMode } from "./credits";
import { prevYearJournal } from "../calc/prev";
import { judgeCredits, answeredQuestions, type Answers } from "./credits";
import { badDebtHint } from "./baddebt";
import { corpTax, rule, RULE_KEYS } from "./rules";
import { creditPreview, type NonfinKey } from "./creditrating";
import { surplusInputsFrom, surplusPlan } from "./surplus";
import { dividendPlan, type Shareholder } from "./dividend";
import { payoutCompare } from "./payout";
import { budgetDraft, type MonthActual } from "./budget";
import { annualClosingSummary } from "./annual";
import { groupOf } from "./classify";
import { closingSelfCheck } from "./selfcheck";
import { parseProjects, projectResults } from "../calc/projects";
import { budgetOutlook } from "../calc/budget";
import { applyOldProjects, oldProjectRows } from "../calc/oldintranet";
import { remainingForecast, backtestRows, type CostBasis } from "./remaining";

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
  /** 작년 신고서(pr_*)·감면 공제 고르기(cu_*·ca_*)·주주 칸(sh_N_*). */
  [k: `pr_${string}` | `cu_${string}` | `ca_${string}` | `sh_${string}`]: string | number | undefined;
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

/**
 * 기준일: 결산할 해(year)를 고르면 그해 12월 31일, 아니면 오늘까지 분개장에 있는 가장 늦은 날짜(빈 달을 세지 않게).
 * 분개장 날짜가 없으면 오늘.
 */
export function pickAsOf(dates: string[], today: string, year?: number | null): string {
  // 고른 해가 아직 안 끝났으면(올해) 12월 31일로 보지 않는다: 남은 달을 다 지난 것으로 세어 연말 어림이 장부 누계 그대로가 되던 것을 막는다.
  if (year && `${year}1231` <= today) return `${year}1231`;
  const past = dates.filter((d) => d <= today && (!year || d.startsWith(String(year))));
  return past.length ? past.reduce((a, b) => (b > a ? b : a)) : today;
}

/**
 * 연말 어림에 쓸 손익의 끝 날짜(사용자 결정 2026-11-30): 진행 중인 달은 급여·카드 전표가 덜 들어와 이익이 부풀므로 끝난 달까지만 1년으로 늘린다.
 * 기준일이 달 마지막 날이면 그대로. 1월 중이면 끝난 달이 없어 기준일 그대로(closedOnly false).
 */
export function yearBasisDate(asOf: string): { date: string; closedOnly: boolean } {
  const y = Number(asOf.slice(0, 4)), m = Number(asOf.slice(4, 6));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (Number(asOf.slice(6, 8)) === last) return { date: asOf, closedOnly: true };
  if (m === 1) return { date: asOf, closedOnly: false };
  const pm = String(m - 1).padStart(2, "0");
  return { date: `${y}${pm}${String(new Date(Date.UTC(y, m - 1, 0)).getUTCDate()).padStart(2, "0")}`, closedOnly: true };
}

/** 중소기업 매출 상한(업종과 상관없이 넘으면 아님). */
const SME_CEILING = 1500e8;

/**
 * 해마다 다른 답: 작년 신고서(pr_*)·감면 공제 고르기(cu_*·ca_*)·직접 넣은 감가상각비·이월결손금·실제로 할 현금배당.
 * 저장할 때 byYear[결산할 해]에 따로 두어, 해가 바뀌면 지난해 답이 새 해 계산에 섞이지 않는다.
 */
export const isYearly = (k: string) => /^(pr_|cu_|ca_)/.test(k) || k === "depAnnual" || k === "depCar" || k === "carryLoss" || k === "cashDividend";
/** 해별 칸이 생기기 전(2026년)에 맨 위에 둔 해마다 다른 답은 2026년 것으로 본다. */
const LEGACY_YEAR = 2026;
type Stored = Record<string, unknown> & { byYear?: Record<string, Record<string, unknown>> };
const pick = (o: Record<string, unknown>, yearly: boolean) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== "byYear" && isYearly(k) === yearly));

/** 저장한 답 → 그해 계산에 쓸 답(공통 답 + 그해 답). */
export function answersFor(stored: ClosingAnswers, year: number): ClosingAnswers {
  const s = stored as Stored;
  const legacy = year === LEGACY_YEAR && s.byYear?.[String(LEGACY_YEAR)] === undefined ? pick(s, true) : {};
  return { ...pick(s, false), ...legacy, ...(s.byYear?.[String(year)] ?? {}) } as ClosingAnswers;
}

/** 그해 답(flat, answersFor 모양) → 저장할 답. 다른 해 답은 그대로 둔다. */
export function storeAnswers(stored: ClosingAnswers, flat: Record<string, unknown>, year: number): ClosingAnswers {
  const s = stored as Stored;
  const byYear = { ...(s.byYear ?? {}) };
  const legacy = pick(s, true);
  if (Object.keys(legacy).length && byYear[String(LEGACY_YEAR)] === undefined && year !== LEGACY_YEAR) byYear[String(LEGACY_YEAR)] = legacy;
  byYear[String(year)] = pick(flat, true);
  return { ...pick(flat, false), byYear } as ClosingAnswers;
}

export function buildClosing(c: Captures, stored: ClosingAnswers, today: string) {
  // 결산은 장부·시산표·초기이월만 쓴다. 점검에서 직접 정한 것(인트라넷 잇기·지급요청일 등)은 이 숫자에 영향이 없어 넘기지 않는다(null).
  const inp = inputsFromCaptures(c, null);
  if (!inp.journalRows.length) return null;
  const { lines } = normalizeJournal(inp.journalRows);
  const years = [...new Set(lines.map((l) => Number(l.date.slice(0, 4))))].sort();
  const year = typeof stored.closingYear === "number" && years.includes(stored.closingYear) ? stored.closingYear : null;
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
  if (projects.length && yearBasis.closedOnly) {
    res = projectResults(lines, projects, inp.paymentRows ?? [], yearBasis.date, prevForProj.lines);
    applyOldProjects(res, oldProjectRows(c), projects, lines, prevForProj.lines);
    budgetRows = budgetOutlook(res, projects, yearBasis.date).projects;
  }
  // 남은 달 원가: 기본은 남은 실행가까지(실제 2026-11-30: 끝난 프로젝트 55건의 원가 ÷ 실행가 99.8% — 실행가는 거의 다 쓴다). 「요청」을 고르면 장부에 없는 지급 요청만.
  const costBasis: CostBasis = answers.remainCost === "요청" ? "요청" : "실행가";
  const remain = remainingForecast({ year: st.year, basis: yearBasis.date, lines, projects, res, budget: budgetRows, costBasis });
  const revenueYear = remain.method === "늘림" ? stY.revenue * annualFactor(stY) : stY.revenue + remain.revenue;
  const sme = !(answers.independent === "예" || revenueYear >= SME_CEILING);
  const carryLoss = typeof answers.carryLoss === "number" ? answers.carryLoss : null;
  const A = answers as Record<string, unknown>;
  const prior = priorFrom(A);
  const numA = (k: string) => (typeof A[k] === "number" ? (A[k] as number) : null);

  // 감가상각비 한 해 금액: 직접 입력 > 고정자산관리대장(결산할 해에 받은 것만) > 장부로 계산 > 작년 장부.
  // 작년 분개장은 자산 취득 줄과 작년 상각비를 보는 데만 쓴다(올해 손익에 줄을 합치지 않음).
  const prev = prevYearJournal(inp.prevJournalRows ?? null, st.year);
  const fa = inp.fixedAssets && inp.fixedAssets.year === st.year ? inp.fixedAssets.rows : null;
  const depChoice = chooseDepreciation({ year: st.year, manual: numA("depAnnual"), manualCar: numA("depCar"), ledgerRows: fa, lines, prevLines: prev.lines });
  if (prev.check.status === "fail") depChoice.checks.push("작년 분개장이 점검에서 어긋나 계산에 쓰지 않았습니다.");
  const depY = depreciationInput(stY, lines, depChoice), depNow = depreciationInput(st, lines, depChoice);

  const carAssets = depChoice.assets.filter((x) => x.account && isCode(x.account, "vehicle"));
  const car: CarInfo = {
    dep: depChoice.car, months: carAssets.map((x) => monthsIn(x.acquired, st.year)).filter((m) => m > 0),
    kind: answers.carKind ?? null, log: answers.carLog ?? null, carryIn: prior?.carOver ?? null,
    prior: prior?.base !== undefined && prior.bookPretax !== undefined && prior.carOver !== undefined ? { base: prior.base, bookPretax: prior.bookPretax, carOver: prior.carOver } : null,
  };
  const taxA: TaxAnswers = { sme, officerLoan: answers.officerLoan ?? null, car };
  const adjNow = taxAdjustments(st, lines, taxA);
  const adjYear = taxAdjustments(stY, lines, taxA, { yearEnd: true });
  // 대손충당금: 기본은 쌓지 않음(작년 결산처럼, 사용자 결정 2026-12-01). 「쌓음」을 고르면 연말 어림에서 뺀다.
  const badDebtBook = answers.badDebtBook === "쌓음";
  const badDebtAmt = badDebtHint(stY, 0).amount; // 연말 어림과 같이 끝난 달 기준 매출채권으로
  const badDebtUse = badDebtBook ? badDebtAmt : 0;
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
  const credits = judgeCredits({ st: stY, lines, answers, computedTax: corpTax(plainYear.base, st.year), prior, use });
  const yearEnd = estimateTax(stY, adjYear, { yearEnd: true, carryLoss, credits: credits.chosen, sme, dep: depY, badDebt: badDebtUse, remain });
  const now = estimateTax(st, adjNow, { carryLoss, sme, dep: depNow });
  // 영업외수익을 뺀 기준(사용자 2026-12-01: 영업외수익은 기획팀 성과가 아님. 옛 프로그램의 「영업외 수익 뺀 세전 이익 기준」 줄).
  // 신고는 장부 그대로(영업외 포함)가 기준이고, 이 값은 같은 세무조정·감면·공제를 두고 영업외수익만 뺀 견줌용이다.
  const ops = (x: typeof st) => ({ ...x, nonOpIn: 0, pretax: x.pretax - x.nonOpIn });
  const yearEndOps = estimateTax(ops(stY), adjYear, { yearEnd: true, carryLoss, credits: credits.chosen, sme, dep: depY, badDebt: badDebtUse, remain });
  const nowOps = estimateTax(ops(st), adjNow, { carryLoss, sme, dep: depNow });

  // 신용평가 미리보기: 업력은 설립일 답에서
  const nonfin: Partial<Record<NonfinKey, string>> = {};
  for (const k of ["ceo", "delinq", "tax", "suit", "exp", "cert", "audit", "site"] as NonfinKey[]) {
    const v = answers[`cr_${k}`];
    if (v !== undefined && v !== "") nonfin[k] = String(v);
  }
  if (answers.founded) nonfin.age = String(Math.max(0, st.year - Number(String(answers.founded).slice(0, 4))));
  const credit = creditPreview(st, {
    prevYearRevenueSameRange: typeof answers.prevRevenue === "number" ? answers.prevRevenue : null,
    nonfin, lastYear: answers.cr_lastGrade ? { grade: String(answers.cr_lastGrade) } : undefined,
  });

  // 이익잉여금처분: 올해 순이익 = 연말 어림 세전이익 − 법인세 − 지방소득세
  const netIncome = yearEnd.pretax - yearEnd.afterCredits - yearEnd.local;
  const si = surplusInputsFrom(st);
  // 주주: 칸(sh_N_*)으로 넣은 것. 예전 글 한 덩어리(shareholders)만 있으면 그것을 읽는다.
  const employees = employeesFrom(lines, st.year, yearBasis.date, annualFactor(stY));
  const sh = shareholderRows(A).length ? shareholdersFrom(A, employees)
    : { people: answers.shareholders ? parseShareholders(answers.shareholders) : [], warnings: [] as string[] };
  const people = sh.people;
  // 화면 칸에 채울 주주 줄: 칸 답이 있으면 그것, 예전 글만 있으면 그 글을 칸으로 바꿔 보인다(저장하면 칸 답으로 바뀜).
  const shareholderForm: ShareholderField[] = shareholderRows(A).length
    ? shareholderRows(A).map((i) => ({ name: String(A[`sh_${i}_name`] ?? ""), share: numA(`sh_${i}_share`), minor: String(A[`sh_${i}_minor`] ?? ""), wage: String(A[`sh_${i}_wage`] ?? ""), wageAmt: numA(`sh_${i}_wageAmt`), fin: numA(`sh_${i}_fin`), other: numA(`sh_${i}_other`) }))
    : people.map((p) => ({ name: p.name, share: Math.round(p.share * 10000) / 100, minor: p.minor ? "예" : "아니오", wage: p.wage === null ? "" : OWN_WAGE, wageAmt: p.wage, fin: p.otherFinancial, other: p.otherIncome }));
  // 배당 가능 한도(어림): 처분 전 이익잉여금을 이익준비금(10%)과 함께 나눌 수 있는 만큼
  const distributable = Math.max(0, Math.floor(((si.carriedForward ?? 0) + netIncome) / 1.1));
  const dividend = people.length ? dividendPlan({ year: st.year, shareholders: people, distributable }) : null;
  const cashDividend = typeof answers.cashDividend === "number" ? answers.cashDividend : dividend?.recommended ?? 0;
  // 배당과 급여(상여) 견주기: 실제로 할 현금배당(비우면 권장액)만큼을 줄 때 세금을 다 낸 뒤 주주 손에 남는 돈
  const payout = people.length ? payoutCompare({ year: st.year, shareholders: people, corpBase: yearEnd.base, dividend: cashDividend, distributable }) : null;
  const surplus = surplusPlan({ ...si, netIncome, cashDividend, year: st.year });

  // 내년 예산 초안: 올해 달별 실적
  const monthly = new Map<number, MonthActual>();
  for (const l of lines) {
    if (l.date < `${st.year}0101` || l.date > yearBasis.date) continue;
    const g = groupOf(l.account, l.accountName);
    if (g !== "매출" && g !== "원가" && g !== "판관비") continue;
    const mo = Number(l.date.slice(4, 6));
    const r = monthly.get(mo) ?? { month: mo, revenue: 0, cogs: 0, sga: 0 };
    if (g === "매출") r.revenue += l.credit - l.debit; else if (g === "원가") r.cogs += l.debit - l.credit; else r.sga += l.debit - l.credit;
    monthly.set(mo, r);
  }
  const pct = (v: unknown) => (typeof v === "number" ? v / 100 : 0);
  const budget = budgetDraft({ st: stY, monthly: [...monthly.values()].sort((a, b) => a.month - b.month),
    growth: pct(answers.bg_growth), raise: pct(answers.bg_raise), inflation: pct(answers.bg_inflation) });
  const budgetMissing = (["bg_growth", "bg_raise", "bg_inflation"] as const).filter((k) => typeof answers[k] !== "number");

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
  const cash = cashStatement(opening, lines, yearBasis.date);
  return {
    cash,
    lawNeeds: RULE_KEYS.filter((k) => rule(k, st.year).status === "확인 필요").length,
    asOf, years, closingYear: year, sme, st, yearBasis, remain, back, filed, selfCheck, now, yearEnd, nowOps, yearEndOps, adjNow, adjYear, credits, badDebt, badDebtBook, hasOpening: !!inp.opening,
    depChoice, prior, employees, shareholderWarnings: sh.warnings, shareholderForm, schedule: corpTaxSchedule(st.year, yearEnd, prior, numA("pr_interim"), today, lines), paidTax: corpTaxPaid(st.year, lines, prior),
    credit, netIncome, surplus, surplusInputs: si, dividend, payout, distributable, budget, budgetMissing,
    annual: annualClosingSummary({ credit, todos }),
    answeredQuestions: answeredQuestions(answers),
  };
}
export type ClosingModel = NonNullable<ReturnType<typeof buildClosing>>;
