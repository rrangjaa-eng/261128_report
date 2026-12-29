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

/** 한 달 지급: 달, 낸 횟수(날 수), 마지막 지급일(밀린 것은 그 달 말일). */
interface PayMonth { month: string; n: number; last: string }

/** 그 달(m)에 몇 번, 마지막은 언제 내는 곳인가: 가까운 석 달(앞 달부터, 모자라면 뒤 달)의 가운데 횟수와 그 횟수를 채운 달들의 마지막 지급일로 본다. 고정 지출 금액·날짜도 같은 석 달을 본다. */
function usualOf(m: string, all: readonly PayMonth[]): { n: number; due: string | null } {
  const before = all.filter((x) => x.month < m).slice(-3), near = [...before, ...all.filter((x) => x.month > m).slice(0, 3 - before.length)];
  const n = near.map((x) => x.n).sort((a, b) => a - b)[(near.length - 1) >> 1] ?? 0;
  return { n, due: payDue(m, near.filter((x) => x.n >= n).map((x) => x.last)) };
}
const push = (to: PayMonth[], month: string, last: string) => { const x = to.at(-1)?.month === month ? to.at(-1)! : null; if (x) { x.n++; x.last = last; } else to.push({ month, n: 1, last }); };

/**
 * 낸 날(또는 낼 날) → 그 돈이 어느 달 몫인지. 이른 날부터 보아, 앞 달 몫이 모자라고 앞 달 지급일이 밀린 날에 냈으면 앞 달 것이다(두 달 연속 밀려도 달마다 제 몫, 한 달에 두 번 내는 곳은 모자란 한 번만).
 * paid 를 주면 평소 횟수와 지급일을 그 날들(장부의 지난 지급)에서만 배운다: 자금계획의 다른 지급이 평소 모습을 바꾸지 않게.
 */
export function payMonths(days: Iterable<string>, paid?: Iterable<string>): Map<string, string> {
  const dates = [...new Set(days)].sort(), out = new Map<string, string>(), done: PayMonth[] = [], raw: PayMonth[] = [];
  for (const d of dates) push(raw, monthOf(d), d);
  const known = paid ? shares(paid) : null;
  for (const d of dates) {
    const m = monthOf(d), prev = addMonths(m, -1);
    // 그 달 몫이 이미 시작됐거나(m 의 지급이 하나라도 있으면) 달 초가 아니면 앞 달 것이 아니다(쉬는 날이 이어져도 열흘을 넘지 않는다).
    let slid = false;
    if (done.at(-1)?.month !== m && +d.slice(6, 8) <= 10 + SLID_DAYS) {
      const { n, due } = usualOf(prev, known ?? [...done, ...raw.filter((x) => x.month > m)]);
      slid = (done.at(-1)?.month === prev ? done.at(-1)!.n : 0) < n && isSlid(due, d);
    }
    out.set(d, slid ? prev : m);
    push(done, slid ? prev : m, slid ? endOfMonth(prev) : d);
  }
  return out;
}
function shares(days: Iterable<string>): PayMonth[] {
  const out: PayMonth[] = [];
  for (const [d, month] of payMonths(days)) push(out, month, month === monthOf(d) ? d : endOfMonth(month));
  return out;
}

/** 장부의 지난 지급(paid)으로 보아 그 달(m) 몫이 아직 남았으면 그 지급일(영업일로 옮긴 날), 다 냈거나 모르면 null. */
export function openDue(m: string, paid: Iterable<string>): string | null {
  const all = shares(paid), { n, due } = usualOf(m, all);
  return (all.find((x) => x.month === m)?.n ?? 0) < n ? due : null;
}
/** 지난달(m)의 지급일이 이번 달로 밀렸고 아직 안 냈는데 늦은 것으로 보기에는 이르면(밀린 날에서 SLID_DAYS 까지) 그 밀린 날, 아니면 null. */
export function slidWait(m: string, paid: Iterable<string>, asOf: string): string | null {
  const due = openDue(m, paid);
  return due && monthOf(due) > m && asOf <= addDays(due, SLID_DAYS) ? due : null;
}
