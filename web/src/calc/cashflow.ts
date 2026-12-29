// 자금: 시작 잔액, 4주(날짜별)·6개월(달별) 전망, 차입금 만기·세금 납부 대조.
// 원칙(사용자 결정 2026-11-30): 4주 전망의 나갈 돈은 자금계획만. 지급 요청은 본인이 체크한 것만 더한다.
// 모르는 값은 0 으로 채우지 않는다: 시작 잔액을 모르면 흐름만 세고 잔액은 null.
import { str } from "./str";
import { cnt, parseAmount, wonT } from "./money";
import { tenWon, vatDueDate, whtDueDate } from "../closing/rules";
import { inGroup, isCode, naturalAmount, openingToBalance } from "./accounts";
import { normDate, type JournalLine, type RawRow, type Unreadable } from "./journal";
import type { OpeningEntry } from "./ledger";
import { planDirection, planDue } from "../../../server/planrow.mjs";
import { rollLines, trialNets } from "./statement";
import { byLocalDateId, addDays, addMonths, endOfMonth, lineId, monthOf, daysBetween, weekdayOf, mdPad, mdSlash } from "./util";
import { linkPlanToJournal, planRefOf, planTaxKind, tradeKey, voucherKey, groupByVoucher } from "./keys";
import { openingTradeBalances } from "./openingtrade";
import { howRows, type How, type HowRow } from "./how";
import { dueOn } from "./bizday";
import { isSlid } from "./slidpay";

/** 초기이월 항목의 잔액(차변−대변). naturalAmount 에 넘길 값. */
const openingToBalanceOf = (o: OpeningEntry) => openingToBalance(o.account, o.amount, o.name) ?? 0;

// ── 시작 잔액 ─────────────────────────────────────────────

export interface StartingCash {
  /** 장부일(YYYYMMDD). 전망은 이 다음 날부터. */
  asOf: string;
  trialAsOf: string | null;
  trialCash: number | null;
  journalDelta: number | null;
  balance: number | null;
  /** 근거: tb:계정코드(시산표 줄), jl:…(분개장 줄). */
  evidence: string[];
  reason?: string;
}

/**
 * 시산표 현금·예금(accounts.ts 가정 5 cash) 기준일 잔액 + 기준일 다음 날~장부일 분개장 현금·예금 증감.
 * 시산표·기준일이 없거나, 현금 줄이 없거나 금액을 못 읽거나, 기준일이 장부일보다 뒤면 balance null.
 */
export function startingCash(trial: RawRow[] | null, trialAsOf: string | null, lines: JournalLine[], asOf: string): StartingCash {
  const none = (reason: string): StartingCash => ({ asOf, trialAsOf, trialCash: null, journalDelta: null, balance: null, evidence: [], reason });
  if (!trial || !trialAsOf) return none("시산표 또는 기준일이 없습니다.");
  const evidence: string[] = [];
  let trialCash = 0;
  const isCashCode = (c: string) => inGroup(c, "cash");
  const nets = trialNets(trial, { keep: isCashCode });
  for (const [code, t] of nets) {
    if (t.net === null) return none(`시산표 ${code} 금액을 읽을 수 없습니다.`);
    trialCash += t.net;
    evidence.push(...t.codes.map((c) => `tb:${c}`));
  }
  if (!nets.size) return none("시산표에 현금·예금 계정 행이 없습니다.");
  // 장부일이 시산표 기준일보다 앞이면(지난 달 보고) 그 사이 움직임을 거꾸로 뺀다: 잔액(장부일) = 시산표 − (장부일, 기준일] 증감.
  let journalDelta = 0;
  const roll = rollLines(lines, trialAsOf, asOf, isCashCode);
  for (const l of roll.lines) {
    journalDelta += roll.sign * (l.debit - l.credit);
    evidence.push(lineId(l));
  }
  return { asOf, trialAsOf, trialCash, journalDelta, balance: trialCash + journalDelta, evidence };
}

// ── 돈이 오가는 일 ─────────────────────────────────────────

export type Direction = "in" | "out";
export type EventSource = "plan" | "payment" | "loan" | "tax" | "budget" | "receivable" | "recurring" | "manual";
export interface CashEvent {
  id: string; date: string; direction: Direction; amount: number; source: EventSource;
  label: string;
  /** 예정일이 없어 장부일 다음 날로 잡았으면 true. */
  dateAssumed?: boolean;
  /** 추정 종류(보고서 붙임의 묶음 이름). 자금계획 줄에는 없다. */
  cat?: string;
  /** 세금 예상의 근거: soFar = 지금까지 넣은 전표로 쌓인 금액, rough = 앞선 실제로 어림. */
  basis?: "soFar" | "rough";
  /** 이 금액·날짜를 어떻게 냈는지: 계산식·쓴 자료·기간·숫자(사용자 지시 2026-11-30: 추정은 계산 방법을 다 볼 수 있게). */
  how?: How;
  /** 이 예상이 나온 프로젝트(남은 예산). 근거를 프로젝트별로 묶고 이름을 보일 때 id·label 글자를 풀지 않고 이것을 쓴다. */
  project?: { code: string; name: string };
}
/** 예상 줄의 날짜가 쉬는 날이면 다음 영업일로(4-5, 2026-12-29). 종류마다 따로 옮기지 않고 예상을 모은 자리에서 한 번 옮긴다. 본인이 직접 넣은 날짜와 자금계획 날짜는 그대로 둔다. */
export const onBizDays = (events: readonly CashEvent[]): CashEvent[] => events.map((e) => {
  const date = e.source === "manual" || e.source === "plan" ? e.date : dueOn(e.date);
  return date === e.date ? e : { ...e, date, ...(e.how ? { how: [...e.how, ["날짜 옮김", `${mdSlash(e.date)}이 쉬는 날이라 다음 영업일`] as HowRow] } : {}) };
});
export interface PlanItem extends CashEvent {
  source: "plan";
  itemCode: string; itemName: string; tradeCode: string; tradeName: string; remark: string;
  /** 위하고가 비고에 자동으로 적는 원 전표 열쇠 "거래처코드-YYYYMMDDNN"(없으면 null). 줄 번호와 달리 다시 받아도 같다. */
  ref?: string | null;
  /** 일부만 받아 남은 미수까지 줄인 입금 줄의 원래 금액(inflow.ts openPlan). 줄이지 않았으면 없음. */
  billed?: number;
}

/** 자금계획에 이미 잡힌 지급: 그 달(YYYYMM), 그 거래처코드(앞 0 뗀 것)들의 지급 줄. 매달 되풀이되는 예상(차입금 분할 상환·고정 지출)을 겹쳐 넣지 않게 하는 판정 한 곳.
 *  dueOf: 그 달 지급일을 영업일로 옮긴 날(그 달 몫을 이미 냈으면 null). 주면 쉬는 날이라 다음 달로 밀린 날에 잡힌 줄을 앞 달 몫으로 센다(slidpay.ts). */
export function plannedPays(plan: readonly PlanItem[], month: string, trades: readonly string[], dueOf: (m: string) => string | null = () => null): PlanItem[] {
  const mine = plan.filter((p) => p.direction === "out" && trades.includes(tradeKey(p.tradeCode))), inMonth = (m: string) => mine.filter((p) => monthOf(p.date) === m);
  /** 그 달 날짜의 줄 가운데 앞 달 몫. 앞 달에 이미 잡힌 줄이 있으면 없다. */
  const slid = (m: string) => { const prev = addMonths(m, -1), due = dueOf(prev); return due && !inMonth(prev).length ? inMonth(m).filter((p) => isSlid(due, p.date)) : []; };
  const next = addMonths(month, 1), before = slid(month);
  return [...inMonth(month).filter((p) => !before.includes(p)), ...slid(next)];
}

/** 자금계획 비고(rmk_fplan) "매입 - 0000000101-2026100603-[지급예정일:…]…" + 그 줄 거래처코드 → "0000000101-2026100603"(keys.ts planRefOf). */
export const planRef = (remark: string, cdTrade: unknown): string | null => planRefOf(remark, cdTrade);


/**
 * 자금계획 원문 → 항목. 예정일은 date, 없으면 계획월(YYYYMM) + da_fplan(일). da_fplan 이 8자리면 그대로.
 * id 는 원문 줄 순서(plan:줄번호). 못 읽는 줄은 unreadable.
 */
export function parsePlan(rows: RawRow[], planMonth?: string): { items: PlanItem[]; unreadable: Unreadable[] } {
  const items: PlanItem[] = [];
  const unreadable: Unreadable[] = [];
  rows.forEach((r, i) => {
    const date = planDue(r, planMonth);   // 예정일·입금/지급 규칙은 server/planrow.mjs 한 곳(서버 자금계획 기록과 같은 한 벌)
    if (!date) { unreadable.push({ row: r, reason: `예정일을 읽을 수 없음: ${str(r.date) || str(r.da_fplan)}` }); return; }
    const dir = planDirection(r.yn_inout);
    if (!dir) { unreadable.push({ row: r, reason: `입금·지급을 알 수 없음: ${str(r.yn_inout)}` }); return; }
    const amount = parseAmount(r.mn_fplan);
    if (amount === null) { unreadable.push({ row: r, reason: `금액을 읽을 수 없음: ${str(r.mn_fplan)}` }); return; }
    const itemName = str(r.nm_fitem), tradeName = str(r.nm_trade);
    items.push({
      id: `plan:${i}`, date, direction: dir, amount, source: "plan",
      label: [itemName, tradeName].filter(Boolean).join(" · "),
      itemCode: str(r.cd_fitem), itemName, tradeCode: str(r.cd_trade), tradeName, remark: str(r.rmk_fplan), ref: planRef(str(r.rmk_fplan), r.cd_trade),
    });
  });
  return { items, unreadable };
}

// ── 날짜별로 더하기 ───────────────────────────────────────

export interface Day { date: string; inflow: number; outflow: number; balance: number | null; events: CashEvent[] }

/** from~to(둘 다 포함) 날마다 들고 남과 잔액. start 가 null 이면 잔액 null. */
function simulate(start: number | null, events: CashEvent[], from: string, to: string): Day[] {
  const by = new Map<string, CashEvent[]>();
  for (const e of events) if (e.date >= from && e.date <= to) (by.get(e.date) ?? by.set(e.date, []).get(e.date)!).push(e);
  const days: Day[] = [];
  let bal = start;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const evs = by.get(d) ?? [];
    const inflow = evs.filter((e) => e.direction === "in").reduce((s, e) => s + e.amount, 0);
    const outflow = evs.filter((e) => e.direction === "out").reduce((s, e) => s + e.amount, 0);
    if (bal !== null) bal = bal + inflow - outflow;
    days.push({ date: d, inflow, outflow, balance: bal, events: evs });
  }
  return days;
}

function lowestOf(days: Day[]): { date: string; balance: number } | null {
  let low: { date: string; balance: number } | null = null;
  for (const d of days) {
    if (d.balance === null) return null;
    if (!low || d.balance < low.balance) low = { date: d.date, balance: d.balance };
  }
  return low;
}

export interface WeekForecast {
  /** 4주(달력 주) 경계. */
  weeks: { from: string; to: string }[];
  /** 그 4주 안의 예상(확실한 것·어림). 4주 잔액은 이것과 자금계획으로 report/derive.ts projectFourWeeks 한 곳에서 셈. */
  expected: CashEvent[];
}

/** 장부일 다음 날부터 달력 주(월~일) 4개: 첫 주는 장부일 다음 날~그 주 일요일, 다음 3주는 월~일.
 *  보고서 제목의 주차(그 주 목요일이 든 달의 몇째 주)와 같은 주로 나눈다(사용자 2026-12-03).
 *  잔액은 여기서 세지 않는다(예전 자금계획만의 잔액·최저는 대표 보고 4주 잔액과 달라 지움, 중복 계산 묶음 3). */
export function forecastWeeks(inp: { asOf: string; expected?: CashEvent[] }): WeekForecast {
  const from = addDays(inp.asOf, 1);
  const dow = weekdayOf(from);   // 0=일
  const firstLen = dow === 0 ? 1 : 8 - dow;   // 첫 주 남은 날(그 주 일요일까지)
  const cuts = [0, firstLen, firstLen + 7, firstLen + 14, firstLen + 21];
  const weeks = [0, 1, 2, 3].map((w) => ({ from: addDays(from, cuts[w]!), to: addDays(from, cuts[w + 1]! - 1) }));
  const to = weeks[3]!.to;
  return { weeks, expected: (inp.expected ?? []).filter((e) => e.date >= from && e.date <= to) };
}

const sumExpected = (xs: CashEvent[] | undefined, from: string, to: string, dir: Direction = "out") =>
  (xs ?? []).filter((e) => e.direction === dir && e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0);

// ── 차입금 만기 ───────────────────────────────────────────

export interface LoanMatch { loanId: string; trade: string; tradeName: string; amount: number; due: string; status: "inPlan" | "added"; planId: string | null }
export interface LoanResult {
  events: CashEvent[];
  matches: LoanMatch[];
  /** 전망에 넣지 않은 차입금(만기에 연장으로 보는 것은 여기에도 없다): 일시상환이 아니라 일정을 모르거나, 만기가 지났는데 잔액이 남은 것. */
  notModeled: { loanId: string; tradeName: string; amount: number; due: string; type: string }[];
  unreadable: Unreadable[];
}

/**
 * 만기가 from 다음 날~to 인 일시상환(ty_refund2 에 '일시') 가운데 만기 상환 예정으로 정한 것(repay, calc/loans.ts willRepay)만 만기일에 잔액(mn_janac)만큼 출금. 나머지는 연장된다고 보고 넣지 않는다(사용자 2026-12-28).
 * 자금계획이 다 갚는 차입금은 da_expire 가 만기일이 아니라 갚는 날이다.
 * 자금계획의 어느 줄이 만기 상환인지는 여기서 다시 찾지 않는다. loanForecastRows(calc/loans.ts)가 정한 그 줄의 id(payoff)가 있으면 이미 계획에 있는 상환이라 더하지 않는다(표시와 상관없이).
 */
export function loanMaturities(loans: RawRow[], from: string, to: string): LoanResult {
  const res: LoanResult = { events: [], matches: [], notModeled: [], unreadable: [] };
  loans.forEach((r, i) => {
    const due = normDate(r.da_expire);
    const loanId = `loan:${i}`;
    const amount = parseAmount(r.mn_janac);
    if (amount === null) { res.unreadable.push({ row: r, reason: `잔액을 읽을 수 없음: ${str(r.mn_janac)}` }); return; }
    if (!due) { res.unreadable.push({ row: r, reason: `만기를 읽을 수 없음: ${str(r.da_expire)}` }); return; }
    if (due > to || amount <= 0) return;
    const tradeName = str(r.nm_trade), type = str(r.ty_refund2);
    // 만기가 지났는데 잔액이 남음: 연장됐는지 자료가 늦은지 몰라 넣지 않고 보여만 준다.
    if (due <= from) { res.notModeled.push({ loanId, tradeName, amount, due, type: `만기 지남(${type})` }); return; }
    const trade = tradeKey(r.cd_trade);
    if (r.payoff) {
      res.matches.push({ loanId, trade, tradeName, amount, due, status: "inPlan", planId: str(r.payoff) });
    } else if (!type.includes("일시")) {
      res.notModeled.push({ loanId, tradeName, amount, due, type });
    } else if (r.repay) {
      res.matches.push({ loanId, trade, tradeName, amount, due, status: "added", planId: null });
      res.events.push({ id: loanId, date: due, direction: "out", amount, source: "loan", label: `${tradeName} 차입금 만기` });
    }
  });
  return res;
}

// ── 세금 납부 ─────────────────────────────────────────────

export interface TaxItem {
  id: string; kind: "vat" | "wht"; period: string; due: string;
  amount: number | null;
  /** 기간이 아직 안 끝나 금액을 모를 때(unknown), 그 기간 날짜로 지금까지 넣은 전표로 쌓인 금액. 확정 잔액에는 넣지 않고 '예상'으로만 보인다. 쌓인 게 없으면 없음. */
  accrued?: number;
  /** 기간이 안 끝났거나 아직 시작 안 한 세금의 어림(끝난 마지막 달 실제로 채움). 있으면 예상 출금은 이 금액. */
  estimate?: number;
  /** added: 전망에 더함, inPlan: 자금계획에 이미 있음, none: 낼 것 없음, unknown: 기간이 안 끝나 금액 모름. */
  status: "added" | "inPlan" | "none" | "unknown" | "check";
  /** check: 같은 달에 원전표로 못 이은 자금계획 지급 줄(이 세금일 수도 있어 더하지 않음, 확인 필요). */
  candidates?: string[];
  planId: string | null;
  evidence: string[];
  /** 보이는 이름(납부처 예수금 기간). 없으면 kind·period 로 만든다. */
  label?: string;
  /** 원천세·4대보험 납부처(예수금 거래처). 화면은 label 글이 아니라 이 칸으로 납부처를 안다. */
  payee?: { code: string; name: string };
  /** 납부 주기: monthly 매달 · semiannual 반기(1·7월). */
  cycle?: "monthly" | "semiannual";
  /** 납부처 예수금을 달마다 미지급비용(262)으로 옮겨 납부함(주기와 따로 본다). */
  viaAccrual?: boolean;
  /** 계산 방법(계산식·쓴 자료·숫자). */
  how?: How;
}

/**
 * 장부일 다음 날~to 사이에 내야 하는 세금. 가정(위하고 기본 처리, 실제 자료로 확인 전):
 * - 부가세: 분기(1~3·4~6·7~9·10~12월) 부가세예수금 대변 합 − 부가세대급금 차변 합. 다음 분기 첫 달 25일.
 *   분기 말 정리 전표(예수금 차변·대급금 대변)에 흔들리지 않도록 반대쪽 금액은 세지 않는다.
 * - 원천세 등 예수금: 그달 말 예수금 잔액(전달 몫은 10일에 냈다고 봄). 다음 달 10일. opening 이 있으면 초기이월부터.
 * - 납부일이 토·일·공휴일이면 다음 영업일(calc/bizday.ts). 기간이 장부일까지 안 끝났으면 금액 null(unknown).
 * - 부가세(2026-12-01 실제 2025 3분기~2026 3분기 납부 전표와 대조, 차이 0~10원·한 분기만 천 원대): 10원 미만 버림, 확정 분기는 앞 예정 분기 환급을 뺌,
 *   분기 뒤에 이미 냈거나 미지급비용으로 옮겨 낸 몫은 뺌.
 * - 달 말에 예수금과 회사 몫을 미지급비용(262)으로 옮기는 납부처(4대보험)는 미지급비용 잔액이 낼 돈. 아직 시작 안 한 달은 직전 실제로 어림(estimate).
 * - 자금계획 지급 줄의 원전표(비고, keys.ts)가 255 부가세예수금·254 예수금 대변이고 같은 달이면 이미 있음(inPlan). 항목 이름은 보지 않는다.
 * - 그런 줄이 없는데 같은 달에 원전표로 못 이은 지급 줄이 있으면 더하지 않고 확인 필요(check, candidates).
 * - 원천세: 달 말 잔액 중 장부일까지 이미 낸 몫(달 말 다음 날~장부일 예수금 차변)은 뺀다(10일 전에 미리 낸 경우 두 번 세지 않게).
 * - 기간이 안 끝난 세금(unknown)은 그 기간에 지금까지 넣은 전표로 쌓인 금액을 accrued 에 적고 expected(예상 출금)로 돌려준다. 확정 잔액에는 넣지 않는다.
 */
/** 분기 부가세 = 그 기간 부가세예수금(255) 대변 − 부가세대급금(135) 차변. 반대쪽(정리 전표)은 세지 않는다. 결산 「지난 분기 부가세」도 이것을 쓴다. */
export function vatNet(lines: JournalLine[], from: string, upTo: string, evidence?: string[]): number {
  let sum = 0;
  for (const l of lines) {
    if (l.date < from || l.date > upTo) continue;
    if (inGroup(l.account, "vatPayable") && l.credit) { sum += l.credit; evidence?.push(lineId(l)); }
    else if (inGroup(l.account, "vatReceivable") && l.debit) { sum -= l.debit; evidence?.push(lineId(l)); }
  }
  return sum + 0;
}
/** 부가세 셈에 쓰는 장부 줄: 작년 분개장(올해 1/1 앞 줄) + 올해 분개장. 1월엔 작년 4분기가 올해 분개장에 없다. 자금 전망·결산 「지난 분기 부가세」가 같이 쓴다. */
export function vatBookLines(lines: JournalLine[], prevLines: JournalLine[], asOf: string): JournalLine[] {
  const prev = prevLines.filter((l) => l.date < `${asOf.slice(0, 4)}0101`);
  return prev.length ? [...prev, ...lines] : lines;
}
/**
 * 분기 부가세(10원 버림 전) = qStart~upTo vatNet + carry. 확정 분기(2·4분기)는 앞 예정 분기가 환급(음수)이면 그만큼 뺀다
 * (예정 분기 환급은 따로 받지 않고 확정 때 정산, 실제 2025 1→2분기). 자금 전망·결산 「지난 분기 부가세」가 같이 쓴다.
 */
export function vatQuarterRaw(vatLines: JournalLine[], qStart: string, upTo: string, evidence?: string[]): { raw: number; carry: number } {
  const carry = vatCarry(vatLines, qStart);
  return { raw: vatNet(vatLines, qStart, upTo, evidence) + carry, carry };
}
function vatCarry(vatLines: JournalLine[], qStart: string): number {
  const m = monthOf(qStart), q = Math.ceil(+m.slice(4, 6) / 3);
  return q % 2 === 0 ? Math.min(0, vatNet(vatLines, `${addMonths(m, -3)}01`, endOfMonth(addMonths(m, -1)))) + 0 : 0;
}
/** 낼 부가세: 10원 미만 버림(환급·0은 그대로). */
export const vatDue = (raw: number) => (raw > 0 ? tenWon(raw) : raw);   // 세금 끝수 10원 아래 버림(rules.ts tenWon 한 벌)

/** 대급금 대변이 함께 있는 분기 말 정리 전표는 납부에서 제외한다. */
export const isVatClosingVoucher = (lines: readonly JournalLine[]) => lines.some((x) => inGroup(x.account, "vatReceivable") && x.credit > 0);
export const hasCashCredit = (lines: readonly JournalLine[]) => lines.some((x) => inGroup(x.account, "cash") && x.credit > 0);

/**
 * 그 분기 부가세를 냈나(한 곳). 자금 전망의 남은 납부액과 결산 「지난 부가세」가 같이 쓴다.
 * 낸 것은 예금에서 나간 전표뿐이다. 미지급비용으로 옮긴 전표(실제 2026-10-23: 부가세예수금 차변 / 미지급비용 대변 → 예금 납부)는 옮긴 몫이 예금으로 나가야 낸 것이고, 안 나간 몫(waiting)은 아직 낼 금액이다.
 * 옮긴 금액은 미지급비용 대변까지만이다(나머지 차변은 끝수·세액공제로 그 자리에서 없어짐). 그래서 옮긴 몫을 내면 예수금 차변 전부를 낸 것으로 본다.
 * 분기 말 정리 전표(대급금 대변이 같이 있는 전표)는 세지 않는다. 다음 분기 납부와 섞이지 않게 분기 뒤 두 달까지의 부가세예수금 차변만 본다.
 */
export function vatSettled(lines: readonly JournalLine[], byVoucher: ReadonlyMap<string, readonly JournalLine[]>, qEnd: string, asOf: string): { paid: number; waiting: number; paidDate: string | null } {
  const until = endOfMonth(addMonths(monthOf(qEnd), 2));
  const moves = new Map<string, { debit: number; trades: Set<string> }>();   // 전표마다 옮긴 납부처 모두
  let paid = 0, waiting = 0, paidDate: string | null = null;
  const payOn = (amount: number, date: string) => { paid += amount; if (!paidDate || date > paidDate) paidDate = date; };
  for (const l of lines) {
    if (l.date <= qEnd || l.date > asOf || l.date > until || !inGroup(l.account, "vatPayable") || l.debit <= 0) continue;
    const key = voucherKey(l), v = byVoucher.get(key) ?? [];
    if (isVatClosingVoucher(v)) continue;
    if (hasCashCredit(v)) { payOn(l.debit, l.date); continue; }
    const acc = v.filter((x) => isCode(x.account, "accruedExpense") && x.credit > 0);
    if (!acc.length) continue;
    const m = moves.get(key);
    if (m) m.debit += l.debit; else moves.set(key, { debit: l.debit, trades: new Set(acc.map((x) => tradeKey(x.tradeCode))) });
  }
  if (!moves.size) return { paid, waiting, paidDate };
  const accrued = accruedPaid(lines, byVoucher, new Set([...moves.values()].flatMap((m) => [...m.trades])), asOf);
  for (const [key, m] of moves) {
    const parts = [...m.trades].flatMap((t) => accrued.get(`${key}|${t}`) ?? []);
    const cash = parts.reduce((s, x) => s + x.cash, 0), left = Math.max(0, Math.min(m.debit, parts.reduce((s, x) => s + x.amount, 0)) - cash);
    if (cash > 0) payOn(m.debit - left, parts.reduce((d, x) => (x.date && x.date > d ? x.date : d), ""));
    if (left > 10) waiting += left;   // 10원 아래는 끝수(세금 끝수 버림)
  }
  return { paid, waiting, paidDate };
}
/**
 * 미지급비용으로 옮긴 몫마다 예금으로 얼마 냈나(전표|납부처 → 옮긴 금액·낸 금액·낸 날). 같은 납부처에 원천세 등도 함께 옮겨 두므로 그 납부처의 옮긴 몫을 모두 놓고 센다:
 * 낸 금액과 똑같은 몫이 하나면 그 몫, 아니면 먼저 옮긴 것부터. 예금이 아닌 전표로 없앤 몫은 낸 것이 아니지만 남은 몫에서는 뺀다.
 */
function accruedPaid(lines: readonly JournalLine[], byVoucher: ReadonlyMap<string, readonly JournalLine[]>, trades: ReadonlySet<string>, asOf: string) {
  const items = new Map<string, { trade: string; amount: number; left: number; cash: number; date: string | null }>();
  // 같은 날이면 옮긴 줄(대변)이 먼저다.
  const mine = lines.filter((l) => l.date <= asOf && isCode(l.account, "accruedExpense") && trades.has(tradeKey(l.tradeCode)))
    .sort((a, b) => a.date.localeCompare(b.date) || b.credit - a.credit);
  for (const l of mine) {
    const trade = tradeKey(l.tradeCode);
    if (l.credit > 0) {
      const key = `${voucherKey(l)}|${trade}`, it = items.get(key);
      if (it) { it.amount += l.credit; it.left += l.credit; } else items.set(key, { trade, amount: l.credit, left: l.credit, cash: 0, date: null });
      continue;
    }
    const open = [...items.values()].filter((x) => x.trade === trade && x.left > 0), same = open.filter((x) => x.left === l.debit);
    const cash = hasCashCredit(byVoucher.get(voucherKey(l)) ?? []);
    let pay = l.debit;
    for (const x of same.length === 1 ? same : open) {
      const take = Math.min(pay, x.left);
      if (take <= 0) break;
      x.left -= take; pay -= take;
      if (cash) { x.cash += take; x.date = l.date; }
    }
  }
  return items;
}

export function taxPayments(lines: JournalLine[], plan: PlanItem[], asOf: string, to: string, opening: OpeningEntry[] = [], openingRows: RawRow[] | null = null, prevLines: JournalLine[] = []): { items: TaxItem[]; events: CashEvent[]; expected: CashEvent[] } {
  const items: TaxItem[] = [];
  const used = new Set<string>();
  const outs = plan.filter((p) => p.direction === "out");
  const links = new Map(linkPlanToJournal(outs, lines, prevLines).map((l) => [l.planId, l]));
  const sameMonth = (p: PlanItem, due: string) => !used.has(p.id) && monthOf(p.date) === monthOf(due);
  const thisYearStart = `${asOf.slice(0, 4)}0101`;
  const prevBefore = prevLines.filter((l) => l.date < thisYearStart);   // 작년 분개장의 올해 1/1 앞 줄(부가세·납부 주기에 같이 씀)
  const vatLines = vatBookLines(lines, prevLines, asOf);
  // 예수금 줄에 거래처코드가 있는 납부처의 자금계획은 그 납부처 몫이다. 거래처코드 없는 묶음(「원천세 등」)이 계정만 보고 먼저 가져가면 그 납부처 몫이 한 번 더 나간다.
  const whtPayees = new Set(lines.filter((l) => inGroup(l.account, "withholding")).map((l) => tradeKey(l.tradeCode)).filter(Boolean));
  const ofPayee = (p: PlanItem) => planTaxKind(links.get(p.id)!, vatLines) === "wht" && whtPayees.has(tradeKey(p.tradeCode));
  const settle = (it: Omit<TaxItem, "status" | "planId">, trade = "") => {
    let status: TaxItem["status"], planId: string | null = null, candidates: string[] | undefined;
    if (it.amount !== null && it.amount <= 0) status = "none";
    else {
      // 납부처(거래처코드)가 같은 자금계획 지급이 그달에 있으면 이미 있음. 없으면 예전처럼 원전표 계정으로.
      // 금액을 어림하는 세금도 똑같이 본다: 계획에 있으면 어림을 더하지 않고 계획 금액을 쓴다(12월분 4대보험이 두 번 나가던 것, 2026-12-24).
      // 한 납부처(세무서)에 원천세(10일)와 부가세(25일)를 다 내므로, 원전표가 다른 세금이거나 원전표를 모르고 납부일이 7일 넘게 떨어진 줄은 이 세금이 아니다.
      const sameTax = (p: PlanItem) => { const k = planTaxKind(links.get(p.id)!, vatLines); return k ? k === it.kind : Math.abs(daysBetween(p.date, it.due)) <= 7; };
      const hit = (trade ? outs.find((p) => sameMonth(p, it.due) && tradeKey(p.tradeCode) === trade && sameTax(p)) : undefined)
        ?? outs.find((p) => sameMonth(p, it.due) && planTaxKind(links.get(p.id)!, vatLines) === it.kind && (!trade || !tradeKey(p.tradeCode)) && !ofPayee(p));
      // 납부처를 아는 세금은 거래처코드 없는 자금계획 줄만 '이 세금일 수도 있는 줄'로 본다.
      const unlinked = outs.filter((p) => sameMonth(p, it.due) && !["하나", "여럿"].includes(links.get(p.id)!.status) && (!trade || !tradeKey(p.tradeCode)));
      if (hit) {
        used.add(hit.id); planId = hit.id; status = "inPlan";
        if (it.amount === null) it = { ...it, amount: hit.amount, how: [["쓴 금액", hit.amount, `자금계획 ${mdSlash(hit.date)} 지급`], ...(it.how ?? [])] };
      }
      else if (it.amount === null) status = "unknown";
      else if (unlinked.length) { status = "check"; candidates = unlinked.map((p) => p.id); }
      else status = "added";
    }
    if (candidates) { items.push({ ...it, status, planId, candidates }); return; }
    items.push({ ...it, status, planId });
  };

  // 전표별 줄. 장부일 뒤 날짜로 미리 넣은 전표(달 말 급여·4대보험 등)도 그 기간 몫을 셀 때 쓴다. 이미 냈는지는 쓰는 곳에서 장부일까지만 본다. 돈이 나간 전표인지, 미지급비용으로 옮긴 전표인지 가릴 때 쓴다.
  // 1~3월엔 올해 기록이 짧다: 작년 분개장(올해 1/1 앞 줄)도 납부 주기·옮긴 전표·끝난 달 실제를 알아보는 데 쓴다.
  // 잔액은 기초(올해 1/1) + 올해 줄로만 센다(작년 줄을 잔액에 더하면 두 번 셈).
  const byVoucher = groupByVoucher([...prevBefore, ...lines]);
  const cashPaid = (l: JournalLine) => hasCashCredit(byVoucher.get(voucherKey(l))!);
  const isAcc = (l: JournalLine) => isCode(l.account, "accruedExpense");

  // 예수금 납부처(거래처코드)별 묶음. 거래처코드가 없는 줄은 한 묶음(key "")으로 예전처럼 매달 납부.
  // 반기 납부(semiannual): 올해 그 납부처에 낸 달이 1·7월뿐이고, 달 말에 잔액이 남았는데 다음 달에 안 낸 달이 두 번 이상(실제 2026: 세무서·구청).
  // 미지급비용 경유(viaAccrual): 달 말에 그 납부처 예수금(254 차변)과 회사 몫 비용을 미지급비용(262 대변)으로 옮기는 전표가 최근 두 달 안에 있음
  //   (실제 2026-10-30부터 4대보험 공단 셋). 낼 돈 = 그 납부처 미지급비용 잔액(직원 몫 + 회사 몫). 예수금에 남은 잔액은 더하지 않는다.
  const whtOpenTrade = new Map<string, number>(), accOpenTrade = new Map<string, number>();
  let whtOpenRest = opening.filter((o) => inGroup(o.account, "withholding")).reduce((a, o) => a + (naturalAmount(o.account, openingToBalanceOf(o)) ?? 0), 0);
  // 초기이월 → 거래처별 잔액은 openingtrade.ts 한 곳(정상 방향 = 대변 + 이라 부호를 뒤집음).
  for (const [t, x] of openingTradeBalances(openingRows ?? [], (c) => isCode(c, "accruedExpense")).byTrade) accOpenTrade.set(t, -x.bal + 0);
  for (const [t, x] of openingTradeBalances(openingRows ?? [], (c) => inGroup(c, "withholding") && !isCode(c, "accruedExpense")).byTrade) {
    whtOpenTrade.set(t, -x.bal + 0); if (opening.length) whtOpenRest += x.bal;
  }
  const whtBy = new Map<string, { name: string; lines: JournalLine[] }>();
  for (const l of lines) {
    if (!inGroup(l.account, "withholding")) continue;
    const k = tradeKey(l.tradeCode);
    const g = whtBy.get(k) ?? whtBy.set(k, { name: l.tradeName, lines: [] }).get(k)!;
    if (!g.name) g.name = l.tradeName;
    g.lines.push(l);
  }
  for (const t of [...whtOpenTrade.keys(), ...accOpenTrade.keys()]) if (!whtBy.has(t)) whtBy.set(t, { name: prevBefore.find((l) => tradeKey(l.tradeCode) === t)?.tradeName ?? "", lines: [] });
  if (!whtBy.has("")) whtBy.set("", { name: "", lines: [] });
  // 끝난 마지막 달(장부일이 달 끝이면 그 달). 아직 시작 안 한 달의 어림은 이 달의 실제로 채운다.
  const lastFull = asOf === endOfMonth(monthOf(asOf)) ? monthOf(asOf) : addMonths(monthOf(asOf), -1);
  const whtGroups = [...whtBy.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([key, g]) => {
    const open0 = key ? whtOpenTrade.get(key) ?? 0 : whtOpenRest;
    const balance = (upTo: string) => open0 + g.lines.filter((l) => l.date <= upTo).reduce((s, l) => s + l.credit - l.debit, 0) + 0;
    const payMonths = [...new Set(g.lines.filter((l) => l.debit > 0 && l.date <= asOf).map((l) => monthOf(l.date)))].sort();
    let skipped = 0;
    if (key) for (let x = `${asOf.slice(0, 4)}01`; addMonths(x, 1) <= monthOf(asOf); x = addMonths(x, 1)) if (balance(endOfMonth(x)) > 0 && !payMonths.includes(addMonths(x, 1)) && endOfMonth(addMonths(x, 1)) <= asOf) skipped++;
    // 1~3월엔 올해 기록이 짧아 건너뛴 달을 셀 수 없다 → 작년 분개장도 본다(실제 2026 1~3월: 세무서·구청을 매달 납부로 잘못 봄).
    // 작년 달 x: 마지막 납부 달부터 x까지 쌓인 금액이 있는데 다음 달에 안 냈으면 건너뜀.
    const yearStart = `${asOf.slice(0, 4)}0101`;
    const prevW = key ? prevLines.filter((l) => l.date < yearStart && inGroup(l.account, "withholding") && tradeKey(l.tradeCode) === key) : [];
    const prevPay = [...new Set(prevW.filter((l) => l.debit > 0).map((l) => monthOf(l.date)))].sort();
    let prevSkipped = 0;
    if (prevW.length) {
      const py = `${+asOf.slice(0, 4) - 1}`;
      let acc = 0;
      for (let x = `${py}01`; x <= `${py}12`; x = addMonths(x, 1)) {
        if (prevPay.includes(x)) acc = 0;
        acc += prevW.filter((l) => monthOf(l.date) === x).reduce((t, l) => t + l.credit, 0);
        const nx = addMonths(x, 1);
        if (acc > 0 && !(nx.startsWith(py) ? prevPay : payMonths).includes(nx) && endOfMonth(nx) <= asOf) prevSkipped++;
      }
    }
    const halfOnly = (ms: string[]) => ms.length > 0 && ms.every((x) => ["01", "07"].includes(x.slice(4, 6)));
    // 올해 기록으로 판단되면 그대로(작년에 매달 냈어도: 실제 2025 매달 → 2026 반기). 올해 기록이 모자랄 때만 작년을 더해 본다.
    const semiannual = !!key && (skipped >= 2 ? halfOnly(payMonths) : (payMonths.length === 0 || halfOnly(payMonths)) && halfOnly(prevPay) && skipped + prevSkipped >= 2);
    // 어림에 쓰는 달(lastMonth): 끝난 마지막 달. 월초라 그 달 전표가 아직 없으면(그 앞 석 달은 매달 있었음) 바로 앞 달 실제.
    const allWht = [...prevBefore.filter((l) => inGroup(l.account, "withholding") && tradeKey(l.tradeCode) === key), ...g.lines];
    const creditIn = (x: string) => allWht.filter((l) => monthOf(l.date) === x).reduce((s, l) => s + l.credit, 0);
    // 한두 줄만 먼저 들어온 것도 아직으로 본다: 그달 10일 납부 전까지, 앞 석 달 평균의 절반 미만.
    const before3 = [1, 2, 3].map((n) => creditIn(addMonths(lastFull, -n)));
    const notYet = !!key && before3.every((x) => x > 0) && creditIn(lastFull) < (asOf < whtDueDate(addMonths(lastFull, 1)) ? before3.reduce((a, x) => a + x, 0) / 6 : 1);
    const lastMonth = notYet ? addMonths(lastFull, -1) : lastFull, lastCredit = creditIn(lastMonth);
    // 미지급비용 경유. 옮긴 전표는 작년 줄까지 본다(1월에 작년 10~12월 옮긴 전표로 알아봄).
    const accLines = key ? lines.filter((l) => isAcc(l) && tradeKey(l.tradeCode) === key) : [];
    const accSeen = key ? [...prevBefore.filter((l) => isAcc(l) && tradeKey(l.tradeCode) === key), ...accLines] : [];
    const movedLines = accSeen.filter((l) => l.credit > 0 && byVoucher.get(voucherKey(l))!.some((x) => inGroup(x.account, "withholding") && x.debit > 0 && tradeKey(x.tradeCode) === key));
    // 납부 방식과 직전에 옮긴 달은 센 달(pm)마다 본다: 그 달 뒤 날짜로 미리 넣은 전표는 앞 달 몫의 방식·금액을 바꾸지 않는다.
    const movedBy = (pm: string) => {
      const seen = movedLines.filter((l) => l.date <= asOf || monthOf(l.date) <= pm);
      const lastMoved = seen.reduce((a, l) => (monthOf(l.date) > a ? monthOf(l.date) : a), "");
      return { viaAccrual: !!lastMoved && lastMoved >= addMonths(monthOf(asOf), -2), lastMoved, last: seen.filter((l) => monthOf(l.date) === lastMoved).reduce((a, l) => a + l.credit, 0) };
    };
    const movedIn = (month: string) => movedLines.filter((l) => monthOf(l.date) === month);
    const accBalance = (upTo: string) => (accOpenTrade.get(key) ?? 0) + accLines.filter((l) => l.date <= upTo).reduce((s, l) => s + l.credit - l.debit, 0) + 0;
    return { key, name: g.name, lines: g.lines, balance, payMonths, semiannual, lastCredit, lastMonth, notYet, creditIn, movedBy, movedIn, accBalance, accSeen };
  });

  // 납부월 범위: 장부일 다음 날의 달 ~ to 의 달. 납부일이 토·일·공휴일이면 다음 영업일.
  const from = addDays(asOf, 1);
  const dueText = (d: string, nominal: string) => (d === nominal ? "" : `(${+nominal.slice(6, 8)}일이 휴일이라 ${mdSlash(d)})`);
  const moOf = (x: string) => `${+x.slice(4, 6)}월`;
  for (let m = monthOf(from); m <= monthOf(to); m = addMonths(m, 1)) {
    // 예수금(원천세·지방소득세·4대보험): 거래처(납부처)별로, 그 거래처의 실제 납부 주기대로.
    const due10 = whtDueDate(m);
    if (due10 >= from && due10 <= to) {
      const pm = addMonths(m, -1), end = endOfMonth(pm);
      for (const g of whtGroups) {
        const half = g.semiannual, { viaAccrual, lastMoved, last } = g.movedBy(pm);
        if (half && ![1, 7].includes(+m.slice(4, 6))) continue;   // 반기 납부처는 1·7월 10일에만
        const pStart = half ? `${addMonths(m, -6)}01` : `${pm}01`;
        const period = half ? `${pm.slice(0, 4)} ${+pm.slice(4, 6) <= 6 ? "상" : "하"}반기` : pm;
        const who = g.key ? (g.name || g.key) : "원천세 등";
        let amount: number | null = null;
        const evidence: string[] = [];
        let accrued: number | undefined, estimate: number | undefined, how: How = [];
        const moveOn = dueText(due10, `${m}10`);
        const next10: HowRow = ["날짜", `익월 10일 납부${moveOn}`], half10: HowRow = ["날짜", `${moOf(m)} 10일${moveOn}`, `올해 ${g.payMonths.map(moOf).join("·")}에만 납부(반기 납부)`];
        const both = "직원 부담분 + 회사 부담분", book = `장부 예수금(254) ${who}`;
        if (viaAccrual) {
          const booked = g.movedIn(pm);
          if (booked.length && end > asOf) {
            const moved = booked.reduce((s, l) => s + l.credit, 0);   // 잔액으로 세면 아직 안 낸 앞 달 몫이 섞인다
            // 이미 낸 몫은 뺀다: 장부일 잔액(앞 달 몫 + 옮긴 날보다 먼저 낸 것까지)에 그 뒤 날짜로 미리 넣은 옮긴 금액을 더한 것이 안 낸 금액이다. 그 달 몫을 넘지 않게.
            const ahead = g.accSeen.filter((l) => l.date > asOf && l.date <= end).reduce((s, l) => s + l.credit, 0);
            amount = Math.max(0, Math.min(moved, g.accBalance(asOf) + ahead));
            for (const l of booked) evidence.push(lineId(l));
            how = howRows([`${moOf(pm)}분 금액`, moved, both], ["근거", "미지급비용(262)으로 옮긴 전표를 이미 넣어 그 금액을 씀"], amount < moved && ["− 이미 낸 금액", moved - amount], ["= 낼 금액", amount], next10);
          } else if (booked.length) {
            amount = g.accBalance(asOf);
            for (const l of g.accSeen) if (monthOf(l.date) >= pm) evidence.push(lineId(l));
            how = howRows(["장부 미지급비용(262) 잔액", amount, `${who} 장부일 잔액, ${both}`], ["근거", "달 말에 예수금(254)과 회사 부담분 비용을 미지급비용으로 옮긴 전표"], next10);
          } else {
            // 끝난 달 몫을 전표보다 먼저 냈으면 그만큼 뺀다(앞 달까지 안 낸 잔액을 낸 몫은 빼지 않음).
            const paid = end > asOf ? 0 : g.accSeen.filter((l) => l.date > end && l.date <= asOf && l.debit > 0 && cashPaid(l)).reduce((s, l) => s + l.debit, 0);
            const early = Math.max(0, paid - Math.max(0, g.accBalance(end)));
            if (last > early) estimate = last - early;
            how = howRows([`직전에 옮긴 ${moOf(lastMoved)}분`, last, both], ["추정한 까닭", `${moOf(pm)}분을 미지급비용(262)으로 옮긴 전표가 아직 없음`], early > 0 && ["− 이미 낸 금액", early], early > 0 && ["= 추정 금액", last - early], next10);
          }
        } else if (end <= asOf && g.notYet && pm === lastFull) {
          // 마지막 달 전표가 덜 들어옴: 그 앞까지 쌓인 잔액 + 앞 달 실제 − 그 뒤 이미 낸 금액.
          const paid = g.lines.filter((l) => l.date > end && l.date <= asOf).reduce((s, l) => s + Math.max(l.debit, 0), 0);
          const closed = g.balance(end) - g.creditIn(pm), left = closed + g.lastCredit - paid;
          if (left > 0) estimate = left;
          how = howRows([`${moOf(g.lastMonth)}까지 쌓여 남은 금액`, closed, book], [`+ ${moOf(pm)} 추정`, g.lastCredit, `전표가 덜 들어와 ${moOf(g.lastMonth)} 실제로 추정`], paid > 0 && ["− 이미 낸 금액", paid], left < 0 && ["+ 더 낸 금액", -left, "더 냈으므로 낼 금액은 0으로 봄"], ["= 추정 금액", Math.max(0, left)], half ? half10 : next10);
        } else if (end <= asOf) {
          // 기간 말 잔액 − 기간 말 다음 날~장부일에 이미 낸 몫(예수금 차변). 0 아래로는 내리지 않는다.
          const paid = g.lines.filter((l) => l.date > end && l.date <= asOf).reduce((s, l) => s + Math.max(l.debit, 0), 0);
          const bal = g.balance(end);
          amount = paid > 0 ? Math.max(0, bal - paid) + 0 : bal;
          for (const l of g.lines) if (l.date >= pStart && l.date <= end) evidence.push(lineId(l));
          how = howRows([`${mdPad(end)} 잔액`, bal, book], paid > 0 && ["− 그 뒤 납부액", paid], paid > bal && ["+ 더 낸 금액", paid - bal, "더 냈으므로 낼 금액은 0으로 봄"], paid > 0 && ["= 낼 금액", amount], half ? half10 : next10);
        } else if (pStart <= asOf) {
          // 기간이 안 끝남: 그 기간 날짜로 이미 넣은 전표까지 센다. 반기 납부처는 잔액(지금까지 쌓인 것. 뒤 날짜로 미리 넣은 납부 전표는 아직 나가지 않은 금액이라 빼지 않음), 매달 납부처는 그달에 새로 쌓인 대변만(그달 차변은 전달 몫 납부).
          const b = half ? g.balance(end) + g.lines.filter((l) => l.date > asOf && l.date <= end && l.debit > 0 && cashPaid(l)).reduce((s, l) => s + l.debit, 0) : g.lines.filter((l) => l.date >= pStart && l.date <= end).reduce((s, l) => s + l.credit, 0);
          if (b > 0) accrued = b;
          const rows: HowRow[] = [[half ? "지금까지 넣은 전표 잔액" : `${moOf(pm)}에 지금까지 쌓인 금액`, b, `${book}${half ? "" : " 대변"}`], ["더 쌓일 수 있음", "기간이 안 끝남"]];
          // 남은 달은 끝난 마지막 달의 실제로 채운다.
          if (g.lastCredit > 0) {
            if (half) {
              let rest = 0;
              for (let x = addMonths(g.lastMonth, 1); x <= pm; x = addMonths(x, 1)) rest++;
              const closed = g.balance(endOfMonth(g.lastMonth)), e = Math.max(b, closed + rest * g.lastCredit);
              if (e > b) { estimate = e; rows.push([`${moOf(g.lastMonth)} 말 잔액`, closed], [`+ 남은 ${cnt(rest)}달`, rest * g.lastCredit, `${moOf(g.lastMonth)} 실제 ${wonT(g.lastCredit)}씩 더 쌓인다고 봄`], ["= 추정 금액", e]); }
            } else if (g.lastCredit > b) { estimate = g.lastCredit; rows.push(["= 추정 금액", g.lastCredit, `월 마감 전이라 ${moOf(g.lastMonth)} 실제로 추정`]); }
          }
          how = [...rows, half ? half10 : next10];
        } else if (g.lastCredit > 0) {
          // 아직 시작 안 한 기간: 끝난 마지막 달의 실제로 채운다.
          estimate = half ? 6 * g.lastCredit : g.lastCredit;
          how = howRows([`${moOf(g.lastMonth)} 실제`, g.lastCredit, book], ["= 추정 금액", estimate, `아직 시작 안 한 기간이라 ${moOf(g.lastMonth)} 실제${half ? " × 6달" : ""}로 추정`], ["날짜", `${half ? moOf(m) : "익월"} 10일${moveOn}`]);
        }
        if (g.key && amount !== null && amount <= 0) continue;   // 낼 것 없는 납부처는 줄을 만들지 않는다
        if (g.key && amount === null && accrued === undefined && estimate === undefined) continue;
        settle({ id: g.key ? `tax:wht:${pm}:${g.key}` : `tax:wht:${pm}`, kind: "wht", period, due: due10, amount, evidence, label: g.key ? `${who} ${viaAccrual ? "미지급비용" : "예수금"} ${period}` : `원천세 등 ${period}`, ...(g.key ? { payee: { code: g.key, name: g.name || g.key }, cycle: half ? "semiannual" as const : "monthly" as const, viaAccrual } : {}), how, ...(accrued !== undefined ? { accrued } : {}), ...(estimate !== undefined ? { estimate } : {}) }, g.key);
      }
    }
    // 부가세: 1·4·7·10월 25일, 앞 분기 몫.
    const mm = +m.slice(4, 6);
    const due25 = vatDueDate(m);
    if ([1, 4, 7, 10].includes(mm) && due25 >= from && due25 <= to) {
      const qEnd = endOfMonth(addMonths(m, -1)), qStart = `${addMonths(m, -3)}01`;
      const y = +qEnd.slice(0, 4), q = Math.ceil(+qEnd.slice(4, 6) / 3);
      let amount: number | null = null;
      const evidence: string[] = [];
      let accrued: number | undefined;
      const carry = vatCarry(vatLines, qStart);   // 확정 분기의 앞 예정 분기 환급(vatQuarterRaw 와 같은 값, 설명 글에만)
      const months = `${+qStart.slice(4, 6)}~${moOf(qEnd)}`, book = "부가세예수금(255) 대변 − 부가세대급금(135) 차변";
      const back = carry < 0 && (["− 앞 분기 환급", -carry, "환급을 따로 받았다면 그만큼 더 납부"] as const);
      const day25: HowRow = ["날짜", `다음 분기 첫 달 25일 납부${dueText(due25, `${m}25`)}`];
      let how: How;
      // 작년 분기(1월의 4분기)인데 작년 분개장이 없거나 분기 마지막 달 줄이 없으면 금액을 모른다(0으로 두면 큰 출금이 빠진다).
      const lastYearQ = qEnd.slice(0, 4) < asOf.slice(0, 4);
      const lastPrev = prevBefore.reduce((a, l) => (l.date > a ? l.date : a), "");
      const noBooks = lastYearQ && (!vatLines.some((l) => l.date >= qStart && l.date <= qEnd) || (prevBefore.length > 0 && lastPrev < `${qEnd.slice(0, 6)}01`));
      if (noBooks) {
        how = howRows(["금액", "모름", `작년 ${months} 장부(작년 분개장)가 없거나 ${moOf(qEnd)}까지 받지 않음`], ["할 일", "작년 분개장을 다시 받으면 계산"], day25);
      } else if (qEnd <= asOf) {
        const { raw } = vatQuarterRaw(vatLines, qStart, qEnd, evidence);
        const base = vatDue(raw);
        const st = vatSettled(lines, byVoucher, qEnd, asOf), done = st.paid;
        amount = base > 0 && done > 0 ? Math.max(0, base - done) : base;
        how = howRows([`${months} 장부 부가세`, raw - Math.min(0, carry), book], back, ["= 분기 부가세", base, "10원 미만 버림"], done > 0 && [base > 0 ? "− 이미 낸 금액" : "이미 낸 금액", done, "분기가 끝난 뒤 낸 것"], base > 0 && done > base && ["+ 더 낸 금액", done - base, "더 냈으므로 낼 금액은 0으로 봄"], base > 0 && done > 0 && ["= 낼 금액", amount],
          st.waiting > 0 && ["아직 안 낸 금액", st.waiting, "미지급비용으로 옮겨 둔 것"], ["바뀔 수 있음", `${moOf(qEnd)} 계산서가 더 들어오면 바뀜`], day25);
      } else {
        if (qStart <= asOf) { const s = vatQuarterRaw(vatLines, qStart, qEnd, evidence).raw; if (s > 0) accrued = s; }
        how = howRows([`${months} 지금까지`, accrued ?? 0, `${book}, 지금까지 넣은 전표`], back && ["앞 분기 환급", -carry, "이미 제외함. 환급을 따로 받았다면 그만큼 더 납부"], ["바뀔 수 있음", "분기가 안 끝남"], day25);
      }
      settle({ id: `tax:vat:${y}Q${q}`, kind: "vat", period: `${y}Q${q}`, due: due25, amount, evidence, how, ...(accrued !== undefined ? { accrued } : {}) });
    }
  }
  const nameOf = (i: TaxItem) => i.label ?? (i.kind === "vat" ? `부가세 ${i.period}` : `원천세 등 ${i.period}`);
  const events: CashEvent[] = items.filter((i) => i.status === "added").map((i) => ({
    id: i.id, date: i.due, direction: "out", amount: i.amount!, source: "tax", label: nameOf(i), ...(i.how ? { how: i.how } : {}),
  }));
  const expected: CashEvent[] = items.filter((i) => i.status === "unknown" && (i.estimate ?? i.accrued) !== undefined).map((i) => ({
    id: `${i.id}:accrued`, date: i.due, direction: "out", amount: (i.estimate ?? i.accrued)!, source: "tax", label: `${nameOf(i)} (${i.estimate !== undefined ? "어림, 직전 달 실제 기준" : "기간 중, 지금까지 쌓인 금액"})`, cat: "세금", basis: i.estimate !== undefined ? "rough" : "soFar", ...(i.how ? { how: i.how } : {}),
  }));
  return { items, events, expected };
}

// ── 6개월 ─────────────────────────────────────────────────

export interface MonthForecast {
  /** expectedOut·expectedIn: 그 달 예상 지급·예상 입금. 잔액에는 넣지 않음. */
  months: { month: string; inflow: number; outflow: number; endBalance: number | null; expectedOut: number; expectedIn: number }[];
  lowest: { date: string; balance: number } | null;
  loanMatches: LoanMatch[];
  loanNotModeled: LoanResult["notModeled"];
  taxes: TaxItem[];
  /** 기간이 안 끝난 세금 중 지금까지 넣은 전표로 쌓인 금액(예상 출금). months[].expectedOut 에 들어 있고 잔액에는 넣지 않음. */
  taxExpected: CashEvent[];
  /** 전망에 넣지 못한 것과 이유(금액 모르는 세금, 일정 모르는 분할상환). */
  excluded: { id: string; reason: string }[];
  unreadable: Unreadable[];
  /** 날마다 들고 남(장부일 다음 날 ~ 6달 끝). months 와 같은 줄에서 센다. 월간 보고의 날짜별 잔액. */
  days: Pick<Day, "date" | "inflow" | "outflow">[];
  /** 잔액 계산에 넣은 입출금 한 건 한 건(장부일 다음 날 ~ 6달 끝). 경영관리 보고의 달별 근거. */
  events: CashEvent[];
  /** 자금계획 밖에서 잔액에 넣은 것(차입금 만기·끝난 기간 세금). 4주 전망에도 확정으로 쓴다(같은 계산을 다시 하지 않게). */
  added: CashEvent[];
}

/** 장부일 다음 날이 속한 달부터 6달. 자금계획 + 체크한 지급 요청 + 만기 상환 예정 차입금 + 세금. */
export function forecastMonths(inp: { start: StartingCash; plan: PlanItem[]; extra: CashEvent[]; loans: RawRow[]; lines: JournalLine[]; opening?: OpeningEntry[]; openingRows?: RawRow[] | null; expected?: CashEvent[]; prevLines?: JournalLine[] }): MonthForecast {
  const asOf = inp.start.asOf, from = addDays(asOf, 1);
  const first = monthOf(from), last = addMonths(first, 5), to = endOfMonth(last);
  const loan = loanMaturities(inp.loans, asOf, to);
  const tax = taxPayments(inp.lines, inp.plan, asOf, to, inp.opening ?? [], inp.openingRows ?? null, inp.prevLines ?? []);
  const all = [...inp.plan, ...inp.extra, ...loan.events, ...tax.events];
  const days = simulate(inp.start.balance, all, from, to);
  const expected = [...(inp.expected ?? []), ...tax.expected];
  const months = [0, 1, 2, 3, 4, 5].map((k) => {
    const month = addMonths(first, k);
    const ds = days.filter((d) => monthOf(d.date) === month);
    return { month, inflow: ds.reduce((s, d) => s + d.inflow, 0), outflow: ds.reduce((s, d) => s + d.outflow, 0), endBalance: ds.at(-1)!.balance, expectedOut: sumExpected(expected, `${month}01`, endOfMonth(month)), expectedIn: sumExpected(expected, `${month}01`, endOfMonth(month), "in") };
  });
  const excluded = [
    ...tax.items.filter((t) => t.status === "unknown").map((t) => ({ id: t.id, reason: `${t.period} 기간이 장부일까지 끝나지 않아 금액을 알 수 없습니다.${(t.estimate ?? t.accrued) !== undefined ? `\n${t.estimate !== undefined ? "어림한" : "지금까지 쌓인"} ${wonT((t.estimate ?? t.accrued)!)}은 예상 출금으로만 보입니다.` : ""}` })),
    ...tax.items.filter((t) => t.status === "check").map((t) => ({ id: t.id, reason: `${t.period} 세금이 자금계획의 원전표로 못 연결된 지급 줄(${(t.candidates ?? []).join(", ")})에 들어 있을 수 있어 더하지 않았습니다. 확인 필요.` })),
    ...loan.notModeled.map((n) => ({ id: n.loanId, reason: `${n.tradeName} ${n.type}: 상환 일정을 알 수 없어 반영하지 않았습니다.` })),
  ];
  return { months, days: days.map(({ date, inflow, outflow }) => ({ date, inflow, outflow })), lowest: lowestOf(days), loanMatches: loan.matches, loanNotModeled: loan.notModeled, taxes: tax.items, taxExpected: tax.expected, excluded, unreadable: loan.unreadable,
    events: all.filter((e) => e.date >= from && e.date <= to),
    added: [...loan.events.map((e) => ({ ...e, cat: e.cat ?? "차입금 만기" })), ...tax.events.map((e) => ({ ...e, cat: e.cat ?? "세금" }))] };
}
