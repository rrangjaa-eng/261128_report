// 들어올 돈 예상(확정 잔액에 넣지 않고 '예상'으로 따로).
// - 자금계획 입금은 그대로 확정 일정(cashflow). 예정일이 지났는데 아직 남은 입금은 이번 주 금요일 '예상 입금'으로 옮긴다.
// - 미수(외상매출금 남은 매출)는 자금계획 입금과 먼저 잇는다. 이으면 자금계획 날짜·금액(확정 일정)만 센다.
//   1) 자금계획 비고(rmk_fplan)의 원전표(거래처코드·원전표일자)와 금액이 같은 미수.
//   2) 비고에 원전표가 없는 자금계획 입금은 거래처코드(tradeKey)·금액이 같은 미수. 그런 미수가 둘 이상이면 고르지 않고 '확인 필요'(ambiguous).
//   3) 같은 거래처의 자금계획 입금이 남았는데 금액·날짜가 안 맞으면 예상에 더하지 않고 '금액 다름(mismatch)'으로 보여 준다.
//   4) 자금계획에 그 거래처 입금이 없는 미수만 매출 전표일 + 60일을 예상 입금일로 짐작(dateAssumed)하고 notInPlan 에 적는다.
//      그날이 지났으면 이번 주 금요일. 날짜 모르는 작년 잔액은 날짜 없음 목록.
// - 예정일이 지났는데 아직 남은 자금계획 지급도 같은 방식으로 이번 주 금요일 '예상 출금'(latePlanOutflows).
// - 거래처 이름은 쓰지 않는다. 정기예금 만기 해제는 예적금 자료를 모으지 않아 넣지 않는다.
import type { CashEvent, PlanItem } from "./cashflow";
import type { Receivables } from "./receivables";
import { addDays } from "./util";
import { planOrigin, tradeKey } from "./keys";

const AR_DAYS = 60;
const weekday = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay();
/** 기준일 다음 날부터 첫 금요일. */
export const thisWeekFriday = (asOf: string) => addDays(asOf, ((5 - weekday(asOf) + 7) % 7) || 7);

/**
 * 예정일이 지났는데(장부일 포함) 자금계획에 아직 남아 있는 지급 → 이번 주 금요일 '예상 출금'(사용자 결정 2026-11-30).
 * 지난 입금과 같은 방식. 확정 잔액에는 넣지 않고 forecastWeeks·forecastMonths 의 expected 로 넘긴다.
 * 가정(실제 자료로 확인 전): 지급이 끝난 줄은 자금계획에서 사라진다. 남아 있으면 아직 안 낸 것으로 본다.
 */
export function latePlanOutflows(plan: PlanItem[], asOf: string): ExpectedOut[] {
  const fri = thisWeekFriday(asOf);
  return plan.filter((p) => p.direction === "out" && p.date <= asOf).map((p) => ({
    id: `late:${p.id}`, date: fri, direction: "out" as const, amount: p.amount, source: "plan" as const, label: `${p.label} (예정일 지남)`, lateFrom: p.date,
  }));
}

export interface ExpectedOut extends CashEvent { lateFrom: string }
export interface ExpectedIn extends CashEvent { lateFrom?: string }
export interface InflowMismatch { tradeCode: string; tradeName: string; open: number[]; plan: { planId: string; date: string; amount: number }[] }

export function expectedInflows(inp: { plan: PlanItem[]; receivables: Receivables; asOf: string }): {
  events: ExpectedIn[]; inPlan: { id: string; planId: string }[]; notInPlan: string[]; mismatch: InflowMismatch[];
  ambiguous: { planId: string; ids: string[] }[];
  /** 날짜를 짐작한(자금계획에 없는) 미수 금액 합. */
  assumedTotal: number;
  undated: { tradeName: string; amount: number }[];
} {
  const { asOf } = inp;
  const fri = thisWeekFriday(asOf);
  const events: ExpectedIn[] = [];
  const inPlan: { id: string; planId: string }[] = [];
  const notInPlan: string[] = [];
  const mismatch: InflowMismatch[] = [];
  const ambiguous: { planId: string; ids: string[] }[] = [];
  const undated: { tradeName: string; amount: number }[] = [];
  const planIn = inp.plan.filter((p) => p.direction === "in").map((p) => { const o = planOrigin(p.remark, p.tradeCode); return { p, key: tradeKey(p.tradeCode), origin: o.ok ? o.date : null }; });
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
  const take = (o: Open, x: (typeof planIn)[number]) => { used.add(x.p.id); done.add(o.id); inPlan.push({ id: o.id, planId: x.p.id }); };
  // 1) 원전표(거래처코드·원전표일자)·금액. 같은 키 미수는 날짜·금액·거래처가 모두 같아 어느 쪽이든 결과가 같다.
  for (const o of opens) {
    const hit = o.key ? planIn.find((x) => !used.has(x.p.id) && x.origin === o.date && x.key === o.key && x.p.amount === o.amount) : undefined;
    if (hit) take(o, hit);
  }
  // 2) 원전표 없는 자금계획 입금: 거래처코드·금액이 같은 미수가 하나일 때만.
  for (const x of planIn) {
    if (used.has(x.p.id) || x.origin || !x.key) continue;
    const cands = opens.filter((o) => !done.has(o.id) && o.key === x.key && o.amount === x.p.amount);
    if (cands.length === 1) take(cands[0]!, x);
    else if (cands.length > 1) { used.add(x.p.id); cands.forEach((o) => done.add(o.id)); ambiguous.push({ planId: x.p.id, ids: cands.map((o) => o.id) }); }
  }

  const byTrade = new Map<string, InflowMismatch>();
  for (const o of opens) {
    if (done.has(o.id)) continue;
    const rest = o.key ? planIn.filter((x) => !used.has(x.p.id) && x.key === o.key) : [];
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
  const assumedTotal = events.filter((e) => e.source === "receivable").reduce((a, e) => a + e.amount, 0);
  return { events, inPlan, notInPlan, mismatch, ambiguous, assumedTotal, undated };
}
