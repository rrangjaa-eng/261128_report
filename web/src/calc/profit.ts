// 달별 손익. 감가상각비는 월할(작년 연간액 ÷ 12)로 잡고, 감가상각 전표가 들어온 달까지는 장부 금액으로 바꾼다.
import { inGroup, plSection } from "./accounts";
import type { JournalLine } from "./journal";
import { endOfMonth, lineId, monthOf } from "./util";

export interface MonthPL {
  month: string;
  revenue: number; cost: number;
  /** 판관비(감가상각 추정분 포함). 감가상각을 모르면 장부 판관비만. */
  sga: number;
  depreciation: { booked: number; used: number | null; estimated: boolean };
  operating: number | null;
  nonOpIncome: number; nonOpExpense: number;
  ordinary: number | null;
  /** 기준일이 달 끝 전이거나 감가상각을 추정했으면 true(미확정). */
  provisional: boolean;
  evidence: string[];
}

/**
 * months(YYYYMM)마다 손익. 구분은 accounts.ts plSection(세목은 상위 묶음).
 * 감가상각(가정 5 depreciation 묶음): 그해 감가상각 전표가 있는 마지막 달까지는 장부 금액(없는 달은 0),
 * 그 뒤 달은 annualDepreciation ÷ 12 를 그해 장부 비율대로 원가·판관비에 더한다(장부가 없으면 판관비). annualDepreciation 이 null 이면 그 달 이익은 null.
 */
export function monthlyPL(lines: JournalLine[], months: string[], opts: { annualDepreciation: number | null; asOf: string }): MonthPL[] {
  const lastBooked = new Map<string, string>(); // 연도 → 감가상각 전표가 있는 마지막 달
  const costShare = new Map<string, { cost: number; all: number }>(); // 연도 → 장부 감가상각 중 원가 쪽
  for (const l of lines) {
    if (l.date > opts.asOf || !inGroup(l.account, "depreciation") || l.debit - l.credit === 0) continue;
    const y = l.date.slice(0, 4), m = monthOf(l.date);
    if ((lastBooked.get(y) ?? "") < m) lastBooked.set(y, m);
    const c = costShare.get(y) ?? { cost: 0, all: 0 };
    c.all += l.debit - l.credit;
    if (plSection(l.account, l.accountName) === "원가") c.cost += l.debit - l.credit;
    costShare.set(y, c);
  }
  return months.map((month) => {
    const r = { revenue: 0, cost: 0, sga: 0, nonOpIncome: 0, nonOpExpense: 0, booked: 0 };
    const evidence: string[] = [];
    for (const l of lines) {
      if (monthOf(l.date) !== month || l.date > opts.asOf) continue;
      const s = plSection(l.account, l.accountName);
      if (!s) continue;
      const dr = l.debit - l.credit;
      if (s === "매출") r.revenue -= dr;
      else if (s === "원가") r.cost += dr;
      else if (s === "판관비") r.sga += dr;
      else if (s === "영업외수익") r.nonOpIncome -= dr;
      else r.nonOpExpense += dr;
      if (inGroup(l.account, "depreciation")) r.booked += dr;
      evidence.push(lineId(l));
    }
    const covered = month <= (lastBooked.get(month.slice(0, 4)) ?? "");
    let used: number | null, estimated: boolean;
    if (covered) { used = r.booked; estimated = false; }
    else { estimated = true; used = opts.annualDepreciation === null ? null : opts.annualDepreciation / 12; }
    // 추정분은 그해 장부 감가상각의 원가·판관비 비율대로(장부가 없으면 모두 판관비).
    const cs = costShare.get(month.slice(0, 4));
    const ratio = cs && Math.abs(cs.all) > 1e-6 ? cs.cost / cs.all : 0;
    const add = estimated && used !== null ? used : 0;
    const cost = r.cost + add * ratio, sga = r.sga + add * (1 - ratio);
    const operating = used === null ? null : r.revenue - cost - sga + 0;
    return {
      month, revenue: r.revenue + 0, cost: cost + 0, sga: sga + 0,
      depreciation: { booked: r.booked + 0, used, estimated },
      operating, nonOpIncome: r.nonOpIncome + 0, nonOpExpense: r.nonOpExpense + 0,
      ordinary: operating === null ? null : operating + r.nonOpIncome - r.nonOpExpense + 0,
      provisional: estimated || endOfMonth(month) > opts.asOf,
      evidence,
    };
  });
}
