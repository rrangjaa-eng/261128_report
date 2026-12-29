// 차입금: 잔액·상환·이자는 장부(초기이월 + 분개장의 차입금 계정 × 거래처코드)로 센다(사용자 2026-12-01: 차입금현황이 아니라 분개장으로).
// 위하고 차입금현황은 장부에 없는 것(만기일·상환 방식)에만 쓴다. 실제 자료(2026-12-01): 차입금현황 잔액이 상환 전표 6회분만큼 늦었고,
// 연장된 대출의 새 만기일을 위하고에 넣을 수 없어(사용자) 사이트에서 직접 넣은 만기일이 차입금현황보다 우선한다.
// 이름으로 잇지 않는다: 차입금현황 cd_trade = 분개장 거래처코드(tradeKey).
import { str } from "./str";
import { LOANS, LONG_LOANS, inAny, isCode } from "./accounts";
import { plannedPays, type CashEvent, type PlanItem } from "./cashflow";
import { normDate, type JournalLine, type RawRow } from "./journal";
import { tradeKey } from "./keys";
import { cnt, parseAmount, wonT } from "./money";
import { addMonths, endOfMonth, median, monthOf, mdSlash } from "./util";
import { dayIn, payDue, payMonths, slidWait } from "./slidpay";
import { thisWeekFriday } from "./inflow";
import { openingTradeBalances } from "./openingtrade";
import { putCells, updateStoredAll, type Backend, type CellEdits } from "../localstore";
import { howRows, type How, type HowRow } from "./how";


// 차입금 계정 묶음은 accounts.ts LOANS(단기차입금·유동성장기부채·사채·장기차입금). 차입금을 보는 모든 화면이 이것만 쓴다.
const isLoan = (a: unknown) => inAny(str(a), LOANS);
const isLongLoan = (a: unknown) => inAny(str(a), LONG_LOANS);
const isInterest = (a: unknown) => isCode(str(a), "interestExpense");

/** 사이트 저장 열쇠: 차입처별로 직접 넣은 만기일. 값 = { [tradeKey(거래처코드)]: "YYYYMMDD" }. */
export const LOAN_DUE_KEY = "loanDue";
export type LoanDue = Record<string, string>;
/** 저장된 값 읽기: 거래처코드 → YYYYMMDD 인 것만 남긴다(YYYY-MM-DD 도 받음). */
export function readLoanDue(v: unknown): LoanDue {
  const out: LoanDue = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
    const d = typeof x === "string" ? normDate(x) : null;
    if (tradeKey(k) && d) out[tradeKey(k)] = d;
  }
  return out;
}

/** 사이트 저장 열쇠: 만기에 갚는지 연장하는지. 값 = { [tradeKey(거래처코드)]: "예정" | "상환" }. 없으면 「완료」(만기에 연장, 기본).
 *  차입금은 모두 만기에 연장된다고 본다(사용자 2026-12-28). 상환 = 만기 상환 예정으로 정한 것만 넣은 날짜에 잔액을 출금(willRepay). 예정 = 연장 예정(미확정, 넣은 날짜는 예상 새 만기일), 계산은 연장과 같다. */
export const LOAN_STATE_KEY = "loanDueState";
export type LoanState = "완료" | "예정" | "상환";
export type LoanStates = Record<string, LoanState>;
export function readLoanState(v: unknown): LoanStates {
  const out: LoanStates = {};
  if (!v || typeof v !== "object" || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (tradeKey(k) && (x === "예정" || x === "상환")) out[tradeKey(k)] = x;
  return out;
}
/** 고친 차입처의 만기일·상태만 저장 직전 값에 한 번에 넣는다. 만기일이 없던 차입처에 남은 옛 상태는 버린다(화면에 「만기에 연장(기본)」으로 보였다). 실패 알림은 updateStoredAll. */
export async function saveLoanDue(backend: Backend, dueEdits: CellEdits<string>, stateEdits: CellEdits<LoanState>): Promise<{ due: LoanDue; state: LoanStates }> {
  const only = (x: LoanStates, has: LoanDue): LoanStates => Object.fromEntries(Object.entries(x).filter(([k]) => has[k]));
  const [due, state] = await updateStoredAll(backend, [LOAN_DUE_KEY, LOAN_STATE_KEY], ([d, s]): [LoanDue, LoanStates] => [readLoanDue(d), readLoanState(s)], ([d, s]) => {
    const next = putCells(d, dueEdits);
    return [next, only(putCells(only(s, d), stateEdits), next)];
  });
  return { due, state };
}
export const LOAN_STATE_LABEL: Record<LoanState, string> = { 완료: "만기에 연장(기본)", 예정: "연장 예정(미확정)", 상환: "만기 상환 예정" };
/** 만기에 갚는 차입금인가. 연장 여부를 따지는 곳은 모두 이것 하나를 읽는다(자금 전망·분할 상환·배당 판단). */
export const willRepay = (b: { dueState?: LoanState | null }): boolean => b.dueState === "상환";

export interface LoanBook {
  /** 거래처코드(tradeKey). */
  key: string;
  name: string;
  /** 장부 잔액(기준일): 초기이월 + 분개장 차입금 계정의 그 거래처코드 줄(대변 − 차변). */
  balance: number;
  /** 그 가운데 장기차입금(사채·장기차입금) 잔액. 결산 때 1년 안에 갚을 몫이 유동부채로 옮겨진다(closing/creditloans). */
  long: number;
  /** 올해 기초 잔액 · 올해 빌린 금액 · 올해 원금 상환액(기준일까지). */
  opening: number; borrowed: number; repaid: number;
  /** 원금 상환 전표(차입금 계정 차변), 날짜순. 작년 분개장이 있으면 작년 것부터(1~2월에는 올해 것만으로 한 달 상환액·덜 갚은 달을 알 수 없다). repaid 는 올해 것만. */
  repayments: { date: string; amount: number }[];
  /** 올해 이자비용(931) 합계와 마지막 이자 전표 날짜. */
  interest: number; interestLast: string | null;
  /** 쓰는 만기일: 사이트 입력값 → 없으면 차입금현황. 둘 다 없으면 null. */
  due: string | null; dueFrom: "입력" | "차입금현황" | null;
  /** 직접 넣은 만기일의 상태(dueFrom 이 「입력」일 때만). */
  dueState: LoanState | null;
  /** 차입금현황의 만기일·상환 방식·잔액(참고). 차입금현황에 그 거래처코드 줄이 하나일 때만. */
  listedDue: string | null; kind: string; listed: number | null;
  /** 차입금현황 만기 뒤에도 이자 전표가 있으면 그 마지막 날짜(대출이 이어지고 있다는 장부 근거). */
  interestAfterDue: string | null;
}
export interface LoanBooks {
  loans: LoanBook[];
  /** 거래처코드가 없는 차입금 계정 잔액(차입처별로 나누지 못한 금액). 0 이면 모두 나뉨. */
  noTrade: number;
  /** 차입금현황에는 잔액이 있는데 장부 차입금 계정에 그 거래처코드가 없는 줄. */
  onlyListed: { key: string; name: string; listed: number; rows: RawRow[] }[];
  /** 차입금현황 줄(거래처코드별). 한 거래처에 여러 줄이면 만기·방식을 장부 잔액에 붙일 수 없어 여기서 줄별로 본다. */
  listedRows: Map<string, RawRow[]>;
  /** 장부(초기이월·분개장)에 차입금 줄이 있는 거래처코드(잔액 0 포함). */
  booked: Set<string>;
  /** 직접 넣은 만기일(거래처코드 → YYYYMMDD). 장부에 없는 차입금에도 쓴다. */
  dueInput: LoanDue;
}

/**
 * openingRows: 거래처별로 나눈 초기이월(openingByTrade 결과). 차입금 계정 줄에 거래처코드가 없으면 noTrade 로 간다.
 * dueInput: 사이트에서 넣은 만기일(readLoanDue).
 * prevLines: 작년 분개장. 상환 내역(repayments)에만 쓴다(잔액은 올해 초기이월에 이미 들어 있음).
 */
export function loanBooks(inp: { lines: JournalLine[]; prevLines?: JournalLine[] | null; openingRows: RawRow[]; loanRows: RawRow[]; asOf: string; dueInput?: LoanDue | null; stateInput?: LoanStates | null }): LoanBooks {
  const { asOf } = inp, dueInput = inp.dueInput ?? {};
  const m = new Map<string, LoanBook>();
  const book = (k: string) => m.get(k) ?? m.set(k, { key: k, name: "", balance: 0, long: 0, opening: 0, borrowed: 0, repaid: 0, repayments: [], interest: 0, interestLast: null,
    due: null, dueFrom: null, dueState: null, listedDue: null, kind: "", listed: null, interestAfterDue: null }).get(k)!;
  // 초기이월 → 거래처별 잔액은 openingtrade.ts 한 곳(차입금은 대변 + 라 부호를 뒤집음). 거래처 칸 없는 줄은 열쇠 ""(거래처 모름) 한 묶음.
  const openOf = (keep: (c: string) => boolean) => { const o = openingTradeBalances(inp.openingRows, keep); return [...o.byTrade.entries(), ...(o.unknown ? [["", { code: "", name: "", bal: o.unknown }] as const] : [])]; };
  for (const [t, x] of openOf((c) => isLoan(c))) { const b = book(t), v = -x.bal + 0; b.opening += v; b.balance += v; if (!b.name) b.name = x.name; }
  for (const [t, x] of openOf((c) => isLoan(c) && isLongLoan(c))) book(t).long += -x.bal + 0;
  const sorted = inp.lines.filter((l) => l.date <= asOf).sort((a, b) => a.date.localeCompare(b.date));
  const moves = loanMoves(sorted);
  for (const l of sorted) {
    if (!isLoan(l.account)) continue;
    const b = book(tradeKey(l.tradeCode));
    b.balance += l.credit - l.debit;
    if (isLongLoan(l.account)) b.long += l.credit - l.debit;
    // 차입금 계정끼리 대체(장기 → 유동성 등)는 잔액만 옮겨지고 차입·상환이 아니다(코덱스 검토 계산 M03).
    if (moves.has(l)) { if (l.tradeName) b.name = l.tradeName; continue; }
    b.borrowed += l.credit; b.repaid += l.debit;
    if (l.debit > 0) b.repayments.push({ date: l.date, amount: l.debit });
    if (l.tradeName) b.name = l.tradeName;
  }
  // 작년 상환은 올해 장부(초기이월·분개장)에 있는 차입금에만 앞에 붙인다. 작년에만 있던 거래처를 장부에 있는 차입금으로 만들지 않게.
  const prevYear = (inp.prevLines ?? []).filter((l) => l.date < `${asOf.slice(0, 4)}0101` && isLoan(l.account)).sort((a, b) => a.date.localeCompare(b.date)), prevMoves = loanMoves(prevYear);
  for (const [k, b] of m) b.repayments.unshift(...prevYear.filter((l) => l.debit > 0 && !prevMoves.has(l) && tradeKey(l.tradeCode) === k).map((l) => ({ date: l.date, amount: l.debit })));
  const noTrade = m.get("")?.balance ?? 0;
  const booked = new Set([...m.keys()].filter(Boolean));
  m.delete("");
  // 차입금현황: 거래처코드로만 잇는다. 같은 거래처코드가 여러 줄이면 어느 줄의 만기인지 알 수 없어 만기·방식은 쓰지 않는다.
  const listed = new Map<string, RawRow[]>();
  for (const r of inp.loanRows) { const k = tradeKey(r.cd_trade); if (k) listed.set(k, [...(listed.get(k) ?? []), r]); }
  const onlyListed: LoanBooks["onlyListed"] = [];
  for (const [k, rs] of listed) {
    const sum = rs.reduce((a, r) => a + (parseAmount(r.mn_janac) ?? 0), 0);
    const b = m.get(k);
    if (!b) { if (sum > 0) onlyListed.push({ key: k, name: str(rs[0].nm_trade), listed: sum, rows: rs }); continue; }
    b.listed = sum;
    if (str(rs[0].nm_trade)) b.name = str(rs[0].nm_trade);
    if (rs.length === 1) { b.listedDue = normDate(rs[0].da_expire); b.kind = str(rs[0].ty_refund2); }
  }
  for (const b of m.values()) {
    if (dueInput[b.key]) { b.due = dueInput[b.key]; b.dueFrom = "입력"; b.dueState = inp.stateInput?.[b.key] ?? "완료"; }
    else if (b.listedDue) { b.due = b.listedDue; b.dueFrom = "차입금현황"; }
    const intr = sorted.filter((l) => isInterest(l.account) && l.debit > 0 && tradeKey(l.tradeCode) === b.key);
    b.interest = intr.reduce((a, l) => a + l.debit, 0);
    b.interestLast = intr.at(-1)?.date ?? null;
    b.interestAfterDue = b.listedDue ? intr.filter((l) => l.date > b.listedDue!).at(-1)?.date ?? null : null;
    if (!b.name) b.name = b.key;
  }
  const loans = [...m.values()].filter((b) => Math.abs(b.balance) >= 0.5).sort((a, b) => a.key.localeCompare(b.key, "en", { numeric: true }));
  return { loans, noTrade, onlyListed, listedRows: listed, booked, dueInput };
}

/** 자금계획 지급 한 줄 가운데 기준일 장부 잔액에 아직 남아 있는 원금(planPrincipal). 이자이거나 상환 전표가 이미 들어가 잔액에서 빠진 것은 0, 원전표를 몰라 알 수 없으면 null. */
export type PrincipalOf = (p: PlanItem, trade: string) => number | null;
const unknownPrincipal: PrincipalOf = () => null;

/** 6개월 전망(loanMaturities)에 넘길 줄: 잔액과 자금계획의 상환 줄(payoff)은 loanSchedule 하나로, repay = 만기에 갚는 것(willRepay). 날짜는 자금계획이 다 갚으면 그 갚는 날, 아니면 쓰는 만기일(입력 우선). 둘 다 모르는 건은 뺀다(noDue 로 따로 알림).
 *  planned = 자금계획이 다 갚는 차입처와 그날(전망 기간 밖도. 배당 판단은 더 먼 날까지 보므로), principal = 자금계획 줄마다 갚는 원금. 화면과 배당 판단은 이 값을 읽고 다시 셈하지 않는다. */
export function loanForecastRows(loans: LoanBook[], plan: readonly PlanItem[] = [], asOf = "", of: PrincipalOf = unknownPrincipal): { rows: RawRow[]; noDue: LoanBook[]; planned: Map<string, string>; principal: Map<string, number> } {
  const planned = new Map<string, string>(), principal = new Map<string, number>(), rows: RawRow[] = [], noDue: LoanBook[] = [];
  for (const b of loans.filter((x) => x.balance > 0)) {
    const { left, payoff, paid } = loanSchedule(b, plan, asOf, b.due ?? asOf, of), due = payoff?.date ?? b.due;
    for (const [id, amount] of paid) principal.set(id, amount);
    if (payoff) planned.set(b.key, payoff.date);
    if (!due) { noDue.push(b); continue; }
    rows.push({ payoff: payoff?.id ?? null, cd_trade: b.key, nm_trade: b.name, mn_janac: left, da_expire: due, repay: willRepay(b), ty_refund2: willRepay(b) ? "일시(상환 예정)" : b.kind || (b.repayments.length ? "분할" : "일시") });
  }
  return { rows, noDue, planned, principal };
}

/** 차입금 계정끼리 대체한 줄: 같은 전표(날짜 + 전표번호)에서 같은 거래처(코드 있는 것만) 같은 금액이 다른 차입금 계정 반대쪽에 있으면(예: 연말 장기 → 유동성). 차입·상환으로 세지 않는다. */
export function loanMoves(lines: readonly JournalLine[]): Set<JournalLine> {
  const out = new Set<JournalLine>();
  const loans = lines.filter((l) => isLoan(l.account));
  for (const d of loans) {
    if (d.debit <= 0 || out.has(d)) continue;
    const c = loans.find((x) => !out.has(x) && x !== d && x.date === d.date && x.voucher === d.voucher && x.account !== d.account && x.credit > 0 && Math.abs(x.credit - d.debit) < 0.5 && !!tradeKey(d.tradeCode) && tradeKey(x.tradeCode) === tradeKey(d.tradeCode));
    if (c) { out.add(d); out.add(c); }
  }
  return out;
}

/**
 * 자금계획 지급(amount) 가운데 차입금 원금 몫: 원전표(voucher)의 그 거래처 차입금 차변. 이자(931 등)는 원금이 아니다.
 * 원금과 이자를 두 줄로 나눠 잡은 전표는 금액이 같은 차변 줄로 가린다. 원전표를 모르면 0(출금에 그대로 남긴다).
 */
export function planPrincipal(amount: number, voucher: readonly JournalLine[], trade: string): number {
  const debits = voucher.filter((l) => l.debit > 0), loans = debits.filter((l) => isLoan(l.account) && tradeKey(l.tradeCode) === trade);
  if (loans.some((l) => l.debit === amount)) return amount;
  if (debits.some((l) => !loans.includes(l) && l.debit === amount)) return 0;
  return Math.min(amount, loans.reduce((s, l) => s + l.debit, 0));
}

/** 한 달 상환: 그 달 상환 줄의 합(amount)과 횟수(n), date 는 그 달 마지막 상환일(쉬는 날이라 밀려 다음 달에 갚은 것은 앞 달 것이고 date 는 실제 갚은 날, slidpay.ts). */
export interface MonthRepay { month: string; amount: number; n: number; date: string }
/**
 * 달마다 갚은 원금. 앞으로의 상환 예상과 결산의 1년 안 몫이 같은 값을 쓴다.
 * 기준일의 달이 아직 안 끝났거나 지난달 상환일이 이번 달로 밀려 기다리는 중인데 상환 횟수가 앞 달보다 적으면 그 달은 덜 갚은 달이라 뺀다(한 달에 두 번 갚는 차입금의 첫 번만 보고 반으로 세지 않게).
 */
export function monthlyRepay(repayments: readonly { date: string; amount: number }[], asOf: string): MonthRepay[] {
  const days = repayments.map((r) => r.date), m = new Map<string, MonthRepay>(), of = payMonths(days);
  for (const r of repayments) {
    const month = of.get(r.date)!, x = m.get(month);
    if (!x) m.set(month, { month, amount: r.amount, n: 1, date: r.date });
    else { x.amount += r.amount; x.n++; if (r.date > x.date) x.date = r.date; }
  }
  const out = [...m.values()].sort((a, b) => a.month.localeCompare(b.month));
  const last = out.at(-1), before = out.at(-2);
  if (last && before && last.n < before.n && ((last.month === monthOf(asOf) && asOf < endOfMonth(last.month)) || slidWait(last.month, days, asOf))) out.pop();
  return out;
}

/** 장부에서 매달 이어진 원금 상환: 한 달 상환액·상환일과 예상을 시작할 달. 이어지지 않았으면 null. */
interface RepayPattern { amount: number; day: number; /** 최근 석 달 상환일(밀린 것은 그 달 말일) */ days: string[]; count: number; how: How; next: string; /** next 달에 이미 갚은 몫(덜 갚은 달) */ paidNext: number }
function repayPattern(b: LoanBook, asOf: string): RepayPattern | null {
  if (!asOf) return null;
  // 올해 상환이 석 달이 안 되면 작년 상환도 함께 본다(사용자 2026-12-04 Q8).
  const whole = monthlyRepay(b.repayments, asOf), own = whole.filter((r) => r.month >= `${asOf.slice(0, 4)}01`), reps = own.length >= 3 ? own : whole;
  const last = reps.slice(-3);
  if (last.length < 3 || b.balance <= 0) return null;
  const ms = last.map((r) => r.month);
  if (ms[1] !== addMonths(ms[0], 1) || ms[2] !== addMonths(ms[1], 1)) return null;
  if (ms[2] < addMonths(monthOf(asOf), -2)) return null;   // 규칙: 마지막 상환이 기준월 − 2보다 앞이면 멈춤(RULES 「차입금 분할 상환」)
  if (last.some((r) => r.n !== last[2].n)) return null;   // 달마다 상환 횟수가 다르면(한 번 더 앞당겨 갚은 달 등) 매달 되풀이로 보지 않는다
  /** 덜 갚은 달이라 last 에서 빠진 달은 남은 몫만 예상한다. */
  const next = addMonths(ms[2], 1), of = payMonths(b.repayments.map((r) => r.date)), paidNext = b.repayments.reduce((a, r) => a + (of.get(r.date) === next ? r.amount : 0), 0);
  const amount = last[2].amount, days = last.map((r) => (monthOf(r.date) === r.month ? r.date : endOfMonth(r.month))), day = median(days.map((d) => +d.slice(6, 8)))!;
  const how = howRows(...last.map((r): HowRow => [`${mdSlash(r.date)} 원금 상환`, r.amount]),
    ["이어진 상환", `장부에 ${cnt(reps.length)}개월${reps.length > own.length ? `(작년 ${cnt(reps.length - own.length)}개월 포함)` : ""}, 최근 3개월은 매월 이어짐`],
    ["= 예상 상환", amount, `직전 상환액을 매월 ${day}일에`], ["이자", "고정 지출에 따로 있음"]);
  return { amount, day, days, count: reps.length, how, next, paidNext };
}

/** 한 차입처에서 앞으로 나갈 원금. est = 자금계획에 없는 분할 상환 예상, payoff = 잔액을 다 갚는 자금계획 줄, left = 만기에 갚을 잔액(만기 뒤 계획이 갚을 원금은 뺌. payoff 가 있으면 그 줄이 갚는 원금), paid = 자금계획 줄마다 갚는 원금(id → 금액). */
interface LoanSchedule { est: { date: string; amount: number; /** 어느 달 몫 */ month: string }[]; payoff: { id: string; date: string } | null; left: number; paid: Map<string, number> }
/**
 * 남은 원금을 날짜순으로 한 번만 줄여 간다. 분할 상환 예상(installments)과 만기 상환(loanForecastRows)이 모두 이 결과를 쓴다: 따로 세면 서로 어긋나 두 번 세거나 빠뜨린다.
 * - 자금계획 줄의 원금: of 가 알면 그 금액. 모르면 남은 잔액과 같을 때 전액, 한 달 상환액과 같을 때 그달 분할 상환, 그 밖은 0(출금에는 계획 줄 그대로 있다).
 * - 상환: 그때 남은 잔액을 다 갚는 계획 줄(만기보다 이르거나 늦어도). 이 판단은 여기 한 곳에서만 한다.
 * - 분할 상환 예상: 계획만으로 잔액을 다 갚으면 넣지 않는다. 그 차입처의 계획 지급이 있는 달에도 넣지 않고, 만기에 갚기로 했으면 만기까지만. 뒤에 계획이 갚을 원금은 남겨 둔다(예상과 계획의 합이 잔액을 넘지 않게).
 */
function loanSchedule(b: LoanBook, plan: readonly PlanItem[], asOf: string, to: string, of: PrincipalOf): LoanSchedule {
  const outs = plan.filter((p) => p.direction === "out" && p.date > asOf && tradeKey(p.tradeCode) === b.key).sort((x, y) => x.date.localeCompare(y.date));
  const pat = repayPattern(b, asOf), end = [to, b.due ?? "", outs.at(-1)?.date ?? ""].sort().at(-1)!;
  /** 자금계획 줄의 원금. 원전표를 모르면 한 달 상환액이나 그때 남은 잔액(left)과 같을 때만 원금으로 본다. */
  const principal = (p: PlanItem, left?: number) => of(p, b.key) ?? (p.amount === pat?.amount || p.amount === left ? p.amount : 0);
  /** 그 뒤 계획이 갚을 원금: 분할 상환 예상과 만기 상환은 이 몫을 남기고만 넣는다. */
  const later = (date: string) => outs.reduce((s, p) => s + (p.date > date ? principal(p) : 0), 0);
  const walk = (guess: LoanSchedule["est"]): LoanSchedule => {
    const est: LoanSchedule["est"] = [], paid = new Map<string, number>(), steps = [...outs.map((p) => ({ date: p.date, p, amount: 0, month: "" })), ...guess.map((g) => ({ ...g, p: null }))].sort((x, y) => x.date.localeCompare(y.date));
    let left = b.balance, atDue = b.balance;
    for (const { date, p, amount, month } of steps) {
      if (left < 0.5) break;
      let pay = Math.min(amount, left);
      if (p) {
        pay = Math.min(principal(p, left), left);
        if (pay > 0) paid.set(p.id, pay);
        if (pay === left) return { est, payoff: { id: p.id, date }, left, paid };
      } else {
        pay = Math.min(pay, left - later(date));
        if (pay < 0.5) continue;
        est.push({ date, amount: pay, month });
      }
      left -= pay;
      if (!b.due || date <= b.due) atDue = left;
    }
    return { est, payoff: null, left: b.due ? Math.max(atDue - later(b.due), 0) : atDue, paid };
  };
  const byPlan = walk([]);
  if (byPlan.payoff || !pat) return byPlan;
  const guess: LoanSchedule["est"] = [], paidDays = b.repayments.map((r) => r.date);
  for (let mo = pat.next; mo <= monthOf(end); mo = addMonths(mo, 1)) {
    // 상환일이 지났는데 아직 안 갚은 이번 달 몫(또는 이번 달로 밀린 지난달 몫)은 이번 주 금요일 예정으로 남긴다(고정 지출과 같음). 그보다 앞 달은 갚지 않은 것으로 보고 넣지 않는다.
    const usual = dayIn(mo, pat.day), due = usual > asOf ? usual : payDue(mo, pat.days)!, open = mo === monthOf(asOf) || (mo < monthOf(asOf) && slidWait(mo, paidDays, asOf));
    const date = due > asOf ? due : open ? thisWeekFriday(asOf) : "";
    if (!date || date > end || plannedPays(plan, mo, [b.key], paidDays).length) continue;
    if (willRepay(b) && b.due && date > b.due) break;
    const amount = mo === pat.next ? pat.amount - pat.paidNext : pat.amount;
    if (amount >= 0.5) guess.push({ date, amount, month: mo });
  }
  return walk(guess);
}

export interface Installment { key: string; name: string; amount: number; day: number; count: number; how: How; events: CashEvent[] }
/**
 * 분할 상환 추정(장부의 상환 패턴): 원금 상환이 이어진 세 달에 있고(한 달에 여러 번이면 그 달 합, 달마다 횟수가 같을 때, monthlyRepay), 마지막 상환이 기준월 − 2 이후이면
 * 그 뒤 달마다 같은 날(세 달 상환일의 가운데 값)에 직전 달 상환액만큼 원금이 나간다고 본다. 만기 상환 예정이면 그날까지, 연장으로 보면 만기 뒤에도 이어서, 장부 잔액을 넘지 않게(loanSchedule).
 * 이자는 넣지 않는다(이자비용은 고정 지출 추정이 따로 센다). 확정 잔액이 아니라 예상 출금으로만 쓴다. to 까지의 것만 돌려준다.
 */
export function installments(loans: LoanBook[], plan: readonly PlanItem[], asOf: string, to: string, of: PrincipalOf = unknownPrincipal): Installment[] {
  return loans.flatMap((b) => {
    const pat = repayPattern(b, asOf);
    if (!pat) return [];
    const { amount, day, count, how } = pat;
    const events = loanSchedule(b, plan, asOf, to, of).est.filter((e) => e.date <= to).map((e): CashEvent => ({ id: `loanpay:${b.key}:${e.month}`, date: e.date, direction: "out", amount: e.amount, source: "loan", label: `${b.name} 차입금 분할 상환`, cat: "차입금 분할 상환", how }));
    return events.length ? [{ key: b.key, name: b.name, amount, day, count, how, events }] : [];
  });
}
