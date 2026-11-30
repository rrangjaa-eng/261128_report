// 들어올 돈 예상(확정 잔액에 넣지 않고 '예상'으로 따로).
// - 자금계획 입금은 그대로 확정 일정(cashflow). 예정일이 지났는데 아직 남은 입금은 이번 주 금요일 '예상 입금'으로 옮긴다.
// - 미수(외상매출금 남은 매출)는 자금계획 입금과 먼저 잇는다. 이으면 자금계획 날짜·금액(확정 일정)만 센다.
//   1) 자금계획 비고(rmk_fplan)의 원전표(거래처코드·원전표일자)와 금액이 같은 미수.
//   2) 비고에 원전표가 없는 자금계획 입금은 거래처코드(tradeKey)·금액이 같은 미수.
//   3) 같은 거래처의 자금계획 입금이 남았는데 금액·날짜가 안 맞으면 예상에 더하지 않고 '금액 다름(mismatch)'으로 보여 준다.
//   4) 자금계획에 그 거래처 입금이 없는 미수만 매출 전표일 + 60일을 예상 입금일로 짐작(dateAssumed)하고 notInPlan 에 적는다.
//      그날이 지났으면 이번 주 금요일. 날짜 모르는 작년 잔액은 날짜 없음 목록.
// - 거래처 이름은 쓰지 않는다. 정기예금 만기 해제는 예적금 자료를 모으지 않아 넣지 않는다.
import type { CashEvent, PlanItem } from "./cashflow";
import type { Receivables } from "./receivables";
import { addDays } from "./util";
import { planOrigin, tradeKey } from "./trades";

const AR_DAYS = 60;
const weekday = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay();
/** 기준일 다음 날부터 첫 금요일. */
export const thisWeekFriday = (asOf: string) => addDays(asOf, ((5 - weekday(asOf) + 7) % 7) || 7);

export interface ExpectedIn extends CashEvent { lateFrom?: string }
export interface InflowMismatch { tradeCode: string; tradeName: string; open: number[]; plan: { planId: string; date: string; amount: number }[] }

export function expectedInflows(inp: { plan: PlanItem[]; receivables: Receivables; asOf: string }): {
  events: ExpectedIn[]; inPlan: { id: string; planId: string }[]; notInPlan: string[]; mismatch: InflowMismatch[];
  undated: { tradeName: string; amount: number }[];
} {
  const { asOf } = inp;
  const fri = thisWeekFriday(asOf);
  const events: ExpectedIn[] = [];
  const inPlan: { id: string; planId: string }[] = [];
  const notInPlan: string[] = [];
  const mismatch: InflowMismatch[] = [];
  const undated: { tradeName: string; amount: number }[] = [];
  const planIn = inp.plan.filter((p) => p.direction === "in").map((p) => ({ p, key: tradeKey(p.tradeCode), origin: planOrigin(p.remark) }));
  const used = new Set<string>();

  for (const { p } of planIn) if (p.date <= asOf) {
    events.push({ id: `late:${p.id}`, date: fri, direction: "in", amount: p.amount, source: "plan", label: `${p.label} (예정일 지남)`, lateFrom: p.date });
  }

  type Open = { t: Receivables["trades"][number]; key: string; id: string; date: string; amount: number };
  const opens: Open[] = [];
  for (const t of inp.receivables.trades) {
    t.open.forEach((o, i) => {
      if (o.amount <= 0) return;
      if (!o.date) { undated.push({ tradeName: t.tradeName, amount: o.amount }); return; }
      opens.push({ t, key: tradeKey(t.tradeCode), id: `ar:${t.tradeCode}:${i}`, date: o.date, amount: o.amount });
    });
  }
  const done = new Set<string>();
  const link = (o: Open, ok: (x: (typeof planIn)[number]) => boolean) => {
    const hit = o.key ? planIn.find((x) => !used.has(x.p.id) && x.p.amount === o.amount && ok(x)) : undefined;
    if (hit) { used.add(hit.p.id); done.add(o.id); inPlan.push({ id: o.id, planId: hit.p.id }); }
  };
  for (const o of opens) link(o, (x) => !!x.origin && x.origin.tradeKey === o.key && x.origin.date === o.date);
  for (const o of opens) if (!done.has(o.id)) link(o, (x) => !x.origin && x.key === o.key);

  const byTrade = new Map<string, InflowMismatch>();
  for (const o of opens) {
    if (done.has(o.id)) continue;
    const rest = o.key ? planIn.filter((x) => !used.has(x.p.id) && (x.origin ? x.origin.tradeKey : x.key) === o.key) : [];
    if (rest.length) {
      const m = byTrade.get(o.key) ?? { tradeCode: o.t.tradeCode, tradeName: o.t.tradeName, open: [], plan: rest.map((x) => ({ planId: x.p.id, date: x.p.date, amount: x.p.amount })) };
      if (!byTrade.has(o.key)) { byTrade.set(o.key, m); mismatch.push(m); }
      m.open.push(o.amount);
      continue;
    }
    notInPlan.push(o.id);
    const due = addDays(o.date, AR_DAYS);
    const ev: ExpectedIn = { id: o.id, date: due > asOf ? due : fri, direction: "in", amount: o.amount, source: "receivable", label: `${o.t.tradeName} 미수(매출 ${o.date}, 자금계획에 없음)`, dateAssumed: true };
    if (due <= asOf) ev.lateFrom = due;
    events.push(ev);
  }
  return { events, inPlan, notInPlan, mismatch, undated };
}
