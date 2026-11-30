// 프로젝트 예산: 남은 예산, 그 지급 예정(예상 일정), 끝날 때 예상 원가.
// 예상 지급은 확정 잔액에 더하지 않고 '예상'으로 따로 둔다(전망의 expected).
// 가정(옛 CEO_REPORT calc.py D-54 따름, 새 자료로 확인 전):
// - 쓴 돈 = 분개장 프로젝트 원가(공급가). 요청 = 장부에 아직 없는 지급 요청 금액 ÷ 1.1(부가세 포함으로 보고 공급가로).
// - 옛 '집행계획(미요청)'은 새 수집에 자료가 없어 넣지 않는다.
// - 끝난 프로젝트 = 인트라넷 대표이사 칸이 채워짐(대표이사 승인 = 결산 끝).
// - 지급 예정 = 남은 예산 × 1.1, 행사일 다음 달 마지막 금요일. 그날이 기준일 이전·당일이면 기준일 다음 금요일부터
//   그달 남은 금요일에 나누고, 남은 금요일이 하나뿐이면 다음 달 끝까지 나눈다.
import { projectCode } from "./journal";
import type { Project, ProjectResults } from "./projects";
import type { CashEvent } from "./cashflow";
import { addDays, addMonths, endOfMonth, monthOf } from "./util";

const VAT = 0.1;
const weekday = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay();
const lastFriday = (m: string) => { const e = endOfMonth(m); return addDays(e, -((weekday(e) - 5 + 7) % 7)); };
const nextFriday = (d: string) => addDays(d, ((5 - weekday(d) + 7) % 7) || 7);

/** 남은 예산 지급 예정일과 나눈 금액. 행사일을 모르면 빈 목록. 끝전은 마지막 날에. */
export function budgetDueDates(eventDate: string | null, amount: number, asOf: string): { date: string; amount: number }[] {
  if (!eventDate) return [];
  const due = lastFriday(addMonths(monthOf(eventDate), 1));
  if (due > asOf) return [{ date: due, amount }];
  const first = nextFriday(asOf);
  let end = lastFriday(monthOf(first));
  if (end <= first) end = lastFriday(addMonths(monthOf(first), 1));
  const days: string[] = [];
  for (let d = first; d <= end; d = addDays(d, 7)) days.push(d);
  const each = Math.floor(amount / days.length);
  return days.map((date, i) => ({ date, amount: i === days.length - 1 ? amount - each * (days.length - 1) : each }));
}

export interface BudgetRow {
  code: string; name: string; closed: boolean;
  budget: number | null; spent: number; requested: number;
  /** 실행가 − 쓴 돈 − 요청. 실행가가 없거나 금액 모르는 요청이 있으면 null. */
  remain: number | null;
  /** 지급 예정 현금(남은 예산 × 1.1). 끝났거나 남은 예산이 0 이하·모르면 null. */
  cash: number | null;
  due: { date: string; amount: number }[];
  /** 끝날 때 예상 원가: 끝난 것 = 쓴 돈+요청, 진행 중 = max(쓴 돈+요청, 실행가). 금액 모르는 요청이 있으면 null. */
  costEnd: number | null;
  reason: string;
}

export function budgetOutlook(res: ProjectResults, projects: Project[], asOf: string): {
  projects: BudgetRow[]; events: CashEvent[]; undated: string[];
  totals: { remain: number | null; remainUnknown: number; cash: number };
} {
  const byCode = new Map(projects.map((p) => [p.code, p]));
  const unknown = new Set(res.unreadablePayments.map((u) => projectCode(u.row.행사명)).filter((c): c is string => !!c));
  const rows: BudgetRow[] = [];
  const events: CashEvent[] = [];
  const undated: string[] = [];
  for (const r of res.projects) {
    const p = byCode.get(r.code);
    if (!p) continue; // 인트라넷에 없는 코드는 예산을 모름
    const closed = p.ceoApproved;
    const spent = r.cost, requested = Math.round(r.pending.amount / (1 + VAT));
    const committed = spent + requested;
    const amountUnknown = unknown.has(r.code);
    const remain = amountUnknown || p.budget === null ? null : p.budget - committed;
    const costEnd = amountUnknown ? null : closed || p.budget === null ? committed : Math.max(committed, p.budget);
    const cash = !closed && remain !== null && remain > 0 ? Math.round(remain * (1 + VAT)) : null;
    const due = cash === null ? [] : budgetDueDates(p.eventDate, cash, asOf);
    if (cash !== null && !due.length) undated.push(r.code);
    due.forEach((d, i) => events.push({ id: due.length > 1 ? `budget:${r.code}:${i + 1}` : `budget:${r.code}`, date: d.date, direction: "out", amount: d.amount, source: "budget", label: `[${r.code}] ${p.name} 남은 예산` }));
    const reason = amountUnknown ? "금액을 읽지 못한 지급 요청이 있어 남은 예산을 모릅니다."
      : p.budget === null ? "실행가가 없어 남은 예산을 모릅니다."
      : closed ? "끝난 프로젝트라 지급 예정으로 잡지 않습니다."
      : remain !== null && remain <= 0 ? "예산을 다 썼거나 넘었습니다."
      : cash !== null && !due.length ? "행사일을 몰라 지급 날짜를 정하지 못했습니다." : "";
    rows.push({ code: r.code, name: p.name, closed, budget: p.budget, spent, requested, remain, cash, due, costEnd, reason });
  }
  const known = rows.filter((r) => r.remain !== null);
  return {
    projects: rows, events, undated,
    totals: { remain: known.length ? known.reduce((s, r) => s + r.remain!, 0) : null, remainUnknown: rows.length - known.length, cash: rows.reduce((s, r) => s + (r.cash ?? 0), 0) },
  };
}
