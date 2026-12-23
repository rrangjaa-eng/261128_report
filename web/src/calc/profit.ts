// 달별 손익. 감가상각비는 월할(작년 연간액 ÷ 12)로 잡고, 감가상각 전표가 들어온 달까지는 장부 금액으로 바꾼다.
import { inGroup, plSection, type PLSection } from "./accounts";
import type { JournalLine } from "./journal";
import { isProvisionalMonth } from "./provisional";
import { lineId } from "./util";

// ───────── 장부 손익 합계 한 곳(2026-12-17 전수 조사표) ─────────
// 장부 손익 줄을 손익 구분(accounts.ts plSection)으로 가르고 정상 방향 금액으로 바꾸는 일은 여기서만 한다.
// 달·팀·계정·거래처·프로젝트별 합은 모두 plSum 으로 낸다(예전엔 13곳이 각자 반복문으로 더함). web/src/plbook.guard.test.ts 가 다른 곳의 새 반복을 막는다.
/** 손익 줄 하나. v = 정상 방향 금액: 매출·영업외수익은 대변−차변, 원가·판관비·영업외비용·법인세는 차변−대변. */
export interface PLRow { line: JournalLine; sec: PLSection; v: number; date: string; ym: string }
/** 비용 쪽 손익 구분 = 계정 종류 「비용」(accounts.ts kindOf) 전부. */
export const EXPENSE_SECS: readonly PLSection[] = ["원가", "판관비", "영업외비용", "법인세"];
const normalOf = (sec: PLSection, l: JournalLine) => (sec === "매출" || sec === "영업외수익" ? l.credit - l.debit + 0 : l.debit - l.credit);
/** 손익 줄 한 줄의 정상 방향 금액(손익 계정이 아니면 0). 줄 하나씩 견줄 때(맞추기·쪼개기) 쓴다. 합은 plSum. */
export function plValue(l: JournalLine): number { const sec = plSection(l.account); return sec ? normalOf(sec, l) : 0; }
/** 계정 잔액(차변−대변, calc/ledger.ts accountBalances) → 그해 손익(매출·영업외수익 − 비용 전부, 법인세 포함). 손익 구분은 plSection 한 곳. 결산 대체 전표가 들어 있으면 손익 계정이 0이라 0. */
export function balanceProfit(bal: ReadonlyMap<string, { balance: number }>): number {
  let p = 0;
  for (const [code, b] of bal) if (plSection(code)) p -= b.balance;
  return Math.round(p) + 0;
}
const rowsMemo = new WeakMap<readonly JournalLine[], PLRow[]>();
/** 손익 줄만 한 번 가른 것. 같은 줄 배열이면 다시 가르지 않는다. */
export function plRows(lines: readonly JournalLine[]): readonly PLRow[] {
  let r = rowsMemo.get(lines);
  if (r) return r;
  r = [];
  for (const l of lines) {
    const sec = plSection(l.account);
    if (!sec) continue;
    r.push({ line: l, sec, v: normalOf(sec, l), date: l.date, ym: l.date.slice(0, 6) });
  }
  rowsMemo.set(lines, r);
  return r;
}
/** 손익 줄을 기간(from~to, YYYYMMDD 포함)·구분으로 거르고 key 로 묶어 더한다. key 가 null 이면 뺀다. 처음 나온 순서. */
export function plSum<K>(lines: readonly JournalLine[], q: { from?: string; to?: string; secs?: readonly PLSection[]; key: (r: PLRow) => K | null }): Map<K, number> {
  const out = new Map<K, number>();
  for (const r of plRows(lines)) {
    if ((q.from && r.date < q.from) || (q.to && r.date > q.to) || (q.secs && !q.secs.includes(r.sec))) continue;
    const k = q.key(r);
    if (k === null) continue;
    out.set(k, (out.get(k) ?? 0) + r.v);
  }
  return out;
}

/** 이익률(비율, 0.2 = 20%) = (매출 − 비용) ÷ 매출. 매출이 0이거나 비용이 아직 0(전표가 안 들어온 달·프로젝트)이면 null → 화면 「–」
 *  (사용자 카드 2026-12-17: 100%로 잘 된 것처럼 읽히지 않게). 모든 수익률·이익률이 이 판정 하나를 쓴다. */
export const marginRatio = (revenue: number, cost: number): number | null => (revenue && cost ? (revenue - cost) / revenue : null);
/** 이익률(%, 20 = 20%). */
export const marginPct = (revenue: number, cost: number): number | null => { const m = marginRatio(revenue, cost); return m === null ? null : m * 100; };
/** 원가 없는 프로젝트 = 장부 원가 0원 이하(사용자 카드 2026-12-23). 전표가 아직 없는 것과 환불·취소로 마이너스가 된 것.
 *  예산 원가율(calc/budget)·프로젝트 수익률·순위·규모별·팀 원가율(report/derive)이 이 판정 하나를 쓴다. 회사·팀·달 이익률은 marginRatio 그대로. */
export const noProjectCost = (cost: number): boolean => cost <= 0;
/** 프로젝트 수익률(비율): 장부 원가가 없으면 null → 화면 「–」. */
export const projectMargin = (revenue: number, cost: number): number | null => (noProjectCost(cost) ? null : marginRatio(revenue, cost));
/** 프로젝트 수익률(%). */
export const projectMarginPct = (revenue: number, cost: number): number | null => { const m = projectMargin(revenue, cost); return m === null ? null : m * 100; };
/** 이익으로 받는 곳: 비용 = 매출 − 이익. */
export const profitRatio = (revenue: number, profit: number): number | null => marginRatio(revenue, revenue - profit);
export const profitPct = (revenue: number, profit: number): number | null => marginPct(revenue, revenue - profit);

/** 영업이익 = 매출 − 원가 − 판관비(부서 손익·달 손익 모두 이 셈 하나, 보고서 안 다시 빼기 묶음). */
/** 원가 이름이 cogs 인 모양(결산·시산표)은 cost: x.cogs 로 넘긴다(두 이름을 함께 가진 모양이 있어 고르지 않음). */
export const opProfit = (x: { revenue: number; cost: number; sga: number }): number => x.revenue - x.cost - x.sga;
export const opProfitCogs = (x: { revenue: number; cogs: number; sga: number }): number => opProfit({ revenue: x.revenue, cost: x.cogs, sga: x.sga });

export interface MonthPL {
  month: string;
  revenue: number; cost: number;
  /** 판관비(감가상각 추정분 포함). 감가상각을 모르면 장부 판관비만. */
  sga: number;
  /** booked = 그달 장부 금액, used = 손익에 넣은 금액. spread = 한 번에 몰아 넣은 전표를 달마다 나눴으면 true. */
  depreciation: { booked: number; used: number | null; estimated: boolean; spread: boolean };
  operating: number | null;
  nonOpIncome: number; nonOpExpense: number;
  /** 법인세 차감 전 이익(법인세 계정 998~999는 넣지 않음). */
  ordinary: number | null;
  /** 잠정 달(provisional.ts: 이번 달·전월)이거나 감가상각을 추정했으면 true(미확정). */
  provisional: boolean;
  evidence: string[];
}

/**
 * months(YYYYMM)마다 손익. 구분은 accounts.ts plSection(세목은 상위 묶음). 법인세(998~999)는 어느 칸에도 넣지 않는다.
 * 감가상각(가정 5 depreciation 묶음):
 * - 그해 감가상각 전표가 있는 마지막 달까지: 1월부터 그달까지 달마다 전표가 있으면 장부 금액 그대로.
 *   전표가 없는 달이 끼어 있으면(연말에 한 번에 넣는 경우) 그해 장부 합을 1월~그달에 똑같이 나눈다(해 합계는 장부와 같음).
 * - asBooked: 원장 우선(사용자 지시 2026-11-30). 감가상각을 달마다 나누거나 추정하지 않고 그달 장부 금액 그대로 쓴다. 보고서는 이 방식만 쓴다.
 * - 그 뒤 달은 annualDepreciation ÷ 12 를 그해 장부 비율대로 원가·판관비에 더한다(장부가 없으면 판관비). annualDepreciation 이 null 이면 그 달 이익은 null.
 */
export function monthlyPL(lines: JournalLine[], months: string[], opts: { annualDepreciation: number | null; asOf: string; to?: string; asBooked?: boolean }): MonthPL[] {
  const to = opts.to ?? opts.asOf;   // 줄을 셀 끝 날(기준일 뒤 날짜로 미리 넣은 전표까지 셀 때). 잠정 달은 asOf 로.
  const lastBooked = new Map<string, string>(); // 연도 → 감가상각 전표가 있는 마지막 달
  const costShare = new Map<string, { cost: number; all: number }>(); // 연도 → 장부 감가상각 중 원가 쪽
  const bookedMonths = new Map<string, Set<string>>(); // 연도 → 감가상각 전표가 있는 달
  const rows = plRows(lines);
  const byYm = new Map<string, PLRow[]>();
  for (const x of rows) {
    if (x.date > to) continue;
    (byYm.get(x.ym) ?? byYm.set(x.ym, []).get(x.ym)!).push(x);
    if (!inGroup(x.line.account, "depreciation") || x.v === 0) continue;
    const y = x.date.slice(0, 4), m = x.ym;
    if ((lastBooked.get(y) ?? "") < m) lastBooked.set(y, m);
    (bookedMonths.get(y) ?? bookedMonths.set(y, new Set()).get(y)!).add(m);
    const c = costShare.get(y) ?? { cost: 0, all: 0 };
    c.all += x.v;
    if (x.sec === "원가") c.cost += x.v;
    costShare.set(y, c);
  }
  return months.map((month) => {
    const r = { revenue: 0, cost: 0, sga: 0, nonOpIncome: 0, nonOpExpense: 0, booked: 0, bookedCost: 0 };
    const evidence: string[] = [];
    for (const x of byYm.get(month) ?? []) {
      const s = x.sec;
      if (s === "법인세") continue;
      if (s === "매출") r.revenue += x.v;
      else if (s === "원가") r.cost += x.v;
      else if (s === "판관비") r.sga += x.v;
      else if (s === "영업외수익") r.nonOpIncome += x.v;
      else r.nonOpExpense += x.v;
      if (inGroup(x.line.account, "depreciation")) { r.booked += x.v; if (s === "원가") r.bookedCost += x.v; }
      evidence.push(lineId(x.line));
    }
    const y = month.slice(0, 4);
    const last = lastBooked.get(y) ?? "";
    const covered = month <= last;
    const cs = costShare.get(y);
    const ratio = cs && Math.abs(cs.all) > 1e-6 ? cs.cost / cs.all : 0;
    const nCovered = last ? +last.slice(4, 6) : 0;
    const spread = covered && (bookedMonths.get(y)?.size ?? 0) < nCovered;
    let used: number | null, estimated: boolean, cost = r.cost, sga = r.sga;
    if (opts.asBooked) { used = r.booked; estimated = false; }   // 장부 값 그대로(나누거나 추정하지 않음)
    else if (spread) {
      // 몰아 넣은 장부 금액을 빼고, 그해 합 ÷ 달 수를 원가·판관비 비율대로 넣는다.
      used = cs!.all / nCovered; estimated = false;
      cost += used * ratio - r.bookedCost;
      sga += used * (1 - ratio) - (r.booked - r.bookedCost);
    } else if (covered) { used = r.booked; estimated = false; }
    else {
      estimated = true; used = opts.annualDepreciation === null ? null : opts.annualDepreciation / 12;
      // 추정분은 그해 장부 감가상각의 원가·판관비 비율대로(장부가 없으면 모두 판관비).
      const add = used ?? 0;
      cost += add * ratio; sga += add * (1 - ratio);
    }
    const operating = used === null ? null : opProfit({ revenue: r.revenue, cost, sga }) + 0;
    return {
      month, revenue: r.revenue + 0, cost: cost + 0, sga: sga + 0,
      depreciation: { booked: r.booked + 0, used, estimated, spread: spread && !opts.asBooked },
      operating, nonOpIncome: r.nonOpIncome + 0, nonOpExpense: r.nonOpExpense + 0,
      ordinary: operating === null ? null : operating + r.nonOpIncome - r.nonOpExpense + 0,
      provisional: estimated || isProvisionalMonth(month, opts.asOf),
      evidence,
    };
  });
}
