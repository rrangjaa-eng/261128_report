// 여유 자금이 바뀐 이유(예전 프로그램 insights 1): 지난주 인쇄한 보고의 4주 일정과 지금 일정을 같은 기간끼리 비교해
// 늘거나 줄거나 새로 생기거나 빠진 일정을 금액 차이가 큰 순으로 보인다.
// 묶는 열쇠는 거래처코드(없으면 자금항목 코드). 이름으로 맞추지 않는다. 자금계획 줄 번호(id)는 받을 때마다 바뀔 수 있어 쓰지 않는다.
import type { PlanFlow } from "./model";

export interface PlanChange { key: string; kind: "들어옴" | "나감"; label: string; before: number; after: number; diff: number }

/** 잔액 쪽으로 본 차이: 들어올 돈이 늘면 +, 나갈 돈이 늘면 −. from·to 는 YYYY-MM-DD(둘 다 포함). */
export function planChanges(prev: PlanFlow[], cur: PlanFlow[], from: string, to: string): PlanChange[] {
  const m = new Map<string, PlanChange>();
  const add = (xs: PlanFlow[], side: "before" | "after") => {
    for (const x of xs) {
      if (x.date < from || x.date > to) continue;
      const k = `${x.kind}|${x.key}`;
      const v = m.get(k) ?? { key: x.key, kind: x.kind, label: x.label, before: 0, after: 0, diff: 0 };
      v[side] += x.amount;
      if (side === "after") v.label = x.label;
      m.set(k, v);
    }
  };
  add(prev, "before"); add(cur, "after");
  return [...m.values()]
    .map((v) => ({ ...v, diff: (v.kind === "들어옴" ? 1 : -1) * (v.after - v.before) }))
    .filter((v) => Math.abs(v.after - v.before) >= 1)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
}
