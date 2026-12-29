// 자금계획에 없는 '매달 꼭 나갈 돈'(카드 대금·급여·임차료·보험료·이자 등) → 예상 출금.
// 금액(사용자 결정 2026-11-30, 평균보다 실제 금액에 가깝게):
//   - 급여·상여·퇴직(801~806)·임차료(819)·보험료(821)·이자(931): 직전 달 실제 지급액(매달 거의 같음).
//   - 수도광열비(815)·전력비(816)·세금과공과(817): 직전 달 실제 지급액(실제 자료로 견줘 작년 같은 달보다 오차가 작았음, 2026-11-30).
//   - 미지급비용(262, 급여 등) 지급: 첫 지급은 장부의 그 거래처 미지급비용 잔액(작년부터 그대로인 몫은 본인이 「줄 금액」이라고 답할 때만, oldaccrual.ts), 그 뒤 달은 직전 달 실제.
//   - 카드 대금: 장부일에 그 카드사 미지급금 중 아직 안 낸 금액(초기이월 + 분개장, 이미 들어온 카드 전표 = 청구될 금액)을
//     카드 전표를 세운 달별로 나눠, 결제 달 m 에는 m 앞 달까지 세운 몫을 넣는다(가정: 한 달 쓴 것을 다음 달에 냄 — 실제 자료로 확인할 것).
//     다음 결제는 그 몫 그대로, 그다음 결제는 그 몫과 앞 석 달 평균 중 큰 것(그달 사용이 아직 다 안 들어옴), 그 뒤는 평균.
//     초기이월이 없거나 안 낸 금액이 0이면 평균.
//     위하고 신용카드(카드사 매입, SAAC0105) 줄 중 아직 장부에 안 들어간 것(전표상태 1 확정가능·5 미추천, 사용자 2026-11-30:
//     '확정'은 이미 장부에 반영, '확정 대기'는 아직 안 됨)도 쓴 달의 안 낸 몫에 더한다. 카드 거래처코드(cd_ctrade)로만 카드사에 잇는다.
//     2 전표확정·4 중복전표는 장부에 있어 빼고, 3 확정제외·6 삭제는 보내지 않기로 한 것이라 뺀다. 차변이 원가(451~799)인 줄은 프로젝트 남은 예산과 겹쳐 뺀다.
//     원가는 「장부에 아직 없는 것」만 뺀다(사용자 카드 2026-12-29 「장부에 든 것만 넣기」): 남은 예산 = 예산 − 장부에 든 원가라, 장부에 든 카드 원가는 남은 예산에 없다.
//     앞날의 카드 사용을 어림하는 평균에서는 원가 몫을 뺀다(그 원가는 아직 장부에 없어 남은 예산에 들어 있음).
//     카드 목록이 있으면(2026-11-30 실제 자료 점검 뒤) 장부 잔액 대신 카드사별 '카드 목록 사용(전표상태 1·2·4·5) − 그 카드로 낸 돈'으로 안 낸 금액을 셈:
//     장부 잔액은 거래처별 초기이월이 없고, 카드가 아닌 미지급비용(실제 한 카드사 11월 미지급비용)이 섞여 맞지 않았다.
//     두 달 지난 몫은 끌고 가지 않는다(오래전 달의 목록·장부 불일치가 남지 않게):
//     다음 결제 = 끝난 달 사용 + 그 앞 달 사용 중 그 달 안에 안 낸 것 − 끝난 달 1일부터 기준일까지 그 카드 거래처코드로 예금에서 나간 돈. 미리 낸 돈(음수)은 뒤 결제들에서 뺀다.
//     카드 목록에 없는 카드 거래처코드(목록에 없는 카드·하이패스 등)는 그 코드로 앞 석 달 낸 돈의 평균을 결제마다 더한다.
//     그다음 결제는 안 끝난 달 지금까지 사용(원가 뺌, 한 달 치로 환산)과 평균 중 큰 것 + 그달 장부에 든 원가, 그 뒤는 평균.
//   - 나머지: 앞 석 달 평균. 석 달이 크게 다르면(미지급비용의 뒤 달 포함) 확정이 아닌 어림으로 둔다(UNEVEN_CAT).
// 예전 프로그램: 자금계획에 손으로 넣지 않은 고정 지출이 전망에서 빠져 잔액이 많게 보였다.
// - 장부에서 실제로 현금·예금이 나간 전표만 본다(현금·예금 대변이 있는 전표). 그 전표의 차변 줄로 무슨 돈인지 나눈다(코드로만).
//     판관비(801~900, 감가상각 제외) → sga:계정묶음[:거래처코드] · 영업외비용(931~997) → nonop:계정묶음[:거래처코드]
//     미지급금(253) → card:카드사 또는 ap:거래처코드 · 미지급비용(262) → acc:거래처코드 (거래처코드가 없는 줄은 한데 묶음)
//   전표의 현금 순출금을 차변 금액 비율로 나눈다(급여 전표: 급여 차변 100 / 예수금 대변 10 / 예금 대변 90 → 급여로 나간 돈 90).
// - 세지 않는 것(다른 규칙이 이미 셈): 외상매입금(251)·원가(451~799) = 프로젝트 남은 예산, 예수금·부가세(254·255·261)와 그 납부처의 미지급비용 = 세금 납부,
//   차입금 원금 = 차입금 만기, 자산 취득·보증금·대여금 = 매달 나가는 돈이 아님.
// - 미지급금·미지급비용으로 나간 돈의 평균에서 원가 몫(그 미지급금을 세운 전표의 차변이 원가인 비율)은 뺀다(프로젝트 남은 예산과 겹치지 않게).
// - '매달' = 앞 석 달(끝난 달) 모두 나갔고 평균(원가 몫 뺀 뒤) 10만 원 이상. 금액 = 석 달 평균. 날짜 = 석 달의 마지막 지급일 가운데 값.
// - 자금계획에 같은 거래처코드의 지급이 그달에 있으면 넣지 않는다(inPlan). 거래처코드가 없는 돈(급여 등)은
//   그달 자금계획에 원전표·거래처코드가 없는 지급 줄이 평균의 50~150% 금액으로 있으면 그 줄일 수 있어 넣지 않고 확인 필요(check).
// - 확정 잔액에는 넣지 않는다. forecastWeeks·forecastMonths 의 expected 로만 넘긴다.
import { voucherCash } from "./transfers";
import { groupOf, inAny, inGroup, isCode, OWED, plSection, SALARY, type CodeSet } from "./accounts";
import { parseAmount, pctT, wonT } from "./money";
import { plannedPays, type CashEvent, type PlanItem } from "./cashflow";
import type { JournalLine } from "./journal";
import { cardCompanyOf, tradeKey, groupByVoucher } from "./keys";
import { thisWeekFriday } from "./inflow";
import { byDateId, addMonths, endOfMonth, median, monthOf } from "./util";
import type { RawRow } from "./journal";
import { dueOn } from "./bizday";
import { openingTradeBalances } from "./openingtrade";
import { howRows, type HowRow } from "./how";
import { oldAccruals, type OldAccrual, type OldPayAnswer } from "./oldaccrual";

const SMALL = 100_000;
/** 석 달 금액이 크게 달라 평균·직전 달이 다음 금액을 말해 주지 못하는 지출의 묶음 이름(4-4, 2026-12-29). 확정 잔액에 넣지 않는 어림이다(report/derive.ts isRough). */
export const UNEVEN_CAT = "들쭉날쭉한 지출";
/** 가장 큰 달이 가운데 달의 두 배를 넘거나 가장 작은 달이 절반이 안 되면 들쭉날쭉한 것으로 본다. */
const isUneven = (xs: number[]) => { const mid = median(xs)!; return Math.max(...xs) > 2 * mid || Math.min(...xs) < mid / 2; };
const dayIn = (m: string, day: number): string => { const end = endOfMonth(m); return `${m}${String(Math.min(day, +end.slice(6, 8))).padStart(2, "0")}`; };
/** 그 달(m)의 지급일이 쉬는 날에 걸려 밀린 날. 평소 지급일은 다른 달들의 가운데 값이고, 늘 말일에 내면 그 달 말일. 아는 달이 없으면 null. */
function slidDue(m: string, others: readonly string[]): string | null {
  const day = median(others.map((d) => +d.slice(6, 8)));
  if (day === null) return null;
  const toEnd = median(others.map((d) => +endOfMonth(monthOf(d)).slice(6, 8) - +d.slice(6, 8)))!;
  return dueOn(toEnd === 0 ? endOfMonth(m) : dayIn(m, day));
}
/** 날마다 낸 금액 → 달마다 낸 금액과 마지막 지급일. 지급일이 쉬는 날이라 다음 달 첫 영업일에 낸 것은 앞 달 것으로 센다(앞 달에 낸 것이 없을 때만). */
function paysByMonth(pays: ReadonlyMap<string, number>): Map<string, { amount: number; lastDay: number }> {
  const per = new Map<string, { amount: number; lastDay: number }>(), dates = [...pays.keys()].sort(), months = new Set(dates.map(monthOf));
  const last = [...months].map((m) => dates.filter((d) => monthOf(d) === m).pop()!);
  for (const d of dates) {
    const m = monthOf(d), prev = addMonths(m, -1);
    const slid = !months.has(prev) && slidDue(prev, last.filter((x) => monthOf(x) !== m)) === d;
    const k = slid ? prev : m, c = per.get(k) ?? { amount: 0, lastDay: 0 };
    c.amount += pays.get(d)!; c.lastDay = Math.max(c.lastDay, slid ? +endOfMonth(prev).slice(6, 8) : +d.slice(6, 8));
    per.set(k, c);
  }
  return per;
}
const REST = 0.3; // 이번 달: 평균의 30% 이상이 아직 안 나갔으면 남은 만큼 넣는다
const isAccrual = (l: JournalLine) => inAny(l.account, OWED);
/** 카드 전표 줄: 미지급금(253) 또는 미지급비용(262, 예전 프로그램 실제 자료는 이쪽) 중 거래처 이름이 '카드사_끝번호'. */
export const cardOf = (l: JournalLine) => (isAccrual(l) ? cardCompanyOf(l.tradeName) : null);

/** 금액을 정한 근거. lastMonth 직전 달 실제 · lastYear 작년 같은 달 실제 · cardUnpaid 장부의 안 낸 카드 대금 · average 앞 석 달 평균. */
export type RecurringBasis = "lastMonth" | "lastYear" | "cardUnpaid" | "cardList" | "average" | "accrualBalance";
const BASIS_TEXT: Record<RecurringBasis, string> = { lastMonth: "직전 달 실제", lastYear: "작년 동월 실제", cardUnpaid: "안 낸 카드 대금(장부 + 위하고 카드 목록의 장부 미반영분)", cardList: "안 낸 카드 대금(위하고 카드 목록 사용액 − 결제액)", average: "앞 3개월 평균", accrualBalance: "장부 미지급비용 잔액" };
/** 카드사 납부일(예전 프로그램 입력/카드결제일.csv, 사용자 2026-11-03). 이용기간은 기산일 1일 = 전월 1일~말일(실제 7~11월 결제와 대조해 신한·롯데 작은 카드 맞음, 2026-11-30). */
export const CARD_PAY_DAY: Record<string, number> = { 신한: 15, 롯데: 14, 비씨: 25 };
const FIXED: readonly CodeSet[] = [...SALARY, "rent", "insurance", "interestExpense"];
const SEASONAL: readonly CodeSet[] = ["utilities"];

export interface RecurringItem {
  key: string; label: string;
  /** 앞 석 달 평균(원가 몫을 뺀 뒤). 다른 근거가 없을 때 쓰는 금액. */
  average: number;
  /** 직전 달 실제(원가 몫을 뺀 뒤). */
  lastMonth: number;
  /** 카드: 장부일에 안 낸 그 카드사 미지급금(장부에 든 원가 포함). 모르면 null. */
  cardUnpaid: number | null;
  /** 카드 목록 방식의 다음 결제(장부에 없는 원가 빼기 전, 실제 결제와 견줄 값). 모르면 null. */
  cardGross: number | null;
  /** 카드 목록 방식에서 사용과 낸 돈이 크게 어긋나 0으로 둔 카드 거래처코드. */
  cardIrregular: string[];
  /** 석 달 실제 지급(원가 몫 빼기 전). */
  paid: { month: string; amount: number }[];
  /** 미지급금으로 나간 돈 중 원가 몫 비율(0~1). 프로젝트 남은 예산과 겹쳐 뺀 부분. */
  costShare: number;
  usualDay: number;
  trades: string[];
}
/** 카드 목록 전표상태 번호(위하고 SAAC0105 ty_jungstat, 화면 '전표상태' 걸러 보기로 1·5 확인). 장부에 아직 없는 것만. */
export const CARD_NOT_BOOKED = new Set(["1", "5"]);
/** 카드 사용으로 셀 전표상태(1·5 장부 미반영 + 2 전표확정·4 중복전표 장부 반영). 3 확정제외·6 삭제는 뺀다. */
export const CARD_USED = new Set(["1", "2", "4", "5"]);
/** 장부에 반영된 전표상태(2 전표확정·4 중복전표). 확장이 「전체」로 받은 목록인지 볼 때도 이것과 CARD_NOT_BOOKED 를 쓴다. */
export const CARD_BOOKED = new Set(["2", "4"]);
/** 줄의 전표상태 글자. */
export const cardStateOf = (r: { ty_jungstat?: unknown }) => String(r.ty_jungstat ?? "").trim();
/** 카드사 목록의 거래 구분(ty_trade, 확장 조회 조건 CARD_SCREEN.trade 와 받은 줄 검사가 함께 씀). */
export const CARD_TRADE = "15";
/** 엑셀로 올린 카드 자료 조각 표시(info.자료). 확장이 붙이고 화면이 읽는다. */
export const CARD_EXCEL = "엑셀";
/** 위하고 카드 목록 한 줄(카드사 매입). card = 카드 거래처코드(cd_ctrade), shop = 가맹점 거래처코드(cd_trade) — 둘 다 tradeKey(앞 0 뗌), 없으면 "".
 *  acct = 차변 계정코드, cost = 차변이 원가(plSection). state = 전표상태 글자 그대로. */
export interface CardUse { date: string; card: string; shop: string; shopName: string; acct: string; acctName: string; state: string; amount: number; cost: boolean }
/** 카드 목록 줄 읽기 한 곳: 전표상태가 states 안이고(null = 상태를 가리지 않음), 사용일 8자리·기준일(asOf)까지·금액을 읽을 수 있는 줄만. 예상 카드 대금과 경영 살핌 반복 결제가 함께 쓴다. */
export function cardUses(rows: readonly RawRow[], states: ReadonlySet<string> | null, asOf: string): CardUse[] {
  const out: CardUse[] = [];
  for (const r of rows) {
    const state = cardStateOf(r);
    if (states && !states.has(state)) continue;
    const date = String(r.da_sbook ?? "").replace(/\D/g, ""), amount = parseAmount(r.mn_total);
    if (date.length !== 8 || date > asOf || amount === null) continue;
    const acct = String(r.cd_acctit_cha ?? "").trim(), acctName = String(r.nm_acctit_cha ?? "").trim();
    out.push({ date, card: tradeKey(r.cd_ctrade), shop: tradeKey(r.cd_trade), shopName: String(r.nm_trade ?? "").trim(), acct, acctName, state, amount, cost: plSection(acct, String(r.nm_acctit_cha ?? "")) === "원가" });
  }
  return out;
}
export interface CardWaitRow { date: string; card: string; shop: string; account: string; state: "확정 가능" | "미추천"; amount: number; cost: boolean }
export interface CardPending {
  /** 카드사별 쓴 달(YYYYMM) → 장부에 아직 없는 금액(합계, 부가세 포함, 원가 줄 뺌). */
  byCard: Map<string, Map<string, number>>;
  /** 장부에 없는데 카드사에 잇지 못한 줄(거래처코드가 없거나 장부의 카드 거래처가 아님). */
  unlinked: { count: number; amount: number };
  /** 원가 차변이라 뺀 금액. */
  costExcluded: number;
  /** 건별 목록(최근 것부터): 장부에 아직 없는 카드 사용 전부(카드사에 못 이은 것·원가 줄 포함). 금액 합 = byCard + unlinked + costExcluded. */
  rows: CardWaitRow[];
}
export interface RecurringSkip { key: string; label: string; month: string; amount: number; reason: "inPlan"; planIds: string[] }
const groupOfKey = (key: string) => key.split(":")[1] ?? "";

/** who: 거래처 이름(설명 글에 쓴다 — label 글자에서 다시 뽑지 않게). */
function keyOf(l: JournalLine): { key: string; label: string; who?: string } | null {
  const g = groupOf(l.account), t = tradeKey(l.tradeCode);
  if (!g || l.debit <= 0) return null;
  const sec = plSection(l.account, l.accountName);
  const name = l.accountName ? l.accountName.replace(/\(.*\)$/, "") : g;
  if (sec === "판관비" && !inGroup(l.account, "depreciation")) return { key: `sga:${g}${t ? `:${t}` : ""}`, label: t ? `${name} ${l.tradeName || t}` : name };
  if (sec === "영업외비용") return { key: `nonop:${g}${t ? `:${t}` : ""}`, label: t ? `${name} ${l.tradeName || t}` : name };
  const card = cardOf(l);
  if (card) return { key: `card:${card}`, label: `${card} 카드 대금` };
  if (inGroup(l.account, "accrued")) {
    return { key: `ap:${t}`, label: t ? `${l.tradeName || t} 미지급금 지급` : "미지급금 지급(거래처코드 없음)" };
  }
  if (isCode(l.account, "accruedExpense")) return { key: `acc:${t}`, label: t ? `${l.tradeName || t} 미지급비용 지급` : "미지급비용 지급(거래처코드 없음)", who: t ? l.tradeName || t : "(거래처코드 없음)" };
  return null;
}
const accrualKey = (l: JournalLine): string | null => {
  const t = tradeKey(l.tradeCode);
  const card = cardOf(l);
  if (card) return `card:${card}`;
  if (inGroup(l.account, "accrued")) return `ap:${t}`;
  return isCode(l.account, "accruedExpense") ? `acc:${t}` : null;
};

/**
 * to: 전망 끝 날(YYYYMMDD). history: 작년 분개장 줄(있으면, 1~3월에 앞 석 달을 채우는 데만).
 */
/** cards: 위하고 카드 목록 줄(cardUses(rows, CARD_USED, asOf) — 사용한 줄 전부, 그중 장부 미반영 1·5 는 안에서 고름). answers: 작년부터 그대로인 미지급비용의 본인 답. old: 이 예상이 쓰는 거래처들의 그 판정. */
export function recurringOutflows(lines: JournalLine[], plan: PlanItem[], asOf: string, to: string, history: JournalLine[] = [], openingRows: RawRow[] | null = null, cards: CardUse[] | null = null, answers: Readonly<Record<string, OldPayAnswer>> = {}): { items: RecurringItem[]; events: CashEvent[]; skipped: RecurringSkip[]; cardPending: CardPending | null; unkeyedPlan: string[]; old: OldAccrual[] } {
  const all = [...history, ...lines].filter((l) => l.date <= asOf);
  const cur = monthOf(asOf), curClosed = endOfMonth(cur) <= asOf;
  const lastClosed = curClosed ? cur : addMonths(cur, -1);
  const histFrom = addMonths(cur, -12) + "01"; // 작년 같은 달(계절 따라 다른 돈)

  const vouchers = groupByVoucher(all.filter((l) => l.date >= histFrom));
  const cashOutOf = (ls: readonly JournalLine[]) => -voucherCash(ls).moved; // 통장 간 이체·정기예금 몫은 뺀다
  // 월초엔 지난달 출금 전표가 덜 들어와 있을 수 있다(실제 2026-03-01~02). 출금 전표 수가 그 앞 석 달 평균의 절반이 안 되면
  // 지난달은 아직 안 들어온 것으로 보고 그 앞 석 달로 「매달 나가는 돈」을 고른다(통째로 빠지지 않게).
  const outCount = new Map<string, number>();
  for (const ls of vouchers.values()) if (cashOutOf(ls) > 0) { const m = monthOf(ls[0]!.date); outCount.set(m, (outCount.get(m) ?? 0) + 1); }
  const outs3 = [1, 2, 3].reduce((a, k) => a + (outCount.get(addMonths(lastClosed, -k)) ?? 0), 0) / 3;
  const lastBooked = !curClosed && (outCount.get(lastClosed) ?? 0) < outs3 / 2 ? addMonths(lastClosed, -1) : lastClosed;
  const base = [2, 1, 0].map((k) => addMonths(lastBooked, -k));
  const from = addMonths(base[0]!, -1) + "01"; // 미지급금을 세운 달은 지급 한 달 앞까지 본다

  const taxPayees = new Set(all.filter((l) => inGroup(l.account, "withholding")).map((l) => tradeKey(l.tradeCode)).filter(Boolean));
  type S = { label: string; who?: string; pays: Map<string, number>; per: Map<string, { amount: number; lastDay: number }>; trades: Set<string>; accrued: number; accruedCost: number };
  const series = new Map<string, S>();
  /** 카드 거래처코드별 예금에서 낸 돈(날짜, 금액). */
  const cardPaid = new Map<string, { date: string; amount: number }[]>();
  const get = (key: string, label: string, who?: string) => series.get(key) ?? series.set(key, { label, who, pays: new Map(), per: new Map(), trades: new Set(), accrued: 0, accruedCost: 0 }).get(key)!;
  for (const ls of vouchers.values()) {
    // 미지급금을 세운 전표: 차변이 원가인 비율.
    const exp = ls.filter((l) => l.debit > 0 && plSection(l.account, l.accountName) !== null && ["원가", "판관비", "영업외비용"].includes(plSection(l.account, l.accountName)!));
    const expSum = exp.reduce((s, l) => s + l.debit, 0), costSum = exp.filter((l) => plSection(l.account, l.accountName) === "원가").reduce((s, l) => s + l.debit, 0);
    for (const l of ls) {
      const k = l.credit > 0 && isAccrual(l) && l.date >= from ? accrualKey(l) : null;
      if (!k || expSum <= 0) continue;
      const kk = keyOf({ ...l, debit: l.credit });
      const s = get(k, kk?.label ?? k, kk?.who);
      s.accrued += l.credit; s.accruedCost += l.credit * (costSum / expSum);
    }
    // 돈이 나간 전표.
    const cashOut = cashOutOf(ls);
    if (cashOut <= 0) continue;
    const debits = ls.filter((l) => l.debit > 0 && !inGroup(l.account, "cash") && !inGroup(l.account, "deposit"));
    const total = debits.reduce((s, l) => s + l.debit, 0);
    if (total <= 0) continue;
    for (const l of debits) {
      const k = keyOf(l);
      if (!k) continue;
      // 세금·4대보험 납부처(예수금 줄이 있는 거래처)의 미지급비용 지급은 세금 납부(cashflow.ts taxPayments)가 센다.
      if (k.key.startsWith("acc:") && taxPayees.has(k.key.slice(4))) continue;
      const s = get(k.key, k.label, k.who);
      const t = tradeKey(l.tradeCode);
      if (t) s.trades.add(t);
      const v = Math.min(cashOut, total) * (l.debit / total);
      s.pays.set(l.date, (s.pays.get(l.date) ?? 0) + v);
      if (cardOf(l) && t) (cardPaid.get(t) ?? cardPaid.set(t, []).get(t)!).push({ date: l.date, amount: v });
    }
  }

  for (const s of series.values()) s.per = paysByMonth(s.pays);

  // 카드사별 안 낸 미지급금(장부일). 카드 거래처코드는 미지급금 줄의 거래처 이름 모양(카드사_끝번호)으로 고른 줄의 코드만 쓴다.
  const cardTrades = new Map<string, Set<string>>();
  for (const l of all) {
    const card = cardOf(l), t = tradeKey(l.tradeCode);
    if (card && t) (cardTrades.get(card) ?? cardTrades.set(card, new Set()).get(card)!).add(t);
  }
  // 안 낸 금액을 최근 카드 전표부터 채워 '쓴 달'별로 나눈다(먼저 세운 것부터 갚는다고 봄). 결제 달 m 은 m 앞 달까지 세운 몫을 낸다고 본다.
  const unpaidBy = new Map<string, Map<string, number>>();
  /** 거래처별 미지급비용(262) 잔액(대변 +)과 작년부터 그대로인 몫(oldaccrual.ts 한 곳). 초기이월을 모르면 비어 있다. */
  const accruals = oldAccruals({ lines, prevLines: history, openingRows, asOf, answers });
  if (openingRows) {
    // 카드 거래처의 미지급금·미지급비용 잔액(대변 +) = 초기이월 + 올해 분개장.
    const bal = new Map<string, number>();
    const addBal = (t: string, v: number) => bal.set(t, (bal.get(t) ?? 0) + v);
    for (const [t, x] of openingTradeBalances(openingRows, (c) => inAny(c, OWED)).byTrade) addBal(t, -x.bal);
    for (const l of lines) if (l.date <= asOf && isAccrual(l)) addBal(tradeKey(l.tradeCode), l.credit - l.debit);
    for (const [card, ts] of cardTrades) {
      const total = [...ts].reduce((a, t) => a + (bal.get(t) ?? 0), 0);
      let left = Math.max(0, total);
      const byMonth = new Map<string, number>();
      const credits = all.filter((l) => isAccrual(l) && l.credit > 0 && ts.has(tradeKey(l.tradeCode))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      for (const l of credits) {
        if (left <= 0) break;
        const v = Math.min(left, l.credit); left -= v;
        byMonth.set(monthOf(l.date), (byMonth.get(monthOf(l.date)) ?? 0) + v);
      }
      if (left > 0) byMonth.set("000000", left); // 초기이월 몫(올해 전표로 못 채움) = 가장 오래된 몫
      // 장부에 든 사용보다 더 낸 돈(미리 냄, 실제 2026-11월 한 카드사) = 음수 몫. 다음 결제에서 장부에 없는 사용과 상계한다.
      if (total < 0) byMonth.set("000000", total);
      unpaidBy.set(card, byMonth);
    }
  }

  // 위하고 카드 목록에서 장부에 아직 없는 줄(전표상태 1·5). 카드 거래처코드로만 카드사에 잇는다.
  let cardPending: CardPending | null = null;
  const companyOf = new Map<string, string>();
  for (const [card, ts] of cardTrades) for (const t of ts) companyOf.set(t, card);
  if (cards) {
    cardPending = { byCard: new Map(), unlinked: { count: 0, amount: 0 }, costExcluded: 0, rows: [] };
    // 작년 목록은 1~3월에만 다시 받는다(확장 prevYearOpen). 4월부터는 전표상태가 멈춘 채 남으므로 올해 것만 「미반영」으로 센다.
    const openFrom = `${+asOf.slice(0, 4) - (+asOf.slice(4, 6) <= 3 ? 1 : 0)}0101`;
    for (const u of cards) {
      if (!CARD_NOT_BOOKED.has(u.state) || u.date < openFrom) continue;
      const d = u.date, amt = u.amount, cost = u.cost, card = companyOf.get(u.card);
      cardPending.rows.push({ date: d, card: card ?? "", shop: u.shopName, account: u.acctName, state: u.state === "1" ? "확정 가능" : "미추천", amount: amt, cost });
      if (cost) { cardPending.costExcluded += amt; continue; }
      if (!card) { cardPending.unlinked.count++; cardPending.unlinked.amount += amt; continue; }
      const bm = cardPending.byCard.get(card) ?? cardPending.byCard.set(card, new Map()).get(card)!;
      bm.set(d.slice(0, 6), (bm.get(d.slice(0, 6)) ?? 0) + amt);
    }
    cardPending.rows.sort((a, b) => b.date.localeCompare(a.date));
  }

  // 카드 목록 방식: 카드사별 안 낸 대금 = 카드 목록 사용 − 그 카드로 낸 돈. 최근 쓴 달부터 채워 쓴 달별로 나눈다(장부에 없는 원가 줄은 뺌).
  /** 카드 목록 방식 카드사별: gross 다음 결제(장부에 없는 원가 빼기 전, 실제 결제와 견줄 값) · next 그 원가를 뺀 것(음수 = 미리 냄) · curUse 아직 안 끝난 달 사용(원가 뺌) · curCost 그달 사용 중 장부에 든 원가 · paid 끝난 달 1일부터 낸 돈 · prepaid 앞 달 사용 중 그 달 안에 이미 낸 돈 · extra 목록 밖 코드 평균 · irregular 목록으로 셀 수 없는 카드 거래처코드. */
  const listBy = new Map<string, { gross: number; next: number; curUse: number; curCost: number; paid: number; prepaid: number; extra: number; irregular: string[] }>();
  if (cards) {
    const use = new Map<string, Map<string, { all: number; cost: number; open: number }>>(), codes = new Map<string, Set<string>>();
    for (const u of cards) {
      const d = u.date, amt = u.amount, t = u.card, card = companyOf.get(t);
      if (!card) continue;
      (codes.get(card) ?? codes.set(card, new Set()).get(card)!).add(t);
      const bm = use.get(t) ?? use.set(t, new Map()).get(t)!; // 카드 거래처코드(카드 한 장)별
      const c = bm.get(d.slice(0, 6)) ?? { all: 0, cost: 0, open: 0 };   // cost 원가 모두 · open 그중 장부에 아직 없는 것(남은 예산과 겹침)
      c.all += amt;
      if (u.cost) c.cost += amt;
      if (u.cost && CARD_NOT_BOOKED.has(u.state)) c.open += amt;
      bm.set(d.slice(0, 6), c);
    }
    // 다음 결제 = 끝난 달 사용 + 그 앞 달 말에 안 낸 앞 달 사용 − 끝난 달 1일부터 낸 돈.
    const m1 = lastClosed, m2 = addMonths(lastClosed, -1), payFrom = m1 + "01";
    // 장부 줄이 있는 달부터만 센다: 목록에는 예전 해 사용도 남아 있어(확장 yearSave), 낸 전표를 모르는 달 사용이 모두 밀린 몫으로 쌓이지 않게.
    const bookFrom = all.reduce((a, l) => (l.date >= histFrom && monthOf(l.date) < a ? monthOf(l.date) : a), m1);
    const listFrom = cards.reduce((a, u) => { const m = monthOf(u.date); return m < a && m >= bookFrom ? m : a; }, m1);
    /** 그 카드의 m2 말에 안 낸 m2 사용(실제 2026-12-24: 쓴 달 안에 바로 내는 카드에서 다음 결제가 부풀던 것).
     *  달마다 낸 돈은 먼저 밀린 앞 몫(두 달 넘게 지난 것까지)에 대고, 넘는 만큼만 그 달 사용을 바로 낸 것으로 본다.
     *  두 달 지난 몫은 다음 결제에 넣지는 않는다(예전 어긋남이 남지 않게).
     *  앞 달 몫을 모르거나(목록 첫 달) 낸 돈이 앞 달 사용과 같으면(청구대로 낸 달) 그 달에 바로 낸 것도 밀린 것도 없다고 본다.
     *  끝난 달에 앞 달 사용 그대로 냈으면 앞 달에 더 낸 돈(연회비 등)은 미리 낸 것이 아니다. */
    const unpaidAtM2 = (t: string): number => {
      const useOf = (m: string) => use.get(t)!.get(m)?.all ?? 0;
      const paidIn = (m: string) => (cardPaid.get(t) ?? []).reduce((a, p) => a + (monthOf(p.date) === m ? p.amount : 0), 0);
      const asBilled = (m: string) => Math.abs(paidIn(m) - useOf(addMonths(m, -1))) < SMALL;
      if (paidIn(m1) > 0 && asBilled(m1)) return useOf(m2);
      let left = 0, late = 0;   // left 바로 앞 달 사용 중 안 낸 것, late 그보다 앞의 밀린 것
      for (let m = listFrom; m <= m2; m = addMonths(m, 1)) {
        const owed = Math.max(0, left) + late, pm = paidIn(m), billed = m === listFrom || asBilled(m), u = useOf(m);
        late = billed ? 0 : Math.max(0, owed - pm);
        left = Math.max(Math.min(0, u), u - (billed ? 0 : Math.max(0, pm - owed)));   // 취소가 더 많은 달(음수)은 그대로 다음 결제에서 뺀다
      }
      return left;
    };
    /** 사용 합계에서 원가를 뺀 금액. 0보다 작지도, 합계보다 크지도 않다(원가 취소가 더 많아도 청구액보다 많이 나가지 않음). */
    const exCost = (total: number, cost: number) => Math.max(0, total - Math.max(0, cost));
    // 카드 한 장(거래처코드)씩 센다. 사용보다 낸 돈이 두 달 사용보다도 많이 많으면(행사장 임대료 선결제 등
    // 목록·장부 불일치) 그 카드는 목록으로 셀 수 없어 0으로 두고 미리 낸 돈으로도 빼지 않는다(irregular).
    for (const [card, cs] of codes) {
      let gross = 0, net = 0, curUse = 0, curCost = 0, paid = 0, prepaid = 0;
      const irregular: string[] = [];
      for (const t of cs) {
        const bm = use.get(t)!;
        let pd = 0;
        for (const p of cardPaid.get(t) ?? []) if (p.date >= payFrom && p.date <= asOf) pd += p.amount;
        const u1 = bm.get(m1) ?? { all: 0, open: 0 }, u2 = bm.get(m2) ?? { all: 0, open: 0 }, left2 = unpaidAtM2(t), u = u1.all + left2;
        const g = u - pd;
        if (g < 0 && -g > Math.max(u1.all + u2.all, SMALL * 10)) { irregular.push(t); continue; } // 100만 원 아래는 결제를 한 달 건너뛴 것(실제 롯데 964·965·1073)
        // 장부에 없는 앞 달 원가는 앞 달 사용 중 안 낸 비율만큼(하나도 안 냈으면 전부. 합계가 0·음수인 달도 원가 취소를 그대로).
        const costLeft = u1.open + (left2 === u2.all ? u2.open : (u2.open * left2) / u2.all);
        gross += g; paid += pd; prepaid += Math.max(0, u2.all - left2);
        net += g > 0 && u > 0 ? (g * exCost(u, costLeft)) / u : g;
        const c = bm.get(addMonths(m1, 1));
        if (c) { const v = exCost(c.all, c.open), booked = Math.max(0, v - exCost(c.all, c.cost)); curUse += v - booked; curCost += booked; }
      }
      // 카드 목록에 없는 카드 거래처코드: 앞 석 달 결제액 평균.
      let extra = 0;
      for (const t of cardTrades.get(card) ?? []) if (!cs.has(t)) for (const p of cardPaid.get(t) ?? []) if (base.includes(monthOf(p.date))) extra += p.amount / 3;
      listBy.set(card, { gross, next: net, curUse, curCost, paid, prepaid, extra, irregular });
    }
  }

  const m1s = lastClosed, m2s = addMonths(lastClosed, -1);
  const unkeyed = new Set<string>();
  const fri = thisWeekFriday(asOf);
  const items: RecurringItem[] = [], events: CashEvent[] = [], skipped: RecurringSkip[] = [], old: OldAccrual[] = [];
  for (const [key, s] of [...series].sort((a, b) => a[0].localeCompare(b[0]))) {
    const card = key.startsWith("card:") ? key.slice(5) : null;
    // 끝난 달의 지급일이 쉬는 날이라 다음 달로 밀렸고 그날이 아직 안 왔으면, 그 달 몫은 남은 예정이고 앞 석 달은 한 달 앞이다.
    const doneMs = [...s.per].filter(([m]) => m < lastClosed).map(([m, x]) => dayIn(m, x.lastDay));
    const slid = !card && lastBooked === lastClosed && !s.per.has(lastClosed) ? slidDue(lastClosed, doneMs) : null, waiting = slid && slid > asOf && monthOf(slid) > lastClosed ? slid : null;
    const months3 = waiting ? base.map((m) => addMonths(m, -1)) : base;
    const paid = months3.map((m) => ({ month: m, amount: Math.round(s.per.get(m)?.amount ?? 0) }));
    if (!paid.every((p) => p.amount > 0)) continue;
    const costShare = s.accrued > 0 ? s.accruedCost / s.accrued : 0;
    const average = Math.round((paid.reduce((a, p) => a + p.amount, 0) / 3) * (1 - costShare));
    if (average < SMALL) continue;
    const usualDay = median(months3.map((m) => s.per.get(m)!.lastDay))!;
    const trades = [...s.trades].sort();
    const net = (v: number) => Math.round(v * (1 - costShare));
    const lastMonth = net(paid[2]!.amount);
    const list = card ? listBy.get(card) : undefined;
    const unpaidMonths = list ? undefined : card ? unpaidBy.get(card) : undefined;
    const cardUnpaid = list ? Math.round(Math.max(0, list.next)) : unpaidMonths === undefined ? null : Math.round([...unpaidMonths.values()].reduce((a, v) => a + v, 0));
    /** 결제 달 m 에 낼 몫: m 앞 달까지 세웠고 아직 안 낸 것(앞서 다른 결제 달에 넣은 몫은 뺌). */
    const pendingMonths = card ? cardPending?.byCard.get(card) : undefined;
    const usedMonths = new Set<string>(), usedPending = new Set<string>();
    const unpaidBefore = (m: string) => {
      let v = 0, p = 0;
      if (unpaidMonths) for (const [um, a] of unpaidMonths) if (um < m && !usedMonths.has(um)) { v += a; usedMonths.add(um); }
      // 장부에 아직 없는 카드 사용(원가 줄은 이미 뺐음).
      if (pendingMonths) for (const [um, a] of pendingMonths) if (um < m && !usedPending.has(um)) { p += a; usedPending.add(um); }
      // total 0 아래(미리 낸 돈이 더 많음)는 그대로 돌려 뒤 결제에서 뺀다. cost = 장부에 든 몫 가운데 원가(평균에는 없는 금액).
      const booked = Math.round(v);
      return { total: booked + Math.round(p), cost: booked > 0 ? booked - net(booked) : 0 };
    };
    const bookKnown = unpaidMonths !== undefined && ((cardUnpaid ?? 0) > 0 || (unpaidMonths.get("000000") ?? 0) < 0);
    const hasCardData = !list && !!card && (bookKnown || (pendingMonths?.size ?? 0) > 0);
    let carry = 0; // 미리 낸 돈 중 아직 못 뺀 것(0 이하). 카드 목록 방식·장부 방식 모두 다음 두 결제까지만 뺀다.
    let bookPays = 0;
    const monthsBetween = (a: string, b: string) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(4, 6) - +a.slice(4, 6));
    const g = groupOfKey(key);
    const fixed = key.startsWith("sga:") || key.startsWith("nonop:") ? inAny(g, FIXED) : false;
    const seasonal = key.startsWith("sga:") && inAny(g, SEASONAL);
    items.push({ key, label: s.label, average, lastMonth, cardUnpaid, cardGross: list ? Math.round(list.gross) : null, cardIrregular: list?.irregular ?? [], paid, costShare, usualDay, trades });
    const accTrade = key.startsWith("acc:") && key.length > 4 && openingRows ? key.slice(4) : "";
    const acc = accruals.get(accTrade);
    if (acc) old.push(acc);
    // 카드·급여·임차료·보험료·이자·공과금은 금액을 아는 방법이 따로 있어 가르지 않는다.
    const uneven = !card && !fixed && !seasonal && isUneven(paid.map((p) => p.amount));
    let firstAcc = true;
    let firstPay = true; // 카드: 다음 결제는 장부의 안 낸 몫 그대로, 그다음 결제는 장부 몫과 평균 중 큰 것(그달 사용이 아직 다 안 들어옴)

    for (let m = waiting ? lastClosed : curClosed ? addMonths(cur, 1) : cur; m <= monthOf(to); m = addMonths(m, 1)) {
      // 그달 한 달치 금액과 근거.
      let basis: RecurringBasis = "average", full = average;
      if (fixed) { basis = "lastMonth"; full = lastMonth; }
      // 계절 비용(수도광열·전력·세금과공과)도 직전 달 실제(실제 자료 2026-11-30: 직전 달 오차 28.2% < 작년 같은 달 46.0%).
      else if (seasonal) { basis = "lastMonth"; full = lastMonth; }
      // 미지급비용(262, 급여 등): 첫 지급은 장부의 그 거래처 미지급비용 잔액(아직 안 준 돈), 그 뒤 달은 직전 달 실제.
      else if (accTrade) {
        const b = acc?.left ?? 0;
        if (firstAcc && b > 0) { basis = "accrualBalance"; full = b; }
        else { basis = "lastMonth"; full = lastMonth; }
        firstAcc = false;
      }
      // 쉬는 날이면 다음 영업일로 옮기는 것은 예상을 모은 자리(cashflow.ts onBizDays) 한 곳. 이미 지난 날인지만 여기서 옮긴 날로 본다.
      let date = waiting && m === lastClosed ? waiting : dayIn(m, (card && CARD_PAY_DAY[card]) || usualDay);
      const paidNow = m === cur ? net(s.per.get(m)?.amount ?? 0) : 0;
      const fromBal = basis === "accrualBalance";   // 잔액은 이미 낸 돈이 빠진 값
      if (!fromBal && m === cur && (paidNow >= (1 - REST) * full || (uneven && paidNow > 0))) continue; // 이번 달 몫은 이미 나갔다(들쭉날쭉하면 한 번 낸 것으로 끝: 평균과의 차이는 낼 금액이 아니다)
      let amount = m === cur && !fromBal ? full - paidNow : full;
      let how: HowRow[] = [], prepaidRow: HowRow | null = null, costRow: HowRow | false = false;
      if (hasCardData) {
        const { total: raw, cost } = unpaidBefore(m), booked = Math.max(0, raw);
        // 첫 결제를 장부 몫 그대로 쓰는 것은 장부의 안 낸 금액(초기이월 포함)을 알 때만. 모르면 평균과 견줘 큰 것.
        if (firstPay && bookKnown) { if (booked > 0) { basis = "cardUnpaid"; amount = booked; } }
        else if (booked > amount + cost) { basis = "cardUnpaid"; amount = booked; }
        else if (cost > 0) { amount += cost; costRow = ["+ 장부에 든 원가", cost, "평균에는 없는 금액. 남은 예산에서는 이미 빠짐"]; }
        firstPay = false;
        // 장부에 든 사용보다 미리 낸 돈이 더 많으면(raw 음수) 0으로 지우지 않고 다음 두 결제에서 뺀다(카드 목록 방식과 같음, 땜빵 조사 묶음 5).
        if (raw < 0) carry += raw;
        if (bookPays++ < 2 && carry < 0) {
          const v = amount + carry;
          prepaidRow = ["− 미리 낸 금액", Math.min(-carry, amount), `장부의 그 카드사 미지급금보다 더 낸 ${wonT(-carry)} 가운데`];
          amount = Math.max(0, v); carry = Math.min(0, v);
        }
      }
      if (list) {
        // 첫 결제(끝난 달 사용 몫) = 그대로, 그다음(안 끝난 달 사용) = 그달 지금까지 사용과 평균 중 큰 것, 그 뒤 = 평균. 미리 낸 돈(음수)은 뒤 결제에서 뺀다.
        const k = monthsBetween(lastClosed, m), useMo = +addMonths(lastClosed, 1).slice(4, 6);
        // 안 끝난 달 사용은 한 달 치로 늘려 본다(일할 환산: 지금까지 사용 × 그달 날 수 ÷ 지난 날 수, 7일 지난 뒤부터).
        // 실제 자료(2026-11-30)로 10일·20일 시점 오차가 줄어드는 것을 확인함.
        const dayN = +asOf.slice(6, 8), dim = +endOfMonth(cur).slice(6, 8);
        const curFull = !curClosed && dayN >= 7 ? Math.round((list.curUse * dim) / dayN) : list.curUse;
        let v = k === 1 ? list.next : k === 2 ? Math.max(curFull, amount) + list.curCost : amount;
        // 목록 몫을 쓸 때만 목록 밖 카드 코드 평균을 더한다(평균에는 이미 들어 있음).
        const fromList = k === 1 || (k === 2 && curFull >= amount);
        const m1 = +m1s.slice(4, 6), m2 = +m2s.slice(4, 6), extra: HowRow | false = !!list.extra && ["+ 카드 목록에 없는 카드", list.extra, "앞 석 달 결제액 평균"];
        if (k === 1) how = [...howRows(["카드 사용", list.gross + list.paid + list.prepaid, `위하고 카드 목록의 ${m1}월·${m2}월 사용`], ["− 이미 낸 금액", list.paid, `${m1}월 1일부터 그 카드 결제액`],
          !!list.prepaid && ["− 먼저 낸 금액", list.prepaid, `${m2}월 사용 가운데 그달에 이미 낸 것`], Math.round(list.gross - list.next) !== 0 && ["− 장부에 없는 원가", list.gross - list.next, "프로젝트 남은 예산과 겹쳐 제외"],
          list.next < 0 && ["+ 더 낸 금액", -list.next, "사용보다 더 낸 금액. 이번에는 0으로 보고 다음 결제에서 제외"], extra)];
        else if (k === 2 && fromList) how = [...howRows(["앞 3개월 결제액 평균", average, "사용 금액이 더 커서 평균은 쓰지 않음"], [`${useMo}월 지금까지 카드 사용`, list.curUse], curFull !== list.curUse && ["한 달 치로 환산", curFull, `× ${dim}일 ÷ ${dayN}일`], extra)];
        else if (k === 2) how = [...howRows(list.curUse > 0 ? [`${useMo}월 지금까지 카드 사용`, curFull, `${curFull !== list.curUse ? "한 달 치로 환산, " : ""}평균보다 작음`] : [`${useMo}월 카드 사용`, "위하고 카드 목록에 아직 없음"], ["앞 3개월 결제액 평균", average, "이 금액을 씀"])];
        if (k === 2 && list.curCost > 0) how.push(["+ 장부에 든 원가", list.curCost, `${useMo}월 사용 가운데 이미 장부에 든 프로젝트 원가. 남은 예산에서는 이미 빠짐`]);
        if (fromList) basis = "cardList";
        // 미리 낸 돈은 다음 두 결제까지만 뺀다(목록·장부가 어긋난 카드사가 뒤 평균을 모두 지우지 않게).
        if (k <= 2) { if (carry < 0 && v > 0) how.push(["− 미리 낸 금액", Math.min(-carry, v), "앞 결제에서 더 낸 금액"]); v += carry; carry = Math.min(0, v); }
        amount = Math.round(Math.max(0, v) + (fromList ? list.extra : 0));
      }
      if (amount < SMALL / 10 || amount <= 0) continue;
      if (m === cur && date <= asOf && dueOn(date) <= asOf) date = fri;
      if (date > to) continue;
      const same = plannedPays(plan, m, trades);
      if (same.length) { skipped.push({ key, label: s.label, month: m, amount, reason: "inPlan", planIds: same.map((p) => p.id) }); continue; }
      if (!how.length) {
        const cut = costShare > 0.005 ? `원가 몫 ${pctT(costShare, 0)}를 제외한 금액(프로젝트 예산과 겹침)` : undefined;
        how = [...(basis === "accrualBalance" ? howRows(["장부 미지급비용(262) 잔액", acc!.balance, `${s.who ?? s.label} 장부일 잔액(미지급액)`], acc!.left < acc!.balance && ["− 작년부터 그대로인 금액", acc!.balance - acc!.left, acc!.v.state === "끝남" ? "줄 금액이 아니라고 답함" : "줄 금액인지 답하기 전까지 제외"])
          : basis === "cardUnpaid" ? howRows(["장부의 카드사 미지급금", amount + (typeof prepaidRow?.[1] === "number" ? prepaidRow[1] : 0), `아직 안 낸 금액(카드 전표를 세운 달 기준, 결제 달 앞 달까지)`])
          : howRows(...paid.map((p): HowRow => [`${+p.month.slice(4, 6)}월 실제 출금`, p.amount]),
            [basis === "lastMonth" ? "직전 달 금액 그대로" : "3개월 평균", full, cut], m === cur && paidNow > 0 && ["− 당월 이미 나간 금액", paidNow], costRow))];
      }
      how.push(...howRows(prepaidRow, ["= 예상 출금", amount], ["날짜", `${card && CARD_PAY_DAY[card] ? `${card}카드 결제일 ${CARD_PAY_DAY[card]}일` : `앞 3개월 지급일의 가운데 값 ${usualDay}일`}${m === cur && date === fri ? "이 지나 이번 주 금요일" : ""}`]));
      const ev: CashEvent = { id: `rec:${key}:${m}`, date, direction: "out", amount, source: "recurring", label: `${s.label} (자금계획에 없음, ${BASIS_TEXT[basis]})`, dateAssumed: true, cat: card ? "카드 대금" : uneven && !fromBal ? UNEVEN_CAT : "고정 지출", how };
      events.push(ev);
      // 거래처 없는 고정 출금을 넣은 달에, 같은 달 거래처코드 없는 자금계획 지급 줄이 있으면 둘이 같은 돈인지 이을 열쇠가 없다(둘 다 예상에 들어감).
      if (!trades.length) for (const p of plannedPays(plan, m, [""])) unkeyed.add(p.id);
    }
  }
  events.sort(byDateId);
  // 거래처코드가 없는 자금계획 지급 줄은 어느 고정 출금인지 이을 열쇠가 없다. 금액이 비슷하다고 짝짓지 않고(땜빵 조사 묶음 2) 따로 알린다.
  const unkeyedPlan = [...unkeyed].sort();
  return { items, events, skipped, cardPending, unkeyedPlan, old };
}
