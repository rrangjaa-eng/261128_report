// 여유 자금이 바뀐 이유(예전 프로그램 insights 1): 지난주 인쇄한 보고의 4주 일정과 지금 일정을 같은 기간끼리 비교해
// 늘거나 줄거나 새로 생기거나 빠진 일정을 금액 차이가 큰 순으로 보인다.
// 묶는 열쇠는 거래처코드(없으면 자금항목 코드). 이름으로 맞추지 않는다. 자금계획 줄 번호(id)는 받을 때마다 바뀔 수 있어 쓰지 않는다.
// 일찍 들어온·나간 것(사용자 2026-12-17): 지난 보고 뒤 장부에 실제로 들어온(나간) 몫 중 지난 보고가 그 사이 날짜로 잡지 않았던 몫은
// 앞날 일정이 앞당겨져 이미 오늘 잔액에 들어간 것이다. 자금계획에서 빠져도 잔액 차이로 세지 않는다(early).
import { linesOf } from "../calc/how";
import type { PlanFlow, SettledFlow } from "./model";
import { daysBetween, toIso, toYmd } from "../calc/util";
import { forecastWeeks } from "../calc/cashflow";
import { cnt, wonT } from "../calc/money";

export interface PlanChange { key: string; kind: "들어옴" | "나감"; label: string; before: number; after: number; diff: number; early: number }

/** 잔액 쪽으로 본 차이: 들어올 돈이 늘면 +, 나갈 돈이 늘면 −. from·to 는 YYYY-MM-DD(둘 다 포함).
 *  done: 지난 보고 기준일(since) 뒤 ~ from 전에 장부로 실제 들고 난 것(거래처별). 없으면 일찍 들고 난 것을 가리지 않는다. */
export function planChanges(prev: PlanFlow[], cur: PlanFlow[], from: string, to: string, done?: { since: string; moves: SettledFlow[] }): PlanChange[] {
  const m = new Map<string, PlanChange>();
  const get = (x: { kind: PlanFlow["kind"]; key: string }, label: string) => {
    const k = `${x.kind}|${x.key}`;
    return m.get(k) ?? m.set(k, { key: x.key, kind: x.kind, label, before: 0, after: 0, diff: 0, early: 0 }).get(k)!;
  };
  const add = (xs: PlanFlow[], side: "before" | "after") => {
    for (const x of xs) {
      if (x.date < from || x.date > to) continue;
      const v = get(x, x.label);
      v[side] += x.amount;
      if (side === "after") v.label = x.label;
    }
  };
  add(prev, "before"); add(cur, "after");
  if (done) {
    // 그 사이(since 뒤 ~ from 전) 실제 몫 − 지난 보고가 그 사이로 잡았던 몫 = 앞날 일정에서 당겨진 몫. 줄어든 만큼까지만.
    const gap = (d: string) => d > done.since && d < from;
    const due = new Map<string, number>(), got = new Map<string, number>();
    for (const x of prev) if (gap(x.date)) due.set(`${x.kind}|${x.key}`, (due.get(`${x.kind}|${x.key}`) ?? 0) + x.amount);
    for (const x of done.moves) if (gap(x.date)) got.set(`${x.kind}|${x.key}`, (got.get(`${x.kind}|${x.key}`) ?? 0) + x.amount);
    for (const [k, v] of m) v.early = Math.max(0, Math.min((got.get(k) ?? 0) - (due.get(k) ?? 0), v.before - v.after));
  }
  return [...m.values()]
    .map((v) => ({ ...v, diff: (v.kind === "들어옴" ? 1 : -1) * (v.after + v.early - v.before) + 0 }))
    .filter((v) => Math.abs(v.after - v.before) >= 1)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || b.early - a.early);
}

/** 표에 놓는 순서(사용자 2026-12-30): 입금 예정 먼저, 출금 예정 다음. 그 안은 받은 차례(planChanges 의 큰 순) 그대로. 대표 주간·경영관리 보고 공통. */
export const inThenOut = <T extends { kind: PlanFlow["kind"] }>(xs: readonly T[]): T[] => [...xs.filter((x) => x.kind === "들어옴"), ...xs.filter((x) => x.kind !== "들어옴")];

/** 일찍 들고 난 줄의 글자(대표 주간·경영관리 보고 공통). 아니면 빈 글자. */
export const earlyWord = (x: { kind: PlanFlow["kind"]; early?: number }) => (x.early ? (x.kind === "들어옴" ? "일찍 들어옴" : "일찍 나감") : "");

/** 지난 보고의 일정 한 줄과 지금 일정 한 줄. 한쪽만 있으면 빠졌거나 새로 생긴 것. */
export interface FlowPair { was: PlanFlow | null; now: PlanFlow | null }
const flowKey = (x: Pick<PlanFlow, "kind" | "key">) => `${x.kind}|${x.key}`;
/** 거래처(입금·출금 따로) 안에서 줄과 줄을 잇는다. 원전표가 둘 다 있으면 원전표로만 잇는다.
 *  원전표를 모르는 줄(옛 기록)은 날짜·금액이 같은 것 → (지난 보고 뒤 장부로 이미 들고 난 줄은 뺌) → 금액이 같은 것(이른 날부터) → 양쪽에 하나씩만 남은 것(금액이 바뀐 것).
 *  그래도 남으면 어느 줄이 어느 줄인지 모르므로 잇지 않고 unsure 에 거래처를 남긴다. 줄 번호는 받을 때마다 바뀌어 쓰지 않는다.
 *  done: 지난 보고 기준일(since) 뒤 장부로 실제 들고 난 것. 없으면 이미 끝난 줄을 가리지 않는다. */
export function flowPairs(was: readonly PlanFlow[], now: readonly PlanFlow[], done?: { since: string; moves: readonly SettledFlow[] }): { pairs: FlowPair[]; unsure: Set<string> } {
  const by = new Map<string, { a: PlanFlow[]; b: PlanFlow[] }>(), of = (x: PlanFlow) => by.get(flowKey(x)) ?? by.set(flowKey(x), { a: [], b: [] }).get(flowKey(x))!;
  const early = (x: PlanFlow, y: PlanFlow) => x.date.localeCompare(y.date);
  for (const x of [...was].sort(early)) of(x).a.push(x);
  for (const x of [...now].sort(early)) of(x).b.push(x);
  const gone = done ? done.moves.filter((x) => x.date > done.since) : [];
  const pairs: FlowPair[] = [], unsure = new Set<string>();
  for (const [k, { a, b }] of by) {
    const take = (same: (x: PlanFlow, y: PlanFlow) => boolean) => { for (const x of [...a]) { const j = b.findIndex((y) => same(x, y)); if (j >= 0) { pairs.push({ was: x, now: b[j]! }); a.splice(a.indexOf(x), 1); b.splice(j, 1); } } };
    const free = (x: PlanFlow, y: PlanFlow) => !x.ref || !y.ref;
    for (const same of [(x: PlanFlow, y: PlanFlow) => x.date === y.date && x.amount === y.amount, (x: PlanFlow, y: PlanFlow) => x.amount === y.amount, () => true]) take((x, y) => !!x.ref && x.ref === y.ref && same(x, y));   // 한 원전표를 나눠 낸 줄은 같은 것부터
    take((x, y) => free(x, y) && x.amount === y.amount && x.date === y.date);
    for (const g of gone) if (flowKey(g) === k) {
      const i = a.findIndex((x) => x.amount === g.amount);
      if (i >= 0) { pairs.push({ was: a.splice(i, 1)[0]!, now: null }); continue; }
      // 여러 줄을 한 번에 주고받은 것: 이른 줄부터의 합이 그 금액과 같을 때.
      let sum = 0; const n = a.findIndex((x) => (sum += x.amount) === g.amount);
      if (n >= 0) pairs.push(...a.splice(0, n + 1).map((x) => ({ was: x, now: null })));
    }
    take((x, y) => free(x, y) && x.amount === y.amount);
    if (a.length === 1 && b.length === 1) take(free);
    if (a.some((x) => b.some((y) => free(x, y)))) unsure.add(k);
    pairs.push(...a.map((x) => ({ was: x, now: null })), ...b.map((y) => ({ was: null, now: y })));
  }
  return { pairs, unsure };
}
/** 지난 보고의 4주 끝날. 그 일정에 더 늦은 날이 있으면(기준일이나 4주를 다르게 세던 옛 기록) 그날까지. */
export const planEnd = (w: { asOf?: string; plan?: readonly PlanFlow[] } | null | undefined): string =>
  (w?.plan ?? []).reduce((a, x) => (x.date > a ? x.date : a), w?.plan && w.asOf ? toIso(forecastWeeks({ asOf: toYmd(w.asOf) }).weeks[3]!.to) : "");
/** 날짜·금액이 달라진 말(같으면 빈 글자). 입금 예정·자금계획 변동이 함께 쓴다. */
export function movedWhy(was: { date: string; amount: number }, now: { date: string; amount: number }): string {
  const d = daysBetween(toYmd(was.date), toYmd(now.date)), a = now.amount - was.amount;
  return linesOf(d > 0 ? `${cnt(d)}일 미뤄졌습니다.` : d < 0 ? `${cnt(-d)}일 앞당겨졌습니다.` : "", a ? `금액이 ${wonT(Math.abs(a))} ${a > 0 ? "늘었습니다" : "줄었습니다"}.` : "");
}
/** 달라진 까닭 한 줄(바뀐 것이 없으면 빈 글자). wasEnd = 지난 보고의 4주 끝날: 그 뒤 날짜면 새로 잡힌 것이 아니라 4주 안으로 들어온 것. */
export const flowWhy = (was: PlanFlow | null, now: PlanFlow, o: { wasEnd: string }): string =>
  was ? movedWhy(was, now) : now.date > o.wasEnd ? "한 주가 지나 4주 안에 들어왔습니다." : "새로 잡혔습니다.";
