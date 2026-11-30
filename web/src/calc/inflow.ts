// 들어올 돈 예상(확정 잔액에 넣지 않고 '예상'으로 따로). 사용자 결정(옛 CEO_REPORT, 2026-11-12·11-16)을 새 자료에 맞춤.
// - 자금계획 입금은 그대로 확정 일정(cashflow). 예정일이 지났는데 아직 남은 입금은 이번 주 금요일 '예상 입금'으로 옮긴다.
// - 외상매출금 남은 매출은 입금예정일 자료(전자세금계산서)를 새로 모으지 않아, 매출 전표일 + 60일을 예상 입금일로 짐작한다.
//   그날이 지났으면 이번 주 금요일 예상 입금으로. 날짜 모르는 작년 잔액은 날짜 없음 목록.
// - 같은 건은 한 번만: 자금계획 입금과 거래처 이름(normName)·금액이 같은 미수는 자금계획 쪽만 센다.
//   (옛 규칙은 거래처·계산서 작성일로 맞췄으나 자금계획 목록에 작성일 칸이 없어 금액으로 맞춤.)
// - 정기예금 만기 해제는 예적금 자료를 모으지 않아 넣지 않는다.
import type { CashEvent, PlanItem } from "./cashflow";
import type { Receivables } from "./receivables";
import { addDays, normName } from "./util";

const AR_DAYS = 60;
const weekday = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay();
/** 기준일 다음 날부터 첫 금요일. */
export const thisWeekFriday = (asOf: string) => addDays(asOf, ((5 - weekday(asOf) + 7) % 7) || 7);

export interface ExpectedIn extends CashEvent { lateFrom?: string }

export function expectedInflows(inp: { plan: PlanItem[]; receivables: Receivables; asOf: string }): {
  events: ExpectedIn[]; inPlan: { id: string; planId: string }[]; undated: { tradeName: string; amount: number }[];
} {
  const { asOf } = inp;
  const fri = thisWeekFriday(asOf);
  const events: ExpectedIn[] = [];
  const inPlan: { id: string; planId: string }[] = [];
  const undated: { tradeName: string; amount: number }[] = [];
  const planIn = inp.plan.filter((p) => p.direction === "in");
  const used = new Set<string>();

  for (const p of planIn) if (p.date <= asOf) {
    events.push({ id: `late:${p.id}`, date: fri, direction: "in", amount: p.amount, source: "plan", label: `${p.label} (예정일 지남)`, lateFrom: p.date });
  }
  for (const t of inp.receivables.trades) {
    t.open.forEach((o, i) => {
      if (o.amount <= 0) return;
      if (!o.date) { undated.push({ tradeName: t.tradeName, amount: o.amount }); return; }
      const id = `ar:${t.tradeCode}:${i}`;
      const hit = planIn.find((p) => !used.has(p.id) && p.amount === o.amount && normName(p.tradeName) === normName(t.tradeName));
      if (hit) { used.add(hit.id); inPlan.push({ id, planId: hit.id }); return; }
      const due = addDays(o.date, AR_DAYS);
      const ev: ExpectedIn = { id, date: due > asOf ? due : fri, direction: "in", amount: o.amount, source: "receivable", label: `${t.tradeName} 미수(매출 ${o.date})`, dateAssumed: true };
      if (due <= asOf) ev.lateFrom = due;
      events.push(ev);
    });
  }
  return { events, inPlan, undated };
}
