// 모은 자료(확장 + 올린 엑셀) → 본인 확인표 ReportModel. 계산은 모두 web/src/calc 를 쓰고 여기서는 모양만 바꾼다.
// 가짜 숫자는 넣지 않는다. 자료가 없어 못 구한 값은 0/빈 목록으로 두고 missing 에 이유를 남긴다(화면 맨 위에 보임).
// 근거 전표: calc 가 돌려준 근거 줄 id(lineId) → 분개장 줄. 줄 합이 화면 숫자와 같은 항목에만 붙인다.
import { linesOf } from "../calc/how";
import { incomingOf } from "./incoming";
import { chkRef } from "./format";
import type { Captures } from "../localstore";
import type { ProfitGapRow, Account, DeptPL, PlanFlow, SettledFlow, EvidenceLine, ExpectedItem, FlowItem, MonthFlow, CashDay, PaymentRequest, Payout, UnreadRequest, PlanNoRequest, RequestRow, PrevYearProject, PrevYear, Project, ReportModel, Team, TradeRow, Check, UnbookedRequest } from "./model";
import { inputsFromCaptures } from "../calc/fromCaptures";
import { payoutKeys, planPairIndex, planActualKeys } from "../payouts/keys";
import { FIX_NAMES, emptyFixes, isSeen, type CheckFixes } from "../calc/fixes";
import { payDetailKey, payDue, payIdOf, payLabel, payReg, payReqKey } from "../calc/payreq";
import { withPlanDirection } from "../calc/plandir";
import { runIntegrity } from "../calc/integrity";
import { entryLag, renderEntryLag } from "../calc/entrylag";
import { normalizeJournal, nowBookDate, normDate, projectCode, type JournalLine, type RawRow } from "../calc/journal";
import { planItems, planMonthOf } from "../calc/parts";
import { normalizeOpening } from "../calc/ledger";
import { job } from "../slowly";
import { taxName, startingCash, forecastWeeks, forecastMonths, onBizDays, type PlanItem, type CashEvent } from "../calc/cashflow";
import { receivables as calcReceivables, payables as calcPayables, withPriorSettled } from "../calc/receivables";
import { AR_DAYS, arId, expectedInflows, latePlanOutflows, openPlan, receivedGap, planSettlement, thisWeekFriday, type Book } from "../calc/inflow";
import { payDayFrom } from "../calc/bizday";
import { prev2YearJournal, prevYearJournal, carryForwardMatch } from "../calc/prev";
import { priorYearCaptures } from "../closing/prioryear";
import { runwayOf } from "../closing/cashshare";
import type { SoonCash } from "../closing/cashread";
import { loansAt } from "../closing/creditloans";
import { corpTaxNotInPlan } from "../closing/schedule";
import { CARD_USED, cardUses, recurringOutflows } from "../calc/recurring";
import { installments, planPrincipal, loanBooks, loanForecastRows, willRepay, type LoanDue, type LoanStates } from "../calc/loans";
import { salesTotal, byTrade, teamSales } from "../calc/sales";
import { isTeam, teamGp, teamProfit } from "../calc/teamprofit";
import { AP_LINES, inAny, inGroup, isCode } from "../calc/accounts";
import { dupKey, dupSig, duplicateVouchers } from "../calc/dupvouchers";
import { collectionHabits } from "../calc/collection";
import { bookOpeningByTrade, tradeStartRows, tradeStartCovers } from "../calc/openingtrade";
import { liabStartOf, requestPayTiming } from "../calc/paytiming";
import { payablesNotInPlan, payableEvidence } from "../calc/unplannedpay";
import { PREPAID_DAYS, prepaidAsks, prepayments } from "../calc/prepaid";
import { MINUS_DAYS, minusBalances, minusLines } from "../calc/minusbalance";
import { fridayManualOut, isTransfer, MANUAL_OUT_CAT, manualOutEvents, pastManualOut, type ManualOut } from "../calc/manualout";
import { bankTransfers, cashBanks, transferState } from "../calc/transfers";
import { isRough, projectFourWeeks } from "./derive";
import { monthlyPL, opProfit, plRows } from "../calc/profit";
import { parseProjects, projectResults, unbookedPending } from "../calc/projects";
import { APPROVAL_TEXT, isCeoRejected, isPaidApproval, oddPayApproval, payStage } from "../calc/approval";
import { goalRateOf, isGoalRate, teamIdOf } from "../calc/targets";
import { provisionalOf } from "../calc/provisional";
import { applyOldProjects, oldProjectRows } from "../calc/oldintranet";
import { budgetOutlook, projectVatRates } from "../calc/budget";
import { invoiceGap } from "../calc/invoicegap";
import { AUTO_ENDED, gapSummary, judgeGaps, NO_VOUCHER_DAYS, noVoucherKey, noVoucherSig, gapSeenKey, gapSig, gapTotals, GAP_CAUSES } from "../calc/profitgap";
import { fixTarget, fixValue, type FixLook } from "../calc/fixtext";
import { OLD_PAY_ANSWERS } from "../calc/oldaccrual";
import { INVOICE_ANSWERS, INVOICE_DAYS, INVOICE_DUE, invoiceSig, judgeInvoice, salesEnd, SHORT_RULES, type NotDue } from "../calc/unbilled";
import { amountSig, judgeRequest } from "../calc/requestjudge";
import { REOPENED, seenDone, type Judgement } from "../calc/judge";
import { CLUE_SUSPECT } from "../calc/gapclues";
import { cluesOf, gapOf, projectFacts, scopeOf } from "../calc/billed";
import { requestsVsPlan, requestsVsJournal, pastPlan, reconcileCheck, cashMoves as cashMovesAll } from "../calc/reconcile";
import { applySeen, AUTO_DONE, WATCHING, checkLevelRow, isCollectCheck, seenCols, seenName } from "./checkActs";
import { buildTradeIndex, resolveTrade, tradeCodeCheck } from "../calc/trades";
import { tradeHints, hintText, type HintAccount, type TradeHint } from "../calc/tradehints";
import { voucherOrder, groupByVoucher, linkPlanToJournal, linkStats, soleVoucherLines, tradeKey, voucherKey } from "../calc/keys";
import { adviseFrom, judgeBook, type Advice, type AdviceInput } from "../calc/advice";
import { repeatsCheck } from "./repeats";
import { attachEvidence, holdChecks } from "./checkEvidence";
import { heldBy, KIND_NAMES, receivedOn, sourceHolds, type SourceId } from "../calc/freshness";
import { tradeLinksFor } from "../calc/tradelinks";
import { bookedTo, netSince, prevYearPL, rollLines, statementRows, trialNets, trialTotals, withoutClosingTransfer } from "../calc/statement";
import { amt, cnt, parseLooseAmount, pctT, signedWonT, sumWithUnknown, wonT } from "../calc/money";
import { payProject } from "../calc/payments";
import { byDateId, addDays, addMonths, daysBetween, endOfMonth, lineId, monthOf, toIso, mdPad } from "../calc/util";
import type { CheckResult, Evidence } from "../calc/checks";
import { scorecard, scorecardHtml } from "../calc/scorecard";
import { clientRows, payeeProjects } from "./clients";
import { backlog, renderBacklog } from "../calc/backlog";
import { projectStages, requestsVsEvent, stageProjectsFromResults, stageRequestsFromRows } from "../calc/stages";
import { stagesView } from "../calc/stagesView";
import { breakeven, monthsFromPL, renderBreakeven } from "../calc/breakeven";
import { advanceHeld, usableCash } from "../calc/usable";
import { netOfGross } from "../calc/vat";
import { clientChange } from "../calc/clientchange";
import { cardByTeam } from "../calc/cardteam";
import { staffCost } from "../closing/staffcost";
import { teamRemain, teamYearEnd, type ReportOutlook } from "../calc/outlook";

export type { FixTable, FixSubject, FixOption, FixOptions, OwnData } from "./fromCalcTypes";
import type { FixOption, FixOptions, FixSubject, OwnData } from "./fromCalcTypes";

import { str, iso, isoM, rid, rows, isCash, isDeposit, planCashDays, reportMonthOf, toExpected } from "./fromCalcUtil";
import { cashMoveList, cashMovesIn, trialRecon, hintOptionsOf, tradeOptionsOf, forecastLinesOf } from "./fromCalcParts";
import { accountList, buildCostTable } from "../costs/table";

/** 일부만 받으면 판단을 보류하는 자료(calc/freshness.ts)와 그 수집 칸. */
const HOLD_SOURCES: [SourceId, string][] = [["book", "wehago_journal"], ["requests", "intranet_payments"], ["projects", "intranet_projects"]];
export { reportMonthOf };

// 본인 확인표(buildOwn)와 월간 보고(buildOwn focus month)는 같은 자료·같은 기준일로 두 번 계산된다(2026-12-04 사용자 「계산을 왜 되풀이」).
// 월간(focus)과 상관없는 계산(지급요청↔자금계획·장부, 고정 지출, 정합성, 중복 전표, 잇는 키, 입력 지연)은 받은 자료·직접 정한 것·오늘·기준일·해가 같으면 한 번만 하고 함께 쓴다.
// 함께 쓰는 결과는 얼려(겉과 그 안 배열·객체 한 겹) 누가 고치면 바로 드러나게 한다.
// 직접 정한 것(fixes)은 다시 읽으면 내용이 같아도 새 객체가 되므로 내용(글)으로 견준다.
// 저장할 때마다 처음부터 다시 세지 않게, 계산마다 그 계산이 읽는 값만 열쇠에 넣는다(2026-12-28 느림 고침): 확인함·계산서 답은 표시일 뿐이라 장부 계산을 바꾸지 않는다.
const reuseMemo = new WeakMap<object, Map<string, Map<string, unknown>>>();
function freeze2<T>(v: T): T {
  if (v && typeof v === "object" && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const x of Object.values(v as object)) if (x && typeof x === "object" && !Object.isFrozen(x)) Object.freeze(x);
  }
  return v;
}
/** 이름마다 열쇠가 다른 결과 셋까지 둔다(지금·지난주·지난달). 더 오래된 것은 버린다. */
function reuseFor(raw: object, reads: readonly unknown[]): <T>(name: string, fn: () => T) => T {
  const byName = reuseMemo.get(raw) ?? new Map<string, Map<string, unknown>>(), k = JSON.stringify(reads);
  reuseMemo.set(raw, byName);
  return <T,>(name: string, fn: () => T): T => {
    const byKey = byName.get(name) ?? new Map<string, unknown>();
    byName.set(name, byKey);
    if (!byKey.has(k)) {
      const v = freeze2(fn());
      if (byKey.size >= 3) byKey.delete(byKey.keys().next().value!);
      byKey.set(k, v);
    }
    return byKey.get(k) as T;
  };
}

/** opts.focus: "month" 이면 월간 보고용 — 이번 달 매출·이익·팀·들고 남을 모두 reportMonthOf(기준일) 한 달로 맞춘다.
 *  기본(본인 확인표·주간)은 이번 달 매출·이익과 지난달 들고 남. */
/** targets: 팀(부서) id → 그해 매출 목표(원), "<id>:rate" → 목표 수익률(팀 총이익률 %). 본인이 넣는 값. 대표 보고는 연 목표 대비만(사용자 2026-12-02). */
/** accounts: 거래처 계좌(본인 버킷 accounts/accounts.json). 있으면 지급 요청 거래처 잇기 점검에 「후보(계좌 일치)」를 붙인다. 없으면 예전과 같다. */
/** until: 지난 보고 보기(월간 지난 달 등) — 그 날까지만 장부로 센다. 오늘 이후 자료(자금계획)로만 낼 수 있는 앞날 숫자는 비운다(model.past). */
type OwnOpts = { minCash: number | null; focus?: "month"; targets?: Record<string, number>;
  /** 해 → 팀 목표. 보고(장부)의 해 것을 쓴다: 1월에 여는 작년 달 보고·올해 장부가 아직 없을 때는 작년 목표(코덱스 검토 보고 M03, 연도 넘어갈 때 점검 #24). 없으면 targets 그대로. */
  targetsByYear?: Record<string, Record<string, number>>; fixes?: CheckFixes; corpTax?: CashEvent[]; outlooks?: ReportOutlook[] | null; until?: string; loanDue?: LoanDue | null; loanState?: LoanStates | null; accounts?: HintAccount[] | null; manualOut?: ManualOut[] | null };
// 1월에 여는 12월(또는 그 앞 달) 월간 보고(사용자 2026-12-04): 확장은 1월부터 올해 분개장만 모으므로 그 달 숫자는
// 「작년 분개장」·「작년 말 시산표」로 센다(closing/prioryear.ts 와 같은 자료). 지금 보고면 앞날 숫자(금요일 출금·6개월·차입금 등)는 지금 장부로.
const NOW_KEYS = ["asOf", "minCash", "payouts", "fourWeeks", "overdue", "sixMonths", "unbooked", "expectedAll", "loans", "planUntil", "forecastLines",
  "unplannedRequests", "unreadRequests", "unplannedPayables", "requests", "planNoRequest", "arTotal", "checks", "advice", "judged", "holds", "accounts", "planChanges", "collection", "clients", "incoming", "usable", "fixedAvg", "invoiceGap"] as const;
/** 보고 모델을 한 번에 만든다. 화면이 뒤에서 만들 때는 buildOwnParts 를 job(slowly.ts)으로 나눠 돌린다(같은 계산). */
export const buildOwn = (raw: Captures, today: string, opts: OwnOpts = { minCash: null }): OwnData | null => job(buildOwnParts(raw, today, opts)).now();
export function* buildOwnParts(raw: Captures, today: string, opts: OwnOpts = { minCash: null }): Generator<void, OwnData | null, void> {
  const cur = yield* buildOwnYear(raw, today, opts);
  if (opts.focus !== "month") return cur;
  const nowYear = (cur?.model.past?.latest ?? cur?.model.asOf ?? iso(today)).slice(0, 4);
  const target = opts.until ? opts.until.slice(0, 6) : cur ? cur.model.monthSales.month.replace("-", "") : reportMonthOf(today);
  if (target.slice(0, 4) >= nowYear) return cur;
  // 작년 분개장이 그 해(바로 작년) 것일 때만 다시 센다. 아니면 지난 보고는 0원 대신 자료 없음(검토 2026-12-04).
  const py = String(+nowYear - 1), pc = target.slice(0, 4) === py ? priorYearCaptures(raw) : null;
  const inPy = !!pc && Object.values(pc.wehago_journal?.parts ?? {}).some((p) => (p.rows as RawRow[]).some((r) => normDate(r.da_date)?.startsWith(py)));   // 장부 정리는 한 번만(여기선 날짜만 봄)
  // 작년 달 보고인데 작년 분개장이 없으면 0원 보고 대신 자료 없음(지금 보고도 같게, 코덱스 검토 보고 H04).
  if (!pc || !inPy) return null;
  const pm = yield* buildOwnYear(pc, today, { ...opts, until: opts.until ?? endOfMonth(target) });
  if (!pm || opts.until || !cur) return pm ?? cur;   // 지난 달을 고름(또는 올해 분개장이 아직 없음): 그 달 보고 그대로
  // 앞날 숫자는 본인 확인표와 같은 올해 모델에서(월간 모델은 해가 보고 달의 해라 작년 분개장을 못 읽는다).
  const now = (yield* buildOwnYear(raw, today, { ...opts, focus: undefined })) ?? cur;
  const model = { ...pm.model } as Record<string, unknown>;
  for (const k of NOW_KEYS) { if (k in now.model) model[k] = (now.model as unknown as Record<string, unknown>)[k]; else delete model[k]; }
  // 계산서 미발행은 첫 화면과 같게 지금 장부로 센다(calc/unbilled.ts). 매출은 보고 달 그대로.
  model.monthSales = { ...pm.model.monthSales, invoicesDue: now.model.monthSales.invoicesDue, invoicesOther: now.model.monthSales.invoicesOther };
  const ny = +target.slice(0, 4) + 1;   // 12월 보고의 「내년」 = 보고 달 다음 해 1~6월
  // 날짜별 잔액: 보고 달까지는 작년 장부, 그 뒤는 지금 모델.
  const pmEnd = pm.model.cashDays.at(-1)?.date ?? "";
  model.cashDays = [...pm.model.cashDays, ...now.model.cashDays.filter((d) => d.date > pmEnd)];
  model.nextYear = now.model.sixMonths.filter((f) => f.month >= `${ny}-01` && f.month <= `${ny}-06`);
  // 프로젝트 차이도 지금 판정을 붙인다(금액은 보고 달 그대로): 끝낸 것을 다시 세지 않게.
  const nowGap = new Map((now.model.profitGap?.rows ?? []).map((r) => [r.code, r]));
  if (pm.model.profitGap) model.profitGap = { ...pm.model.profitGap, rows: pm.model.profitGap.rows.map((r) => { const n = nowGap.get(r.code); return n?.v ? { ...r, v: n.v, sig: n.sig } : r; }) };
  delete model.past;
  const m = model as unknown as ReportModel;
  m.evidence = { ...now.model.evidence, ...pm.model.evidence };
  m.extra = { ...pm.model.extra, ...(now.model.extra?.entryLag ? { entryLag: now.model.extra.entryLag } : {}) };
  return { model: m, missing: [...new Set([...now.missing, ...pm.missing])], fixOptions: now.fixOptions, seenNow: now.seenNow, settledNow: now.settledNow };
}

/** yield = 여기서 쉬어도 되는 곳(묶음 사이). */
function* buildOwnYear(raw: Captures, today: string, opts: OwnOpts = { minCash: null }): Generator<void, OwnData | null, void> {
  const fx = opts.fixes ?? emptyFixes();
  const c = withPlanDirection(raw);   // 자금계획 상세에 입금·지급(자금항목 코드로)
  const missing: string[] = [];
  const inp = inputsFromCaptures(c, fx);
  yield;
  const j = normalizeJournal(inp.journalRows);
  // 마감이 끝난 해(1월에 다시 세는 작년 보고)는 12/31 마감 대체 전표가 손익을 0 으로 지운다 → 뺀다. 올해엔 없어 그대로.
  const bookLines = withoutClosingTransfer(j.lines);
  // 장부일: 분개장 마지막 날, 시산표 기준일이 더 늦으면(그 사이 전표 없음) 그 날. 오늘·받은 날보다 뒤는 쓰지 않는다.
  const nowBook = nowBookDate(bookLines, inp.trial?.asOf, today, { book: inp.bookDay, trial: inp.trial?.day });
  if (!nowBook) return null;
  // 지난 보고(until, 지난 달 말일): 지금 장부일보다 앞이면 그 날을 기준일로 센다(그 날 전표가 없어도 그 날).
  // 그때 자금계획은 남아 있지 않아 앞날(6개월·내년) 숫자는 다시 낼 수 없다(model.past).
  // 작년 달(1월에 여는 작년 보고 등)은 작년 장부가 끝났어도 지난 보고다: 지금 자금계획으로 그때 앞날을 낼 수 없다.
  const past = !!opts.until && (opts.until < nowBook || opts.until.slice(0, 4) < today.slice(0, 4));
  const asOf = past ? opts.until! : nowBook;
  // 지난 보고는 그 날까지 전표만 센다(그 뒤 전표는 시산표에서 잔액을 거꾸로 낼 때만 bookLines 로).
  const lines = past ? bookLines.filter((l) => l.date <= asOf) : bookLines;
  const curMonth = monthOf(asOf);
  const thisMonth = opts.focus === "month" ? reportMonthOf(asOf) : curMonth;
  const lastMonthM = opts.focus === "month" ? thisMonth : addMonths(curMonth, -1);
  const year = thisMonth.slice(0, 4);
  const monthDone = (mo: string) => endOfMonth(mo) <= asOf;
  // 손익 끝 날: 장부에 넣은 그해 전표 전부(기준일 뒤 날짜로 미리 넣은 것도, 사용자 카드 2026-12-17 「대표 보고도 전표 전부로」, calc/statement bookedTo).
  // 지난 보고는 그 날까지. 통장 잔액·앞으로의 예상·「작년 같은 기간」은 기준일(asOf) 그대로.
  const plEnd = past ? asOf : bookedTo(lines, asOf);
  const toInMonth = endOfMonth(thisMonth) < plEnd ? endOfMonth(thisMonth) : plEnd;
  const yearStart = `${year}0101`;
  // 팀 목표는 이 보고의 해 것(오늘의 해가 아님, 연도 넘어갈 때 점검 #24).
  const targets = opts.targetsByYear ? opts.targetsByYear[year] ?? {} : opts.targets;
  // 「올해 누계」 끝날: 월간 보고는 보고하는 달 말일까지(이익 표와 같은 기간). 그 뒤 전표(예: 12/1 매출)는 다음 달 보고에.
  // 본인 확인표·주간은 장부일까지. 예전엔 월간 근거 표(거래처·계정·팀)만 장부일까지 세어 이익 표와 어긋났음(2026-12-01).
  const ytdEnd = opts.focus === "month" ? toInMonth : plEnd;
  // 「작년 같은 기간」·시산표 대조의 날: 달력 날짜(기준일). 월간은 보고하는 달 말일.
  const sameEnd = opts.focus === "month" ? toInMonth : asOf;

  // 근거 줄 표
  const byId = new Map(lines.map((l) => [lineId(l), l]));   // 작년 분개장을 읽은 뒤 작년 줄도 더한다(작년 프로젝트 근거)
  const evidence: Record<string, EvidenceLine[]> = {};
  const ev = (ref: string, ids: string[]) => {
    const ls = ids.map((id) => byId.get(id)).filter((l): l is JournalLine => !!l);
    if (!ls.length) return;
    evidence[ref] = ls.sort(voucherOrder).map((l) => ({
      date: iso(l.date), no: l.voucher, account: `${l.account} ${l.accountName}`.trim(), client: l.tradeName, memo: l.remark,
      amount: l.debit - l.credit,
    }));
  };
  // 근거 금액 방향을 그 숫자 방향으로(매출은 대변−차변 등)
  const evSigned = (ref: string, ids: string[], sign: 1 | -1) => {
    ev(ref, ids);
    if (sign === -1 && evidence[ref]) evidence[ref] = evidence[ref]!.map((x) => ({ ...x, amount: -x.amount + 0 }));
  };

  yield;
  // ── 자료 ──
  // 작년 분개장(있을 때만): 작년 미수의 발생일, 해를 넘긴 프로젝트의 매출·원가, 거래처별 기초 잔액에만 쓴다. 올해 잔액·손익에는 넣지 않는다.
  const prev = prevYearJournal(inp.prevJournalRows ?? null, +year);
  // 재작년 분개장: 나란히 견주는 숫자(재작년 손익·프로젝트)와, 세 해에 걸친 프로젝트의 장부 매출·원가·선수금·선급금에 쓴다(사용자 카드 2026-12-28). 작년과 같은 점검을 거친 줄만, 점검 줄은 따로 내지 않는다.
  const prev2 = prev2YearJournal(inp.prev2JournalRows, prev, +year);
  // 앞선 해 줄은 마감 대체 전표를 뺀 lines 를 쓴다. raw(전표 전부)는 초기이월과 맞추는 bookOpeningByTrade 에만 준다.
  // 앞선 해 줄을 이어 붙이는 곳은 여기 하나다(threeYears.test.ts 가 지킨다). 쓰는 자리는 뜻에 맞는 목록을 고른다.
  //   allYears  = 재작년 + 작년 + 올해: 프로젝트·행사 하나의 몫을 처음부터 세는 자리(매출·원가·선수금·선급금·부가세 비율·진행 단계).
  //   bothYears = 작년 + 올해: 요청·계획·전표를 서로 짝짓거나 요즘 습관을 보는 자리(재작년의 같은 금액 줄은 후보만 늘린다).
  const older = [...(prev2.lines ?? []), ...(prev.lines ?? [])];
  const allYears = [...older, ...lines];
  const bothYears = [...(prev.lines ?? []), ...lines];
  // 장부·지급요청을 잇는 값(거래처·프로젝트·지급요청일·짝)에만 달린 계산. 확인함·계산서 답 등을 읽는 계산은 아래 seen 쪽에 둔다.
  const linked = [today, asOf, year, past, fx.trades, fx.projects, fx.payDates, fx.planPairs, fx.vouchers];
  const reuse = reuseFor(raw, linked), reuseSeen = reuseFor(raw, [linked, fx.seen]);
  // 바깥 값(팀 목표·법인세 일정·차입금 만기·직접 넣은 출금)에 달린 예산·자금 전망은 그 값까지 같을 때만 함께 쓴다.
  const outside = [targets ?? null, opts.corpTax ?? null, opts.loanDue ?? null, opts.loanState ?? null, opts.manualOut ?? null, fx.oldPays];   // 묵은 미지급 답도 예상 출금을 바꾼다
  const reuseOut = reuseFor(raw, [linked, outside]), reuseOutSeen = reuseFor(raw, [linked, outside, fx.seen]);
  // 초기이월에 거래처 칸이 없으면 작년 원장의 거래처별 순증감으로 나눈다(합이 초기이월과 같을 때만, calc/openingtrade.ts).
  // 지난 기간을 날짜로 잘라 보는 계산(지난달 들고 남·계획 대비 실제·지급 요청 출금 찾기·전표 보기)은 작년 분개장 줄도 함께 본다:
  // 1월의 「지난달」은 작년 12월이고, 12월에 낸 요청·12월 계획은 작년 장부에 있다(연도 넘어갈 때 점검 4번). 잔액·올해 손익에는 쓰지 않는다.
  for (const l of older) byId.set(lineId(l), l);   // 근거 줄 표에 앞선 해 줄도(지난달 들고 남·작년 프로젝트 근거)
  const prevSpan = prev.lines?.filter((l) => l.date < yearStart) ?? [];
  const span = prevSpan.length ? [...prevSpan, ...lines] : lines;
  const bookSpan = prevSpan.length ? [...prevSpan, ...bookLines] : bookLines;   // 지난 날 잔액을 시산표에서 거꾸로 낼 때(1월의 12월 날들)
  const openingRaw = inp.openingAllRows ?? [];
  const openingSplit = bookOpeningByTrade(inp, prev.raw);
  const openingAll = openingSplit.rows;
  const opening = inp.opening ? normalizeOpening(inp.opening.rows).entries : [];
  if (!inp.opening) missing.push("거래처별초기이월이 없어 작년에서 넘어온 미수·현금을 알 수 없습니다.");
  // 선급금 한 번만 세기(prepaid.ts): 한 번 계산해 요청↔장부 맞추기·남은 예산이 함께 쓴다.
  const pre = reuse("prepaid", () => prepayments(allYears, asOf));
  const book: Book = { lines, openingRows: openingAll.length ? openingAll : null, prevLines: prev.lines, tradeChain: inp.tradeChain, bookDay: inp.bookDay, planDay: inp.planDay };
  // 장부가 자금계획보다 나중에 받은 것이면 그 사이 끝난 줄을 뺀다(inflow.ts openPlan). 지난 보고는 앞날 숫자를 내지 않아 그대로.
  // 끝난 줄 판정은 받은 계획 전체로 한 번만 하고 앞날 줄·지난 입금·지난 지급이 함께 쓴다(다시 판정하면 한 지급을 두 번 씀).
  yield;
  const planAll = planItems(c), planSettle = reuse("planSettle", () => planSettlement(planAll.items, book, asOf)), planDone = planSettle.done, plan = past ? planAll : { ...planAll, items: openPlan(planAll.items, asOf, book, planSettle) };
  const dayGap = past ? null : receivedGap(inp.bookDay, inp.planDay);
  if (dayGap) missing.push(dayGap);
  if (!plan.items.length) missing.push("자금계획이 없어 앞으로의 입금·출금 예정을 알 수 없습니다.");
  if (plan.unreadable) missing.push(`자금계획 ${cnt(plan.unreadable)}행을 읽지 못했습니다.`);
  const projRows = inp.projectRows ?? [], payRows = inp.paymentRows ?? [], loanRows = inp.loanRows ?? [];
  const projects = parseProjects(projRows).items;
  const projRef = projects.map((p) => ({ code: p.code, proNum: p.proNum }));
  // 거래처 연결: 저절로 이은 것 + 본인이 이은 것(calc/tradelinks.ts 한 곳). 아래 계산은 모두 이것을 쓴다(fx.trades 는 「직접 정한 것」 표에만).
  const tradeLinks = reuse("tradeLinks", () => tradeLinksFor({ payments: payRows, projects: projRef, lines, prevLines: prev.lines, plan: planAll.items, links: fx.trades, year: +year }));
  const rvp = reuse("rvp", () => requestsVsPlan(payRows, plan.items, lines, projRef, { links: tradeLinks.links, pairs: fx.planPairs }, prev.lines));
  const planOfReq = new Map(rvp.matched.map((m) => [m.payId, m.planId]));
  const projByCode = new Map(projects.map((p) => [p.code, p]));
  // 손익·프로젝트는 인트라넷 팀장 승인까지 끝난 프로젝트만(사용자 2026-12-02). 인트라넷에 없는(예전·장부만) 프로젝트는 그대로 둔다. 자금 예상은 바꾸지 않는다.
  const leadOk = (code: string) => projByCode.get(code)?.leadApproved ?? true;
  if (!projRows.length) missing.push("인트라넷 프로젝트가 없어 예산·팀을 알 수 없습니다.");

  yield;
  // ── 자금 ──
  const start = startingCash(inp.trial?.rows ?? null, inp.trial?.asOf ?? null, bookLines, asOf);
  if (start.balance === null) missing.push(`오늘 잔액을 알 수 없습니다: ${start.reason ?? ""} (잔액 항목은 0에서 시작한 증감입니다)`);
  // 예상 정확도 채점용: 지금 장부로 센 최근 60일 날마다 끝 잔액(시산표 + 그 뒤 전표, 오늘 잔액과 같은 계산).
  const cashAt = start.balance === null || past ? null : reuse("cashAt", () => {
    const out: Record<string, number> = {};
    // startingCash 와 같은 셈(시산표 + 그 뒤 전표, 앞 날은 거꾸로)을 날마다 장부를 다시 훑지 않고: 시산표 날과 그날의 「뒤 증감」 차이.
    const at = start.trialAsOf!, after = netSince(bookSpan, at > asOf ? at : asOf, isCash);
    for (let i = 60; i >= 1; i--) { const d = addDays(asOf, -i); out[iso(d)] = start.trialCash! + after(at) - after(d); }
    out[iso(asOf)] = start.balance!;
    return out;
  });
  const accounts: Account[] = [];
  if (start.balance !== null && inp.trial) {
    // 계좌마다 시산표 잔액 + 기준일 사이 전표(startingCash 와 같은 trialNets·rollLines). 잔액을 안 때만 오므로 못 읽은 계좌는 없다.
    const roll = rollLines(bookLines, start.trialAsOf!, asOf, isCash);
    for (const [code, t] of trialNets(inp.trial.rows, { keep: isCash })) {
      const balance = (t.net ?? 0) + roll.sign * roll.lines.filter((l) => l.account === code).reduce((s, l) => s + l.debit - l.credit, 0);
      accounts.push({ id: rid(code), bank: "", name: t.name || code, balance });
    }
  }

  const ar = reuse("ar", () => calcReceivables(lines, book.openingRows, asOf, prev.lines));
  // 자금계획에 없는 미수의 예상 입금일: 거래처별 실제 입금 습관(지난 1년 다 받은 매출)으로(사용자 결정 2026-11-30: 오차 줄이기).
  const inflow = reuse("inflow", () => {
    // 1월엔 올해 다 받은 매출이 거의 없다: 작년에 다 받은 매출도 함께(작년 초 거래처별 미수를 알 때만. 모르면 작년 초 잔액 입금이 작년 매출을 지운 것으로 잘못 잡힘).
    const prior = prev.lines && inp.prevOpening?.byTrade.size && tradeStartCovers(inp.prevOpening.rows, inp.prevOpening.byTrade, (a) => inGroup(a, "receivable")) ? calcReceivables(prev.lines, tradeStartRows(inp.prevOpening.byTrade), `${+year - 1}1231`).trades : null;
    const { habits: habitAll, companyDays } = collectionHabits(withPriorSettled(ar.trades, prior), addDays(asOf, -365));
    return expectedInflows({ plan: plan.items, receivables: ar, asOf, done: planDone, habits: {
      byTrade: new Map(habitAll.map((h) => [tradeKey(h.tradeCode), { avgDays: h.avgDays, maxDays: h.maxDays, count: h.count }])),
      companyDays,
    } });
  });
  // 자금계획에 입금 예정일이 잡힌 미수는 60일을 넘겨도 늦은 미수로 묻지 않는다(judgeAging). 짝은 예상 입금과 같은 것(inflow.planned).
  const arPlanned = ar.trades.map((t) => ({ ...t, open: t.open.map((o, i) => ({ ...o, plan: inflow.planned.get(arId(t.tradeCode, i)) ?? null })) }));
  if (inflow.stale.length) missing.push(`자금계획에 없는 미수 ${cnt(inflow.stale.length)}건(${wonT(inflow.stale.reduce((a, x) => a + x.amount, 0))})은 그 거래처가 지금까지 받은 것보다 더 밀려 예상 입금에 반영하지 않았습니다: ${inflow.stale.slice(0, 3).map((x) => `${x.tradeName} ${x.days}일`).join(", ")}${inflow.stale.length > 3 ? ` 외 ${cnt(inflow.stale.length - 3)}건` : ""}`);
  yield;
  const { res, oldCheck } = reuse("res", () => {
    const res = projectResults(lines, projects, payRows, asOf, prev.lines, tradeLinks.links, plEnd, pre, prev2.lines);   // 손익 숫자는 넣은 전표 전부, whole·요청 맞추기·선급금은 asOf
    return { res, oldCheck: applyOldProjects(res, oldProjectRows(c), projects, lines, prev.lines, prev2.lines) };   // 3월 이전 프로젝트 계획(예전 인트라넷)
  });
  // 남은 예산의 부가세: 그 프로젝트(코드)의 실제 매입 부가세 비율(앞선 해 원가 전표도 포함).
  // 지급요청일 없는 요청의 예상 지급일: 장부에서 이어진 요청(프로젝트 코드 + 금액)이 등록 뒤 실제로 나가기까지 걸린 날(파트너별 중앙값).
  const paidLines = reuse("paidLines", () => bothYears.filter((l) => l.date <= asOf));
  // 그 줄 첫날 앞 거래처별 미지급(작년 줄이 있으면 작년 초). 모르면 null.
  const liabStart = reuse("liabStart", () => liabStartOf(book.openingRows, prev.lines, inp.prevOpening));
  const timing = reuse("timing", () => requestPayTiming(res.matched, paidLines, liabStart));
  const eventOf = new Map(projects.filter((p) => p.eventDate).map((p) => [p.code, p.eventDate!]));   // 프로젝트 코드 → 행사일(끝나는 날): 요청 등록 시점
  // 자금계획 지급 줄과 짝지은 요청(covered)은 자금계획 쪽에서 이미 나갈 금액으로 세므로 요청분 예상 지급에서 뺀다(두 번 세던 것, 실제 3건).
  // 예산 = max(실행가, 사전견적 × 원가율). 원가율의 팀 목표 수익률은 프로젝트 › 팀 목표의 "<팀 id>:rate"(팀 id = d<부서 코드>).
  const teamGoalRate = (code: string) => goalRateOf(targets, code);
  const budget = reuseOut("budget", () => budgetOutlook(res, projects, asOf, { vat: projectVatRates(allYears), timing, covered: rvp.matched.map((m) => m.payId), goalRate: teamGoalRate }));
  const bRow = new Map(budget.projects.map((b) => [b.code, b]));
  // 계산서 안 낸 매출(견적 − 장부 매출)은 자금 전망에 넣지 않는다(사용자 2026-12-04: 확정에도 예상에도 넣지 말 것).
  // 예정일이 지났는데 자금계획에 남은 지급 → 이번 주 예상 출금(사용자 결정). 장부에서 이미 낸 것으로 확인되면 뺀다.
  // 금요일 출금일 = 오늘부터 첫 지급일(금요일 당일이면 그날, 사용자 카드 2026-12-17 — 대량이체와 같은 payDayFrom). 지난 보고는 그 기준일 다음 지급일.
  const payDate = past ? thisWeekFriday(asOf) : payDayFrom(today > asOf ? today : asOf);
  const lateOut = reuse("lateOut", () => latePlanOutflows(plan.items, asOf, planDone, payDate));
  // 자금계획 줄이 전망에서 나가는 날: 예정일이 지난 줄은 전망이 옮겨 센 날(lateOut, 이번 금요일).
  const lateOn = new Map(lateOut.events.map((e) => [e.planId, e.date])), planOutOn = (p: PlanItem) => lateOn.get(p.id) ?? p.date;
  const paidLate = new Set(lateOut.paid), openOuts = plan.items.filter((p) => p.direction === "out" && !paidLate.has(p.id));   // 자금계획 출금 가운데 장부에서 이미 나간 줄은 빼고
  // 자금계획에 없는 매달 꼭 나갈 돈(카드 대금·급여·임차료 등) → 직전 달·작년 같은 달·안 낸 카드 대금·평균 중 맞는 근거로 예상 출금(사용자 결정 2026-11-30). 확정 잔액에는 넣지 않는다.
  // 위하고 카드 목록 읽기 한 번(cardUses): 예상 카드 대금과 경영 살핌 반복 카드 결제가 함께 씀.
  const cardsAll = reuse("cardsAll", () => (inp.cardRows ? cardUses(inp.cardRows, null, asOf) : null));   // 상태를 가리지 않은 전부: 중복 의심 전표가 취소 줄까지 본다
  const cards = reuse("cards", () => cardsAll?.filter((u) => CARD_USED.has(u.state)) ?? null);
  yield;
  const recurring = reuseFor(raw, [linked, fx.oldPays])("recurring", () => recurringOutflows(lines, plan.items, asOf, endOfMonth(addMonths(monthOf(addDays(asOf, 1)), 5)), prev.lines ?? [], book.openingRows, cards, fx.oldPays));
  if (inp.cardNotCompany) missing.push("받은 위하고 신용카드 목록이 카드사 목록이 아니어서 쓰지 않았습니다. 자료 수집에서 다시 받아 주세요");
  else if (!inp.cardRows) missing.push("위하고 신용카드(카드사 매입) 목록이 없어 장부에 아직 안 들어간 카드 사용은 예상 카드 대금에 넣지 못했습니다");
  else if (recurring.cardPending?.unlinked.count) missing.push(`장부에 아직 없는 카드 사용 ${cnt(recurring.cardPending.unlinked.count)}건(${wonT(recurring.cardPending.unlinked.amount)})은 카드 거래처코드가 장부의 카드 거래처와 이어지지 않아 예상 카드 대금에 넣지 못했습니다`);
  { const irr = recurring.items.flatMap((i) => i.cardIrregular.map((t) => `${i.key.slice(5)} ${t}`)); if (irr.length) missing.push(`카드 ${irr.join(", ")}는 최근 두 달 사용액보다 결제액이 훨씬 많아(선결제 등) 다음 카드 대금에 반영하지 않았습니다`); }
  if (recurring.unkeyedPlan.length) missing.push(`거래처코드가 없는 자금계획 지급 ${cnt(recurring.unkeyedPlan.length)}건은 매달 나가는 고정 출금(거래처 없는 급여 등)과 이을 열쇠가 없어 둘 다 예상에 넣었습니다. 같은 돈이면 위하고 자금계획 줄에 거래처를 넣어 주세요`);
  // 법인세·지방소득세·중간예납(결산 칸 closing/schedule.ts 가 연말 어림으로 만든 것, 이미 낸 것 빼고).
  // 법인세 환급(받을 돈)은 받는 날을 몰라 넣지 않고 빠진 것으로 알린다(closing/schedule.ts).
  // 자금계획에 이미 있는 법인세 납부는 일정에서 뺀다(전망에 두 번 넣지 않음). 이미 낸 계획 줄(planDone)은 견주지 않는다.
  const planLinks = reuse("planLinks", () => linkPlanToJournal(plan.items, lines, prev.lines));
  const linesOfVoucher = groupByVoucher(bothYears), linkOf = new Map(planLinks.map((l) => [l.planId, l]));
  const originsOf = (id: string) => { const l = linkOf.get(id)!; return l.status === "하나" || l.status === "여럿" ? l.vouchers.map((v) => linesOfVoucher.get(v) ?? []) : []; };   // 금액까지 맞은 원전표만(같은 날·거래처·금액이면 여럿)
  const originOf = (id: string) => originsOf(id)[0] ?? [];
  const { events: corpTaxEv, planIds: corpPlanIds } = corpTaxNotInPlan((opts.corpTax ?? []).filter((e) => e.date > asOf && e.direction !== "in"), plan.items.filter((p) => !planDone.has(p.id)), planLinks, bothYears);
  for (const e of (opts.corpTax ?? []).filter((x) => x.date > asOf && x.direction === "in")) missing.push(`${e.label} ${wonT(e.amount)}은 받는 날을 몰라 자금 전망에 넣지 않았습니다`);
  // 차입금: 잔액·상환·이자는 장부(차입금 계정 × 거래처코드), 만기는 사이트 입력값 → 차입금현황 순(calc/loans.ts).
  const lb = reuseOut("lb", () => loanBooks({ lines, prevLines: prev.lines, openingRows: openingAll, loanRows, asOf, dueInput: opts.loanDue, stateInput: opts.loanState }));
  const sixTo = endOfMonth(addMonths(monthOf(addDays(asOf, 1)), 5));
  // 분할 상환: 장부의 상환 패턴(매달 이어진 원금 상환)으로 앞으로의 원금 상환을 예상 출금에 넣는다(확정 잔액에는 넣지 않음).
  // 자금계획 줄 가운데 장부 잔액에 아직 남은 원금: 원전표의 차입금 차변(이자 제외). 전표가 기준일까지 들어갔으면 잔액에서 이미 빠져 0, 원전표를 모르면 null.
  const loanPrincipal = (p: PlanItem, trade: string) => { const v = originOf(p.id); return v.length ? planPrincipal(p.amount, v.filter((l) => l.date > asOf), trade) : null; };
  // 자금계획은 전망에서 실제로 나가는 날로 넘긴다: 예정일이 지난 줄은 옮겨 센 날(planOutOn), 장부에서 이미 나간 줄은 뺀 것(openOuts).
  const loanPlan = openOuts.map((p) => ({ ...p, date: planOutOn(p), planned: p.date }));
  const loanPay = installments(lb.loans, loanPlan, asOf, sixTo, loanPrincipal).map((x) => ({ ...x, events: onBizDays(x.events) })), loanFc = loanForecastRows(lb.loans, loanPlan, asOf, loanPrincipal);
  for (const b of loanFc.noDue) missing.push(`${b.name} 차입금 ${wonT(b.balance)}은 만기일을 알 수 없습니다. 연장된다고 보고 상환을 자금 전망에 넣지 않았습니다(만기에 갚을 차입금이면 자금 화면의 차입금 표에서 「만기 상환 예정」과 상환일을 넣으세요)`);
  for (const b of lb.loans) if (b.due && b.due <= asOf && b.balance > 0 && !loanFc.planned.has(b.key) && !loanPay.some((x) => x.key === b.key))
    missing.push(willRepay(b) ? `${b.name} 차입금 ${wonT(b.balance)}은 상환 예정일(${iso(b.due)})이 지났는데 장부에 잔액이 남아 있어 자금 전망에 상환을 넣지 못했습니다. 상환 전표를 확인하거나 자금 화면의 차입금 표에 새 상환일을 넣으세요` : `${b.name} 차입금 ${wonT(b.balance)}은 만기(${iso(b.due)})가 지났는데 장부에 잔액이 남아 있습니다${b.interestAfterDue ? `(${iso(b.interestAfterDue)}까지 이자 납부 중)` : ""}. 연장된다고 보고 상환을 자금 전망에 넣지 않았습니다. 새 만기일(갚을 차입금이면 「만기 상환 예정」과 상환일)을 자금 화면의 차입금 표에 넣으세요`);
  if (Math.abs(lb.noTrade) >= 0.5) missing.push(`차입금 계정 잔액 ${wonT(lb.noTrade)}은 거래처코드가 없어 차입처별로 나누지 못했습니다`);
  const expectedEv: CashEvent[] = onBizDays([...budget.events, ...inflow.events, ...lateOut.events, ...recurring.events, ...corpTaxEv, ...loanPay.flatMap((x) => x.events), ...manualOutEvents(opts.manualOut ?? [], asOf)]);
  yield;
  const mf = reuseOut("mf", () => forecastMonths({ start, plan: plan.items, extra: [], loans: loanFc.rows, lines, opening, openingRows: book.openingRows, expected: expectedEv, prevLines: prev.lines ?? [] }));
  // 4주 전망: 세금(끝난 기간 부가세·원천세 등 + 기간 중 쌓인 것)·차입금 만기도 확실한 예상으로(사용자 2026-12-04 「넣어」). 6달 계산의 결과를 그대로 씀.
  // 이번 금요일 직접 넣은 출금은 금요일 출금(payouts)으로 센다: 4주 전망의 예상에서는 빼 두 번 빠지지 않게(6달 전망은 그대로 예상).
  const friManual = fridayManualOut(opts.manualOut ?? [], payDate, asOf), friManualIds = new Set(friManual.map((x) => `manual:${x.id}`));
  const allExpected = [...expectedEv, ...mf.added, ...mf.taxExpected];
  const fw = reuseOut("fw", () => forecastWeeks({ asOf, expected: allExpected.filter((e) => !friManualIds.has(e.id)) }));

  // 지급 요청 ↔ 자금계획
  const payById = new Map(payRows.map((r) => [payIdOf(r), r]));
  // 요청 id(pay:q<quo_num>) → 화면에 보이는 목록 번호. 지금 자료에 없으면 id 뒷부분.
  const noOf = (payId: string) => str(payById.get(payId)?.번호) || payId.replace(/^pay:/, "");
  const noByRid = new Map([...payById].map(([id, r]) => [rid(id), str(r.번호)]));
  const withDetail = new Set<string>();   // 상세가 들어온 요청(화면 id)
  // 금액은 못 읽으면 null(0으로 채우지 않음, 사용자 카드 Q3 2026-12-23). 자금계획·금요일 출금에 쓰는 요청(toRequest)은 금액을 읽은 것만.
  const toRequest = (payId: string): PaymentRequest | null => { const q = reqSeen(payId); return q && q.amount !== null ? { ...q, amount: q.amount } : null; };
  const reqSeen = (payId: string): (Omit<PaymentRequest, "amount"> & { amount: number | null }) | null => {
    const r = payById.get(payId);
    if (!r) return null;
    const due = payDue(r);
    const d = detailOf.get(payDetailKey(r));
    const pp = payProject(r, projRef);
    if (d) withDetail.add(rid(payId));
    return {
      // 지급요청일이 없으면 등록일(인트라넷 칸)을 보인다. 둘 다 없을 때만 오늘.
      id: rid(payId), date: iso(due ?? payReg(r) ?? asOf), requester: str(r.요청자) || str(r.신청자) || str(r.작성자),
      client: str(r.파트너), amount: parseLooseAmount(r.금액), reason: str(r.행사명),
      // 프로젝트 코드는 pro_num 으로 찾은 것(payProject). 행사명 코드와 다르거나 못 찾으면 null.
      project: pp.code ? { code: rid(pp.code), name: projByCode.get(pp.code)?.name ?? "" } : null,
      item: itemsOf(d?.품목), detail: str(d?.세부사항),
    };
  };
  // 지급요청서 상세(intranet_payment_details): 목록 줄과 pro_num·quo_num(인트라넷 고유번호)으로만 잇는다.
  const detailOf = new Map<string, RawRow>();
  for (const [, rs] of rows(c, "intranet_payment_details")) for (const d of rs) {
    const k = payDetailKey(d);
    if (str(d.pro_num) && str(d.quo_num)) detailOf.set(k, d);
  }
  const itemsOf = (v: unknown) => (Array.isArray(v) ? v.map((x) => (x && typeof x === "object" ? str((x as RawRow).품목) : str(x))).filter(Boolean).join(", ") : str(v));
  const reqOfPlan = new Map(rvp.matched.map((m) => [m.planId, m.payId]));
  // 고친 값의 열쇠는 출금 전체로 정한다(입금과 같게): 한 원전표를 두 지급일에 나눠 내도 그날 줄만 보고 같은 열쇠를 주지 않게.
  const outsAll = plan.items.filter((p) => p.direction === "out" && !paidLate.has(p.id)), outKeyList = planEditKeys(outsAll);
  const outKeyOf = new Map(outsAll.map((p, i) => [p.id, outKeyList[i]!]));
  /** 지급일(YYYYMMDD) 하루의 출금 줄: 이번 지급일과 다음 지급일이 같은 규칙을 쓴다. manual: 그날 직접 넣은 출금. */
  const payoutsOn = (day: string, manual: ManualOut[]): Payout[] => {
    const planned = plan.items.filter(p => p.direction === "out" && p.date === day);
    const picks = payoutKeys(planned);
    const groups = new Map<string, string[]>();
    for (const p of picks) (groups.get(p.legacy) ?? groups.set(p.legacy, []).get(p.legacy)!).push(p.key);
    const checksById = new Map(planned.map((p, i) => [p.id, picks[i]!]));
    const outs = planned.filter(p => !paidLate.has(p.id));
    return [...outs.map((p): Payout => ({
      id: rid(p.id), client: p.tradeName || p.label, amount: p.amount, key: outKeyOf.get(p.id)!.key, keyAlt: outKeyOf.get(p.id)!.alt, pick: checksById.get(p.id)!.key, legacyPick: checksById.get(p.id)!.legacy, legacyKeys: groups.get(checksById.get(p.id)!.legacy),
      request: reqOfPlan.has(p.id) ? toRequest(reqOfPlan.get(p.id)!) : null, checked: true, item: p.itemCode, itemName: p.itemName,
    })),
    // 직접 넣은 예정 출금 중 그날 것: 금요일 출금 표 줄·합계에(사용자 카드 2026-12-17). 체크 열쇠 manual:<id>.
    ...manual.map((x): Payout => ({ id: `manual-${x.id}`, client: x.label, amount: x.amount, key: null, pick: `manual:${x.id}`, request: null, checked: true, project: null, what: MANUAL_OUT_CAT, manual: true }))];
  };
  const payouts = payoutsOn(payDate, friManual);
  // 자금계획에 없는 지급 요청 중 이번 금요일에 낼지 고를 것만(2026-11-30 실제 자료: 올해 요청이 전부 들어가 있었음).
  // ① 장부에서 이미 나간 것으로 찾은 요청은 뺀다. ② 지급요청일이 오늘~이번 금요일. ③ 지급요청일이 비었으면 등록일이 기준일 2주 전~이번 금요일.
  // 지난 지급요청일인데 장부에서 출금을 못 찾은 요청은 목록에 넣지 않고 점검에 건수로 알린다(이름으로 거래처를 못 찾아 못 맞춘 것이 많음).
  yield;
  const rj = reuse("rj", () => requestsVsJournal(payRows, span, asOf, { links: tradeLinks.links, pairs: fx.vouchers }));
  // 장부에 있는 요청 = 프로젝트 코드 + 금액으로 장부 원가 줄과 이어진 것(projects.ts matched). 이름으로 찾은 것(rj.paid)은 그대로 더한다.
  const paidReq = new Set([...rj.paid.map((x) => x.payId), ...res.matched.map((x) => x.payId)]);
  const reqWhen = (payId: string) => {
    const r = payById.get(payId);
    const due = payDue(r);
    return { due, reg: payReg(r) };
  };
  // 요청 하나하나의 판정은 calc/requestjudge.ts 한 곳: 금요일 출금 후보·지난 요청·금액 모름·첫 화면이 모두 그 규칙 이름을 읽는다.
  // 대표 승인까지 끝난 요청은 이미 출금된 것(사용자 규칙 2026-11-30), 대표가 반려한 요청도 나갈 돈이 아니다(사용자 2026-12-04).
  const approvedReq = (payId: string) => { const r = payById.get(payId); return !!r && (isPaidApproval(r) || isCeoRejected(r)); };
  const bookedPaid = new Set([...paidReq, ...res.matchedAhead.map((x) => x.payId), ...res.bookedByLiability.map((x) => x.payId)]), staleIds = new Set(res.stalePayments.map((x) => x.id)), manyPlans = new Set(rvp.ambiguous);
  // 자금계획에 지급이 남은 요청: 짝지은 줄이 장부에서 이미 나간 줄(paidLate)이면 남은 것이 아니라 이미 낸 것이다.
  const planPaid = (id: string) => paidLate.has(planOfReq.get(id) ?? ""), planLeft = (id: string) => planOfReq.has(id) && !planPaid(id);
  const reqJudged = new Map([...payById].map(([id, r]) => { const approval = isCeoRejected(r) ? "rejected" as const : isPaidApproval(r) ? "paid" as const : "before" as const;
    return [id, judgeRequest({ approval, booked: approval === "paid" ? bookedPaid.has(id) : paidReq.has(id) || planPaid(id), stale: staleIds.has(id), amount: parseLooseAmount(r.금액),
      plan: planLeft(id) ? "in" : manyPlans.has(id) ? (rvp.candidates[id]?.some((p) => !paidLate.has(p)) ? "many" : "unknown") : "none", ...reqWhen(id), asOf, payDate: payDate.replace(/-/g, "") })] as const; }));
  const reqRule = (payId: string, rule: string) => reqJudged.get(payId)?.rule === rule;
  const pickReq = rvp.requestsNotInPlan.filter((q) => reqRule(q.payId, "unplanned"));
  const pastUnfound = rvp.requestsNotInPlan.filter((q) => reqRule(q.payId, "past"));
  const dateFixes = inp.payDateFixes ?? [];
  const unplannedRequests = pickReq.map((q) => toRequest(q.payId)).filter((q): q is PaymentRequest => !!q);
  // 금액을 못 읽은 승인 전 요청: 자금계획·장부와 금액으로 못 잇고(reconcile 이 뺌) 합계에도 못 넣지만, 사라지지 않게 「금액 모름」 줄로(사용자 카드 Q3 2026-12-23).
  const unreadOf = (want: (id: string) => boolean): UnreadRequest[] => [...payById.keys()].filter(want)
    .map((id) => { const { amount: _a, ...q } = reqSeen(id)!; return { ...q, raw: str(payById.get(id)?.금액) }; });
  const unreadRequests = unreadOf((id) => reqRule(id, "unread-now"));

  /** 4주 창(after 다음 날~end)의 자금계획: 날마다 합(그 지급일의 출금은 payouts 로 세므로 뺌)과 건별 줄. 이번 주·다음 지급 주가 함께 쓴다. */
  const planIn = (after: string, end: string, day: string): Pick<ReportModel["fourWeeks"], "flows"> & { plan: PlanFlow[] } => {
    const by = new Map<string, { in: number; out: number }>(), xs = plan.items.filter((p) => p.date > after && p.date <= end);
    for (const p of xs) {
      if (p.direction === "out" && p.date === day) continue;
      const v = by.get(p.date) ?? { in: 0, out: 0 };
      if (p.direction === "in") v.in += p.amount; else v.out += p.amount;
      by.set(p.date, v);
    }
    return { flows: [...by].map(([d, v]) => ({ date: iso(d), ...v })), plan: xs.map((p) => ({
      key: tradeKey(p.tradeCode) ? `t:${tradeKey(p.tradeCode)}` : `item:${p.itemCode}`, date: iso(p.date), kind: p.direction === "in" ? "들어옴" : "나감",
      label: p.tradeName || p.itemName || p.label, amount: p.amount, ...(p.ref ? { ref: p.ref } : {}),
    })) };
  };
  const isoWeeks = (ws: { from: string; to: string }[]) => ws.map((w) => ({ from: iso(w.from), to: iso(w.to) }));
  const end4 = fw.weeks[3]!.to;   // 4주(달력 주) 끝날
  const nowFlows = planIn(asOf, end4, payDate);
  const expected: ExpectedItem[] = fw.expected.map(toExpected);
  // 다음 지급 주(사용자 지시 2026-12-30): 이번 지급일이 든 주가 끝난 다음 날부터 4주. 시작 잔액은 화면이 고른 체크·고친 값으로 굴린다(nextWeek.ts).
  const nextPay = ((): ReportModel["nextPay"] => {
    const cut = past ? undefined : (fw.weeks.find((w) => payDate <= w.to))?.to;
    if (!cut) return undefined;
    const day = payDayFrom(addDays(cut, 1)), manual = fridayManualOut(opts.manualOut ?? [], day, asOf), ids = new Set(manual.map((x) => `manual:${x.id}`));
    const win = reuseOut("fwNext", () => forecastWeeks({ asOf: cut, expected: allExpected.filter((e) => !ids.has(e.id)) }));
    // 고를 요청: 이번 지급일 뒤에 낼 요청 가운데 지급요청일이 다음 지급일까지인 것. 예상 출금일이 이번 주라 시작 잔액에서 이미 빠진 것은 다시 고르지 않는다.
    const inThisWeek = new Set(allExpected.filter((e) => e.date <= cut).map((e) => e.id));
    const until = (id: string, rule: string) => { const { due } = reqWhen(id); return reqRule(id, rule) && !!due && due > payDate && due <= day && !inThisWeek.has(`req:${id}`); };
    return { payDate: iso(day), weeks: isoWeeks(win.weeks), expected: win.expected.map(toExpected), ...planIn(cut, win.weeks[3]!.to, day), payouts: payoutsOn(day, manual),
      unplannedRequests: rvp.requestsNotInPlan.filter((q) => until(q.payId, "later")).map((q) => toRequest(q.payId)).filter((q): q is PaymentRequest => !!q),
      unreadRequests: unreadOf((id) => until(id, "unread")) };
  })();

  // 늦어진 미수: 예정일 지난 자금계획 입금 + 예상 입금일이 지난(자금계획에 없는) 미수 + 그 거래처가 받아 온 것보다 더 밀린 미수(stale, 예상 입금에는 안 넣음)
  const openEv = new Map<string, string>();
  const arKey = new Map<string, string>();   // 대표 보고에서 고칠 열쇠: 거래처코드 + 매출 전표 줄(순번 i 는 바뀔 수 있어 안 씀)
  for (const t of ar.trades) t.open.forEach((o, i) => { openEv.set(arId(t.tradeCode, i), o.evidence); arKey.set(arId(t.tradeCode, i), `ar:${tradeKey(t.tradeCode)}:${o.evidence}`); });
  const ins = plan.items.filter((p) => p.direction === "in"), inKeys = planEditKeys(ins);
  const planRefOf = new Map(ins.map((p, i) => [`late:${p.id}`, inKeys[i]!]));
  const keyOfAr = (eid: string) => arKey.get(eid) ?? planRefOf.get(eid)?.key ?? null;
  const altOfAr = (eid: string) => (arKey.has(eid) ? null : planRefOf.get(eid)?.alt ?? null);
  // 오늘이 예정일인 것은 아직 '늦은' 것이 아니다(예상 입금에는 그대로 들어감).
  // 근거 전표: 매출 일부만 받은 미수는 매출 줄 금액에서 이미 받은 만큼을 한 줄로 빼서 줄 합 = 남은 미수(일부만 받은 매출).
  const arEvidence = (id: string, evId: string | undefined, amount: number) => {
    if (!evId) return;
    evSigned(`ar-${id}`, [evId], 1);
    const ls = evidence[`ar-${id}`];
    const got = ls ? ls.reduce((a, l) => a + l.amount, 0) - amount : 0;
    if (ls && Math.abs(got) > 0.5) ls.push({ date: "", no: "", account: "선수금(먼저 들어온 입금으로 상계)", client: ls[0]?.client ?? "", memo: "", amount: -got });
  };
  const overdue: ReportModel["overdue"] = inflow.events.filter((e) => e.lateFrom && e.lateFrom < asOf).map((e) => {
    const id = rid(e.id);
    arEvidence(id, openEv.get(e.id), e.amount);
    return { id, key: keyOfAr(e.id), keyAlt: altOfAr(e.id), client: e.client ?? e.label,   /* 거래처만(자금항목 머리말 없이, 사용자 2026-12-04) */ amount: e.amount, dueDate: iso(e.lateFrom!), daysLate: daysBetween(e.lateFrom!, asOf) };
  });
  for (const x of inflow.stale) {
    const id = rid(x.id), due = addDays(x.date, x.limit);
    arEvidence(id, openEv.get(x.id), x.amount);
    overdue.push({ id, key: keyOfAr(x.id), keyAlt: altOfAr(x.id), client: x.tradeName, amount: x.amount, dueDate: iso(due), daysLate: daysBetween(due, asOf), notExpected: true });
  }

  const projName = (code: string) => projByCode.get(code)?.name ?? "";
  const incoming = incomingOf({ plan: plan.items, done: planDone, links: planLinks, vouchers: linesOfVoucher, trades: ar.trades, asOf, end4, rid, projectName: projName,
    late: [...inflow.events.filter((e) => e.lateFrom && e.lateFrom < asOf), ...inflow.stale].map((e) => ({ id: rid(e.id), src: e.id })) });

  yield;
  // ── 매출·매입 ──
  const sales = salesTotal(lines, `${thisMonth}01`, toInMonth);
  const tradeRows = (side: "sales" | "purchase"): TradeRow[] => {
    // byTrade 와 같은 열쇠(tradeKey, 코드 없는 줄만 이름)로 이번 달과 올해를 잇는다. 원문 코드(앞 0)가 달라도 같은 거래처.
    const k = (t: { tradeCode: string; tradeName: string }) => tradeKey(t.tradeCode) || t.tradeName;
    const m = new Map(byTrade(lines, `${thisMonth}01`, toInMonth, side).map((t) => [k(t), t.amount]));
    const all = byTrade(lines, yearStart, ytdEnd, side);
    // 거래처는 모두 넘긴다. 큰 곳만 추리는 것은 그 표를 그리는 쪽이 한다(여기서 추리면 달이 다른 두 모델의 「그 밖」이 서로 다른 거래처라 이을 수 없다).
    return all.map((t) => ({ id: rid(k(t)), client: t.tradeName, month: m.get(k(t)) ?? 0, ytd: t.amount }));
  };

  // 지난달 들고 남: 현금·예금 줄을 같은 전표의 상대 줄(거래처, 없으면 계정)로 묶는다. 계좌끼리 옮긴 것은 뺀다.
  const byVoucher = groupByVoucher(span);
  // 묶는 열쇠는 거래처코드(없으면 상대 계정코드). 이름은 보이는 글자로만 쓴다(이름이 같은 다른 거래처를 합치거나, 이름 표기가 다른 같은 거래처를 나누지 않게).
  // 통장 들고 남은 기준일까지(잔액·자금은 오늘 기준, RULES). 기준일 뒤 날짜로 미리 넣은 전표를 이번 달 입출금에 넣으면 월말(오늘 잔액)과 셈이 어긋난다(전수 조사 R2).
  const movesFor = (ym: string) => { const to = endOfMonth(ym); return cashMovesIn(span, byVoucher, `${ym}01`, to < asOf ? to : asOf); };
  const lm = movesFor(lastMonthM);
  // 거래처별 세부 내역은 보고 달만 보관하고 나머지 달은 합계만 재사용한다.
  const totals = new Map<string, { in: number; out: number; deposit: number }>();
  const monthlyMoves = (ym: string) => {
    const saved = totals.get(ym);
    if (saved) return saved;
    const mv = ym === lastMonthM ? lm : movesFor(ym);
    const sum = (xs: typeof mv.ins) => [...xs.values()].reduce((s, v) => s + v.amount, 0);
    const result = { in: sum(mv.ins), out: sum(mv.outs), deposit: mv.deposit };
    totals.set(ym, result);
    return result;
  };
  const top = (m: Map<string, { label: string; amount: number; ids: string[] }>, pre: "in" | "out"): FlowItem[] => {
    const xs = [...m.entries()].sort((a, b) => b[1].amount - a[1].amount);
    const head = xs.slice(0, 6), rest = xs.slice(6);
    // 이름이 같은 다른 거래처(코드가 다름)는 코드를 붙여 두 줄이 같아 보이지 않게.
    const n = new Map<string, number>();
    for (const [, v] of head) n.set(v.label, (n.get(v.label) ?? 0) + 1);
    const items = head.map(([k, { label, ...v }], i) => {
      if (n.get(label)! > 1) label = `${label} (${k.slice(2)})`;
      const id = `${pre}${i}`; evSigned(`${pre}-${id}`, v.ids, pre === "in" ? 1 : -1); return { id, label, amount: v.amount }; });
    if (rest.length) {
      const ids = rest.flatMap(([, v]) => v.ids);
      evSigned(`${pre}-rest`, ids, pre === "in" ? 1 : -1);
      items.push({ id: "rest", label: `그 밖 ${cnt(rest.length)}곳`, amount: rest.reduce((s, [, v]) => s + v.amount, 0) });
    }
    return items;
  };
  // 최근 두 달 장부로 실제 들고 난 것(한 건씩): 지난 보고의 어느 줄이 이미 들고 났는지 가린다(report/changes.ts, 사용자 2026-12-17). 같은 날 같은 거래처라도 합치지 않아야 금액으로 줄을 찾는다.
  const settledMoves = cashMoveList(span, byVoucher, addDays(asOf, -62), asOf).moves.map((x): SettledFlow => ({ key: x.key, label: x.label, date: iso(x.date), kind: x.net >= 0 ? "들어옴" : "나감", amount: Math.abs(x.net) }));
  const inItems = top(lm.ins, "in"), outItems = top(lm.outs, "out");
  // 예정 이체(직접 넣은 예정 출금 중 통장을 고른 것): 장부의 실제 이체와 앞뒤 3일로 맞춘다(calc/transfers.ts). 금요일 출금 표에 줄로만(합계·잔액에 안 넣음).
  const ledgerTr = bankTransfers(lines, addDays(asOf, -400), addDays(asOf, 400));
  const plannedTransfers: ReportModel["plannedTransfers"] = (opts.manualOut ?? []).filter(isTransfer).map((x) => ({
    id: x.id, date: iso(x.date), from: x.from.name, to: x.to.name, amount: x.amount, state: transferState(x, ledgerTr, asOf) }));
  const banks = cashBanks(lines);

  yield;
  // ── 이익 ──
  const months: string[] = [];
  for (let m = `${year}01`; m <= thisMonth; m = addMonths(m, 1)) months.push(m);
  // 손익 달: 손익 끝 날의 달까지(그 뒤 달에 미리 넣은 전표도 올해 누계에). 달마다 자금 표(months)는 기준일 달까지 그대로.
  const plMonthsAll = [...months];
  for (let m = addMonths(thisMonth, 1); m <= monthOf(ytdEnd); m = addMonths(m, 1)) plMonthsAll.push(m);
  // 원장 우선(사용자 지시 2026-11-30): 매출·비용·감가상각 모두 그달 장부 금액 그대로. 추정·보정·달 나누기 없음.
  const pl = monthlyPL(lines, plMonthsAll, { annualDepreciation: null, asOf, to: ytdEnd, asBooked: true });
  const depOf = (p: (typeof pl)[number]) => p.depreciation.booked;
  // 잠정: 비용 전표가 아직 들어오는 달 = 이번 달과 지난달(다음 달 말일까지. 실제 2026년 4~10월: 달 끝에 그 달 비용의 13~81%, 다음 달 25일에 78~100%가 장부에 있었음).
  // 월간 보고는 보고하는 달까지 자료가 다 들어온 뒤 내는 보고라 그 달까지 확정으로 본다(사용자 2026-12-17). 본인 확인표·주간은 기준일 규칙.
  //   기준일 뒤 날짜로 미리 넣은 전표만 있는 달은 확정이 아니다(손익을 넣은 전표 전부로 셈, provisionalOf → isMonthOpen).
  const provisional = provisionalOf(asOf, opts.focus === "month" ? thisMonth : undefined);
  const costAll = (p: (typeof pl)[number]) => p.cost + p.sga;   // 이익 표 「비용」 = 원가 + 판관비 전부(감가상각 포함, 시산표와 같음)
  const plMonthOf = (p: (typeof pl)[number]) => ({ month: isoM(p.month), revenue: p.revenue, cost: costAll(p), sga: p.sga, nonOpIncome: p.nonOpIncome, nonOpExpense: p.nonOpExpense });
  const cur = pl.find((p) => p.month === thisMonth)!;
  const ytdOf = (ps: typeof pl) => ps.reduce((a, p) => ({ revenue: a.revenue + p.revenue, cost: a.cost + costAll(p), dep: a.dep + depOf(p), cogs: a.cogs + p.cost, sga: a.sga + p.sga, noi: a.noi + p.nonOpIncome, noe: a.noe + p.nonOpExpense }), { revenue: 0, cost: 0, dep: 0, cogs: 0, sga: 0, noi: 0, noe: 0 });
  const ytd = ytdOf(pl);
  // 위하고 합계잔액시산표와 대조(원 단위): 시산표 계정을 손익 구분(코드)으로 더한 값 ↔ 보고서 값. 기준일이 같을 때만.
  // 시산표는 오늘 날짜로 받으므로 기준일(sameEnd)까지의 손익으로 맞춰 본다(미리 넣은 뒤 날짜 전표는 시산표에 없음). 작년 같은 기간과 견줄 때의 올해 값도 이것(prevYear.now).
  const sameYtd = sameEnd === ytdEnd ? ytd : ytdOf(monthlyPL(lines, months, { annualDepreciation: null, asOf, to: sameEnd, asBooked: true }));
  /** 앞 해 손익(back 해 전): 한 해·같은 날까지·열두 달. 작년과 재작년이 같은 셈을 쓴다. */
  const pastYear = (yearBook: JournalLine[] | null, back: 1 | 2): PrevYear | null => {
    if (!yearBook) return null;
    const y = +year - back;
    return { year: y, full: prevYearPL(yearBook, `${y}1231`), same: { until: `${y}-${sameEnd.slice(4, 6)}-${sameEnd.slice(6, 8)}`, ...prevYearPL(yearBook, `${y}${sameEnd.slice(4)}`) },
      now: { revenue: sameYtd.revenue, cost: sameYtd.cost, sga: sameYtd.sga, nonOpIncome: sameYtd.noi, nonOpExpense: sameYtd.noe },
      months: monthlyPL(yearBook, Array.from({ length: 12 }, (_, i) => `${y}${String(i + 1).padStart(2, "0")}`), { annualDepreciation: null, asOf: `${y}1231`, asBooked: true }).map((p) => ({ ...plMonthOf(p), provisional: provisional(p.month) })) };
  };
  const { recon, reconCheck } = trialRecon(inp.trial, sameEnd, sameYtd);

  // 그 앞 달(월간 보고의 "지난달보다"): 장부로 바로 계산한 확정 숫자. 밀린 돈은 그때의 자금계획이 있어야 해서 모름(null).
  const prevM = addMonths(thisMonth, -1);
  // 달말 현금·예금 잔액 = 오늘 잔액에서 그 뒤 움직임을 거꾸로 뺀 값(앞 달·올해 달마다·지난달 보고가 함께 씀).
  // 작년 분개장(prevSpan)은 모두 그 달 말 앞이라 lines 만 보면 된다.
  const cashAfter = netSince(lines, asOf, isCash), depositAfter = netSince(lines, asOf, isDeposit);   // 그날 뒤 ~ 기준일 증감
  const cashAtEnd = (d: string) => (start.balance ?? 0) - cashAfter(d);   // 그날 끝 장부 잔액. 월말 잔액·날짜별 잔액이 함께 쓴다.
  const cashEndOf = (ym: string) => cashAtEnd(endOfMonth(ym));
  const prevPl = monthlyPL(span, [prevM], { annualDepreciation: null, asOf, asBooked: true })[0]!;
  const pmv = monthlyMoves(prevM);
  const prevMonth: ReportModel["prevMonth"] = span.some((l) => monthOf(l.date) === prevM)
    ? { month: isoM(prevM), in: pmv.in, out: pmv.out, sales: salesTotal(span, `${prevM}01`, endOfMonth(prevM)).amount,
        profit: opProfit(prevPl),
        end: cashEndOf(prevM),
        overdue: null, provisional: provisional(prevM), sga: prevPl.sga, nonOpIncome: prevPl.nonOpIncome, nonOpExpense: prevPl.nonOpExpense }
    : null;

  // 비용 계정별(올해, 계정과목 = 앞 세 자리 + 00): 비용표 한 곳(costs/table.ts)에서 이익 표 비용(원가·판관비)만.
  // 1월~ytdEnd 달. lines 는 plEnd(=ytdEnd 이상) 뒤 전표가 없어 달로만 끊어도 이익 표와 같은 기간(fromCalc.test 「비용 계정별은 이익 표 비용과」).
  const costAccounts = accountList(buildCostTable(lines, { year, from: 1, to: Number(ytdEnd.slice(4, 6)), secs: ["원가", "판관비"] }), thisMonth);

  yield;
  // ── 팀 ──
  // 팀 = 분개장 부서 코드(이름으로 잇지 않음). id 는 코드에서.
  // 팀 수익: 같은 부서 코드로 매출 − 원가 − 판관비(급여 포함). 팀 매출도 이 한 셈의 부서 매출(teamSales 는 그 결과를 전사 매출과 견줌).
  const tpY = teamProfit(lines, yearStart, ytdEnd), tpM = teamProfit(lines, `${thisMonth}01`, toInMonth);
  const tm = teamSales(tpM, salesTotal(lines, `${thisMonth}01`, toInMonth).amount, `${thisMonth}01`, toInMonth), ty = teamSales(tpY, salesTotal(lines, yearStart, ytdEnd).amount, yearStart, ytdEnd);
  const teamCodes = [...new Map([...ty.teams, ...tm.teams].map((t) => [t.code, t.team])).entries()];
  const profitOfDept = (tp: typeof tpY, code: string) => tp.depts.find((d) => d.code === code)?.profit ?? 0;
  const goal = (id: string) => { const v = targets?.[id]; return typeof v === "number" && v > 0 ? v : 0; };
  // 목표 수익률(팀 총이익률 %): targets 의 "<팀 id>:rate" 칸(예전 프로그램 팀목표.csv 목표수익률). 0 이상 100 미만만(calc/targets.ts).
  const goalRate = (id: string) => { const v = targets?.[`${id}:rate`]; return isGoalRate(v) ? v : null; };
  const teams: Team[] = teamCodes.map(([code, name]) => {
    const id = teamIdOf(code), g = goal(id);
    return {
      id, name, targetYear: g,
      actualYtd: ty.teams.find((t) => t.code === code)?.amount ?? 0, actualMonth: tm.teams.find((t) => t.code === code)?.amount ?? 0,
      profitYtd: profitOfDept(tpY, code), profitMonth: profitOfDept(tpM, code), targetRate: goalRate(id),
    };
  });
  const deptPL: DeptPL[] = tpY.depts.map((d) => {
    const mo = tpM.depts.find((x) => x.code === d.code);
    return { id: d.code ? teamIdOf(d.code) : "nodept", name: d.name, team: isTeam(d) || teamCodes.some(([c]) => c === d.code),
      month: { revenue: mo?.revenue ?? 0, cost: mo?.cost ?? 0, sga: mo?.sga ?? 0, sgaProject: mo?.sgaProject ?? 0, nonOpIn: mo?.nonOpIn ?? 0, nonOpOut: mo?.nonOpOut ?? 0, salary: mo?.salary ?? 0, projectSalary: mo?.projectSalary ?? 0, heads: mo ? mo.heads : 0 },
      ytd: { revenue: d.revenue, cost: d.cost, sga: d.sga, sgaProject: d.sgaProject, nonOpIn: d.nonOpIn, nonOpOut: d.nonOpOut, salary: d.salary, projectSalary: d.projectSalary, heads: d.heads } };
  });
  if (ty.unknown.amount || tm.unknown.amount) teams.push({ id: "unknown", name: "팀 모름", targetYear: 0, actualYtd: ty.unknown.amount, actualMonth: tm.unknown.amount, profitYtd: null, profitMonth: null });
  // 프로젝트 팀이 매출 없는 부서면(원가만 있는 팀) 목록에 더해 이름이 보이게 한다.
  for (const r of res.projects) if (r.teamCode && !teams.some((t) => t.id === teamIdOf(r.teamCode!)))
    { const id = teamIdOf(r.teamCode), g = goal(id); teams.push({ id, name: r.team, targetYear: g, actualYtd: 0, actualMonth: 0, profitYtd: profitOfDept(tpY, r.teamCode), profitMonth: profitOfDept(tpM, r.teamCode), targetRate: goalRate(id) }); }

  yield;
  // ── 프로젝트 ──
  /** 행사일(YYYY-MM-DD): 지금 인트라넷, 없으면 예전 인트라넷 목록. 날짜 꼴이 아니면 넣지 않는다. */
  /** 여러 날 행사의 시작일(하루짜리는 두지 않음). */
  const startDay = (code: string, old?: { eventDate: string | null; eventStart: string | null } | null): { eventStart?: string } => { const p = projByCode.get(code), e = p?.eventDate ? p : old; return e?.eventStart && e.eventStart !== e.eventDate && /^\d{8}$/.test(e.eventStart) ? { eventStart: toIso(e.eventStart) } : {}; };
  const eventDay = (code: string, old?: string | null): { event?: string } => { const ev = projByCode.get(code)?.eventDate ?? old; return ev && /^\d{8}$/.test(ev) ? { event: toIso(ev) } : {}; };
  // 인트라넷 목록에 없어도 올해 장부 줄이 있으면 넣는다(3월 이전 예전 인트라넷 프로젝트: 예전 목록을 올렸으면 계획 숫자·클라이언트가 붙고 끝난 것으로).
  const projectsOut: Project[] = res.projects.filter((r) => r.inIntranet || r.evidence.revenue.length || r.evidence.cost.length).map((r) => {
    const p = projByCode.get(r.code), b = bRow.get(r.code);
    const id = rid(r.code);
    // 매출은 +, 원가는 −로: 줄 합 = 이 프로젝트 지금까지 이익(표의 장부 매출 − 장부 원가와 같게 앞선 해 줄까지)
    evSigned(`proj-${id}`, [...(r.prior?.evidence ?? []), ...r.evidence.revenue, ...r.evidence.cost], -1);
    return {
      id, name: r.name || p?.name || r.code, teamId: r.teamCode ? teamIdOf(r.teamCode) : "unknown", client: p?.client ?? r.old?.client ?? "",
      planRevenue: r.plan.quote ?? 0, planCost: r.plan.budget ?? 0, estBudget: b?.estUsed ? b.est : null, ...(b?.leadDone ? { leadDone: true } : {}), estHow: b?.estUsed ? `${b.estFrom} × ${b.costRate.basis}` : undefined,
      actualRevenue: r.revenue, actualCost: r.cost, requested: b?.requested ?? 0, ...(b ? { budgetSpent: b.spent } : {}), ...(b?.requestUnknown ? { requestUnknown: b.requestUnknown } : {}), done: b?.closed ?? !!r.old,
      prior: r.prior && (r.prior.revenue || r.prior.cost) ? { revenue: r.prior.revenue, cost: r.prior.cost } : null,
      ...(leadOk(r.code) ? {} : { leadPending: true }),
      ...eventDay(r.code, r.old?.eventDate), ...startDay(r.code, r.old),
    };
  });

  yield;
  // ── 작년 프로젝트 ── 작년 분개장 줄로만 센 그해 매출·원가(사용자 2026-12-02 결정: 프로젝트 표에 연도 고르기).
  //   올해 표는 올해 줄이 있거나 지금 인트라넷에 있는 프로젝트만 보여 작년에 끝난 프로젝트가 빠졌다. 잇는 키는 올해와 같다(nm_project 두 번째 [코드]).
  //   계획·거래처: 지금 인트라넷에 같은 코드가 있으면 그것, 없으면 예전 인트라넷 목록(applyOldProjects, 코드가 글자 그대로 같을 때만).
  //   재작년도 같은 셈(근거 열쇠만 projp2-).
  const thisYearCodes = new Set(lines.map((l) => l.projectCode).filter(Boolean));
  const pastProjects = (yearLines: JournalLine[] | null, back: 1 | 2): { year: string; rows: PrevYearProject[] } | null => {
    if (!yearLines) return null;
    const py = String(+year - back), pre = back === 1 ? "projp" : "projp2";
    const resP = reuse(pre, () => { const x = projectResults(yearLines, projects, [], `${py}1231`, null, tradeLinks.links); applyOldProjects(x, oldProjectRows(c), projects, yearLines, null); return x; });
    return { year: py, rows: resP.projects.filter((r) => r.evidence.revenue.length || r.evidence.cost.length).map((r) => {
      const p = projByCode.get(r.code), id = rid(r.code);
      evSigned(`${pre}-${id}`, [...r.evidence.revenue, ...r.evidence.cost], -1);
      return { id, code: r.code, name: r.name || p?.name || r.code, team: r.team, client: p?.client ?? r.old?.client ?? "",
        quote: r.plan.quote, budget: r.plan.budget, revenue: r.revenue, cost: r.cost, carried: thisYearCodes.has(r.code) };
    }) };
  };
  const projectsPrev = pastProjects(prev.lines, 1), projectsPrev2 = pastProjects(prev2.lines, 2);

  yield;
  // ── 프로젝트 이익 차이(인트라넷 ↔ 장부) ── 장부가 기준, 인트라넷 이익은 대어 보는 값만. 원인별 금액 합 = 차이.
  // 차이 → 단서 → 「계산서가 다른 곳에 있음」의 셈은 calc/billed.ts 한 곳(결산의 남은 매출과 같은 판정).
  const facts = projectFacts(projects, res), eventProj = facts.event, mgmtOf = facts.mgmt;
  const gap = reuseOut("gap", () => gapOf({ res, facts, projects, asOf, hasPrev: prev.lines !== null, closedOf: (code) => bRow.get(code)?.closed }));
  const causeName = new Map(GAP_CAUSES.map((c) => [c.key, c.name]));
  const scoped = scopeOf(gap, facts);
  const gapKept = gap && scoped ? { ...gap, rows: scoped.kept } : null;
  const gapOut = scoped?.excluded ?? [];
  const idx = reuse("tradeIndex", () => buildTradeIndex(lines, plan.items, tradeLinks.links));
  yield;
  // 단서와 계산서 미발행의 반대 근거는 한 벌에서(첫 화면·확인할 것이 차이 표와 반대로 말하지 않게, 2026-12-25). 장부 매출을 센 날(plEnd)까지의 전표를 본다.
  const { clues, billed } = reuseOutSeen("clues", () => cluesOf({ kept: gapKept?.rows ?? [], res, projects, facts, pays: payRows, plan: planAll.items, links: tradeLinks.links, asOf, to: plEnd, now: lines, lines: bothYears, older: prev2.lines ?? [], dupSeen: fx.seen, cards: cardsAll }));
  // 스스로 끝내도 되는지 따질 사실(판단 구조 3단계). 원가 단서는 팀장 승인된 프로젝트만 보므로(costScope) 팀장 승인도 있어야 한다.
  const gapFacts = new Map((gapKept?.rows ?? []).map((g) => [g.code, { approved: mgmtOf(g.code) && leadOk(g.code), clue: (clues.get(g.code) ?? []).some((x) => CLUE_SUSPECT[x.rule]), unread: !!res.unknownRequests.get(g.code) }]));
  const billedOf = (u: { code: string; rest: number | null }) => { const b = billed.get(u.code); return b && u.rest !== null ? { billed: b } : {}; };
  // 계산서 낼 것: 행사일이 지났는데 장부 매출이 견적보다 적은 진행 중 프로젝트(장부 기준). 인트라넷 '계산서' 칸은 쓰지 않는다(원장 우선, 인트라넷은 견적·지급요청만).
  //   금액 = 견적 − 장부 매출(앞선 해 매출 포함). 견적이 없으면 장부 매출이 0일 때만 '견적 없음'으로. 프로젝트마다의 판정은 calc/unbilled.ts judgeInvoice 한 곳.
  const resBy = new Map(res.projects.map((r) => [r.code, r]));
  const invJudged = [
    ...projects.map((p) => { const r = resBy.get(p.code), revenue = r?.whole.revenue ?? 0;
      return { code: p.code, name: p.name, known: true, closed: !!bRow.get(p.code)?.closed, leadDone: p.leadDone, eventDate: p.eventDate, quote: p.quote, revenue, rest: p.quote ? r?.plan.unbilled ?? p.quote : revenue > 0 ? 0 : null }; }),
    ...res.projects.filter((r) => !projByCode.has(r.code)).map((r) => ({ code: r.code, name: r.name, known: false, closed: !!r.old, eventDate: null, quote: null, revenue: r.whole.revenue, rest: null })),
  ].map((x) => { const u = { ...x, ...billedOf(x), ...(!past && fx.invoices[x.code] ? { answer: fx.invoices[x.code]! } : {}) }; return { ...u, days: u.eventDate ? daysBetween(u.eventDate, asOf) : null, end: salesEnd(u), v: judgeInvoice({ ...u, asOf }) }; }).sort((a, b) => (b.days ?? -Infinity) - (a.days ?? -Infinity) || 0);   // 오래된 것부터
  const shortInv = invJudged.filter((u) => SHORT_RULES.has(u.v.rule))
    .map((u) => ({ rule: u.v.rule, row: { id: rid(u.code), code: u.code, date: iso(u.eventDate!), client: `[${u.code}] ${u.name}`, amount: u.rest, sig: invoiceSig(u), ...(u.billed ? { billed: u.billed } : {}), ...(u.v.rule === "more" ? { more: true as const } : {}), ...(u.v.rule === "again" ? { again: u.v.why } : {}) } }));
  const invoicesDue = shortInv.filter((x) => INVOICE_DUE.has(x.rule)).map((x) => x.row);
  const invoicesOther = shortInv.flatMap((x) => (INVOICE_DUE.has(x.rule) ? [] : [{ ...x.row, why: x.rule as NotDue }]));
  // 오래됐거나 일부만 받은 자료(calc/freshness.ts): 그 자료에 기대는 판단은 보류한다. 지난 보고는 그때 자료로 센 것이라 보지 않는다.
  // 「일부」 = 분개장이 원본보다 적거나, 올해 인트라넷 목록의 번호가 빠짐. 시산표·초기이월·작년과 내년 목록이 모자란 것은 그 점검이 따로 알리고 올해 판단은 막지 않는다.
  const short = (s: string) => inp.counts.some((x) => x.source === s && x.reported !== null && x.received < x.reported) || (inp.listGaps ?? []).some((g) => g.source === s && g.missing.length > 0);
  const partial = HOLD_SOURCES.filter(([, s]) => short(s)).map(([id]) => id);
  const srcHolds = past ? [] : sourceHolds({ today, book: asOf, plan: receivedOn(c, "wehago_plan_detail"), requests: receivedOn(c, "intranet_payments"), projects: receivedOn(c, "intranet_projects"), partial });
  // 프로젝트 차이 판정: 지난 보고는 그때 차이를 그대로 보이고(끝내지 않음), 자료가 보류면 새로 끝내지 않는다(본인이 확인한 것만 그대로). 계산서 때문에 난 차이는 위 계산서 판정을 따른다.
  const gapJudged = gap && scoped ? judgeGaps(res.projects, gap, scoped,
    past ? undefined : { facts: heldBy("gap", srcHolds).length ? new Map() : gapFacts, seen: fx.seen, closed: fx.closed },
    past ? undefined : { asOf, of: new Map(invJudged.map((u) => [u.code, u.v])) }) : [];
  // 인트라넷 승인 순서 = 팀장 → 관리팀 → 대표(실제 자료 2026-12-04). 원인별 대상이 이 단계로 갈린다.
  const approvalOf = (code: string): string => { const p = projByCode.get(code), o = p ? null : resBy.get(code)?.old;
    return (o ? "예전 인트라넷 · " : "") + (mgmtOf(code) ? "관리팀 승인 끝" : (p?.ceoApproved ?? o?.ceoApproved) ? "대표 승인(관리팀 전)" : leadOk(code) ? "팀장 승인" : "팀장 승인 전"); };
  // 인트라넷 계산서 금액과 장부 매출이 다른 곳(사용자 카드 2026-12-28, calc/invoicegap.ts): 견주기만 하고 보고 숫자·이익 차이 판정에는 넣지 않는다.
  // 인트라넷 칸은 지금 값뿐이라 지난 보고에서는 비교하지 않는다. 장부 줄은 재작년부터 plEnd 까지 넣은 전표.
  const inv = past || !projects.length ? null : reuse("invoiceGap", () => { const old = oldProjectRows(c);
    return { ...invoiceGap(projects, allYears, plEnd, old && new Set(parseProjects(old).items.map((p) => p.code))), noOld: !old }; });
  for (const r of inv?.rows ?? []) evSigned(`bill-${rid(r.code)}`, r.lines, -1);
  const invoiceGapOut = inv && { n: inv.n, unread: inv.unread, noPrev: prev.lines === null, noPrev2: prev2.lines === null, noOld: inv.noOld, rows: inv.rows.map(({ lines: _lines, ...r }) => ({ id: rid(r.code), ...r, ...eventDay(r.code), ...startDay(r.code), approval: r.listed ? approvalOf(r.code) : "" })) };
  const profitGapOut = gap && gapKept ? {
    excluded: { ...(({ n, diffN, iProfit, bProfit }) => ({ n, diffN, iProfit, bProfit }))(gapTotals(gapOut)), rows: gapOut.map((r) => ({ id: rid(r.code), iProfit: r.iProfit, diff: r.diff })) },
    rows: gapKept.rows.map((g) => ({
      id: rid(g.code), code: g.code, name: g.name || projByCode.get(g.code)?.name || g.code, quote: g.quote, budget: g.budget, revenue: g.revenue, cost: g.cost,
      iProfit: g.iProfit, bProfit: g.bProfit, diff: g.diff, closed: g.closed,
      ...eventDay(g.code, res.projects.find((r) => r.code === g.code)?.old?.eventDate),
      approval: approvalOf(g.code),
      parts: g.parts.map((p) => ({ key: p.key, name: causeName.get(p.key) ?? p.key, amount: p.amount })),
      clues: clues.get(g.code) ?? [], ...(billed.has(g.code) ? { billed: billed.get(g.code)! } : {}),
      note: [
        g.paidNotBooked.ids.length ? `대표 승인 끝났는데 장부에 없는 요청 ${cnt(g.paidNotBooked.ids.length)}건 ${wonT(g.paidNotBooked.amount)}(부가세 포함 원문, ${g.paidNotBooked.ids.map((x) => payLabel(noOf(x), x)).join(", ")})` : "",
        g.pending.ids.length ? `승인 전 요청 ${cnt(g.pending.ids.length)}건 ${wonT(g.pending.amount)}(부가세 포함 원문)` : "",
        g.ambiguous ? `장부에 있는지 못 정한 요청 ${cnt(g.ambiguous)}건(같은 프로젝트·금액 원가 줄이 여럿)` : "",
      ].filter(Boolean).join(" · "),
    })),
    summary: gapSummary(gapKept.rows),
    uncompared: gap.uncompared.filter((u) => !mgmtOf(u.code)).map((u) => ({ id: rid(u.code), name: `[${u.code}] ${u.name}`, reason: u.reason })),
    unassigned: gap.unassigned, balanced: gapKept.rows.every((x) => Math.abs(x.parts.reduce((a, p) => a + p.amount, 0) - x.diff) < 1),
  } : null;

  yield;
  // ── 달마다 자금 ──
  // 올해 실제: 달마다 현금·예금 들고 남(계좌 간 이체 빼고). 달말 잔액 = 오늘 잔액에서 그 뒤 움직임을 거꾸로 뺀 값.
  // 정기예금·적금 잔액(달말): 시산표의 정기예금 계정 잔액에서 그 뒤 분개장 움직임을 거꾸로 뺀다(달말 잔액과 같은 방법). 시산표가 없으면 모름.
  // 시산표에는 마감·원가 대체 전표도 들어 있으므로 되돌릴 때는 그 전표까지 든 장부 그대로(j.lines).
  const stmtAll = statementRows(inp.trial?.rows ?? null, inp.trial?.asOf ?? null, j.lines, asOf);
  // 보고서 재무 상태 표: 손익과 같은 끝 날(넣은 그해 전표 전부). 정기예금 달말 잔액(depositNow)은 기준일 것으로.
  const stmtBook = ytdEnd === asOf || opts.focus === "month" ? stmtAll : statementRows(inp.trial?.rows ?? null, inp.trial?.asOf ?? null, j.lines, ytdEnd);
  const depositNow = stmtAll ? stmtAll.filter((r) => isDeposit(r.code)).reduce((a, r) => a + r.amount, 0) : null;
  const yearMonths: MonthFlow[] = months.map((m) => {
    const mv = monthlyMoves(m);
    return {
      month: isoM(m), in: mv.in, out: mv.out, end: cashEndOf(m),
      expIn: 0, expOut: 0, events: [], complete: monthDone(m), deposit: mv.deposit,
      ...(depositNow === null ? {} : { depositEnd: depositNow - depositAfter(endOfMonth(m)) }),
    };
  });
  // 지난달(보고 달) 자금 수지: 월말은 올해 달마다 자금의 그 달(1월에 여는 작년 12월도 같은 셈), 월초는 월말에서 거꾸로.
  const lastMonthOut: ReportModel["lastMonth"] = (() => {
    const inTotal = inItems.reduce((s, x) => s + x.amount, 0), outTotal = outItems.reduce((s, x) => s + x.amount, 0);
    const end = cashEndOf(lastMonthM);
    return { month: isoM(lastMonthM), inItems, outItems, inTotal, outTotal, deposit: lm.deposit, complete: monthDone(lastMonthM), start: end - inTotal + outTotal + (lm.deposit ?? 0), end };
  })();
  const ahead = plan.items.filter((p) => p.date > asOf), planMonths = new Set(ahead.map((p) => monthOf(p.date))), planInMonths = new Set(ahead.filter((p) => p.direction === "in").map((p) => monthOf(p.date)));
  // 자금계획을 받은 달(요약 조각 date=YYYYMM, 없으면 상세 조각). 받지 않은 달은 '다 안 들어옴'(실제: 2027년 5·6월이 빈 계획인데 끝난 것처럼 보였음).
  const planGot = new Set(Object.keys((c.wehago_plan ?? c.wehago_plan_detail)?.parts ?? {}).map(planMonthOf).filter((x): x is string => !!x));
  // 확실한 예상(지급 요청·고정 지출·세금 등)은 확정(입금·출금 예정, 월말 잔액)에 넣고, 어림 예상(프로젝트 남은 예산·미수 입금)만 expIn·expOut 으로(사용자 2026-12-04).
  const roughOf = (mo: string, dir: "in" | "out") => expectedEv.filter((e) => isRough(e) && e.direction === dir && monthOf(e.date) === mo).reduce((a, e) => a + e.amount, 0);
  // 날짜별 잔액. 월말 잔액(sixMonths.end)도 여기서 읽는다(같은 셈을 두 번 하지 않게).
  const planDays = planCashDays(start.balance ?? 0, asOf, mf.days, [...expectedEv, ...mf.taxExpected]);
  const endOn = new Map(planDays.map((d) => [d.date, d.bal]));
  const cashDays: CashDay[] = [];
  for (let d = `${lastMonthM}01`; d <= asOf; d = addDays(d, 1)) { const bal = cashAtEnd(d); cashDays.push({ date: iso(d), bal, balExp: bal }); }
  if (!past) cashDays.push(...planDays);
  const sixMonths: MonthFlow[] = mf.months.map((m) => {
    const rIn = roughOf(m.month, "in"), rOut = roughOf(m.month, "out"), sIn = m.expectedIn - rIn, sOut = m.expectedOut - rOut;
    return {
    month: isoM(m.month), in: m.inflow + sIn, out: m.outflow + sOut, end: endOn.get(iso(endOfMonth(m.month)))!, expIn: rIn, expOut: rOut,
    events: [
      ...mf.loanMatches.filter((x) => monthOf(x.due) === m.month).map((x) => ({ date: iso(x.due), kind: "대출 상환" as const, label: x.tradeName, amount: x.amount })),
      ...mf.taxes.filter((t) => t.amount !== null && t.amount > 0 && monthOf(t.due) === m.month).map((t) => ({ date: iso(t.due), kind: "세금" as const, label: taxName(t), amount: t.amount! })),
    ],
    // 자금계획 줄이 하나도 없는 달은 '계획 없음'(실제 2026-11-30: 계획은 12~2월뿐인데 3·4월이 다 있는 것처럼 보였음).
    complete: planGot.has(m.month) && planMonths.has(m.month), ...(planMonths.has(m.month) ? {} : { noPlan: true }), ...(planMonths.has(m.month) && !planInMonths.has(m.month) && m.inflow + sIn === 0 ? { noIn: true as const } : {}),
  }; });
  const sixEnd = endOfMonth(mf.months.at(-1)!.month);
  const expectedAll: ExpectedItem[] = [...expectedEv, ...mf.taxExpected].filter((e) => e.date > asOf && e.date <= sixEnd)
    .sort(byDateId).map(toExpected);
  // 대표 승인이 끝난(= 이미 출금된) 요청 중 장부(프로젝트 코드·금액)에서 못 찾은 것: 요청·예상 출금에 넣지 않음(calc/projects.ts stalePayments).
  // 본인이 확인함으로 표시한 건은 이 점검에서 내린다(계산은 그대로: 원래도 예상 출금에 넣지 않는 건).
  // 본인이 출금 전표를 골라 준 건(출금 전표 고르기)도 내린다.
  const pinnedPaid = new Set(rj.paid.filter((x) => fx.vouchers[x.payId]).map((x) => x.payId));
  const stale = res.stalePayments.filter((x) => !isSeen(fx, `stale:${x.id}`, String(x.amount)) && !pinnedPaid.has(x.id));
  // 장부에 아직 없는 지급 요청(이익·비용에 넣지 않는 참고 목록): 대표 승인 전(pending, 장부에 이미 있는 것은 뺌 — unbookedPending) + 대표 승인이 끝났는데 장부에서 못 찾은 것(stale, 확인함·전표 고른 건 뺌).
  // 같은 날이면 금액 큰 순, 금액 모름(null)은 뒤로.
  const requestOrder = (a: { date: string; amount: number | null }, b: { date: string; amount: number | null }) =>
    a.date < b.date ? 1 : a.date > b.date ? -1 : (b.amount ?? -Infinity) - (a.amount ?? -Infinity) || 0;
  const unbooked: UnbookedRequest[] = [
    ...res.projects.flatMap((r) => unbookedPending(r).map((q) => ({ id: rid(q.id), date: iso(q.reg ?? q.date ?? asOf), client: q.partner, project: `[${r.code}] ${r.name}`, amount: q.amount, approved: false }))),
    ...stale.map((x) => ({ id: rid(x.id), date: iso(x.date ?? asOf), client: x.partner ?? "", project: `[${x.code}] ${projByCode.get(x.code)?.name ?? ""}`, amount: x.amount, approved: true })),
  ].sort(requestOrder);

  yield;
  // ── 점검 ──
  const integ = reuse("integ", () => runIntegrity(inp, today));
  yield;
  const dup = reuseSeen("dup", () => duplicateVouchers(lines, yearStart, asOf, fx.seen, cardsAll));
  const seenNow = Object.fromEntries([...dup.seenGroups.map((g) => [dupKey(g), dupSig(g)] as const), ...res.stalePayments.map((x) => [`stale:${x.id}`, String(x.amount)] as const)]
    .filter(([k]) => fx.seen[k] && fx.seen[k]!.sig === undefined));
  const coll = collectionHabits(ar.trades, yearStart);
  const recurringTrades = new Set(recurring.items.flatMap((x) => x.trades).map(tradeKey).filter(Boolean));
  const apTrades = calcPayables(lines, book.openingRows, asOf).trades;
  const unpaid = payablesNotInPlan(apTrades, plan.items, lateOut.paid, recurringTrades);
  const pastLeft = pastPlan(plan.items, planSettle, asOf);
  const tradeCheck = tradeCodeCheck(payRows, idx, tradeLinks.auto);
  // 지급 요청 거래처 연결 후보(계좌 일치): 요청 상세의 (은행, 끝 4자리) = 거래처 계좌의 (은행, 끝 4자리). 후보로만 보이고 잇지 않는다.
  // 거래처 계좌가 없거나 아직 못 읽었으면 칸을 만들지 않는다(예전과 같음).
  const hintsOn = (opts.accounts ?? []).some((a) => !a.deleted && a.number);
  const tradeNames = new Map<string, string>();
  if (hintsOn) for (const x of [...plan.items, ...bothYears]) { const k = tradeKey(x.tradeCode); if (k && x.tradeName) tradeNames.set(k, x.tradeName); }
  const hints: Map<string, TradeHint[]> = hintsOn ? tradeHints(rows(c, "intranet_payment_details").flatMap(([, rs]) => rs), payRows, opts.accounts!, tradeNames) : new Map();
  // 점검 줄마다 바로 처리(사용자 2026-12-02): 확인함 이름, 고르기 후보, 장부 줄 묶음.
  const seenLabels: Record<string, string> = {};
  const planById = new Map(plan.items.map((p) => [p.id, p]));
  const next = addMonths(monthOf(asOf), 1), nextEnd = endOfMonth(next);   // 「곧 나갈」의 끝: 다음 달 말일
  const inSpan = (d: string) => d > asOf && d <= nextEnd, isPlanOut = (p: PlanItem) => p.direction === "out" && inSpan(planOutOn(p));
  // 선수금 가운데 앞으로 행사 원가로 나갈 몫: 대표 보고 「실제로 쓸 수 있는 자금」과 결산의 배당 판단(soon)이 같은 값을 쓴다.
  const advance = advanceHeld({ asOf, opening, lines, allLines: allYears, prepaid: pre, payables: apTrades, planned: plan.items.filter(isPlanOut),
    requests: expectedEv.flatMap((e) => (e.source === "payment" && e.project && inSpan(e.date) ? [{ code: e.project.code, amount: netOfGross(e.amount) }] : [])), share: budget.costShare });
  // 만기에 갚는 차입처: 「만기 상환 예정」으로 정했거나 자금계획에 상환이 잡힌 것(loanForecastRows 의 planned, 6개월 밖도). 배당 판단·회사 기한이 함께 읽는다.
  const repay = new Set([...lb.loans.filter(willRepay).map((b) => b.key), ...loanFc.planned.keys()]);
  // 자금계획이 다 갚는 차입처(갚는 날)와 만기일을 직접 넣은 차입처(넣은 날)는 전망과 같은 줄(장부 잔액), 나머지는 차입금현황의 줄마다.
  const ownDue = lb.loans.filter((b) => (loanFc.planned.has(b.key) || b.dueFrom === "입력") && b.balance > 0), ownKeys = new Set(ownDue.map((b) => b.key));
  // 오늘 잔액과 곧 나갈 확실한 출금: 6개월 전망의 이번 달(나머지)·다음 달 출금 그대로. 기준일이 달 말일이면 이번 달 몫은 없다.
  const soon: SoonCash | null = past || start.balance === null ? null : (() => {
    const cur = monthOf(asOf);
    const of = (m: string) => sixMonths.find((x) => x.month === isoM(m));
    // 차입금 원금: 전망에 더한 만기 상환 · 장부 상환 패턴의 분할 상환 · 자금계획 줄이 갚는 원금(loanFc.principal. 이자·이미 잔액에서 뺀 원금은 없어 출금에 남는다).
    const loans = [
      ...mf.loanMatches.filter((x) => x.planId === null && inSpan(x.due)).map((x) => ({ trade: x.trade, amount: x.amount })),
      ...loanPay.flatMap((x) => x.events.filter((e) => inSpan(e.date)).map((e) => ({ trade: x.key, amount: e.amount }))),
      ...plan.items.filter((p) => isPlanOut(p) && loanFc.principal.has(p.id)).map((p) => ({ trade: tradeKey(p.tradeCode), amount: loanFc.principal.get(p.id)! })),
    ];
    const corp = [...plan.items.filter((p) => isPlanOut(p) && corpPlanIds.has(p.id)), ...corpTaxEv.filter((e) => inSpan(e.date))];
    const monthOut = of(cur)?.out ?? 0, sum = (xs: { amount: number }[]) => xs.reduce((s, x) => s + x.amount, 0);
    return { date: asOf, balance: start.balance, deposit: depositNow, monthOut, nextEnd, out: monthOut + (of(next)?.out ?? 0), loans, corpOut: sum(corp), advance,
      debts: [...loansAt(lb, asOf, +year).filter((l) => !ownKeys.has(l.trade)), ...ownDue.map((b) => ({ trade: b.key, name: b.name, due: loanFc.planned.get(b.key) ?? b.due, balance: b.balance }))].filter((l) => l.due).map((l) => ({ trade: l.trade, name: l.name || "차입처", due: l.due!, amount: l.balance, repay: repay.has(l.trade) })) };
  })();
  // 자금계획에 없는 지급 요청의 짝 후보: 아직 아무 요청과도 안 이은 자금계획 지급 줄 중 거래처코드가 같은 것(금액은 달라도 보임, 고르는 것은 본인).
  const planPairs = planPairIndex(plan.items);
  const actualKeys = planActualKeys(plan.items, fx.seen);
  const freePlanIds = new Set(rvp.planNotInRequests);
  const reqTrade = (payId: string) => { const t = resolveTrade(idx, str(payById.get(payId)?.파트너)); return t.status === "ok" ? t.code : ""; };
  const freePlans = (payId: string) => { const code = reqTrade(payId); return code ? plan.items.filter((p) => freePlanIds.has(p.id) && planPairs.byId.has(p.id) && tradeKey(p.tradeCode) === code) : []; };
  // 부서 칸이 빈 손익 줄(올해): 계정별 묶음. 서로 지워져 0원인 계정은 뺀다.
  const noDeptBy = new Map<string, { account: string; name: string; n: number; last: string; amount: number }>();
  for (const r of plRows(lines)) {
    const l = r.line;
    if (l.deptCode || r.date < yearStart || r.date > ytdEnd || (r.sec !== "매출" && r.sec !== "원가" && r.sec !== "판관비")) continue;
    let x = noDeptBy.get(l.account); if (!x) noDeptBy.set(l.account, x = { account: l.account, name: l.accountName, n: 0, last: "", amount: 0 });
    x.n++; x.amount += r.v; if (r.date > x.last) x.last = r.date;
  }
  const noDept = [...noDeptBy.values()].filter((x) => Math.abs(x.amount) >= 1).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
  const calcChecks: CheckResult[] = [
    ...integ.checks, ty.check, res.check, ar.check, reconcileCheck({ ...rvp, requestsNotInPlan: pickReq }, { ...rj, unpaid: rj.unpaid.filter((id) => pickReq.some((q) => q.payId === id)) }, pastLeft), tradeCheck,
    tpY.check, dup.check, unpaid.check, coll.check,
    prev.check, carryForwardMatch(inp.prevTrial?.rows ?? null, inp.prevTrial?.asOf ?? null, inp.opening ? opening : null, +year, openingSplit.kept),
  ];
  // 점검에 걸린 건 전체(화면에서 항목 아래 펼쳐 봄). 계산 모듈이 rows 를 주면 그대로, 아니면 여기서 그 점검이 센 목록을 붙인다.
  // 지급요청일이 빈 요청(인트라넷에 날짜 없음)은 등록일이 2주 안이라 들어온 것: 빈 칸 대신 그 까닭을 보인다(사용자 2026-12-08 「왜 이렇게 나와」).
  const reqRow = (payId: string) => { const r = payById.get(payId); const { due, reg } = reqWhen(payId); return { 번호: noOf(payId), 거래처: str(r?.파트너), 행사명: str(r?.행사명), 지급요청일: due ? iso(due) : reg ? `없음(등록 ${iso(reg).slice(5)})` : "없음", "금액(원)": parseLooseAmount(r?.금액) ?? "모름" }; };
  // 확인함 열쇠: 점검 줄과 조언(첫 화면 문장)이 같은 열쇠·같은 금액으로 본다.
  const apKey = (u: { tradeCode: string }) => `apnoplan:${tradeKey(u.tradeCode)}`, reqKey = (q: { payId: string }) => `notplan:${q.payId}`;
  const moreRows: Record<string, NonNullable<Check["rows"]>> = {
    // 시산표 어긋난 계정: 한글 머리·쉼표(점검 목록 하나로 합침, 2026-12-02). 잔액은 차변 +, 대변 −.
    "trial-balance": integ.mismatches.map((x) => ({ 계정: `${x.account} ${x.name}`.trim(), 구분: `${x.kind ?? "분류 미확인"}${x.flip ? " · 초기이월 부호 반대" : ""}`, "계산 잔액(원)": x.computed, "시산표(원)": x.trial ?? "모름", "차이(원)": x.diff ?? "모름" })),
    "dup-vouchers": dup.groups.map((g) => ({ 날짜: iso(g.date), 거래처: g.tradeName, 전표번호: g.vouchers.join(" · "), "금액(원)": g.amount, _fix: `seen|${dupKey(g)}` })),
    // 이름으로 코드를 못 찾은 지급 요청 거래처: 본인이 위하고 거래처를 골라 잇는다(열쇠 = 인트라넷에 적힌 이름 그대로).
    "trade-codes": (tradeCheck.rows ?? []).map((r) => { const rs = payRows.filter((x) => str(x.파트너) === String(r.name ?? "")); const vs = rs.map((x) => parseLooseAmount(x.금액)), sum = vs.reduce<number>((t, v) => t + (v ?? 0), 0), unknown = vs.filter((v) => v === null).length; return { "인트라넷 거래처": String(r.name ?? ""), "요청 건수": String(rs.length), "요청 합계(원)": unknown ? sumWithUnknown(vs) : sum, ...(unknown ? { _sum: sum, _unknown: unknown } : {}), "최근 등록일": rs.map((x) => str(x.등록일).slice(0, 10)).sort().pop() ?? "", 상태: String(r.result ?? ""), "후보 코드": String(r.codes ?? ""), ...(hintsOn ? { "후보(계좌 일치)": (hints.get(String(r.name ?? "")) ?? []).map(hintText).join(" / ") || "없음" } : {}), _fix: `trades|${String(r.name ?? "")}` }; }),
    // 자금계획에 없는 몫만 금액 칸으로 보인다(사용자 2026-12-02: 거래처 전체 채무가 보이면 안 됨). 장부 잔액·자금계획 지급은 계산 칸에 글로만.
    "payables-not-in-plan": unpaid.items.map((u) => ({ 거래처코드: u.tradeCode, 거래처: u.tradeName, "자금계획에 없는 금액(원)": u.gap, 계산: `장부 잔액 ${amt(u.balance)} − 자금계획 ${amt(u.planned)}`,
      ...seenCols(seenLabels, apKey(u), u.gap, `자금계획 없는 미지급 ${u.tradeName}`, { look: true, todo: `위하고 자금계획에 ${u.tradeName} 지급 입력(모자란 ${wonT(u.gap)})` }) })),
    // 부서 칸이 빈 손익 줄(팀별 이익에서 「부서 없음」): 계정별로 묶는다. 확인함 = 이 계정은 부서 없이 쓰는 비용(공통비)이 맞음(금액이 늘어도 다시 묻지 않음).
    "team-profit": noDept.map((x) => ({ 계정: `${x.account} ${x.name}`.trim(), "줄 수": String(x.n), "마지막 전표": iso(x.last), "금액(원)": x.amount,
      ...seenCols(seenLabels, `nodept:${x.account}`, "", `부서 없는 손익 계정 ${x.account} ${x.name}`, { look: true, todo: `위하고에서 ${x.account} ${x.name} 전표에 부서 입력(${cnt(x.n)}행)` }) })),
    "collection-days": coll.habits.filter((h) => h.avgDays > AR_DAYS).map((h) => ({ 거래처코드: h.tradeCode, 거래처: h.tradeName, "다 받은 건수": String(h.count), "평균 걸린 날": String(Math.round(h.avgDays)), "가장 늦은 날": String(h.maxDays), "금액(원)": h.amount,
      ...seenCols(seenLabels, `slow:${tradeKey(h.tradeCode)}`, `${h.count}:${Math.round(h.avgDays)}`, `입금이 늦은 거래처 ${h.tradeName}`, { look: true }) })),
    // 구분은 짧은 이름(칸이 넓어져 행사명이 잘리지 않게, 2026-12-08). 긴 뜻은 점검 내용 칸에 그대로.
    reconcile: [
      ...pickReq.map((q) => ({ 구분: "계획에 없는 요청", ...reqRow(q.payId), ...(freePlans(q.payId).length ? { _fix: `planPairs|${q.payId}` } : {}),
        ...seenCols(seenLabels, reqKey(q), q.amount, `자금계획에 없는 지급 요청 ${noOf(q.payId)}번`, { todo: `위하고 자금계획에 지급 요청 ${noOf(q.payId)}번 입력` }) })),
      ...rvp.ambiguous.map((id) => ({ 구분: fx.planPairs[id] ? "계획 선택 재확인" : "계획 후보 여럿", ...reqRow(id), ...(rvp.candidates[id]?.some(pid => planPairs.byId.has(pid)) ? { _fix: `planPairs|${id}` } : {}) })),
      ...(rj.ambiguous ?? []).map((id) => ({ 구분: "전표 후보 여럿", ...reqRow(id), ...(rj.candidates[id]?.length ? { _fix: `vouchers|${id}` } : {}) })),
      ...[...pastLeft.open, ...pastLeft.unknown].map((p) => { const key = actualKeys.get(p.id); return { 구분: pastLeft.unknown.includes(p) ? "끝났는지 판정 못 함" : `실제 ${p.direction === "in" ? "입금" : "출금"} 못 찾음`, 번호: "", 거래처: p.tradeName, 행사명: p.itemName, 지급요청일: iso(p.date), "금액(원)": p.amount,
        ...(key ? seenCols(seenLabels, key, `${p.date}:${p.amount}`, `실제를 못 찾은 자금계획 ${iso(p.date)} ${p.tradeName || p.itemName}`, { todo: `자금계획 ${iso(p.date)} ${p.tradeName || p.itemName} ${wonT(p.amount)} 실제 입출금 확인` }) : {}) }; }),
    ],
  };
  const checks: Check[] = calcChecks.map((x) => { const rows = moreRows[x.id] ?? (x.rows?.length ? x.rows : undefined); return { status: x.status, title: x.title, detail: x.detail, ...(x.label ? { label: x.label } : {}), ...(x.brief ? { brief: x.brief } : {}), ...(rows?.length ? { rows } : {}), ...(x.evidence ? { evidence: x.evidence } : {}), ...(x.holdOf ? { holdOf: x.holdOf } : {}) }; });
  checks.unshift(reconCheck);
  // 예전 「정합성 점검」 칸에만 있던 세 줄도 이 표로(점검 목록 하나로, 2026-12-02).
  checks.push(integ.duplicates ? { status: "ok", title: "중복 행", detail: `같은 행 ${cnt(integ.duplicates)}행을 한 번만 셌습니다.` } : { status: "ok", title: "중복 행", detail: "없습니다." });
  checks.push(integ.unreadable.length ? { status: "fail", title: "읽기 실패 행", detail: `${cnt(integ.unreadable.length)}행이 계산에서 빠졌습니다.`, rows: integ.unreadable.map((u) => ({ 자료: u.source, 까닭: u.reason })) } : { status: "ok", title: "읽기 실패 행", detail: "없습니다." });
  const nc = integ.nameChecks ?? [];
  checks.push(nc.length ? { status: "fail", title: "계정코드 표와 이름", detail: `${cnt(nc.length)}개 계정이 코드 표와 이름이 엇갈립니다. 계산은 코드대로 했습니다.`, rows: nc.map((x) => ({ 계정코드: x.code, 이름: x.name, 문제: x.problem })) } : { status: "ok", title: "계정코드 표와 이름", detail: "엇갈리는 계정이 없습니다." });
  // 잇는 키 점검의 줄: 프로젝트 코드 없는 장부 줄·인트라넷에 없는 장부 프로젝트는 전부(앞 20개만이 아니라) 줄마다 처리할 수 있게.
  const statRows = (s: ReturnType<typeof linkStats>[number]): NonNullable<Check["rows"]> => {
    if (s.id === "journal-project" && s.lines?.length) return s.lines.map((l) => ({ "날짜 · 전표": `${iso(l.date).slice(5)} · ${l.voucher}`, 계정: l.accountName || l.account, 거래처: l.tradeName, 적요: l.remark, "금액(원)": l.debit - l.credit,
      ...seenCols(seenLabels, `noproj:${l.date}-${l.voucher}-${l.account}`, l.debit - l.credit, `프로젝트 코드 없는 전표 ${iso(l.date)} ${l.voucher} ${l.accountName}`, { look: true, todo: `위하고에서 전표 ${iso(l.date)} ${l.voucher}(${l.accountName}) 프로젝트 입력` }) }));
    if (s.id === "project-journal") return (s.all ?? s.misses).map((x) => ({ "못 이은 것": x, _fix: `projects|${x}`, ...seenCols(seenLabels, `nointra:${x}`, "", `인트라넷에 없는 장부 프로젝트 [${x}]`) }));
    return s.misses.map((x) => ({ "못 이은 것": x.replace(/pro_num/g, "프로젝트 번호") }));
  };
  // 잇는 키 점검의 근거: 어느 키로 몇 개를 이었고 무엇을 못 이었나(전부).
  const linkEvidence = (s: ReturnType<typeof linkStats>[number]): Evidence => {
    const miss = s.lines?.length ? s.lines.map((l) => [iso(l.date), l.voucher, l.accountName || l.account, l.tradeName, l.remark, l.debit - l.credit])
      : (s.all ?? s.misses).map((x) => [x.replace(/pro_num/g, "프로젝트 번호")]);
    return {
      facts: [["견준 것", `${s.what} — 잇는 키 ${s.key.replace(/pro_num/g, "프로젝트 번호")}`], ["이은 것", `${cnt(s.ok)} / ${cnt(s.of)}`], ...(s.note ? [["덧붙임", s.note] as [string, string]] : []), ...(s.why ? [["까닭", s.why] as [string, string]] : [])],
      tables: miss.length ? [{ title: `못 이은 것 ${cnt(miss.length)}건`, heads: s.lines?.length ? ["날짜", "전표", "계정", "거래처", "적요", "금액(원)"] : ["못 이은 것"], rows: miss }] : [],
    };
  };
  const keyStats = reuse("linkStats", () => linkStats({ journal: lines, planRows: inp.planRows ?? [], loanRows, openingRows: openingRaw, projectRows: projRows, paymentRows: payRows, oldProjectRows: oldProjectRows(c), prevJournalRows: inp.prevJournalRows ?? null }));
  for (const s of keyStats) {
    const whole = s.partOf && keyStats.find((x) => x.id === s.partOf);
    const p = pctT(s.of ? s.ok / s.of : null, 1, "—");
    const brief = s.of === 0 ? `${s.what}: 자료 없음` : `${s.what} ${cnt(s.ok)} / ${cnt(s.of)}${p === null ? "" : ` (${p})`}${s.why ? `\n${s.why}` : ""}`;
    checks.push({ status: s.of === 0 ? "unknown" : s.ok === s.of ? "ok" : "fail", title: `잇는 키 · ${s.title}`, label: s.label, brief, detail: `${s.key}: ${cnt(s.ok)}/${cnt(s.of)}${p === null ? "" : ` (${p})`}${s.note ? ` · ${s.note}` : ""}${s.misses.length ? ` · 못 이은 것: ${s.misses.join(", ")}${s.of - s.ok > s.misses.length ? ` 외 ${cnt(s.of - s.ok - s.misses.length)}건` : ""}` : ""}`, ...(statRows(s).length ? { rows: statRows(s) } : {}), ...(whole ? { partOf: `잇는 키 · ${whole.title}` } : {}), evidence: linkEvidence(s) });
  }
  // 예전 인트라넷 대조: 줄마다 확인함. 금액만 다른 줄은 참고(점검 통과 여부와 상관없음). CSV 가 없으면 그 자리에서 올린다.
  const oldRows = (oldCheck.rows ?? []).map((r) => { const code = String(r.코드 ?? ""), why = String(r.상태 ?? ""); return { ...r, ...(why.startsWith("장부 매출과") ? { _info: 1 } : {}),
    ...seenCols(seenLabels, `old:${code}`, `${why}:${r["장부 매출"] ?? ""}`, `예전 인트라넷 대조 [${code}] ${why}`) }; });
  checks.push({ status: oldCheck.status, title: oldCheck.title, detail: oldCheck.detail, ...(oldCheck.label ? { label: oldCheck.label } : {}), ...(oldCheck.brief ? { brief: oldCheck.brief } : {}), ...(oldRows.length ? { rows: oldRows } : {}) });
  // 내년 목록이라고 받은 것이 올해 목록과 같으면 내년 목록을 못 받은 것이다(2026-12-01 실제). 그 줄은 쓰지 않는다.
  if (inp.nextListSame) checks.push({ status: "fail", title: "내년 인트라넷 목록 · 올해 목록과 같음", detail: `내년 목록으로 받은 ${cnt(inp.nextListSame)}행이 모두 올해 목록에 있는 프로젝트입니다. 내년 목록을 받지 못한 것이라 사용하지 않았습니다(숫자는 올해 목록만으로 계산). 확장을 0.9.2 이상으로 바꾸고 다시 모으세요.` });
  // 인트라넷 목록이 빠짐없이 들어왔는지(번호 1..가장 큰 번호). 빠졌으면 예산·지급 요청 숫자가 모자라다.
  for (const g of inp.listGaps ?? []) {
    const n = g.missing.length, src = HOLD_SOURCES.find(([, s]) => s === g.source);
    checks.push(n
      ? { status: "fail", title: `빠진 행 · ${g.label}`, detail: `번호 1~${g.max} 중 ${cnt(n)}행이 없습니다(받은 것 ${cnt(g.have)}행, 없는 번호 예: ${g.missing.slice(0, 5).join(", ")}). 확장을 새 판으로 바꾸고 다시 모으세요.`, rows: g.missing.map((n) => ({ "없는 번호": n })), ...(src ? { holdOf: { id: src[0], state: "일부" } } : {}) }
      : { status: "ok", title: `빠진 행 · ${g.label}`, detail: `번호 1~${g.max} 모두 있습니다.` });
  }
  // 같은 견적 번호 지급요청 두 줄(사용자 카드 2026-12-23): 내용이 같으면 늦은 번호 한 건만 셈(calc/payreq.ts sameQuoRows), 다르면 두 건으로 세고 여기서 확인.
  const quoBad = inp.payQuoConflicts ?? [];
  checks.push(quoBad.length
    ? { status: "fail", title: "지급 요청 · 같은 견적 번호 두 줄", detail: `같은 견적 번호인데 금액·거래처·프로젝트·지급요청일 중 다른 칸이 있는 요청 ${cnt(quoBad.length)}건. 두 건으로 따로 셉니다(출금이 두 번 잡힐 수 있음). 인트라넷에서 한 줄이 잘못 올라간 것인지 확인하세요.`,
        rows: quoBad.map((x) => ({ "견적 번호": x.quo, 번호: x.nos.join(" · "), "다른 칸": x.diff.join(", ") })) }
    : { status: "ok", title: "지급 요청 · 같은 견적 번호 두 줄", detail: "내용이 다른 같은 견적 번호 요청 없음(내용이 같은 두 줄은 번호가 늦은 한 건만 셈)" });
  // 지급요청서 금액과 원장(자금계획) 금액이 다른 건(본인 지시 2026-12-01): 어느 쪽이 맞다고 정하지 않고 둘 다 보인다.
  const diffs = Object.entries(rvp.amountDiff);
  // 본인이 「이 금액으로 확인함」을 정한 건(두 금액이 그때와 같을 때만)은 점검에서 내린다. 계산은 그대로(원장 금액).
  const amtDone = (id: string, x: { requestAmount: number; planAmount: number }) => { const a = fx.amounts[id]; return !!a && a.request === x.requestAmount && a.ledger === x.planAmount; };
  const diffsOpen = diffs.filter(([id, x]) => !amtDone(id, x)), diffsDone = diffs.length - diffsOpen.length;
  checks.push(diffsOpen.length
    ? { status: "fail", title: "지급 요청 · 원장 금액과 다름", detail: `같은 건(같은 거래처코드·같은 프로젝트 코드)인데 지급요청서 금액과 원장 금액이 다른 요청 ${cnt(diffsOpen.length)}건. 계산은 원장 금액을 사용합니다. 요청서나 전표 중 어느 쪽이 맞는지 확인하세요. 맞는 금액을 정했으면 [금액 확인]으로 「이 금액으로 확인함」을 남깁니다(장부·요청서는 그대로).`,
        rows: diffsOpen.map(([id, x]) => { const r = reqRow(id); return { 번호: r.번호, 거래처: r.거래처, 행사명: r.행사명, 지급요청일: r.지급요청일, "요청서 금액(원)": x.requestAmount, "원장 금액(원)": x.planAmount, "차이(원)": x.planAmount - x.requestAmount, "원전표 부가세대급금(원)": x.vat, _fix: `amounts|${id}` }; }) }
    : { status: "ok", title: "지급 요청 · 원장 금액과 다름", detail: diffsDone ? `없음(직접 확인함 ${cnt(diffsDone)}건은 「직접 정한 것」에서 되돌릴 수 있음)` : "없음" });
  // 출금 전표 후보가 여럿이던 요청 중 프로젝트 코드·날짜로 정한 것(사용자 결정 2026-12-01): 무엇으로 정했는지 건별로 보이고, 틀리면 [짝 고르기]로 바꾼다.
  const settled = [...rj.byProject.map((id) => [id, "프로젝트 코드"] as const), ...rj.byDate.map((id) => [id, "지급요청일"] as const)];
  if (settled.length) checks.push({ status: "ok", title: "지급 요청 · 출금 전표를 코드·날짜로 정함", detail: `같은 거래처코드·같은 금액 출금 전표가 여럿이던 요청 ${cnt(settled.length)}건을 정했습니다. 프로젝트 코드가 같은 전표가 하나뿐인 것 ${cnt(rj.byProject.length)}건, 전표 날짜가 지급요청일과 같은 전표가 하나뿐인 것 ${cnt(rj.byDate.length)}건. 다르면 줄을 펼쳐 바꾸세요.`,
    rows: settled.map(([id, why]) => { const m = rj.paid.find((x) => x.payId === id); return { ...reqRow(id), "설정 근거": why, "지정 전표": m ? `${iso(m.date)} 전표 ${m.voucher}` : "", "후보 수": String(rj.candidates[id]?.length ?? 0), _fix: `vouchers|${id}` }; }) });
  // 승인 끝난 요청의 출금 전표 후보: 요청일 앞뒤 60일 안 출금 전표 중 거래처코드나 프로젝트 코드가 같은 것(금액은 달라도 보임).
  yield;
  const outMoves = cashMovesAll(span, "00000000", asOf).filter((m) => m.direction === "out");
  const staleCands = (x: (typeof stale)[number]) => { const code = reqTrade(x.id), d = x.date ?? asOf;
    return outMoves.filter((m) => Math.abs(daysBetween(d, m.date)) <= 60 && ((code && m.trades.includes(code)) || m.projects.includes(x.code))); };
  checks.push(stale.length
    ? { status: "unknown", title: "대표 승인 완료된 지급 요청 · 장부에서 미확인", brief: linesOf(`장부에서 못 찾은 요청 ${cnt(stale.length)}건 · ${wonT(stale.reduce((a, x) => a + x.amount, 0))}`, `예: ${stale.slice(0, 3).map((x) => `[${x.code}] ${noOf(x.id)}번 ${wonT(x.amount)}`).join(", ")}`, "대표 승인이 끝나 이미 출금된 건이라 예상 출금에 반영하지 않았습니다.", "장부에 금액이 다르게 적혔거나 아직 안 기재된 것입니다."), detail: `${cnt(stale.length)}건, ${wonT(stale.reduce((a, x) => a + x.amount, 0))}(예: ${stale.slice(0, 3).map((x) => `[${x.code}] ${noOf(x.id)}번 ${wonT(x.amount)}`).join(", ")}). 대표 승인이 끝나 이미 출금된 건이라 예상 출금에 반영하지 않았습니다. 장부에 금액이 다르게 적혔거나 아직 안 기재된 것입니다.`,
        rows: stale.map((x) => ({ 번호: noOf(x.id), 프로젝트: `[${x.code}] ${projByCode.get(x.code)?.name ?? ""}`, 거래처: x.partner ?? "", 날짜: x.date ? iso(x.date) : "", "금액(원)": x.amount, ...(staleCands(x).length ? { _fix: `vouchers|${x.id}` } : {}), ...seenCols(seenLabels, `stale:${x.id}`, x.amount, `장부에서 못 찾은 승인 완료된 요청 ${noOf(x.id)}번`, { look: true }) })) }
    : { status: "ok", title: "대표 승인 완료된 지급 요청 · 장부에서 미확인", detail: "없음" });
  // 승인 칸에 처음 보는 글자: 「대표 승인 끝남 = 수락완료」로만 판단하므로 인트라넷이 글자를 바꾸면 모든 요청이 승인 전으로 보인다.
  const oddApproval = payRows.filter((r) => oddPayApproval(r).length);
  if (payRows.length) checks.push(oddApproval.length
    ? { status: "fail", title: "지급 요청 · 처음 보는 승인 글자", detail: `승인 항목에 처음 보는 값이 있는 요청 ${cnt(oddApproval.length)}건: ${[...new Set(oddApproval.flatMap(oddPayApproval))].slice(0, 5).map((v) => `「${v}」`).join(", ")}. 이 요청들은 승인 전으로 셌습니다. 인트라넷이 글자를 바꿨는지 확인이 필요합니다.`,
        rows: oddApproval.map((r) => ({ ...reqRow(payIdOf(r)), 관리팀승인: str(r.관리팀승인), 대표승인: str(r.사장님승인), ...seenCols(seenLabels, `oddapproval:${payIdOf(r)}`, `${str(r.관리팀승인)}:${str(r.사장님승인)}`, `처음 보는 승인 글자 요청 ${str(r.번호)}번`, { todo: `인트라넷 지급 요청 ${str(r.번호)}번 승인 상태 확인` }) })) }
    : { status: "ok", title: "지급 요청 · 처음 보는 승인 글자", detail: "없음" });
  // 대표 승인이 끝난(= 이미 출금된) 요청인데 자금계획 지급 줄과 짝지어진 것: 그 자금계획 줄이 이미 낸 것이면 예상 출금에 한 번 더 들어 있다.
  const paidInPlan = rvp.matched.filter((m) => approvedReq(m.payId));
  checks.push(paidInPlan.length
    ? { status: "unknown", title: "대표 승인 완료된 지급 요청 · 자금계획에 남음", label: "승인 끝난 지급 요청이 자금계획에 남음",
        brief: `자금계획에 남은 승인 끝난 요청 ${cnt(paidInPlan.length)}건 · ${wonT(paidInPlan.reduce((a, m) => a + (planById.get(m.planId)?.amount ?? 0), 0))}\n이미 낸 건이면 위하고 자금계획에서 정리하고, 다른 건이면 「확인함」으로 내립니다.`, detail: `대표 승인이 완료된 요청 ${cnt(paidInPlan.length)}건이 자금계획 지급 행과 같은 거래처코드·같은 금액으로 짝지어졌습니다(자금계획 합계 ${wonT(paidInPlan.reduce((a, m) => a + (planById.get(m.planId)?.amount ?? 0), 0))}). 기납부 건이면 위하고 자금계획에서 그 행을 정리해야 예상 출금에서 빠집니다. 같은 거래처의 다른 건이라 그대로 출금 예정액이면 「확인함」으로 내리세요.`,
        rows: paidInPlan.map((m) => { const p = planById.get(m.planId); return { ...reqRow(m.payId), "자금계획 예정일": p ? iso(p.date) : "", "자금계획 금액(원)": p?.amount ?? 0, ...seenCols(seenLabels, `paidplan:${m.payId}`, p?.amount ?? 0, `자금계획에 남은 승인 완료된 요청 ${noOf(m.payId)}번`, { todo: `위하고 자금계획에서 지급 요청 ${noOf(m.payId)}번 행 정리` }) }; }) }
    : { status: "ok", title: "대표 승인 완료된 지급 요청 · 자금계획에 남음", detail: "없음" });
  checks.push(pastUnfound.length
    ? { status: "unknown", title: "지난 지급 요청 · 출금 미확인", detail: `대표 승인 전인데 지급요청일이 지났고 자금계획에도 장부 출금에도 없는 요청 ${cnt(pastUnfound.length)}건, ${wonT(pastUnfound.reduce((a, q) => a + q.amount, 0))}. 대부분 거래처 이름으로 위하고 거래처코드를 못 찾아 못 맞춘 것입니다. 금요일 출금 목록에는 반영하지 않았습니다.`,
        rows: pastUnfound.map((q) => { const r = payById.get(q.payId); const { due } = reqWhen(q.payId); return { 번호: noOf(q.payId), 거래처: str(r?.파트너), 행사명: str(r?.행사명), 지급요청일: due ? iso(due) : "", "금액(원)": q.amount,
          ...seenCols(seenLabels, `pastreq:${q.payId}`, `${due ?? ""}:${q.amount}`, `출금 못 찾은 지난 지급 요청 ${noOf(q.payId)}번`, { todo: `지급 요청 ${noOf(q.payId)}번 출금 여부 확인` }) }; }) }
    : { status: "ok", title: "지난 지급 요청 · 출금 미확인", detail: "없음" });
  // 행사 뒤 30일이 지나도 장부에 전표가 하나도 없는 프로젝트(사용자 카드 2026-12-25 「30일 지나면 물어봄」, 판정 calc/profitgap.ts). 차이 목록에서는 그대로 뺀다.
  const skipped = new Map((gap?.uncompared ?? []).map((u) => [u.code, u]));
  const noVouchers = gapJudged.filter((x) => x.v.rule === "no-vouchers").map((x) => ({ ...x, u: skipped.get(x.code)! }));
  if (noVouchers.length) checks.push({ status: "unknown", title: "행사 끝났는데 장부에 전표 없음", brief: `장부에 전표가 하나도 없는 끝난 행사 ${cnt(noVouchers.length)}곳\n취소됐거나 다른 코드로 입력된 것이 맞으면 「확인함」으로 내립니다.`,
    detail: `행사 뒤 ${NO_VOUCHER_DAYS}일이 지났는데 이 프로젝트 코드의 매출·원가 전표가 장부에 하나도 없는 프로젝트 ${cnt(noVouchers.length)}곳입니다. 행사가 취소됐는지, 전표가 다른 코드로 들어갔는지 확인하세요.`,
    rows: noVouchers.map(({ code, name, u }) => ({ 프로젝트: `[${code}] ${name}`, "행사 끝난 날": iso(u.end!), "견적(원)": u.quote ?? "모름",
      ...seenCols(seenLabels, noVoucherKey(code), noVoucherSig(u), `장부에 전표 없는 프로젝트 [${code}]`, { todo: `[${code}] ${name} 장부 전표 확인` }) })) });
  // 마이너스로 남은 채무·원가로 안 바뀐 선급금(사용자 카드 2026-12-25, 판정 calc/minusbalance.ts·calc/prepaid.ts). 물어볼 것만 줄로, 나머지는 「지켜보는 중·판단 못 함」에. 장부 숫자는 그대로.
  const minus = past ? [] : reuseSeen("minus", () => minusBalances({ lines, prevLines: prev.lines, openingRows: book.openingRows, tradeChain: inp.tradeChain, asOf, seen: fx.seen }));
  const preAsks = past ? [] : prepaidAsks(pre, asOf, (code) => eventProj(code)?.eventDate ?? null, fx.seen, { openingRows: book.openingRows, prevLines: older });
  /** 선급금 한 건을 가르는 이름(날짜와 전표번호): 같은 날 같은 금액으로 따로 낸 것이 같은 줄로 보이지 않게. 전표가 아닌 묶음(더 대체한 거래처·이월)은 빈 글자. */
  const paidOn = (x: { date: string; voucher: string }) => (x.voucher ? `${iso(x.date)} ${x.voucher}` : "");
  // 작년부터 그대로인 미지급비용(사용자 카드 2026-12-29 「예상에서 빼고 한 번 묻기」, 판정 calc/oldaccrual.ts): 답하기 전에는 출금 예상에서 빼 두었다.
  const oldAsk = past ? [] : recurring.old.filter((x) => x.v.state === "물어볼 것");
  if (oldAsk.length) checks.push({ status: "unknown", title: "작년부터 그대로인 미지급비용", brief: `올해 한 번도 갚지 않은 미지급비용 ${cnt(oldAsk.length)}곳\n출금 예상에서 빼 두었습니다. 줄 금액이면 답한 뒤 다시 넣습니다.`,
    detail: `작년부터 장부에 그대로 남은 미지급비용이 있는 거래처 ${cnt(oldAsk.length)}곳입니다. 매주 출금 예상에 되풀이되지 않게 빼 두었습니다. 「${OLD_PAY_ANSWERS.pay}」이라고 답하면 다음 지급에 다시 넣고, 「${OLD_PAY_ANSWERS.not}」이라고 답하면 빼 둔 채 다시 묻지 않습니다. 금액이 바뀌면 다시 묻습니다.`,
    rows: oldAsk.map((x) => ({ 거래처: x.tradeName, "그대로인 금액(원)": x.old, "장부 잔액(원)": x.balance, "언제부터": `${iso(x.since)} 전부터`, _fix: `oldPays|${x.key}`, _todo: `${x.tradeName} 묵은 미지급비용 ${wonT(x.old)} 확인` })) });
  const minusAsk = minus.filter((x) => x.v.state === "물어볼 것"), preAsk = preAsks.filter((x) => x.v.state === "물어볼 것");
  if (minusAsk.length) checks.push({ status: "unknown", title: `마이너스로 ${MINUS_DAYS}일 넘게 남은 채무`, brief: `잔액이 마이너스인 거래처 ${cnt(minusAsk.length)}곳\n비용 전표가 빠졌거나 더 낸 것이면 위하고에서 고치고, 맞으면 「확인함」으로 내립니다.`,
    detail: `줄 금액이나 맡아 둔 금액인데 장부 잔액이 0보다 작은 채로 ${MINUS_DAYS}일이 넘은 거래처 ${cnt(minusAsk.length)}곳입니다. 비용(세금계산서) 전표가 빠졌는지, 더 냈는지, 다른 거래처로 입력됐는지 확인하세요.`,
    rows: minusAsk.map((x) => ({ 계정: x.account, 거래처: x.tradeName, "마이너스 금액(원)": x.amount, "시작한 날": iso(x.since), "지난 날": `${cnt(x.days)}일`,
      ...seenCols(seenLabels, x.key, x.sig, `마이너스 ${x.account} ${x.tradeName}`, { look: true, todo: `${x.tradeName} ${x.account} 마이너스 ${wonT(x.amount)} 확인` }) })) });
  if (preAsk.length) checks.push({ status: "unknown", title: `${PREPAID_DAYS}일 넘게 원가로 안 바뀐 선급금`, brief: `원가로 안 바뀐 선급금 ${cnt(preAsk.length)}건\n증빙을 받았으면 위하고에서 원가로 바꾸고, 아직이 맞으면 「확인함」으로 내립니다.`,
    detail: `먼저 낸 대금(선급금)인데 ${PREPAID_DAYS}일이 넘도록 원가로 바꾸는 전표가 없는 ${cnt(preAsk.length)}건입니다. 증빙(세금계산서)이 왔는지, 돌려받을 금액인지 확인하세요. 행사가 끝나지 않은 프로젝트 것은 묻지 않습니다.`,
    rows: preAsk.map((x) => ({ 거래처: x.tradeName, 프로젝트: x.code ? `[${x.code}] ${projByCode.get(x.code)?.name ?? res.projects.find((r) => r.code === x.code)?.name ?? ""}`.trim() : "없음", "낸 전표": paidOn(x), "남은 금액(원)": x.amount, "지난 날": `${cnt(x.days)}일`,
      ...seenCols(seenLabels, x.key, Math.round(x.amount), `원가로 안 바뀐 선급금 ${paidOn(x)} ${x.tradeName}`, { look: true, todo: `${x.tradeName} 선급금(${paidOn(x)}, ${wonT(x.amount)}) 증빙 확인` }) })) });
  // 지급 요청 날짜: 연도가 잘못 적힌 것은 같은 줄의 등록일로 바로잡아 계산한다(calc/paydate.ts). 원래 값·고친 값·근거를 건별로 보인다.
  const fixedDates = dateFixes.filter((x) => x.fixed && !x.user), askDates = dateFixes.filter((x) => !x.fixed);
  const stateOf = (key: string) => { const r = payById.get(`pay:${key}`); return r ? (isPaidApproval(r) ? "승인 완료(출금됨)" : isCeoRejected(r) ? "대표 반려(예상 출금에서 뺌)" : "승인 전") : ""; };
  if (fixedDates.length) checks.push({ status: "ok", title: "지급 요청 · 연도 바로잡음", brief: `연도를 바로잡은 요청 ${cnt(fixedDates.length)}건\n같은 줄 등록일에 가장 가까운 해로 계산했습니다(인트라넷 원자료는 그대로).`, detail: `연도가 잘못 기재된 요청 ${cnt(fixedDates.length)}건을 같은 행의 등록일을 근거로 바로잡아 계산했습니다(월·일은 그대로, 연도만 등록일에 가장 가까운 해로. 인트라넷 원자료는 그대로): ${fixedDates.slice(0, 5).map((x) => `${x.no}번 ${x.raw} → ${x.fixed}`).join(", ")}${fixedDates.length > 5 ? ` 외 ${cnt(fixedDates.length - 5)}건` : ""}.`,
    rows: fixedDates.map((x) => ({ 번호: x.no, "원래 값": x.raw, "수정값": x.fixed, "근거(등록일)": x.reg, 대표승인: stateOf(x.key) })) });
  // 지급요청일이 비었는데 등록한 지 오래된 요청(calc/requestjudge.ts no-date-old): 언제 낼지 자료로 알 수 없어 날짜를 묻는다. 취소된 요청이면 확인함.
  const asked = new Map(askDates.map((x) => [x.key, x]));
  const oldNoDate = past ? [] : [...reqJudged].flatMap(([id, v]) => (v.rule === "no-date-old" ? [{ id, key: id.replace(/^pay:/, ""), r: payById.get(id)!, why: v.why }] : []));
  const oldKeys = new Set(oldNoDate.map((x) => x.key)), askOnly = askDates.filter((x) => !oldKeys.has(x.key));
  const askN = askOnly.length + oldNoDate.length;
  if (askN) checks.push({ status: "unknown", title: "지급 요청 · 날짜 확인 필요", detail: `자료로 날짜를 정할 수 없는 요청 ${cnt(askN)}건: ${[...askOnly.map((x) => `${x.no}번 ${x.raw}`), ...oldNoDate.map((x) => `${noOf(x.id)}번 ${asked.get(x.key)?.raw || "날짜 없음"}`)].slice(0, 5).join(", ")}. 날짜로 못 읽는 값은 지급요청일이 없는 요청처럼, 나머지는 기재된 날짜 그대로 계산했습니다.`,
    rows: [...askOnly.map((x) => ({ 번호: x.no, "적힌 값": x.raw, 등록일: x.reg, 대표승인: stateOf(x.key), 까닭: x.why, _fix: `payDates|${x.key}` })),
      ...oldNoDate.map((x) => ({ 번호: noOf(x.id), "적힌 값": asked.get(x.key)?.raw || "없음", 등록일: str(x.r.등록일), 대표승인: stateOf(x.key), 까닭: x.why, _fix: `payDates|${x.key}`, ...seenCols(seenLabels, `nodate:${x.id}`, amountSig(parseLooseAmount(x.r.금액)), `지급요청일 없는 요청 ${noOf(x.id)}번`) }))] });
  // 화면에 보이는 지급 요청(금요일 출금 짝 + 자금계획에 없는 요청)마다 상세(프로젝트·품목·세부)가 들어왔는지.
  const shownReq = [...payouts.map((p) => p.request).filter((q): q is PaymentRequest => !!q), ...unplannedRequests];
  const noDetail = shownReq.filter((q) => !withDetail.has(q.id));
  if (c.intranet_payment_details) checks.push(noDetail.length
    ? { status: "fail", title: "지급 요청 상세 · 화면에 보이는 요청", detail: `${cnt(shownReq.length)}건 중 ${cnt(noDetail.length)}건은 상세(프로젝트·품목·세부)가 없습니다. 「자료 수집」로 상세를 다시 받으세요.`, rows: noDetail.map((q) => ({ 번호: noByRid.get(q.id) ?? q.id, 거래처: q.client, 날짜: q.date, "금액(원)": q.amount, _collect: 1, ...seenCols(seenLabels, `nodetail:${q.id}`, q.amount, `상세 없는 지급 요청 ${noByRid.get(q.id) ?? q.id}번`) })) }
    : { status: "ok", title: "지급 요청 상세 · 화면에 보이는 요청", detail: `${cnt(shownReq.length)}건 모두 상세가 있습니다.` });
  // 지급 요청 상세: 확장 0.7.3 은 못 읽은 건을 조각(info.못읽음)으로 남긴다. 0.11.14부터는 예전에 읽은 상세가 있으면 그 줄을 그대로 두고, 없으면 빈 조각이다.
  // 요청서 열쇠(인트라넷 주소 뒷부분 pro_num=…&quo_num=…)를 화면에는 업무 말로(열쇠는 그대로 확인함에 씀).
  const reqDocName = (k: string) => { const q = new URLSearchParams(k), pro = q.get("pro_num"), quo = q.get("quo_num"); return pro ? `프로젝트 ${pro}번${quo ? ` · 견적 ${quo.split(",").join("·")}번` : ""}` : k; };
  const unread = Object.entries(c.intranet_payment_details?.parts ?? {}).filter(([, p]) => p.info?.못읽음).map(([k]) => k);
  if (c.intranet_payment_details) checks.push(unread.length
    ? { status: "fail", title: "지급 요청 상세 · 못 읽은 건", brief: `상세를 못 읽은 요청서 ${cnt(unread.length)}건\n인트라넷에서 그 요청서가 열리는지 보고 다시 모으세요.`, detail: `${cnt(unread.length)}건(${unread.slice(0, 3).join(", ")}${unread.length > 3 ? " 등" : ""}). 인트라넷에서 그 요청서가 열리는지 보고 다시 모으세요.`, rows: unread.map((k) => ({ 요청서: reqDocName(k), _collect: 1, ...seenCols(seenLabels, `unread:${k}`, "", `못 읽은 지급 요청 상세 ${reqDocName(k)}`, { todo: `인트라넷에서 지급 요청서(${reqDocName(k)})가 열리는지 확인` }) })) }
    : { status: "ok", title: "지급 요청 상세 · 못 읽은 건", detail: "없음" });
  // 같은 자료를 여러 번 받아 다른 조각에 또 들어 있던 줄: 한 번만 셌다(예전엔 그대로 더해 같은 건이 여러 번 보였음).
  const overlap = [...(inp.overlap ?? []).filter((o) => o.source !== "wehago_plan_detail"), ...(plan.dropped ? [{ label: "위하고 자금계획(상세)", dropped: plan.dropped }] : [])];
  if (plan.zero) checks.push({ status: "ok", title: "0원 자금계획 행 · 제외", detail: `${cnt(plan.zero)}행(입금·출금 금액 없음)` });
  if (overlap.length) checks.push({ status: "ok", title: "겹쳐 받은 행 · 1회만 반영", detail: overlap.map((o) => `${o.label} ${cnt(o.dropped)}행`).join(", ") });
  if (lateOut.paid.length) {
    // 예정일 지난 자금계획 지급 중 장부에서 이미 낸 것으로 확인돼 예상 출금에서 뺀 줄(다시 세지 않음)
    const byId = new Map(plan.items.map((x) => [x.id, x]));
    const gone = lateOut.paid.map((id) => byId.get(id)).filter((x): x is NonNullable<typeof x> => !!x);
    checks.push({ status: "ok", title: "지난 자금계획 지급 · 기납부분 제외", label: "지난 자금계획 지급 · 이미 지급한 건 제외", detail: `${cnt(gone.length)}건 ${wonT(gone.reduce((t, x) => t + x.amount, 0))}: ${gone.slice(0, 3).map((x) => `${mdPad(x.date)} ${x.tradeName || x.itemName}`).join(", ")}${gone.length > 3 ? ` 외 ${cnt(gone.length - 3)}건` : ""}` });
  }

  // 줄이 없는데 통과가 아닌 점검: 점검 전체 한 줄로 [확인함]과, 풀 수 있는 곳(다시 모으기·파일 올리기)을 붙인다.
  const noOldCsv = !oldProjectRows(c);
  for (const ck of checks) {
    if (ck.status === "ok" || ck.rows?.length) continue;
    const extra: Record<string, string | number> = {};
    if (isCollectCheck(ck.title)) extra._collect = 1;
    if (ck.title === oldCheck.title && noOldCsv) extra._upload = "upload_old_projects";
    ck.rows = [checkLevelRow(ck, seenLabels, extra)];
  }
  // 확인함으로 표시한 줄은 점검에서 내린다(계산은 그대로).
  checks.splice(0, checks.length, ...applySeen(checks, fx));

  yield;
  // ── 본인이 직접 정한 것: 무엇을 어떻게 정했는지 건별로 보이고, 줄마다 되돌릴 수 있다. 지금 자료에 없는 것도 그대로 보인다(다음 수집에 다시 생기면 적용). ──
  const planLabel = (p: PlanItem) => `${iso(p.date)} ${p.tradeName || p.itemName} ${wonT(p.amount)}`;
  const partnerUsed = new Set(payRows.map((r) => str(r.파트너)));
  const proName = new Map(projRows.map((r) => [str(r.pro_num), str(r.행사명원래 ?? r.행사명)]));
  const fixLook: FixLook = {
    payNo: (id) => (payById.has(id) ? noOf(id) : undefined),
    project: (n) => proName.get(n), code: (code) => invJudged.find((y) => y.code === code)?.name,
    trade: (k) => recurring.old.find((y) => y.key === k)?.tradeName || bothYears.find((l) => tradeKey(l.tradeCode) === k)?.tradeName || undefined,
    plan: (key) => { const p = planPairs.resolve(key); return p ? planLabel(p) : undefined; },
  };
  const mine: NonNullable<Check["rows"]> = [
    ...Object.entries(fx.trades).map(([name, x]) => ({ 종류: FIX_NAMES.trades.name, 대상: name, "설정값": fixValue("trades", x, fixLook), 상태: partnerUsed.has(name) ? "적용 중" : "지금 자료에 그 이름 없음", _undo: `trades|${name}` })),
    ...Object.entries(fx.projects).map(([code, x]) => ({ 종류: FIX_NAMES.projects.name, 대상: fixTarget("projects", code, fixLook), "설정값": fixValue("projects", x, fixLook), 상태: proName.has(x.proNum) ? "적용 중" : "지금 자료에 그 프로젝트 없음", _undo: `projects|${code}` })),
    ...Object.entries(fx.payDates).map(([key, x]) => ({ 종류: FIX_NAMES.payDates.name, 대상: fixTarget("payDates", key, fixLook), "설정값": fixValue("payDates", x, fixLook), 상태: payById.has(`pay:${key}`) ? "적용 중" : "지금 자료에 그 요청 없음", _undo: `payDates|${key}` })),
    ...Object.entries(fx.planPairs).map(([id, x]) => { const p = planPairs.resolve(x.key); return { 종류: FIX_NAMES.planPairs.name, 대상: fixTarget("planPairs", id, fixLook), "설정값": fixValue("planPairs", x, fixLook), 상태: p && rvp.matched.some((m) => m.payId === id && m.planId === p.id) ? "적용 중" : planPairs.candidates.has(x.key) ? "선택 재확인" : "지금 자료에 그 행 없음", _undo: `planPairs|${id}` }; }),
    ...Object.entries(fx.vouchers).map(([id, x]) => ({ 종류: FIX_NAMES.vouchers.name, 대상: fixTarget("vouchers", id, fixLook), "설정값": fixValue("vouchers", x, fixLook), 상태: rj.paid.some((m) => m.payId === id && voucherKey(m) === x.key) ? "적용 중" : "지금 자료에 그 전표 없음", _undo: `vouchers|${id}` })),
    ...Object.entries(fx.amounts).map(([id, a]) => { const d = rvp.amountDiff[id]; return { 종류: FIX_NAMES.amounts.name, 대상: fixTarget("amounts", id, fixLook), "설정값": fixValue("amounts", a, fixLook), 상태: !d ? "지금 자료에 그 건 없음" : amtDone(id, d) ? "점검에서 내림" : "금액이 바뀌어 다시 확인 필요", _undo: `amounts|${id}` }; }),
    ...Object.entries(fx.seen).map(([k, x]) => ({ 종류: FIX_NAMES.seen.name, 대상: !k.startsWith("dup:") && !k.startsWith("stale:") ? seenName(k, seenLabels) : k.startsWith("dup:") ? `중복 의심 전표 ${iso(k.split(":")[1] ?? "")} ${(k.split(":")[2] ?? "").replace(/,/g, " · ")}` : `장부에서 못 찾은 요청 ${noOf(k.replace(/^stale:/, ""))}번`, "설정값": x.sig === REOPENED ? REOPENED : "확인함", 상태: x.sig === REOPENED ? REOPENED : "점검에서 내림", _undo: `seen|${k}` })),
    ...Object.entries(fx.invoices).map(([code, x]) => { const u = invJudged.find((y) => y.code === code), rule = u?.v.rule; return { 종류: FIX_NAMES.invoices.name, 대상: fixTarget("invoices", code, fixLook), "설정값": fixValue("invoices", x, fixLook),
      상태: !u ? "지금 자료에 그 프로젝트 없음" : rule === "more" || rule === "inv-done" ? "적용 중" : rule === "again" ? `${INVOICE_DAYS}일이 지나 다시 확인 필요` : u!.v.state !== "끝남" && x.sig !== invoiceSig(u) ? "금액이 바뀌어 다시 확인 필요" : u.v.why, _undo: `invoices|${code}` }; }),
  ];
  mine.push(...Object.entries(fx.oldPays).map(([k, x]) => { const u = recurring.old.find((y) => y.key === k); return { 종류: FIX_NAMES.oldPays.name, 대상: fixTarget("oldPays", k, fixLook), "설정값": fixValue("oldPays", x, fixLook),
    상태: !u ? "지금 출금 예상에 그 거래처 없음" : u.v.rule === "old-ask" ? "금액이 바뀌어 다시 확인 필요" : u.v.state === "끝남" && u.old ? "적용 중" : u.v.why, _undo: `oldPays|${k}` }; }));
  if (mine.length) checks.push({ status: "ok", title: "직접 정한 것", detail: `본인이 점검에서 직접 정한 ${cnt(mine.length)}건을 계산에 썼습니다. 장부 값은 바꾸지 않았고, 행마다 되돌릴 수 있습니다.`, rows: mine });
  // 「없음」으로 끝난 점검도 무엇을 몇 건 살펴봤는지 근거에 남긴다(2026-12-08).
  const nApproved = payRows.filter((r) => isPaidApproval(r)).length;
  const looked: Record<string, string> = {
    "중복 행": `같은 행으로 한 번만 센 것 ${cnt(integ.duplicates)}행`,
    "읽기 실패 행": `계산에서 빠진 행 ${cnt(integ.unreadable.length)}행`,
    "계정코드 표와 이름": `분개장 계정 ${cnt(new Set(lines.map((l) => l.account)).size)}개`,
    "지급 요청 · 원장 금액과 다름": `자금계획과 짝 지은 요청 ${cnt(rvp.matched.length)}건 중 금액이 다른 것 ${cnt(diffs.length)}건(직접 확인함 ${cnt(diffsDone)}건)`,
    "지급 요청 · 출금 전표를 코드·날짜로 정함": `출금 전표와 짝 지은 요청 ${cnt(rj.paid.length)}건`,
    "대표 승인 완료된 지급 요청 · 장부에서 미확인": `대표 승인 끝난 요청 ${cnt(nApproved)}건 · 장부 출금 전표 ${cnt(outMoves.length)}건`,
    "지급 요청 · 처음 보는 승인 글자": `지급 요청 ${cnt(payRows.length)}건의 관리팀·대표 승인 칸`,
    "대표 승인 완료된 지급 요청 · 자금계획에 남음": `자금계획과 짝 지은 요청 ${cnt(rvp.matched.length)}건 중 대표 승인 끝난 것 ${cnt(paidInPlan.length)}건`,
    "지난 지급 요청 · 출금 미확인": `지급 요청 ${cnt(payRows.length)}건 중 대표 승인 끝난 것 ${cnt(nApproved)}건은 뺌`,
    "지급 요청 상세 · 화면에 보이는 요청": `화면에 보이는 요청 ${cnt(shownReq.length)}건`,
    "지급 요청 상세 · 못 읽은 건": `받은 상세 ${cnt(Object.keys(c.intranet_payment_details?.parts ?? {}).length)}건`,
    "0원 자금계획 행 · 제외": `자금계획 ${cnt(plan.items.length + plan.zero)}행`,
  };
  for (const k of checks) { const v = looked[k.title]; if (v) k.evidence = { facts: [...(k.evidence?.facts ?? []), ["살펴본 것", v]], tables: k.evidence?.tables ?? [] }; }
  // 고르기 창에 보일 후보. 거래처는 장부·자금계획에 나온 (코드, 이름) 전부. 프로젝트는 행사명에 [코드]가 없거나 그 코드가 장부에 아직 없는 인트라넷 프로젝트만
  // (이미 장부와 이어진 프로젝트에 또 이으면 예산이 두 번 잡히므로).
  // 위하고 거래처(코드)마다 장부에서 볼 수 있는 것: 전표 줄 수, 마지막 전표일·계정·적요. 이름이 아니라 이 근거로 고르게 한다.
  const tradeOpt = new Map<string, { name: string; n: number; last: string; acct: string; memo: string; plan: number }>();
  const tOf = (code: string, name: string) => { const k = tradeKey(code); if (!k || !name) return null; let t = tradeOpt.get(k); if (!t) tradeOpt.set(k, t = { name, n: 0, last: "", acct: "", memo: "", plan: 0 }); return t; };
  for (const l of bothYears) { const t = tOf(l.tradeCode, l.tradeName); if (!t) continue; t.name = l.tradeName; t.n++; if (l.date >= t.last) { t.last = l.date; t.acct = l.accountName; t.memo = l.remark; } }
  for (const p of plan.items) { const t = tOf(p.tradeCode, p.tradeName); if (t) t.plan++; }
  const ledgerCodes = new Set(lines.map((l) => l.projectCode).filter(Boolean));
  const planSub = (p: PlanItem) => [p.direction === "out" ? "지급" : "입금", p.itemName, p.itemCode, p.tradeCode ? `거래처코드 ${tradeKey(p.tradeCode)}` : "", p.ref ? `원전표 ${p.ref}` : "", p.remark].filter(Boolean).join(" · ");
  const voucherLines = (date: string, voucher: string) => byVoucher.get(voucherKey({ date, voucher })) ?? [];
  const lineRow = (l: JournalLine) => [`${iso(l.date)} ${l.voucher}`, l.accountName, l.debit, l.credit, l.tradeName, l.remark];
  const LINE_HEADS = ["전표", "계정", "차변(원)", "대변(원)", "거래처", "적요"];
  // 지급 요청 한 건의 원자료(인트라넷 지급요청서 줄 + 상세).
  const dateFixOf = new Map(dateFixes.map((x) => [x.key, x]));
  const reqFacts = (payId: string): [string, string][] => {
    const r = payById.get(payId); if (!r) return [["요청", `${noOf(payId)}번(지금 자료에 없음)`]];
    const no = str(r.번호), d = detailOf.get(payDetailKey(r)), f = dateFixOf.get(payReqKey(r)), { due } = reqWhen(payId);
    const out: [string, string][] = [["요청 번호", `${no}번`], ["거래처(파트너)", str(r.파트너)], ["행사명", str(r.행사명)], ["금액", wonT(parseLooseAmount(r.금액), "모름")],
      ["지급요청일", f ? `기재된 값 ${f.raw}${f.fixed ? ` → ${f.fixed}` : ""}` : due ? iso(due) : "없음"], ["등록일", str(r.등록일)], ["대표 승인", isPaidApproval(r) ? "승인 완료(출금됨)" : isCeoRejected(r) ? "대표 반려(예상 출금에서 뺌)" : "승인 전"],
      ["품목", itemsOf(d?.품목)], ["세부사항", str(d?.세부사항)]];
    return out.filter(([, v]) => v);
  };
  const REQ_FROM = "인트라넷 지급요청서";
  // 근거는 점검 창을 열 때 그 한 건만 만든다(열쇠만 먼저 둔다). 점검 줄이 수백 개라 미리 다 만들면 장부를 그만큼 되풀이해 훑는다(2026-12-28 느림 고침).
  const subjects: Record<string, FixSubject> = {};
  const subject = (key: string, make: () => FixSubject | null) => {
    let made: FixSubject | null | undefined;
    Object.defineProperty(subjects, key, { configurable: true, enumerable: true, get: () => (made === undefined ? (made = make()) : made) ?? undefined });
  };
  const TOP = 8;
  // 거래처: 그 이름으로 올라온 지급 요청들(최근 것부터)
  for (const row of [...(tradeCheck.rows ?? []), ...Object.entries(tradeLinks.auto).map(([name, x]) => ({ name, result: "프로젝트 코드·금액으로 저절로 연결", codes: `${x.code} ${x.tradeName}` }))]) {
    const name = String(row.name ?? "");
    subject(`trades|${name}`, () => {
      const rs = payRows.filter((r) => str(r.파트너) === name).sort((x, y) => str(y.등록일).localeCompare(str(x.등록일)));
      return {
      from: `${REQ_FROM}의 거래처(파트너) 이름`, to: "위하고 거래처코드(장부·자금계획에 나온 거래처)",
      facts: [["인트라넷 거래처", name], ["이 이름의 지급 요청", `${cnt(rs.length)}건 · 합계 ${sumWithUnknown(rs.map((r) => parseLooseAmount(r.금액)), wonT)}`], ["지금 상태", String(row.result ?? "") + (row.codes ? ` (${row.codes})` : "")]],
      table: { heads: ["번호", "등록일", "금액(원)", "행사명", "품목"], rows: rs.slice(0, TOP).map((r) => [str(r.번호), str(r.등록일).slice(0, 10), parseLooseAmount(r.금액) ?? "모름", str(r.행사명), itemsOf(detailOf.get(payDetailKey(r))?.품목)]), ...(rs.length > TOP ? { more: rs.length - TOP } : {}) },
      };
    });
  }
  // 프로젝트: 장부에서 그 코드로 적힌 것(프로젝트명 원문, 기간, 매출·원가, 거래처)
  const projSubject = (code: string): FixSubject => {
    const ls = lines.filter((l) => l.projectCode === code).sort((x, y) => x.date.localeCompare(y.date));
    const names = [...new Set(ls.map((l) => l.project))], trades = new Map<string, number>();
    for (const l of ls) if (l.tradeName) trades.set(l.tradeName, (trades.get(l.tradeName) ?? 0) + l.debit + l.credit);
    const pr = res.projects.find((x) => x.code === code);
    return {
      from: "장부(위하고 분개장)의 프로젝트 코드", to: "인트라넷 프로젝트(예산·지급요청서가 달린 것)",
      facts: ([["장부 프로젝트 코드", `[${code}]`], ["장부 프로젝트명", names.slice(0, 3).join(" / ")], ["전표 기간", ls.length ? `${iso(ls[0]!.date)} ~ ${iso(ls.at(-1)!.date)} · ${cnt(ls.length)}줄` : "올해 장부에 없음"],
        ["장부 매출·원가", pr ? `매출 ${wonT(pr.whole.revenue)} · 원가 ${wonT(pr.whole.cost)}` : ""], ["거래처", [...trades].sort((x, y) => y[1] - x[1]).slice(0, 4).map(([n]) => n).join(", ")]] as [string, string][]).filter(([, v]) => v),
      table: { heads: LINE_HEADS, rows: ls.slice(-TOP).map(lineRow), ...(ls.length > TOP ? { more: ls.length - TOP } : {}) },
    };
  };
  // [보기] 창: 그 건의 원자료(장부 줄). 이름이 아니라 코드·전표 번호로 고른 줄만.
  const tableOf = (ls: readonly JournalLine[]): FixSubject["table"] => ({ heads: LINE_HEADS, rows: ls.slice(-TOP * 2).map(lineRow), ...(ls.length > TOP * 2 ? { more: ls.length - TOP * 2 } : {}) });
  const byDate = (a: JournalLine, b: JournalLine) => a.date.localeCompare(b.date);
  const lookOf = (key: string): FixSubject | null => {
    const [head, ...rest] = key.split(":"), k = rest.join(":");
    if (head === "unplanned" || head === "noproj") {
      const [date = "", voucher = ""] = k.split("-"), ls = linesOfVoucher.get(voucherKey({ date, voucher })) ?? [];
      return { from: "장부(위하고 분개장)의 전표", to: head === "unplanned" ? "확인함: 계획 없이 오간 것이 맞음(전표는 그대로)" : "확인함: 프로젝트 없는 손익이 맞음(전표는 그대로)", facts: [["날짜", iso(date)], ["전표", voucher], ["줄 수", `${cnt(ls.length)}행`]], table: tableOf(ls) };
    }
    if (head === "apnoplan") {
      const u = unpaid.items.find((x) => tradeKey(x.tradeCode) === k);
      if (!u) return null;
      const mine = (l: JournalLine) => tradeKey(l.tradeCode) === k;
      const cur = lines.filter((l) => mine(l) && l.date <= asOf && inAny(l.account, AP_LINES));
      const pl = plan.items.map((p, i) => ({ p, link: planLinks[i]! })).filter(({ p }) => p.direction === "out" && !paidLate.has(p.id) && tradeKey(p.tradeCode) === k);
      const ev = payableEvidence({ lines: cur, prevLines: prev.lines ? prev.lines.filter(mine) : null, opening: u.balance - cur.reduce((s, l) => s + l.credit - l.debit, 0),
        plan: pl.map(({ p, link }) => { const os = link.status === "하나" || link.status === "여럿" ? link.lines : []; return { id: p.id, date: p.date, amount: p.amount, label: os[0]?.remark || p.label, linked: os }; }) });
      const sp = ev.split, y = yearStart.slice(0, 4), gl = ev.gapLines;
      return {
        title: u.tradeName, from: "장부(위하고 분개장)의 이 거래처 채무와 위하고 자금계획 지급", to: "확인함(장부는 그대로)",
        facts: [["거래처", `${u.tradeName} (${k})`], [`${+y - 1}년 말에서 넘어온 미지급`, wonT(sp.opening)], [`${y}년 새로 생긴 미지급`, wonT(sp.credit)], [`${y}년 지급한 것`, `− ${wonT(sp.debit)}`],
          ["장부 잔액", wonT(sp.balance)], ["자금계획 지급(안 낸 것)", `− ${wonT(sp.planned)}`], ["자금계획에 없는 금액", wonT(sp.gap)],
          ["어느 전표인가", gl.status === "one" ? `아래 「자금계획에 없는 몫」 ${cnt(gl.lines.length)}건의 합이 원 단위까지 같고, 그런 조합은 이것 하나뿐입니다.` : gl.lines.length ? "같은 금액 출금이 없는 전표 중 합이 딱 맞는 조합이 없거나 여럿이라 정할 수 없습니다. 후보 전표를 보입니다." : "작년 분개장이 없어 어느 전표인지 찾을 수 없습니다."]],
        sections: [
          { title: `자금계획 ${cnt(ev.planRows.length)}줄`, note: "자금계획 지급 줄마다 이어진 장부 원전표(원전표 날짜·거래처코드·금액이 같은 줄)", table: { heads: ["지급 예정일", "원전표", "적요", "금액(원)"], rows: ev.planRows.map((r) => [iso(r.date), r.origin || "못 이음", r.label, r.amount]) } },
          { title: gl.status === "one" ? `자금계획에 없는 몫 ${cnt(gl.lines.length)}건` : `후보 전표 ${cnt(gl.lines.length)}건`, note: gl.status === "one" ? "같은 금액 출금 기록이 없는 전표 중 합이 차이와 같은 것" : "같은 금액 출금 기록이 없는 전표(자금계획과 이은 줄은 뺌)", table: { heads: LINE_HEADS, rows: gl.lines.map(lineRow) } },
          { title: "장부 채무 행 전체", note: `${y}년 이 거래처 미지급금·외상매입금 행`, table: { heads: LINE_HEADS, rows: cur.map(lineRow) } },
        ],
      };
    }
    if (head === "minus") {
      const x = minus.find((m) => m.key === key);
      return x ? { from: `장부(위하고 분개장)의 이 거래처 ${x.account} 전표`, to: "확인함(장부는 그대로)", facts: [["거래처", x.tradeCode ? `${x.tradeName} (${x.tradeCode})` : x.tradeName], ["장부 잔액", signedWonT(-x.amount)], ["마이너스가 시작한 날", iso(x.since)]],
        table: tableOf(minusLines(key, bothYears, asOf).sort(byDate)) } : null;
    }
    if (head === "prepaid") {
      const x = preAsks.find((p) => p.key === key);
      return x ? { from: "장부(위하고 분개장)의 이 거래처 선급금 전표", to: "확인함(장부는 그대로)", facts: [["거래처", `${x.tradeName} (${x.tradeCode})`], ["낸 전표", paidOn(x)], ["원가로 안 바뀐 금액", wonT(x.amount)]],
        table: tableOf(allYears.filter((l) => l.date <= asOf && inGroup(l.account, "prepayment") && tradeKey(l.tradeCode) === tradeKey(x.tradeCode)).sort(byDate)) } : null;
    }
    if (head === "slow") {
      const ls = lines.filter((l) => tradeKey(l.tradeCode) === k && inAny(l.account, ["receivable", "notesReceivable"])).sort(byDate);
      const h = coll.habits.find((x) => tradeKey(x.tradeCode) === k);
      const facts: [string, string][] = h ? [["거래처", `${h.tradeName} (${k})`], ["다 받은 건수", `${cnt(h.count)}건`], ["평균 걸린 날", `${Math.round(h.avgDays)}일`], ["가장 늦은 날", `${h.maxDays}일`]] : [["거래처코드", k]];
      return { from: "장부(위하고 분개장)의 이 거래처 매출·채권 줄", to: "확인함(장부는 그대로)", facts, table: tableOf(ls) };
    }
    if (head === "nodept") {
      const ls = lines.filter((l) => l.account === k && !l.deptCode && l.date >= yearStart && l.date <= ytdEnd).sort(byDate), x = noDept.find((y) => y.account === k);
      return { from: "장부(위하고 분개장)의 부서 항목이 빈 행", to: "확인함: 이 계정은 부서 없이 사용하는 비용(공통비)이 맞음", facts: [["계정", `${k} ${x?.name ?? ""}`.trim()], ["줄 수", `${cnt(ls.length)}행`], ["금액", wonT(x?.amount ?? 0)]], table: tableOf(ls) };
    }
    if (head === "stale") return { from: `${REQ_FROM} 한 건(대표 승인 완료, 장부에서 미확인)`, to: "출금 전표 선택 또는 확인함(계산은 그대로)", facts: reqFacts(k) };
    return null;
  };
  yield;
  for (const ck of checks) for (const r of ck.rows ?? []) {
    const look = String(r._look ?? "");
    if (look && !(`look|${look}` in subjects)) subject(`look|${look}`, () => lookOf(look));
    const fix = String(r._fix ?? ""); if (!fix || fix in subjects) continue;
    const [kind, ...rest] = fix.split("|"), key = rest.join("|");
    if (kind === "projects") subject(fix, () => projSubject(key));
    else if (kind === "payDates") subject(fix, () => ({ from: `${REQ_FROM}의 지급요청일`, to: "본인이 넣는 날짜(인트라넷 원자료는 그대로)", facts: reqFacts(`pay:${key}`) }));
    else if (kind === "planPairs") subject(fix, () => ({ from: `${REQ_FROM} 한 건`, to: "위하고 자금계획의 지급 행", facts: reqFacts(key) }));
    else if (kind === "vouchers") subject(fix, () => ({ from: `${REQ_FROM} 한 건`, to: "장부(위하고 분개장)의 출금 전표", facts: reqFacts(key) }));
    else if (kind === "amounts") { const d = rvp.amountDiff[key]; subject(fix, () => ({ from: `${REQ_FROM} 한 건(요청서 금액과 장부 금액이 다름)`, to: "맞다고 보는 금액(장부·요청서는 그대로, 계산은 장부 금액)", facts: [...(d ? [["요청서 금액", wonT(d.requestAmount)], ["장부(원장) 금액", wonT(d.planAmount)]] as [string, string][] : []), ...reqFacts(key)] })); }
    else if (kind === "oldPays") { const x = recurring.old.find((y) => y.key === key); if (x) subject(fix, () => ({ sig: x.sig, from: "장부(위하고 분개장)의 이 거래처 미지급비용", to: "출금 예상에 넣을지(장부는 그대로)", facts: [["거래처", `${x.tradeName} (${x.tradeCode})`], ["작년부터 그대로인 금액", wonT(x.old)], ["장부 잔액", wonT(x.balance)], ["언제부터", `${iso(x.since)} 전부터 한 번도 이보다 줄지 않음`]],
      table: tableOf(bothYears.filter((l) => l.date <= asOf && isCode(l.account, "accruedExpense") && tradeKey(l.tradeCode) === key).sort(byDate)) })); }
    else if (kind === "seen" && key.startsWith("stale:")) subject(fix, () => ({ from: `${REQ_FROM} 한 건(대표 승인 완료, 장부에서 미확인)`, to: "확인함 표시(점검에서 내림, 계산은 그대로)", facts: reqFacts(key.slice(6)) }));
    else if (kind === "seen" && key.startsWith("dup:")) {
      const g = dup.groups.find((x) => dupKey(x) === key);
      if (g) subject(fix, () => ({ sig: dupSig(g), from: "장부(위하고 분개장)의 같은 날·같은 거래처·같은 금액 전표들", to: "확인함 표시(중복이 아님. 전표는 그대로)", facts: [["날짜", iso(g.date)], ["거래처", g.tradeName], ["금액", wonT(g.amount)], ["전표번호", g.vouchers.join(" · ")]],
        table: { heads: LINE_HEADS, rows: g.vouchers.flatMap((v) => voucherLines(g.date, v).map(lineRow)) } }));
    }
  }
  // 고르기 창에 보일 후보. 거래처는 장부·자금계획에 나온 (코드, 이름) 전부. 프로젝트는 행사명에 [코드]가 없거나 그 코드가 장부에 아직 없는 인트라넷 프로젝트만
  // (이미 장부와 이어진 프로젝트에 또 이으면 예산이 두 번 잡히므로). 후보마다 비교할 근거(sub)를 붙이고, 대신 골라 주지는 않는다.
  // 계좌 일치 후보 → 고르기 창 후보(같은 거래처코드는 한 줄로, 근거를 이어 붙임). 장부 근거(tradeOpt)도 함께.
  const hintOptions = (hs: TradeHint[]): FixOption[] => hintOptionsOf(hs, tradeOpt);
  const fixOptions: FixOptions = {
    look: fixLook,
    trades: tradeOptionsOf(tradeOpt, fx.trades, payRows.map((r) => str(r.파트너))),
    projects: projRows.filter((r) => { const code = projectCode(r.행사명원래 ?? r.행사명); return str(r.pro_num) && (!code || !ledgerCodes.has(code)) && !Object.values(fx.projects).some((x) => x.proNum === str(r.pro_num)); })
      .map((r) => ({ v: str(r.pro_num), label: str(r.행사명), sub: [str(r.클라이언트), str(r.행사일) ? `행사일 ${str(r.행사일)}` : "", str(r.팀), (() => { const q = parseLooseAmount(r.견적금액) || parseLooseAmount(r.사전견적) || 0; return q ? `견적 ${wonT(q)}` : "견적 금액 없음"; })(), `인트라넷 ${str(r.pro_num)}번`].filter(Boolean).join(" · ") })),
    plans: Object.fromEntries([...Object.entries(rvp.candidates), ...pickReq.map((q) => [q.payId, freePlans(q.payId).map((p) => p.id)] as const).filter(([, xs]) => xs.length)].map(([id, ps]) => [id, ps.filter(pid => planPairs.byId.has(pid)).map(pid => planById.get(pid)!).map((p) => ({ v: planPairs.byId.get(p.id)!, label: planLabel(p), sub: planSub(p) }))])),
    vouchers: Object.fromEntries([...Object.entries(rj.candidates), ...stale.map((x) => [x.id, staleCands(x)] as const).filter(([, ms]) => ms.length)].map(([id, ms]) => [id, ms.map((m) => ({ v: m.key, label: `${iso(m.date)} 전표 ${m.voucher} ${wonT(m.amount)}`,
      sub: voucherLines(m.date, m.voucher).map((l) => `${l.accountName} ${l.debit ? `차 ${amt(l.debit)}` : `대 ${amt(l.credit)}`}${l.tradeName ? ` ${l.tradeName}` : ""}${l.remark ? ` (${l.remark})` : ""}`).join(" / ") }))])),
    subjects,
    amounts: Object.fromEntries(diffs.map(([id, x]) => [id, { request: x.requestAmount, ledger: x.planAmount }])),
    ...(hintsOn ? { tradeHints: Object.fromEntries([...hints].map(([name, hs]) => [name, hintOptions(hs)])) } : {}),
  };

  yield;
  // ── 거래처·지급 요청 한눈에(사용자 선택 2026-12-02): 이미 있는 숫자를 거래처코드로 한 줄에 ──
  const lateCode = (id: string) => id.startsWith("ar:") ? id.split(":")[1] ?? "" : planById.get(id.replace(/^late:/, ""))?.tradeCode ?? "";
  const clients = clientRows({
    sales: byTrade(lines, yearStart, asOf, "sales"), purchases: byTrade(lines, yearStart, asOf, "purchase"),   // 미수·미지급과 같은 날까지(한 줄에서 견줌)
    ar: ar.trades, ap: apTrades,
    late: [...inflow.events.filter((e) => e.lateFrom && e.lateFrom < asOf), ...inflow.stale].map((e) => ({ tradeCode: lateCode(e.id), amount: e.amount })),
    planIn: past ? [] : incoming.rows,
    planOut: past ? [] : openOuts.map((p) => ({ tradeCode: p.tradeCode, tradeName: p.tradeName || p.itemName || p.label, date: iso(planOutOn(p)), amount: p.amount, projects: payeeProjects(soleVoucherLines(linkOf.get(p.id), linesOfVoucher), p.tradeCode).map((code) => ({ code: rid(code), name: projName(code) })) })),
    habits: coll.habits, projectName: projName,
  }, rid);
  const requests: RequestRow[] = payRows.map((r): RequestRow | null => {
    const payId = payIdOf(r), q = reqSeen(payId);
    if (!q) return null;
    const paid = isPaidApproval(r), reg = payReg(r), due = payDue(r);
    return { id: q.id, date: reg ? iso(reg) : q.date, client: q.client, project: q.project, amount: q.amount, state: paid ? "승인 끝남" : "승인 전",
      rule: reqJudged.get(payId)?.rule, approval: APPROVAL_TEXT[payStage(r)], due: due ? iso(due) : null, inPlan: planLeft(payId), planOn: reqRule(payId, "planned") ? iso(planOutOn(planById.get(planOfReq.get(payId)!)!)) : null, what: [q.item, q.detail].filter(Boolean).join(" ") || q.reason };
  }).filter((x): x is RequestRow => !!x).sort(requestOrder);
  // 요청 안 올라온 지급(사용자 카드 2026-12-27): 자금계획 지급 줄마다 지급 요청과 견준 결과(rvp)를 읽는다. 요청이 있을 수 있는 줄은 「없음」으로 정하지 않고 까닭을 적는다.
  const cashOut = new Set(rj.paid.map((x) => x.payId)), sentReq = (id: string) => isPaidApproval(payById.get(id)!) || (cashOut.has(id) && reqRule(id, "booked"));   // 이미 낸 요청: 대표 승인 끝, 또는 위 판정이 장부에 있다고 보고 출금 전표도 찾은 것(원가만 있거나 자금계획에 지급이 남은 것은 아직 안 낸 것)
  const looseReqs = [...payById.keys()].filter((id) => !planOfReq.has(id) && !sentReq(id) && !reqRule(id, "rejected"));   // 자금계획과 짝이 없는 아직 안 낸 요청(금액을 못 읽은 것도)
  const planNoRequest = !payRows.length || past ? undefined : openOuts.flatMap((p): PlanNoRequest[] => {
    const payId = reqOfPlan.get(p.id), diff = payId && rvp.amountDiff[payId], origins = originsOf(p.id), origin = origins[0] ?? [], byVoucher = origins.map((ls) => payeeProjects(ls, p.tradeCode)), codes = [...new Set(byVoucher.flat())];
    const same = freePlanIds.has(p.id) ? looseReqs.find((id) => parseLooseAmount(payById.get(id)!.금액) === p.amount) : undefined;
    const kin = looseReqs.some((id) => reqTrade(id) === tradeKey(p.tradeCode) && (() => { const c = payProject(payById.get(id)!, projRef).code; return !c || codes.includes(c); })());
    const why = payId ? (reqRule(payId, "rejected") ? "짝이 되는 지급 요청을 대표가 반려했습니다." : diff ? linesOf("요청은 있는데 금액이 다릅니다.", `요청 ${wonT(diff.requestAmount)} · 자금계획 ${wonT(diff.planAmount)}`) : sentReq(payId) ? linesOf("짝이 되는 지급 요청은 이미 낸 것입니다.", "새 요청이 필요한지 봅니다.") : null)
      : !freePlanIds.has(p.id) ? "거래처와 금액이 같은 지급이 여럿이라 어느 요청의 것인지 정하지 못했습니다."
      : kin ? linesOf("같은 거래처의 지급 요청이 있는데 금액이 이 지급과 다릅니다.", "나눠 올렸거나 합쳐 올린 요청인지 봅니다.")
      : same ? `금액이 같은 지급 요청(${str(payById.get(same)!.파트너)})이 있는데 거래처나 프로젝트가 맞지 않습니다.` : !origin.length ? "자금계획과 금액이 같은 원전표를 장부에서 찾지 못해 요청서가 필요한 지급인지 알 수 없습니다."
      : codes.length && byVoucher.some((x) => !x.length) ? "금액이 같은 원전표가 여럿이고 프로젝트가 있는 것과 없는 것이 섞여 있습니다." : "";
    if (why === null) return [];
    return [{ id: rid(p.id), client: p.tradeName || p.itemName || p.label, booked: origin[0] ? iso(origin[0].date) : null, projects: codes.map((c) => ({ code: rid(c), name: projName(c) })), what: origin.find((l) => l.credit === p.amount)?.remark || p.itemName,
      due: iso(planOutOn(p)), amount: p.amount, ...(why ? { kind: "check" as const, why } : { kind: codes.length ? "missing" as const : "none" as const }) }];
  }).sort((a, b) => (a.due < b.due ? -1 : a.due > b.due ? 1 : b.amount - a.amount));

  yield;
  // ── 조언 ──
  const fourWeeks: ReportModel["fourWeeks"] = { opening: start.balance ?? 0, ...(start.balance === null ? { noBalance: true as const } : {}), payDate: iso(payDate), weeks: isoWeeks(fw.weeks), expected, ...nowFlows, settled: settledMoves, ...(cashAt ? { cashAt } : {}) };
  // 잔액 조언은 대표 보고 「4주 중 가장 적은 잔액」과 같은 한 벌(projectFourWeeks: 자금계획 + 확실한 예상 + 금요일 출금)에서. 통장 잔액을 모르면 하지 않음.
  const fwLow = start.balance === null ? null : projectFourWeeks(fourWeeks, payouts).low;
  const holds = holdChecks(checks, srcHolds);
  const gapV = new Map(gapJudged.map((x) => [x.code, x.v]));
  const gapRowsOut: ProfitGapRow[] = (profitGapOut?.rows ?? []).map((r) => { const v = gapV.get(r.code); return v && r.diff && !past ? { ...r, v, sig: gapSig(r) } : r; });
  const ended = gapRowsOut.filter((r) => AUTO_ENDED.has(r.v?.rule ?? ""));
  const settledNow = Object.fromEntries(ended.filter((r) => !fx.closed[gapSeenKey(r.code)]).map((r) => [gapSeenKey(r.code), gapSig(r)]));
  // 스스로 끝낸 것은 지우지 않고 까닭과 함께 남긴다. 줄마다 다르게 연결하거나 다시 열 수 있다.
  const autoTrades = Object.entries(tradeLinks.auto), autoDups = past ? [] : dup.all.filter((g) => g.v.rule === "dup-card");
  const autoN = autoTrades.length + ended.length + autoDups.length;
  if (autoN) checks.push({ status: "ok", title: AUTO_DONE, detail: `자료로 확인돼 묻지 않고 끝낸 ${cnt(autoN)}건입니다(거래처 연결 ${cnt(autoTrades.length)}건 · 프로젝트 차이 ${cnt(ended.length)}건 · 중복 의심 전표 ${cnt(autoDups.length)}묶음). 금액·승인·전표가 바뀌면 다시 판단하고, 행마다 직접 바꿀 수 있습니다.`,
    rows: [...autoTrades.map(([name, x]) => ({ 종류: FIX_NAMES.trades.name, 대상: name, 내용: `${x.code} ${x.tradeName}`, 까닭: `같은 프로젝트·같은 금액의 장부 원가 ${cnt(x.n)}건이 모두 이 거래처입니다.`, _fix: `trades|${name}` })),
      ...ended.map((r) => ({ 종류: KIND_NAMES.gap, 대상: `[${r.code}] ${r.name}`, 내용: `차이 ${signedWonT(r.diff)}`, 까닭: r.v!.why, _reopen: gapSeenKey(r.code) })),
      ...autoDups.map((g) => ({ 종류: KIND_NAMES.dup, 대상: `${iso(g.date)} ${g.tradeName}`, 내용: `${wonT(g.amount)} 전표 ${g.vouchers.join(" · ")}`, 까닭: g.v.why, _reopen: dupKey(g) }))] });
  yield;
  const model: ReportModel = {
    company: "", asOf: iso(asOf), sample: false, minCash: opts.minCash,   // null = 정하지 않음(사용자 카드 2026-12-17), 0 으로 바꾸지 않음
    soon, runway: past ? null : runwayOf(inp, today, soon),
    payouts, ...(nextPay ? { nextPay } : {}),
    plannedTransfers, manualPast: pastManualOut(opts.manualOut ?? [], payDate, asOf).map(({ id, date, label, amount }) => ({ id, date, label, amount })), banks,
    fourWeeks,
    overdue,
    monthSales: { month: isoM(thisMonth), sales: sales.amount, invoicesDue, invoicesOther, complete: monthDone(thisMonth) },
    lastWeek: null,
    lastMonth: lastMonthOut,
    sixMonths: past ? [] : sixMonths, cashDays, prevMonth, teams,
    profit: {
      month: { label: `${+thisMonth.slice(4)}월`, revenue: cur.revenue, cost: costAll(cur), depreciation: depOf(cur), complete: monthDone(thisMonth), provisional: provisional(thisMonth), nonOpIncome: cur.nonOpIncome, nonOpExpense: cur.nonOpExpense, sga: cur.sga },
      ytd: { label: opts.focus === "month" ? `1~${+thisMonth.slice(4)}월 누계` : `올해 누계`, revenue: ytd.revenue, cost: ytd.cost, depreciation: ytd.dep, complete: monthDone(thisMonth), provisional: provisional(thisMonth), nonOpIncome: ytd.noi, nonOpExpense: ytd.noe, sga: ytd.sga },
      depreciationYear: ytd.dep, recon, unassigned: { revenue: res.unassigned.revenue, cost: res.unassigned.cost },
    },
    ...(past ? { past: { latest: iso(nowBook) } } : {}),
    holds,
    yearMonths, nextYear: past ? [] : sixMonths.filter((f) => f.month >= `${+year + 1}-01` && f.month <= `${+year + 1}-06`), projects: projectsOut, projectsPrev, projectsPrev2, profitGap: profitGapOut && { ...profitGapOut, rows: gapRowsOut }, ...(invoiceGapOut ? { invoiceGap: invoiceGapOut } : {}),
    plMonths: pl.map((p) => ({ ...plMonthOf(p), provisional: provisional(p.month) })),
    advice: [], checks, accounts,
    trades: { monthLabel: `${+thisMonth.slice(4)}월`, ytdLabel: "올해", sales: tradeRows("sales"), purchases: tradeRows("purchase") },
    costAccounts, unplannedRequests, unreadRequests, evidence, deptPL,
    clients, requests, ...(planNoRequest ? { planNoRequest } : {}), ...(past ? {} : { incoming }),
    collection: coll.habits.map((h) => ({ id: rid(tradeKey(h.tradeCode)), client: h.tradeName || h.tradeCode, count: h.count, amount: h.amount, avgDays: h.avgDays, maxDays: h.maxDays })),
    cardWait: recurring.cardPending ? recurring.cardPending.rows.map((r) => ({ ...r, date: iso(r.date) })) : null,
    unplannedPayables: unpaid.items.map((x) => ({ id: rid(tradeKey(x.tradeCode)), client: x.tradeName || x.tradeCode, balance: x.balance, planned: x.planned, gap: x.gap })),
    ...(planGot.size ? { planUntil: isoM([...planGot].sort().at(-1)!) } : {}),
    unbooked: past ? [] : unbooked, expectedAll: past ? [] : expectedAll,   // 지난 보고: 지급 요청은 지금 목록이라 그때 것과 달라 비움
    planChanges: null,
    prevYear: pastYear(prev.lines, 1), prevYear2: pastYear(prev2.lines, 2),
    arTotal: ar.accountBalance,
    // 차입금: 장부(차입금 계정 × 거래처코드)에 잔액이 있는 차입처. balance = ledger = 장부 잔액, listed = 차입금현황 잔액(참고).
    // 만기는 사이트 입력값이 우선. 만기가 기준일보다 앞인데 잔액이 남았으면 expired.
    loans: past ? [] : lb.loans.filter((b) => b.balance > 0).map((b) => {
      const pay = loanPay.find((x) => x.key === b.key), payoff = loanFc.planned.get(b.key);
      return { key: b.key, name: b.name, balance: b.balance, ledger: b.balance, listed: b.listed, due: b.due ? iso(b.due) : null, dueFrom: b.dueFrom, dueState: b.dueState, repay: repay.has(b.key), ...(payoff ? { payoff: iso(payoff) } : {}),
        expired: !!b.due && b.due <= asOf, kind: b.kind, interestAfterDue: b.interestAfterDue ? iso(b.interestAfterDue) : null,
        interestLast: b.interestLast ? iso(b.interestLast) : null, repaid: b.repaid, interest: b.interest,
        ...(pay ? { pay: { amount: pay.amount, day: pay.day, how: pay.how } } : {}) };
    }),
    statement: stmtBook ? { asOf: iso(opts.focus === "month" ? asOf : ytdEnd), rows: stmtBook, prevEnd: inp.prevTrial?.asOf === `${+year - 1}1231` ? trialTotals(inp.prevTrial.rows) : null, prevEnd2: inp.prev2Trial?.asOf === `${+year - 2}1231` ? trialTotals(inp.prev2Trial.rows) : null } : null,
    forecastLines: forecastLinesOf(mf.events),
  };
  model.checks.push(repeatsCheck(model));
  // 판단 한 곳: 장부·자금 주제마다 대상 전체를 판단하고(calc/advice.ts judgeBook), 문장은 그 「물어볼 것」에서만. 점검은 본인 확인표에 보이는 것 전부.
  // 확인함으로 내린 것은 끝남(점검 목록과 같은 열쇠·같은 금액).
  const reqSeenKey = (id: string, amount: number | null): [string, string] => { const { due } = reqWhen(id), rule = reqJudged.get(id)!.rule;
    return rule === "past" ? [`pastreq:${id}`, `${due}:${amount}`] : rule === "paid-unbooked" ? [`stale:${id}`, String(amount)] : rule === "no-date-old" ? [`nodate:${id}`, amountSig(amount)] : [reqKey({ payId: id }), String(amount)]; };
  const book4: AdviceInput = {
    minCash: opts.minCash, holds, weeks: { lowest: fwLow && { date: fwLow.date.replace(/-/g, ""), balance: fwLow.balance } }, months: mf, receivables: arPlanned,
    later: past ? [] : sixMonths.filter((m) => endOfMonth(m.month.replace("-", "")) > end4).map((m) => ({ month: m.month, end: start.balance === null ? null : m.end, complete: m.complete })),
    invoices: invJudged,   // 손익·프로젝트 할 일(계산서): 관리팀 승인 전 프로젝트 전부(사용자 2026-12-04)
    requests: [...reqJudged].map(([payId, v]) => { const r = payById.get(payId), amount = parseLooseAmount(r?.금액); return { payId, partner: str(r?.파트너), amount, v: amount === null && v.rule !== "no-date-old" ? v : seenDone(v, isSeen(fx, ...reqSeenKey(payId, amount)) || (v.rule === "paid-unbooked" && pinnedPaid.has(payId))) }; }),
    payables: unpaid.judged.map((u) => ({ ...u, v: seenDone(u.v, isSeen(fx, apKey(u), String(u.gap))) })),
    projects: gapJudged,
    minus, prepaid: preAsks, oldPays: past ? [] : recurring.old,
    duplicates: dup.all.map((g) => ({ ...g, key: dupKey(g) })),
    checks: model.checks,
  };
  const judged = judgeBook(book4);
  const adviceRef = (a: Advice) => { const [kind, key = ""] = a.id.split(/:(.*)/);
    // 점검: 그 점검 줄로 바로(제안 1). 제목으로 주소를 만든다(views.ts 의 줄 id 와 같은 chkRef).
    return ({ hold: `hold-${key}`, "cash-low": "fw-low", "later-low": `flow-${key}`, invoice: `inv-${rid(key)}`, aging: "ar", "unplanned-requests": "req", check: chkRef(key), dup: chkRef(dup.check.title), "unplanned-payables": "ap", "min-cash-unset": "mincash" } as Record<string, string>)[kind!] ?? "o-advice"; };
  // 합계 한 문장으로 묶은 주제(미지급·지급 요청)는 같은 건을 줄마다 묻는 점검이 있다(위 moreRows 의 같은 자리).
  const rowsIn: Record<string, string> = { "unplanned-payables": "payables-not-in-plan", "unplanned-requests": "reconcile" };
  model.advice = adviseFrom(judged, book4).map((a) => { const by = rowsIn[a.id] && calcChecks.find((x) => x.id === rowsIn[a.id])?.title; return { text: a.text, figure: a.figure, ref: adviceRef(a), level: a.level, ...(by ? { check: by } : {}) }; });
  model.judged = past ? [] : judged;   // 지난 보고는 그때 숫자를 보는 것이라 할 일을 판단하지 않는다
  // 묻지 않은 대상도 까닭과 함께 찾아볼 수 있게 남긴다(점검 목록의 표 그대로). 자료 보류는 그 자료 줄이 따로 말하므로 건수만.
  const quiet = (model.judged ?? []).filter((x) => x.state === "판단 못 함" || x.state === "지켜보는 중"), heldN = quiet.filter((x) => x.rule === "held").length;
  // 판단 못 함이 먼저, 잔액이 기준 위라 볼 것 없는 달은 맨 뒤. 같은 이름이 여럿이라 프로젝트는 [코드], 지급 요청은 번호를 붙인다.
  const watchOrder = (x: Judgement) => (x.rule === "later-ok" ? 2 : x.state === "판단 못 함" ? 0 : 1);
  const preOf = new Map(preAsks.map((x) => [x.key, [x.code && ` [${x.code}]`, paidOn(x) && ` · ${paidOn(x)}`].filter(Boolean).join("")])), minusAcc = new Map(minus.map((x) => [x.key, x.account]));
  const watchName = (x: Judgement) => (x.topic === "선급금" ? `${x.name}${preOf.get(x.target) ?? ""}` : x.topic === "마이너스 잔액" ? `${x.name} · ${minusAcc.get(x.target)}` : x.topic === "계산서" || x.topic === "프로젝트 차이" ? `[${x.target}] ${x.name}`.trim() : x.topic === "지급 요청" ? `${x.name} · 요청 ${noOf(x.target)}번` : x.name || x.target);
  const watched = quiet.filter((x) => x.rule !== "held").sort((a, b) => watchOrder(a) - watchOrder(b));
  if (quiet.length) model.checks.push({ status: "ok", title: WATCHING, detail: `아직 물을 때가 아니라 지켜보는 ${cnt(watched.filter((x) => x.state === "지켜보는 중").length)}건, 자료로 정할 수 없는 ${cnt(watched.filter((x) => x.state === "판단 못 함").length)}건입니다.${heldN ? `\n자료가 오래됐거나 모자라 판단을 보류한 ${cnt(heldN)}건은 따로 셉니다.` : ""} 조건이 바뀌면 저절로 묻거나 끝냅니다.`,
    ...(watched.length ? { rows: watched.map((x) => ({ 분야: x.topic, 대상: watchName(x), 상태: x.state, 까닭: x.why })) } : {}) });
  attachEvidence(model.checks, c);
  // 손익분기: 본인 확인표 참고 표와 대표 월간 「올해 전망」이 같은 계산을 함께 쓴다.
  // 3달이 해를 넘거나(1·2월) 올해 다 들어온 달이 아직 없으면 작년 분개장(결산 대체 뺀 것)도 쓴다. 작년 분개장이 있는 달부터만(0원 달을 지어내지 않음).
  // 어느 해 이익률을 쓸지는 breakeven 이 정한다. 보고하는 달 뒤(미리 넣은 전표의 달)는 넣지 않는다.
  const priorFrom = prevSpan.reduce((a, l) => (l.date < a ? l.date : a), yearStart).slice(0, 6), priorMonths: string[] = [];
  for (let x = priorFrom; x < yearStart.slice(0, 6); x = addMonths(x, 1)) priorMonths.push(x);
  const bePrior = monthlyPL(prevSpan, priorMonths, { annualDepreciation: null, asOf, asBooked: true });
  const be = breakeven(monthsFromPL([...bePrior, ...pl.filter((p) => p.month <= thisMonth)], provisional), year);
  model.breakeven = past ? null : be;
  // 대표에게 알릴 새 항목(사용자 2026-12-27, 보고서에 넣을지는 본인이 고른다: report/extras.ts). 오늘 기준인 둘은 지난 보고에 없다.
  model.usable = soon ? usableCash({ asOf, until: soon.nextEnd, balance: soon.balance, advance, outs: [...mf.events, ...expectedEv.filter((e) => !isRough(e)), ...mf.taxExpected], taxes: mf.taxes, taxPlanIds: corpPlanIds, fixed: be.sgaAvg }) : null;
  model.fixedAvg = past ? null : be.sgaAvg;
  model.cardTeams = cardByTeam(span, isoM(thisMonth));
  model.clientChange = clientChange(prevSpan, lines, year, ytdEnd, prev2.lines);
  // 이번 달 급여는 달이 끝나야 다 들어온다: 끝난 달까지만 센다.
  const staffTo = monthDone(thisMonth) ? thisMonth : addMonths(thisMonth, -1);
  model.staffCost = staffTo.startsWith(year) ? staffCost(allYears, year, endOfMonth(staffTo)) : null;
  // 팀 확정 값도 전망의 확정과 같은 날(결산이 센 마지막 날)까지로 센다.
  // 결산이 넘긴 전망 가운데 보고하는 해의 것(1월엔 작년·올해 두 해가 온다). 지난 보고는 쓰지 않는다.
  const o = opts.outlooks?.find((x) => x.year === +year) ?? null;
  const ob = o?.basis;
  const tpB = ob && !past ? (ob === ytdEnd ? tpY : teamProfit(lines, yearStart, ob)) : null;
  model.outlook = outlookFor(o, past, +year, model, res.projects, tpB ? new Map(tpB.depts.map((d) => [d.code ? teamIdOf(d.code) : "nodept", d])) : null);
  // 참고 표(사용자 2026-12-02 승인, 제안 13·15·16): 회수 성적표·수주 잔고·손익분기 매출. 본인 확인표에만 접어 둔다.
  // 회수 성적표는 한 번 셈: 본인 확인표(그린 표)와 경영 살핌(model.scorecard)이 같은 값.
  model.scorecard = scorecard(ar.trades, lines, yearStart, asOf);
  // 지급 요청 한 줄씩(코드·등록일): 진행 단계 표와 경영 살핌 「행사 뒤 등록」이 같은 목록을 씀.
  const stageReqs = stageRequestsFromRows(payRows, projects.map((p) => ({ code: p.code, proNum: p.proNum }))).requests;
  model.requestVsEvent = requestsVsEvent(stageReqs, eventOf);
  model.cardUses = cards;
  const endById = new Map(invJudged.map((u) => [rid(u.code), u.end]));
  model.extra = {
    scorecard: scorecardHtml(model.scorecard),
    // 수주 잔고와 진행 단계는 앞으로 할 일을 보는 표라 팀장 승인 전 프로젝트도 넣는다(이익 표는 승인된 것만). 매출이 끝난 것은 남은 매출로 세지 않는다.
    backlog: renderBacklog(backlog(model, (id) => endById.get(id) ?? null)),
    breakeven: renderBreakeven(be),
    // 제안 14: 프로젝트 진행 단계·멈춘 곳(프로젝트 코드로만 이음, 기준일은 장부일, 「예산 넘음」은 기준 아님).
    stages: stagesView(projectStages(stageProjectsFromResults(res, projects, (code) => bRow.get(code)?.closed, (code) => endById.get(rid(code)) ?? null),
      allYears, stageReqs, asOf)),
    // 제안 7: 장부 입력 지연 안내(전표일과 위하고 입력 시각만 셈, 장부 숫자는 그대로). 지난 보고에는 넣지 않는다.
    // 입력 지연의 기준 6개 달이 작년에 걸치면(1~8월) 작년 분개장도 함께 본다.
    ...(past ? {} : { entryLag: reuse("entryLag", () => renderEntryLag(entryLag(inp.prevJournalRows?.length ? [...inp.prevJournalRows, ...inp.journalRows] : inp.journalRows, asOf))) }),
  };
  return { model, missing, fixOptions, seenNow, settledNow };
}

/** 올해 전망(결산 모델이 계산한 값 그대로) + 팀 연말 예상 수익률. 지난 보고·다른 해면 없음. */
function outlookFor(o: ReportOutlook | null, past: boolean, year: number, m: ReportModel, rs: { code: string; teamCode?: string | null }[], atBasis: Map<string, { revenue: number; cost: number; sgaProject?: number }> | null): ReportModel["outlook"] {
  if (!o || past || o.year !== year) return null;
  const teamOf = new Map(rs.map((r) => [r.code, r.teamCode ? teamIdOf(r.teamCode) : "unknown"]));
  const teams = m.teams.flatMap((t) => {
    const d = atBasis?.get(t.id);
    if (!d) return [];
    const ytd = { revenue: d.revenue, gp: teamGp(d) };
    return [{ id: t.id, ...teamYearEnd(ytd, teamRemain(o.projects, (c) => teamOf.get(c) === t.id)) }];
  });
  return { ...o, teams };
}

/** 자금계획 줄의 대표 보고 고치기 열쇠(코덱스 검토 보고 H06).
 *  원전표가 그 목록에 하나뿐이면 예전 열쇠 plan:원전표, 한 원전표가 여러 줄로 나뉘었으면 plan:원전표|예정일|금액(같은 것이 또 있으면 |2…).
 *  나뉜 열쇠는 목록 순서·다른 주와 무관하게 그 줄로 정해진다. alt: 원전표가 하나뿐일 때 나뉜 열쇠 — 나뉜 줄 하나가 빠져 하나만 남아도 그 줄의 고친 값을 찾는다.
 *  나뉜 줄에는 예전 열쇠를 alt 로 주지 않는다(한 줄을 고친 값이 다른 줄까지 바꾸므로). */
export function planEditKeys(ps: { ref?: string | null; date: string; amount: number; billed?: number }[]): { key: string | null; alt: string | null }[] {
  const n = new Map<string, number>(), seen = new Map<string, number>();
  for (const p of ps) if (p.ref) n.set(p.ref, (n.get(p.ref) ?? 0) + 1);
  return ps.map((p) => {
    if (!p.ref) return { key: null, alt: null };
    const k = `plan:${p.ref}|${p.date}|${p.billed ?? p.amount}`, i = (seen.get(k) ?? 0) + 1;
    seen.set(k, i);
    const split = i > 1 ? `${k}|${i}` : k;
    return n.get(p.ref) === 1 ? { key: `plan:${p.ref}`, alt: split } : { key: split, alt: null };
  });
}
