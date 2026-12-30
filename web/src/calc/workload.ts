// 앞으로 석 달 일감 대 고정비: 등록된 행사가 시작하는 달마다 예상 이익(견적 − 예산)과 한 달 고정비를 견준다.
// 등록된 행사만 센다. 아직 등록되지 않은 일감은 어림하지 않는다(사용자 2026-12-17). 자금 전망·이익 숫자에는 넣지 않는다.
import type { Project, Won } from "../report/model";
import { budgetOf } from "../report/derive";
import { addMonths, toYmd } from "./util";

/** 센 행사 한 줄. profit = 견적 − 예산, 견적이나 예산을 모르면 null(이익에 넣지 않음). */
export interface WorkRow { id: string; name: string; date: string; quote: Won; budget: Won; profit: Won | null }
export interface WorkMonth {
  month: string; count: number;
  /** 견적이나 예산을 몰라 이익에 넣지 못한 건수(count 에는 들어 있음). */
  unknown: number;
  profit: Won;
  /** 예상 이익 ÷ 한 달 고정비. 고정비를 모르면 null. */
  rate: number | null;
  /** 이 달에 센 행사(시작일 순). 줄 이익 합 = profit. */
  rows: WorkRow[];
}
export interface Workload { months: WorkMonth[]; fixed: Won | null; /** 행사일이 없어 어느 달인지 모르는 등록 건. */ noDate: number; undated: WorkRow[] }

export const WORK_MONTHS = 3;
const rowOf = (p: Project): WorkRow => ({ id: p.id, name: p.name, date: p.eventStart ?? p.event ?? "", quote: p.planRevenue, budget: budgetOf(p), profit: p.planRevenue > 0 && budgetOf(p) > 0 ? p.planRevenue - budgetOf(p) : null });
export function workload(projects: readonly Project[], asOf: string, fixed: Won | null): Workload {
  const live = projects.filter((p) => !p.done), first = toYmd(asOf).slice(0, 6);
  const months = Array.from({ length: WORK_MONTHS }, (_, i) => {
    const ym = addMonths(first, i + 1), month = `${ym.slice(0, 4)}-${ym.slice(4)}`, rows = live.filter((p) => (p.eventStart ?? p.event)?.startsWith(month)).map(rowOf).sort((a, b) => a.date.localeCompare(b.date));
    const profit = rows.reduce((s, r) => s + (r.profit ?? 0), 0);
    return { month, count: rows.length, unknown: rows.filter((r) => r.profit === null).length, profit, rate: fixed ? profit / fixed : null, rows };
  });
  const undated = live.filter((p) => !p.event && !p.leadDone && p.planRevenue > 0 && !p.actualRevenue).map(rowOf);
  return { months, fixed, noDate: undated.length, undated };
}
