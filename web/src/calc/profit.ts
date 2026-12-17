// 달별 손익. 감가상각비는 월할(작년 연간액 ÷ 12)로 잡고, 감가상각 전표가 들어온 달까지는 장부 금액으로 바꾼다.
import { inGroup, plSection } from "./accounts";
import type { JournalLine } from "./journal";
import { isProvisionalMonth } from "./provisional";
import { endOfMonth, lineId, monthOf } from "./util";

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
  for (const l of lines) {
    if (l.date > to || !inGroup(l.account, "depreciation") || l.debit - l.credit === 0) continue;
    const y = l.date.slice(0, 4), m = monthOf(l.date);
    if ((lastBooked.get(y) ?? "") < m) lastBooked.set(y, m);
    (bookedMonths.get(y) ?? bookedMonths.set(y, new Set()).get(y)!).add(m);
    const c = costShare.get(y) ?? { cost: 0, all: 0 };
    c.all += l.debit - l.credit;
    if (plSection(l.account, l.accountName) === "원가") c.cost += l.debit - l.credit;
    costShare.set(y, c);
  }
  return months.map((month) => {
    const r = { revenue: 0, cost: 0, sga: 0, nonOpIncome: 0, nonOpExpense: 0, booked: 0, bookedCost: 0 };
    const evidence: string[] = [];
    for (const l of lines) {
      if (monthOf(l.date) !== month || l.date > to) continue;
      const s = plSection(l.account, l.accountName);
      if (!s || s === "법인세") continue;
      const dr = l.debit - l.credit;
      if (s === "매출") r.revenue -= dr;
      else if (s === "원가") r.cost += dr;
      else if (s === "판관비") r.sga += dr;
      else if (s === "영업외수익") r.nonOpIncome -= dr;
      else r.nonOpExpense += dr;
      if (inGroup(l.account, "depreciation")) { r.booked += dr; if (s === "원가") r.bookedCost += dr; }
      evidence.push(lineId(l));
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
    const operating = used === null ? null : r.revenue - cost - sga + 0;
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
