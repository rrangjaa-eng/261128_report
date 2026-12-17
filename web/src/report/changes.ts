// 여유 자금이 바뀐 이유(예전 프로그램 insights 1): 지난주 인쇄한 보고의 4주 일정과 지금 일정을 같은 기간끼리 비교해
// 늘거나 줄거나 새로 생기거나 빠진 일정을 금액 차이가 큰 순으로 보인다.
// 묶는 열쇠는 거래처코드(없으면 자금항목 코드). 이름으로 맞추지 않는다. 자금계획 줄 번호(id)는 받을 때마다 바뀔 수 있어 쓰지 않는다.
// 일찍 들어온·나간 것(사용자 2026-12-17): 지난 보고 뒤 장부에 실제로 들어온(나간) 몫 중 지난 보고가 그 사이 날짜로 잡지 않았던 몫은
// 앞날 일정이 앞당겨져 이미 오늘 잔액에 들어간 것이다. 자금계획에서 빠져도 잔액 차이로 세지 않는다(early).
import type { PlanFlow, SettledFlow } from "./model";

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

/** 일찍 들고 난 줄의 글자(대표 주간·경영관리 보고 공통). 아니면 빈 글자. */
export const earlyWord = (x: { kind: PlanFlow["kind"]; early?: number }) => (x.early ? (x.kind === "들어옴" ? "일찍 들어옴" : "일찍 나감") : "");
