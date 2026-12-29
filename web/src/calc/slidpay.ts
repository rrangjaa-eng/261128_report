// 매달 나가는 지출의 지급일이 쉬는 날에 걸려 다음 달로 밀릴 때, 어느 달 몫인지 정하는 한 곳(문제 분석 4-5, 2026-12-29).
// 고정 지출(recurring.ts)·차입금 분할 상환(loans.ts)의 지난 출금·앞날 예상과 자금계획 줄 견주기(cashflow.ts plannedPays)가 함께 쓴다.
import { dueOn } from "./bizday";
import { addDays, addMonths, endOfMonth, median, monthOf } from "./util";

/** 밀린 날에서 이 날수까지는 그날 못 낸 앞 달 몫으로 본다(가정: 한 주). 넘으면 앞 달에 내지 않은 것이다. */
export const SLID_DAYS = 7;

/** 그 달 며칟날. 그 달에 없는 날이면 말일. */
export const dayIn = (m: string, day: number): string => { const end = endOfMonth(m); return `${m}${String(Math.min(day, +end.slice(6, 8))).padStart(2, "0")}`; };

/** 그 달(m) 지급일을 영업일로 옮긴 날. 평소 지급일은 다른 달들의 가운데 값이고, 늘 말일에 내면 그 달 말일. 아는 달이 없으면 null. */
export function payDue(m: string, others: readonly string[]): string | null {
  const day = median(others.map((d) => +d.slice(6, 8)));
  if (day === null) return null;
  const toEnd = median(others.map((d) => +endOfMonth(monthOf(d)).slice(6, 8) - +d.slice(6, 8)))!;
  return dueOn(toEnd === 0 ? endOfMonth(m) : dayIn(m, day));
}

/** 앞 달 지급일(due, 영업일로 옮긴 날)이 다음 달로 밀렸고 d 가 그 밀린 날부터 SLID_DAYS 안인가. 앞 달 몫이 아직 비었는지는 부르는 쪽이 본다. */
export const isSlid = (due: string | null, d: string): boolean => !!due && monthOf(due) === monthOf(d) && d >= due && d <= addDays(due, SLID_DAYS);

/** 낸 날 → 그 돈이 어느 달 몫인지. 이른 날부터 보아, 앞 달 몫이 비었고 앞 달 지급일이 밀린 날에 냈으면 앞 달 것이다(두 달 연속 밀려도 달마다 하나씩). */
export function payMonths(days: Iterable<string>): Map<string, string> {
  const dates = [...new Set(days)].sort(), out = new Map<string, string>();
  const last = new Map(dates.map((d) => [monthOf(d), d]));       // 달 → 그 달 마지막 지급일
  const per = new Map<string, string>();                         // 정한 달 → 그 달 지급일(밀린 것은 말일로)
  for (const d of dates) {
    const m = monthOf(d), prev = addMonths(m, -1);
    const slid = !per.has(prev) && isSlid(payDue(prev, [...per.values(), ...[...last].filter(([x]) => x > m).map(([, x]) => x)]), d);
    const k = slid ? prev : m;
    out.set(d, k); per.set(k, slid ? endOfMonth(prev) : d);
  }
  return out;
}
