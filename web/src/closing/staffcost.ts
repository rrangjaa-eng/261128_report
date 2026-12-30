// 인원·급여 합계와 인상·채용의 연간 영향(대표 연간 보고). 회사 합계만 있고 사람별 금액은 만들지 않는다.
// 직원 급여(802~805)만 센다: 임원 급여·회사 부담 보험료·퇴직금은 들어 있지 않다. 세는 규칙은 headcount.ts staffPayOf 한 곳.
import type { JournalLine } from "../calc/journal";
import { staffPayOf } from "./headcount";

export interface StaffYear {
  /** 아는 달의 월평균 인원·급여 합계·1인당 한 달 급여. */
  heads: number; total: number; perHead: number;
  months: number; /** 급여 줄이 없거나 사원을 몰라 세지 못한 달. */ unknown: number;
  /** 달별 인원과 급여 합계(회사 합계만, 사람별 없음). 모르는 달은 null. */
  rows: { month: string; heads: number | null; wage: number | null }[];
}
export interface StaffCost { year: string; now: StaffYear; before: StaffYear | null; /** 재작년(재작년 급여 줄이 있을 때만). */ before2: StaffYear | null; /** 급여를 올렸을 때 한 해에 늘어나는 금액. */ raise: { rate: number; amount: number }[]; /** 평균 급여로 1명을 뽑았을 때 한 해 급여. */ hire: number }

export const RAISE_RATES = [0.03, 0.05, 0.07] as const;

function yearOf(lines: readonly JournalLine[], year: string, last: number): StaffYear | null {
  const pay = staffPayOf(lines, `${year}0101`, `${year}${String(last).padStart(2, "0")}31`);
  const rows = Array.from({ length: last }, (_, i) => `${year}${String(i + 1).padStart(2, "0")}`).map((ym) => { const n = pay.heads(ym) || null; return { month: `${year}-${ym.slice(4)}`, heads: n, wage: n && pay.wage(ym) }; });
  const known = rows.flatMap((r) => (r.heads ? [{ n: r.heads, wage: r.wage! }] : []));
  if (!known.length) return null;
  const heads = known.reduce((s, x) => s + x.n, 0), total = known.reduce((s, x) => s + x.wage, 0);
  return { heads: heads / known.length, total, perHead: total / heads, months: known.length, unknown: last - known.length, rows };
}

/** lines = (재작년 +) 작년 + 올해 분개장, to = 올해 어디까지(YYYYMMDD). 올해 아는 달이 없으면 null. */
export function staffCost(lines: readonly JournalLine[], year: string, to: string): StaffCost | null {
  const now = yearOf(lines, year, +to.slice(4, 6));
  if (!now) return null;
  const annual = (now.total / now.months) * 12;
  return { year, now, before: yearOf(lines, String(+year - 1), 12), before2: yearOf(lines, String(+year - 2), 12), raise: RAISE_RATES.map((rate) => ({ rate, amount: Math.round(annual * rate) })), hire: Math.round(now.perHead * 12) };
}
