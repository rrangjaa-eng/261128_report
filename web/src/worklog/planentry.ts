// 자금계획 등록(사용자 2026-12-28 「전표에서 입금, 지급예정일을 등록하면 자금계획에 등록이 되는데?」, 카드 「등록한 건 모두 세기」).
// 센 것: 위하고 자금계획에 새로 나타난 줄과 예정일이 바뀐 줄. 전표와 함께 등록했을 수 있는 건도 센다. 금액만 바뀐 것은 세지 않는다.
// 위하고에 등록 시각이 없어, 서버의 자금계획 줄 기록(server/planlog.mjs)에서 처음 확인한 날(서울)로 적는다.
// 그 달을 처음 받은 수집에 이미 있던 줄은 언제 등록했는지 몰라 세지 않는다(날을 지어내지 않음).
import type { PlanLog } from "../calc/planchanges";
import { planMonthFirst } from "../../../server/planrow.mjs";
import { seoulIso } from "../calc/util";

/** 등록·변경 한 건. key = 줄 열쇠와 확인한 시각(같은 줄의 예정일을 여러 번 바꿔도 저마다 한 건), was = 바꾸기 전 예정일. */
export interface PlanEntry { key: string; day: string; partner: string; io: string; due: string; amount: number; was?: string }

export function planEntries(log: PlanLog): PlanEntry[] {
  const first = planMonthFirst(log), out: PlanEntry[] = [];
  for (const [k, l] of Object.entries(log.lines)) l.h.forEach(([at, due, amount], i) => {
    const was = l.h[i - 1]?.[1], since = first[due.slice(0, 6)];
    if (i ? was === due : !since || at <= since) return;
    out.push({ key: `${k}|${at}`, day: seoulIso(at), partner: l.tn, io: l.io, due, amount, ...(i ? { was: was! } : {}) });
  });
  return out.sort((a, b) => (a.key < b.key ? -1 : 1));
}
