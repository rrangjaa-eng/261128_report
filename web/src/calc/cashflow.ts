// 자금: 시작 잔액, 4주(날짜별)·6개월(달별) 전망, 차입금 만기·세금 납부 대조.
// 원칙(사용자 결정 2026-11-30): 4주 전망의 나갈 돈은 자금계획만. 지급 요청은 본인이 체크한 것만 더한다.
// 모르는 값은 0 으로 채우지 않는다: 시작 잔액을 모르면 흐름만 세고 잔액은 null.
import { parseAmount, readPair } from "./money";
import { inGroup, isCode, naturalAmount, openingToBalance } from "./accounts";
import { normDate, type JournalLine, type RawRow, type Unreadable } from "./journal";
import type { OpeningEntry } from "./ledger";
import { addDays, addMonths, endOfMonth, lineId, monthOf, daysBetween } from "./util";
import { linkPlanToJournal, planRefOf, planTaxKind, tradeKey, voucherKey } from "./keys";
import { nextBizDay } from "../worklog/bizday";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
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
  let trialCash = 0, rows = 0;
  for (const t of trial) {
    const code = str(t.cd_acctit);
    if (!inGroup(code, "cash")) continue;
    const p = readPair(t.llp, t.rrp);
    if ("error" in p) return none(`시산표 ${code} 금액을 읽을 수 없습니다.`);
    trialCash += p.debit - p.credit; rows++;
    evidence.push(`tb:${code}`);
  }
  if (!rows) return none("시산표에 현금·예금 계정 행이 없습니다.");
  // 장부일이 시산표 기준일보다 앞이면(지난 달 보고) 그 사이 움직임을 거꾸로 뺀다: 잔액(장부일) = 시산표 − (장부일, 기준일] 증감.
  let journalDelta = 0;
  const back = asOf < trialAsOf;
  for (const l of lines) {
    if (!inGroup(l.account, "cash")) continue;
    if (back ? l.date <= asOf || l.date > trialAsOf : l.date <= trialAsOf || l.date > asOf) continue;
    journalDelta += back ? l.credit - l.debit : l.debit - l.credit;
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
  /** 이 금액·날짜를 어떻게 냈는지: 계산식·쓴 자료·기간·숫자(사용자 지시 2026-11-30: 추정은 계산 방법을 다 볼 수 있게). */
  how?: string;
}
export interface PlanItem extends CashEvent {
  source: "plan";
  itemCode: string; itemName: string; tradeCode: string; tradeName: string; remark: string;
  /** 위하고가 비고에 자동으로 적는 원 전표 열쇠 "거래처코드-YYYYMMDDNN"(없으면 null). 줄 번호와 달리 다시 받아도 같다. */
  ref?: string | null;
}

/** 자금계획 비고(rmk_fplan) "매입 - 0000000101-2026100603-[지급예정일:…]…" + 그 줄 거래처코드 → "0000000101-2026100603"(keys.ts planRefOf). */
export const planRef = (remark: string, cdTrade: unknown): string | null => planRefOf(remark, cdTrade);

function direction(v: unknown): Direction | null {
  const s = str(v);
  if (s === "입금") return "in";
  if (s === "지급" || s === "출금") return "out";
  return null;
}

/**
 * 자금계획 원문 → 항목. 예정일은 date, 없으면 계획월(YYYYMM) + da_fplan(일). da_fplan 이 8자리면 그대로.
 * id 는 원문 줄 순서(plan:줄번호). 못 읽는 줄은 unreadable.
 */
export function parsePlan(rows: RawRow[], planMonth?: string): { items: PlanItem[]; unreadable: Unreadable[] } {
  const items: PlanItem[] = [];
  const unreadable: Unreadable[] = [];
  rows.forEach((r, i) => {
    let date = normDate(r.date);
    if (!date && !str(r.date)) {
      const d = str(r.da_fplan);
      if (/^\d{1,2}$/.test(d)) date = planMonth ? normDate(planMonth + d.padStart(2, "0")) : null;
      else date = normDate(d);
    }
    if (!date) { unreadable.push({ row: r, reason: `예정일을 읽을 수 없음: ${str(r.date) || str(r.da_fplan)}` }); return; }
    const dir = direction(r.yn_inout);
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
  days: Day[];
  /** expectedOut·expectedIn: 그 주 예상 지급(남은 예산)·예상 입금(미수·지난 입금). 잔액에는 넣지 않음. */
  weeks: { from: string; to: string; inflow: number; outflow: number; endBalance: number | null; expectedOut: number; expectedIn: number }[];
  /** 기간 안의 예상 지급 목록(잔액에 넣지 않음). */
  expected: CashEvent[];
  lowest: { date: string; balance: number } | null;
  /** 장부일 이전(그날 포함) 예정인데 아직 남은 항목 — 전망에 넣지 않고 따로 보여 줌. */
  past: CashEvent[];
}

/** 장부일 다음 날부터 달력 주(월~일) 4개: 첫 주는 장부일 다음 날~그 주 일요일, 다음 3주는 월~일.
 *  보고서 제목의 주차(그 주 목요일이 든 달의 몇째 주)와 같은 주로 나눈다(사용자 2026-12-03). 자금계획(plan) + 본인이 체크한 지급 요청(extra)만. */
export function forecastWeeks(inp: { start: StartingCash; plan: CashEvent[]; extra: CashEvent[]; expected?: CashEvent[] }): WeekForecast {
  const from = addDays(inp.start.asOf, 1);
  const dow = new Date(Date.UTC(+from.slice(0, 4), +from.slice(4, 6) - 1, +from.slice(6, 8))).getUTCDay();   // 0=일
  const firstLen = dow === 0 ? 1 : 8 - dow;   // 첫 주 남은 날(그 주 일요일까지)
  const to = addDays(from, firstLen + 21 - 1);
  const all = [...inp.plan, ...inp.extra];
  const days = simulate(inp.start.balance, all, from, to);
  const cuts = [0, firstLen, firstLen + 7, firstLen + 14, firstLen + 21];
  const weeks = [0, 1, 2, 3].map((w) => {
    const ds = days.slice(cuts[w]!, cuts[w + 1]!), last = ds[ds.length - 1]!;
    return {
      from: ds[0]!.date, to: last.date,
      inflow: ds.reduce((s, d) => s + d.inflow, 0), outflow: ds.reduce((s, d) => s + d.outflow, 0),
      endBalance: last.balance,
      expectedOut: sumExpected(inp.expected, ds[0]!.date, last.date),
      expectedIn: sumExpected(inp.expected, ds[0]!.date, last.date, "in"),
    };
  });
  const expected = (inp.expected ?? []).filter((e) => e.date >= from && e.date <= to);
  return { days, weeks, lowest: lowestOf(days), past: all.filter((e) => e.date < from), expected };
}

const sumExpected = (xs: CashEvent[] | undefined, from: string, to: string, dir: Direction = "out") =>
  (xs ?? []).filter((e) => e.direction === dir && e.date >= from && e.date <= to).reduce((s, e) => s + e.amount, 0);

// ── 차입금 만기 ───────────────────────────────────────────

export interface LoanMatch { loanId: string; tradeName: string; amount: number; due: string; status: "inPlan" | "added"; planId: string | null }
export interface LoanResult {
  events: CashEvent[];
  matches: LoanMatch[];
  /** 전망에 넣지 않은 차입금: 일시상환이 아니라 일정을 모르거나, 만기가 지났는데 잔액이 남은 것. */
  notModeled: { loanId: string; tradeName: string; amount: number; due: string; type: string }[];
  unreadable: Unreadable[];
}

/**
 * 차입금현황: 만기가 from 다음 날~to 인 일시상환(ty_refund2 에 '일시')은 만기일에 잔액(mn_janac)만큼 출금.
 * 자금계획 지급에 같은 차입처(거래처코드 tradeKey: 차입금현황 cd_trade = 자금계획 cd_trade)·같은 금액이 만기 앞뒤 31일 안에 있으면 이미 있는 것으로 보고 더하지 않음.
 */
export function loanMaturities(loans: RawRow[], plan: PlanItem[], from: string, to: string): LoanResult {
  const res: LoanResult = { events: [], matches: [], notModeled: [], unreadable: [] };
  const used = new Set<string>();
  loans.forEach((r, i) => {
    const loanId = `loan:${i}`;
    const amount = parseAmount(r.mn_janac);
    const due = normDate(r.da_expire);
    if (amount === null) { res.unreadable.push({ row: r, reason: `잔액을 읽을 수 없음: ${str(r.mn_janac)}` }); return; }
    if (!due) { res.unreadable.push({ row: r, reason: `만기를 읽을 수 없음: ${str(r.da_expire)}` }); return; }
    if (due > to || amount <= 0) return;
    const tradeName = str(r.nm_trade), type = str(r.ty_refund2);
    // 만기가 지났는데 잔액이 남음: 연장됐는지 자료가 늦은지 몰라 넣지 않고 보여만 준다.
    if (due <= from) { res.notModeled.push({ loanId, tradeName, amount, due, type: `만기 지남(${type})` }); return; }
    if (!type.includes("일시")) { res.notModeled.push({ loanId, tradeName, amount, due, type }); return; }
    const hit = plan.find((p) => p.direction === "out" && !used.has(p.id) && p.amount === amount
      && p.date > from && p.date <= to && !!tradeKey(r.cd_trade) && tradeKey(p.tradeCode) === tradeKey(r.cd_trade) && Math.abs(daysBetween(due, p.date)) <= 31);
    if (hit) {
      used.add(hit.id);
      res.matches.push({ loanId, tradeName, amount, due, status: "inPlan", planId: hit.id });
    } else {
      res.matches.push({ loanId, tradeName, amount, due, status: "added", planId: null });
      res.events.push({ id: loanId, date: due, direction: "out", amount, source: "loan", label: `${tradeName} 차입금 만기` });
    }
  });
  return res;
}

// ── 세금 납부 ─────────────────────────────────────────────

export interface TaxItem {
  id: string; kind: "vat" | "wht"; period: string; due: string;
  amount: number | null;
  /** 기간이 아직 안 끝나 금액을 모를 때(unknown), 장부일까지 쌓인 금액. 확정 잔액에는 넣지 않고 '예상'으로만 보인다. 쌓인 게 없으면 없음. */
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
  how?: string;
}

/**
 * 장부일 다음 날~to 사이에 내야 하는 세금. 가정(위하고 기본 처리, 실제 자료로 확인 전):
 * - 부가세: 분기(1~3·4~6·7~9·10~12월) 부가세예수금 대변 합 − 부가세대급금 차변 합. 다음 분기 첫 달 25일.
 *   분기 말 정리 전표(예수금 차변·대급금 대변)에 흔들리지 않도록 반대쪽 금액은 세지 않는다.
 * - 원천세 등 예수금: 그달 말 예수금 잔액(전달 몫은 10일에 냈다고 봄). 다음 달 10일. opening 이 있으면 초기이월부터.
 * - 납부일이 토·일·공휴일이면 다음 영업일(worklog/bizday.ts). 기간이 장부일까지 안 끝났으면 금액 null(unknown).
 * - 부가세(2026-12-01 실제 2025 3분기~2026 3분기 납부 전표와 대조, 차이 0~10원·한 분기만 천 원대): 10원 미만 버림, 확정 분기는 앞 예정 분기 환급을 뺌,
 *   분기 뒤에 이미 냈거나 미지급비용으로 옮겨 낸 몫은 뺌.
 * - 달 말에 예수금과 회사 몫을 미지급비용(262)으로 옮기는 납부처(4대보험)는 미지급비용 잔액이 낼 돈. 아직 시작 안 한 달은 직전 실제로 어림(estimate).
 * - 자금계획 지급 줄의 원전표(비고, keys.ts)가 255 부가세예수금·254 예수금 대변이고 같은 달이면 이미 있음(inPlan). 항목 이름은 보지 않는다.
 * - 그런 줄이 없는데 같은 달에 원전표로 못 이은 지급 줄이 있으면 더하지 않고 확인 필요(check, candidates).
 * - 원천세: 달 말 잔액 중 장부일까지 이미 낸 몫(달 말 다음 날~장부일 예수금 차변)은 뺀다(10일 전에 미리 낸 경우 두 번 세지 않게).
 * - 기간이 안 끝난 세금(unknown)은 장부일까지 쌓인 금액을 accrued 에 적고 expected(예상 출금)로 돌려준다. 확정 잔액에는 넣지 않는다.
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
/** 낼 부가세: 10원 미만 버림(환급·0은 그대로). */
export const vatDue = (raw: number) => (raw > 0 ? Math.floor(raw / 10) * 10 : raw);

export function taxPayments(lines: JournalLine[], plan: PlanItem[], asOf: string, to: string, opening: OpeningEntry[] = [], openingRows: RawRow[] | null = null, prevLines: JournalLine[] = []): { items: TaxItem[]; events: CashEvent[]; expected: CashEvent[] } {
  const items: TaxItem[] = [];
  const used = new Set<string>();
  const outs = plan.filter((p) => p.direction === "out");
  const links = new Map(linkPlanToJournal(outs, lines, prevLines).map((l) => [l.planId, l]));
  const sameMonth = (p: PlanItem, due: string) => !used.has(p.id) && monthOf(p.date) === monthOf(due);
  // 1월엔 작년 4분기가 올해 분개장에 없다 → 작년 분개장(올해 1/1 앞 줄)도 함께 센다.
  const prevVat = prevLines.filter((l) => l.date < `${asOf.slice(0, 4)}0101`);
  const vatLines = prevVat.length ? [...prevVat, ...lines] : lines;
  const vatSum = (from: string, upTo: string, evidence: string[]) => vatNet(vatLines, from, upTo, evidence);
  const settle = (it: Omit<TaxItem, "status" | "planId">, trade = "") => {
    let status: TaxItem["status"], planId: string | null = null, candidates: string[] | undefined;
    if (it.amount === null) status = "unknown";
    else if (it.amount <= 0) status = "none";
    else {
      // 납부처(거래처코드)가 같은 자금계획 지급이 그달에 있으면 이미 있음. 없으면 예전처럼 원전표 계정으로.
      const hit = (trade ? outs.find((p) => sameMonth(p, it.due) && tradeKey(p.tradeCode) === trade) : undefined)
        ?? outs.find((p) => sameMonth(p, it.due) && planTaxKind(links.get(p.id)!, vatLines) === it.kind && (!trade || !tradeKey(p.tradeCode)));
      // 납부처를 아는 세금은 거래처코드 없는 자금계획 줄만 '이 세금일 수도 있는 줄'로 본다.
      const unlinked = outs.filter((p) => sameMonth(p, it.due) && !["하나", "여럿"].includes(links.get(p.id)!.status) && (!trade || !tradeKey(p.tradeCode)));
      if (hit) { used.add(hit.id); planId = hit.id; status = "inPlan"; }
      else if (unlinked.length) { status = "check"; candidates = unlinked.map((p) => p.id); }
      else status = "added";
    }
    if (candidates) { items.push({ ...it, status, planId, candidates }); return; }
    items.push({ ...it, status, planId });
  };

  // 전표별 줄(장부일까지). 돈이 나간 전표인지, 미지급비용으로 옮긴 전표인지 가릴 때 쓴다.
  // 1~3월엔 올해 기록이 짧다: 작년 분개장(올해 1/1 앞 줄)도 납부 주기·옮긴 전표·끝난 달 실제를 알아보는 데 쓴다.
  // 잔액은 기초(올해 1/1) + 올해 줄로만 센다(작년 줄을 잔액에 더하면 두 번 셈).
  const thisYearStart = `${asOf.slice(0, 4)}0101`;
  const prevBefore = prevLines.filter((l) => l.date < thisYearStart);
  const byVoucher = new Map<string, JournalLine[]>();
  for (const l of [...prevBefore, ...lines]) { if (l.date > asOf) continue; const k = voucherKey(l); (byVoucher.get(k) ?? byVoucher.set(k, []).get(k)!).push(l); }
  const cashPaid = (l: JournalLine) => byVoucher.get(voucherKey(l))!.some((x) => inGroup(x.account, "cash") && x.credit > 0);
  const isAcc = (l: JournalLine) => isCode(l.account, "accruedExpense");

  // 예수금 납부처(거래처코드)별 묶음. 거래처코드가 없는 줄은 한 묶음(key "")으로 예전처럼 매달 납부.
  // 반기 납부(semiannual): 올해 그 납부처에 낸 달이 1·7월뿐이고, 달 말에 잔액이 남았는데 다음 달에 안 낸 달이 두 번 이상(실제 2026: 세무서·구청).
  // 미지급비용 경유(viaAccrual): 달 말에 그 납부처 예수금(254 차변)과 회사 몫 비용을 미지급비용(262 대변)으로 옮기는 전표가 최근 두 달 안에 있음
  //   (실제 2026-10-30부터 4대보험 공단 셋). 낼 돈 = 그 납부처 미지급비용 잔액(직원 몫 + 회사 몫). 예수금에 남은 잔액은 더하지 않는다.
  const won = (v: number) => (Math.round(v) || 0).toLocaleString("ko-KR");
  const whtOpenTrade = new Map<string, number>(), accOpenTrade = new Map<string, number>();
  let whtOpenRest = opening.filter((o) => inGroup(o.account, "withholding")).reduce((a, o) => a + (naturalAmount(o.account, openingToBalanceOf(o)) ?? 0), 0);
  for (const r of openingRows ?? []) {
    const code = str(r.cd_acctit), t = tradeKey(r.cd_trade), amt = parseAmount(r.mn_amt);
    if (!t || amt === null) continue;
    if (isCode(code, "accruedExpense")) { accOpenTrade.set(t, (accOpenTrade.get(t) ?? 0) + amt); continue; }
    if (!inGroup(code, "withholding")) continue;
    whtOpenTrade.set(t, (whtOpenTrade.get(t) ?? 0) + amt); if (opening.length) whtOpenRest -= amt;
  }
  const whtBy = new Map<string, { name: string; lines: JournalLine[] }>();
  for (const l of lines) {
    if (!inGroup(l.account, "withholding") || l.date > asOf) continue;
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
    const payMonths = [...new Set(g.lines.filter((l) => l.debit > 0).map((l) => monthOf(l.date)))].sort();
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
    const lastFullLines = lastFull < yearStart.slice(0, 6) ? prevBefore.filter((l) => inGroup(l.account, "withholding") && tradeKey(l.tradeCode) === key) : g.lines;
    const lastCredit = lastFullLines.filter((l) => monthOf(l.date) === lastFull).reduce((s, l) => s + l.credit, 0);
    // 미지급비용 경유. 옮긴 전표는 작년 줄까지 본다(1월에 작년 10~12월 옮긴 전표로 알아봄).
    const accLines = key ? lines.filter((l) => l.date <= asOf && isAcc(l) && tradeKey(l.tradeCode) === key) : [];
    const accSeen = key ? [...prevBefore.filter((l) => isAcc(l) && tradeKey(l.tradeCode) === key), ...accLines] : [];
    const movedLines = accSeen.filter((l) => l.credit > 0 && byVoucher.get(voucherKey(l))!.some((x) => inGroup(x.account, "withholding") && x.debit > 0 && tradeKey(x.tradeCode) === key));
    const lastMoved = movedLines.reduce((a, l) => (monthOf(l.date) > a ? monthOf(l.date) : a), "");
    const viaAccrual = !!lastMoved && lastMoved >= addMonths(monthOf(asOf), -2);
    const movedIn = (month: string) => movedLines.filter((l) => monthOf(l.date) === month);
    const accBalance = (upTo: string) => (accOpenTrade.get(key) ?? 0) + accLines.filter((l) => l.date <= upTo).reduce((s, l) => s + l.credit - l.debit, 0) + 0;
    return { key, name: g.name, lines: g.lines, balance, payMonths, semiannual, lastCredit, viaAccrual, lastMoved, movedIn, accBalance, accSeen };
  });

  // 부가세를 분기 뒤에 이미 냈거나 미지급비용으로 옮긴 몫(실제 2026-10-23: 부가세예수금 차변 / 미지급비용 대변 → 사흘 뒤 납부).
  // 분기 말 정리 전표(대급금 대변이 같이 있는 전표)는 세지 않는다. 옮긴 몫 중 아직 안 낸 돈(waiting)은 그대로 낼 돈.
  const vatSettled = (qEnd: string) => {
    let paid = 0, moved = 0, movedPaid = 0;
    for (const l of lines) {
      if (l.date <= qEnd || l.date > asOf || !inGroup(l.account, "vatPayable") || l.debit <= 0) continue;
      const v = byVoucher.get(voucherKey(l))!;
      if (v.some((x) => inGroup(x.account, "vatReceivable") && x.credit > 0)) continue;
      if (cashPaid(l)) { paid += l.debit; continue; }
      const acc = v.filter((x) => isAcc(x) && x.credit > 0);
      if (!acc.length) continue;
      moved += l.debit;
      const t = tradeKey(acc[0]!.tradeCode);
      if (t) movedPaid += lines.filter((x) => x.date >= l.date && x.date <= asOf && isAcc(x) && x.debit > 0 && tradeKey(x.tradeCode) === t && cashPaid(x)).reduce((s, x) => s + x.debit, 0);
    }
    return { paid, moved, waiting: Math.max(0, moved - movedPaid) };
  };

  // 납부월 범위: 장부일 다음 날의 달 ~ to 의 달. 납부일이 토·일·공휴일이면 다음 영업일.
  const from = addDays(asOf, 1);
  const biz = (d: string) => nextBizDay(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`).replace(/-/g, "");
  const dueText = (d: string, nominal: string) => (d === nominal ? "" : ` ${+nominal.slice(6, 8)}일이 휴일이라 ${+d.slice(4, 6)}/${+d.slice(6, 8)}로 잡음.`);
  for (let m = monthOf(from); m <= monthOf(to); m = addMonths(m, 1)) {
    // 예수금(원천세·지방소득세·4대보험): 거래처(납부처)별로, 그 거래처의 실제 납부 주기대로.
    const due10 = biz(`${m}10`);
    if (due10 >= from && due10 <= to) {
      const pm = addMonths(m, -1), end = endOfMonth(pm);
      for (const g of whtGroups) {
        const half = g.semiannual;
        if (half && ![1, 7].includes(+m.slice(4, 6))) continue;   // 반기 납부처는 1·7월 10일에만
        const pStart = half ? `${addMonths(m, -6)}01` : `${pm}01`;
        const period = half ? `${pm.slice(0, 4)} ${+pm.slice(4, 6) <= 6 ? "상" : "하"}반기` : pm;
        const who = g.key ? (g.name || g.key) : "원천세 등";
        let amount: number | null = null;
        const evidence: string[] = [];
        let accrued: number | undefined, estimate: number | undefined, how = "";
        const moveOn = dueText(due10, `${m}10`);
        if (g.viaAccrual) {
          const booked = g.movedIn(pm);
          if (end <= asOf && booked.length) {
            amount = g.accBalance(asOf);
            for (const l of g.accSeen) if (monthOf(l.date) >= pm) evidence.push(lineId(l));
            how = `장부 미지급비용(262) ${who} 장부일 잔액 ${won(amount)}원. 달 말에 직원 부담분 예수금(254)과 회사 부담분 비용을 미지급비용으로 옮긴 전표 기준(직원 부담분 + 회사 부담분). 익월 10일 납부.${moveOn}`;
          } else {
            const last = g.movedIn(g.lastMoved).reduce((s, l) => s + l.credit, 0);
            if (last > 0) estimate = last;
            how = `${+pm.slice(4, 6)}월분을 미지급비용(262)으로 옮긴 전표가 아직 없어, 직전에 옮긴 ${+g.lastMoved.slice(4, 6)}월분 ${won(last)}원(직원 부담분 + 회사 부담분)으로 추정. 익월 10일 납부.${moveOn}`;
          }
        } else if (end <= asOf) {
          // 기간 말 잔액 − 기간 말 다음 날~장부일에 이미 낸 몫(예수금 차변). 0 아래로는 내리지 않는다.
          const paid = g.lines.filter((l) => l.date > end && l.date <= asOf).reduce((s, l) => s + Math.max(l.debit, 0), 0);
          const bal = g.balance(end);
          amount = paid > 0 ? Math.max(0, bal - paid) + 0 : bal;
          for (const l of g.lines) if (l.date >= pStart && l.date <= end) evidence.push(lineId(l));
          how = `장부 예수금(254) ${who} ${end.slice(4, 6)}/${end.slice(6, 8)} 잔액 ${won(bal)}원${paid > 0 ? ` − 그 뒤 납부액 ${won(paid)}원` : ""}. ${half ? `이 납부처는 올해 ${g.payMonths.map((x) => `${+x.slice(4, 6)}월`).join("·")}에만 납부(반기 납부)해 ${+m.slice(4, 6)}월 10일로 잡음.` : "익월 10일 납부."}${moveOn}`;
        } else if (pStart <= asOf) {
          // 기간이 안 끝남: 반기 납부처는 장부일 잔액(지금까지 쌓인 것), 매달 납부처는 그달에 새로 쌓인 대변만(그달 차변은 전달 몫 납부).
          const b = half ? g.balance(asOf) : g.lines.filter((l) => l.date >= pStart && l.date <= asOf).reduce((s, l) => s + l.credit, 0);
          if (b > 0) accrued = b;
          how = half ? `장부 예수금(254) ${who} 장부일 잔액 ${won(b)}원(기간이 안 끝나 더 쌓일 수 있음). 이 납부처는 올해 ${g.payMonths.map((x) => `${+x.slice(4, 6)}월`).join("·")}에만 납부(반기 납부)해 ${+m.slice(4, 6)}월 10일로 잡음.`
            : `장부 예수금(254) ${who} ${+pm.slice(4, 6)}월에 장부일까지 쌓인 대변 ${won(b)}원(기간이 안 끝나 더 쌓일 수 있음). 익월 10일 납부.`;
          // 남은 달은 끝난 마지막 달의 실제로 채운다.
          if (g.lastCredit > 0) {
            if (half) {
              let rest = 0;
              for (let x = addMonths(lastFull, 1); x <= pm; x = addMonths(x, 1)) rest++;
              const closed = g.balance(endOfMonth(lastFull)), e = Math.max(b, closed + rest * g.lastCredit);
              if (e > b) { estimate = e; how += ` ${+lastFull.slice(4, 6)}월 말 잔액 ${won(closed)}원에 남은 ${rest}달은 ${+lastFull.slice(4, 6)}월 실제 ${won(g.lastCredit)}원씩 더 쌓인다고 보고 ${won(e)}원으로 추정.`; }
            } else if (g.lastCredit > b) { estimate = g.lastCredit; how += ` 월 마감 전이라 ${+lastFull.slice(4, 6)}월 실제 ${won(g.lastCredit)}원으로 추정.`; }
          }
          how += moveOn;
        } else if (g.lastCredit > 0) {
          // 아직 시작 안 한 기간: 끝난 마지막 달의 실제로 채운다.
          estimate = half ? 6 * g.lastCredit : g.lastCredit;
          how = `아직 시작 안 한 기간이라 장부 예수금(254) ${who} ${+lastFull.slice(4, 6)}월 실제 ${won(g.lastCredit)}원${half ? " × 6달" : ""}로 추정.${moveOn}`;
        }
        if (g.key && amount !== null && amount <= 0) continue;   // 낼 것 없는 납부처는 줄을 만들지 않는다
        if (g.key && amount === null && accrued === undefined && estimate === undefined) continue;
        settle({ id: g.key ? `tax:wht:${pm}:${g.key}` : `tax:wht:${pm}`, kind: "wht", period, due: due10, amount, evidence, label: g.key ? `${who} ${g.viaAccrual ? "미지급비용" : "예수금"} ${period}` : `원천세 등 ${period}`, ...(g.key ? { payee: { code: g.key, name: g.name || g.key }, cycle: half ? "semiannual" as const : "monthly" as const, viaAccrual: g.viaAccrual } : {}), how, ...(accrued !== undefined ? { accrued } : {}), ...(estimate !== undefined ? { estimate } : {}) }, g.key);
      }
    }
    // 부가세: 1·4·7·10월 25일, 앞 분기 몫.
    const mm = +m.slice(4, 6);
    const due25 = biz(`${m}25`);
    if ([1, 4, 7, 10].includes(mm) && due25 >= from && due25 <= to) {
      const qEnd = endOfMonth(addMonths(m, -1)), qStart = `${addMonths(m, -3)}01`;
      const y = +qEnd.slice(0, 4), q = Math.ceil(+qEnd.slice(4, 6) / 3);
      let amount: number | null = null;
      const evidence: string[] = [];
      let accrued: number | undefined;
      // 확정 분기(2·4분기)는 앞 예정 분기가 환급(음수)이면 그만큼 뺀다(예정 분기 환급은 따로 받지 않고 확정 때 정산, 실제 2025 1→2분기).
      const carry = q % 2 === 0 ? Math.min(0, vatSum(`${addMonths(m, -6)}01`, endOfMonth(addMonths(m, -4)), [])) : 0;
      const carryText = carry < 0 ? ` 앞 분기 환급 ${won(-carry)}원을 제외(환급을 따로 받았다면 그만큼 더 납부합니다).` : "";
      let how: string;
      // 작년 분기(1월의 4분기)인데 작년 분개장이 없거나 분기 마지막 달 줄이 없으면 금액을 모른다(0으로 두면 큰 출금이 빠진다).
      const lastYearQ = qEnd.slice(0, 4) < asOf.slice(0, 4);
      const lastPrev = prevVat.reduce((a, l) => (l.date > a ? l.date : a), "");
      const noBooks = lastYearQ && (!vatLines.some((l) => l.date >= qStart && l.date <= qEnd) || (prevVat.length > 0 && lastPrev < `${qEnd.slice(0, 6)}01`));
      if (noBooks) {
        how = `작년 ${+qStart.slice(4, 6)}~${+qEnd.slice(4, 6)}월 장부(작년 분개장)가 없거나 ${+qEnd.slice(4, 6)}월까지 받지 않아 금액을 모릅니다. 작년 분개장을 다시 받으면 계산합니다.${dueText(due25, `${m}25`)}`;
      } else if (qEnd <= asOf) {
        const raw = vatSum(qStart, qEnd, evidence) + carry;
        const base = vatDue(raw);
        const st = vatSettled(qEnd), done = st.paid + st.moved - st.waiting;
        amount = base > 0 && done > 0 ? Math.max(0, base - done) : base;
        how = `장부 ${+qStart.slice(4, 6)}~${+qEnd.slice(4, 6)}월 부가세예수금(255) 대변 − 부가세대급금(135) 차변${carryText ? "," : ""}${carryText} 10원 미만 버림 = ${won(base)}원.${done > 0 ? ` 분기 뒤 이미 낸 ${won(done)}원을 빼 ${won(amount)}원.` : ""}${st.waiting > 0 ? ` 미지급비용으로 옮겨 둔 ${won(st.waiting)}원은 아직 안 냄.` : ""} 다음 분기 첫 달 25일 납부.${dueText(due25, `${m}25`)}`;
      } else {
        if (qStart <= asOf) { const s = vatSum(qStart, asOf, evidence) + carry; if (s > 0) accrued = s; }
        how = `장부 ${+qStart.slice(4, 6)}~${+qEnd.slice(4, 6)}월 부가세예수금(255) 대변 − 부가세대급금(135) 차변, 장부일까지 ${won(accrued ?? 0)}원(분기가 안 끝나 더 변경).${carryText} 다음 분기 첫 달 25일 납부.${dueText(due25, `${m}25`)}`;
      }
      settle({ id: `tax:vat:${y}Q${q}`, kind: "vat", period: `${y}Q${q}`, due: due25, amount, evidence, how, ...(accrued !== undefined ? { accrued } : {}) });
    }
  }
  const nameOf = (i: TaxItem) => i.label ?? (i.kind === "vat" ? `부가세 ${i.period}` : `원천세 등 ${i.period}`);
  const events: CashEvent[] = items.filter((i) => i.status === "added").map((i) => ({
    id: i.id, date: i.due, direction: "out", amount: i.amount!, source: "tax", label: nameOf(i), ...(i.how ? { how: i.how } : {}),
  }));
  const expected: CashEvent[] = items.filter((i) => i.status === "unknown" && (i.estimate ?? i.accrued) !== undefined).map((i) => ({
    id: `${i.id}:accrued`, date: i.due, direction: "out", amount: (i.estimate ?? i.accrued)!, source: "tax", label: `${nameOf(i)} (${i.estimate !== undefined ? "어림, 직전 달 실제 기준" : "기간 중, 장부일까지 쌓인 금액"})`, cat: "세금", ...(i.how ? { how: i.how } : {}),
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
  /** 기간이 안 끝난 세금 중 장부일까지 쌓인 금액(예상 출금). months[].expectedOut 에 들어 있고 잔액에는 넣지 않음. */
  taxExpected: CashEvent[];
  /** 전망에 넣지 못한 것과 이유(금액 모르는 세금, 일정 모르는 분할상환). */
  excluded: { id: string; reason: string }[];
  unreadable: Unreadable[];
  /** 잔액 계산에 넣은 입출금 한 건 한 건(장부일 다음 날 ~ 6달 끝). 경영관리 보고의 달별 근거. */
  events: CashEvent[];
  /** 자금계획 밖에서 잔액에 넣은 것(차입금 만기·끝난 기간 세금). 4주 전망에도 확정으로 쓴다(같은 계산을 다시 하지 않게). */
  added: CashEvent[];
}

/** 장부일 다음 날이 속한 달부터 6달. 자금계획 + 체크한 지급 요청 + 차입금 만기 + 세금. */
export function forecastMonths(inp: { start: StartingCash; plan: PlanItem[]; extra: CashEvent[]; loans: RawRow[]; lines: JournalLine[]; opening?: OpeningEntry[]; openingRows?: RawRow[] | null; expected?: CashEvent[]; prevLines?: JournalLine[] }): MonthForecast {
  const asOf = inp.start.asOf, from = addDays(asOf, 1);
  const first = monthOf(from), last = addMonths(first, 5), to = endOfMonth(last);
  const loan = loanMaturities(inp.loans, inp.plan, asOf, to);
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
    ...tax.items.filter((t) => t.status === "unknown").map((t) => ({ id: t.id, reason: `${t.period} 기간이 장부일까지 끝나지 않아 금액을 알 수 없습니다.${(t.estimate ?? t.accrued) !== undefined ? ` ${t.estimate !== undefined ? "어림한" : "장부일까지 쌓인"} ${(t.estimate ?? t.accrued)!.toLocaleString("ko-KR")}원은 예상 출금으로만 보입니다.` : ""}` })),
    ...tax.items.filter((t) => t.status === "check").map((t) => ({ id: t.id, reason: `${t.period} 세금이 자금계획의 원전표로 못 연결된 지급 줄(${(t.candidates ?? []).join(", ")})에 들어 있을 수 있어 더하지 않았습니다. 확인 필요.` })),
    ...loan.notModeled.map((n) => ({ id: n.loanId, reason: `${n.tradeName} ${n.type}: 상환 일정을 알 수 없어 반영하지 않았습니다.` })),
  ];
  return { months, lowest: lowestOf(days), loanMatches: loan.matches, loanNotModeled: loan.notModeled, taxes: tax.items, taxExpected: tax.expected, excluded, unreadable: loan.unreadable,
    events: all.filter((e) => e.date >= from && e.date <= to),
    added: [...loan.events.map((e) => ({ ...e, cat: e.cat ?? "차입금 만기" })), ...tax.events.map((e) => ({ ...e, cat: e.cat ?? "세금" }))] };
}
