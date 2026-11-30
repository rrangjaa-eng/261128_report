// 프로젝트 예산: 남은 예산, 그 지급 예정(예상 일정), 끝날 때 예상 원가.
// 예상 지급은 확정 잔액에 더하지 않고 '예상'으로 따로 둔다(전망의 expected).
// 가정(옛 CEO_REPORT calc.py D-54 따름, 새 자료로 확인 전):
// - 쓴 돈 = 분개장 프로젝트 원가(공급가). 요청 = 장부에 아직 없는 지급 요청 금액 ÷ 1.1(부가세 포함으로 보고 공급가로).
// - 옛 '집행계획(미요청)'은 새 수집에 자료가 없어 넣지 않는다.
// - 끝난 프로젝트 = 인트라넷 관리팀 승인(최종완료) 또는 대표이사 승인.
// - 장부에 아직 없는 지급 요청은 남은 예산에서 빠지므로(요청), 그 돈이 예상에서 사라지지 않게 따로 '요청분 예상 지급'으로 둔다:
//   금액은 요청 금액 그대로(부가세 포함), 날짜는 요청서의 지급예정일(없으면 지급요청일). 그날이 없으면 등록일 + 파트너의 실제 지급까지 걸린 날(paytiming.ts),
//   그것도 지났거나 모르면 기준일 다음 금요일(dateAssumed).
//   자금계획에 이미 있거나 본인이 체크해 확정 전망에 넣은 요청(covered)은 두 번 세지 않게 뺀다.
// - 지급 예정 = 남은 예산 × (1 + 그 프로젝트의 실제 매입 부가세 비율), 행사일 다음 달 마지막 금요일.
//   부가세 비율(사용자 결정 2026-11-30: 오차 줄이기) = 그 프로젝트 원가 전표에 같이 든 부가세대급금 ÷ 원가(코드로만).
//   인건비·면세 매입이 많으면 10%보다 작다. 그 프로젝트 원가가 없으면 회사 전체 비율, 그것도 없으면 10%. 그날이 기준일 이전·당일이면 기준일 다음 금요일부터
//   그달 남은 금요일에 나누고, 남은 금요일이 하나뿐이면 다음 달 끝까지 나눈다.
import { projectCode, type JournalLine } from "./journal";
import { inGroup, isCost } from "./accounts";
import { voucherKey } from "./keys";
import type { Project, ProjectResults } from "./projects";
import type { CashEvent } from "./cashflow";
import { addDays, addMonths, endOfMonth, monthOf } from "./util";
import type { PayTiming } from "./paytiming";

const md = (d: string) => `${+d.slice(4, 6)}/${+d.slice(6, 8)}`;

const VAT = 0.1;
const weekday = (d: string) => new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).getUTCDay();
const lastFriday = (m: string) => { const e = endOfMonth(m); return addDays(e, -((weekday(e) - 5 + 7) % 7)); };
const nextFriday = (d: string) => addDays(d, ((5 - weekday(d) + 7) % 7) || 7);

/** 프로젝트 코드별 실제 매입 부가세 비율(부가세대급금 ÷ 원가). 한 전표에 여러 프로젝트 원가가 있으면 원가 비율로 나눈다. */
export function projectVatRates(lines: JournalLine[]): { byCode: Map<string, number>; company: number | null } {
  const vouchers = new Map<string, JournalLine[]>();
  for (const l of lines) { const k = voucherKey(l); (vouchers.get(k) ?? vouchers.set(k, []).get(k)!).push(l); }
  const cost = new Map<string, number>(), vat = new Map<string, number>();
  let allCost = 0, allVat = 0;
  for (const ls of vouchers.values()) {
    const cs = ls.filter((l) => !!l.projectCode && isCost(l.account, l.accountName));
    const c = cs.reduce((a, l) => a + l.debit - l.credit, 0);
    if (c <= 0) continue;
    const v = ls.filter((l) => inGroup(l.account, "vatReceivable")).reduce((a, l) => a + l.debit - l.credit, 0);
    allCost += c; allVat += v;
    for (const l of cs) {
      const k = l.projectCode!, share = (l.debit - l.credit) / c;
      cost.set(k, (cost.get(k) ?? 0) + (l.debit - l.credit));
      vat.set(k, (vat.get(k) ?? 0) + v * share);
    }
  }
  const clamp = (x: number) => Math.min(VAT, Math.max(0, x));
  const byCode = new Map<string, number>();
  for (const [k, c] of cost) if (c > 0) byCode.set(k, clamp((vat.get(k) ?? 0) / c));
  return { byCode, company: allCost > 0 ? clamp(allVat / allCost) : null };
}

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
  // 나눈 몫이 0원인 날은 넣지 않는다(실제: 남은 예산 몇 원이 금요일 셋에 0원씩 잡혔음).
  return days.map((date, i) => ({ date, amount: i === days.length - 1 ? amount - each * (days.length - 1) : each })).filter((d) => d.amount > 0);
}

export interface BudgetRow {
  code: string; name: string; closed: boolean;
  budget: number | null; spent: number; requested: number;
  /** 실행가 − 쓴 돈 − 요청. 실행가가 없거나 금액 모르는 요청이 있으면 null. */
  remain: number | null;
  /** 지급 예정 현금(남은 예산 × (1 + 부가세 비율)). 끝났거나 남은 예산이 0 이하·모르면 null. */
  cash: number | null;
  /** 쓴 부가세 비율과 근거. */
  vatRate: number; vatBasis: "project" | "company" | "default";
  due: { date: string; amount: number }[];
  /** 장부·자금계획에 아직 없는 지급 요청 금액 합(부가세 포함). 예상 지급에 따로 들어간다. */
  requestCash: number;
  /** 끝날 때 예상 원가: 끝난 것 = 쓴 돈+요청, 진행 중 = max(쓴 돈+요청, 실행가). 금액 모르는 요청이 있으면 null. */
  costEnd: number | null;
  reason: string;
}

export function budgetOutlook(res: ProjectResults, projects: Project[], asOf: string, opts: { covered?: Iterable<string>; vat?: { byCode: Map<string, number>; company: number | null }; timing?: PayTiming } = {}): {
  projects: BudgetRow[]; events: CashEvent[]; undated: string[];
  totals: { remain: number | null; remainUnknown: number; cash: number; requestCash: number };
} {
  const covered = new Set(opts.covered ?? []);
  const byCode = new Map(projects.map((p) => [p.code, p]));
  const unknown = new Set(res.unreadablePayments.map((u) => projectCode(u.row.행사명)).filter((c): c is string => !!c));
  const rows: BudgetRow[] = [];
  const events: CashEvent[] = [];
  const undated: string[] = [];
  for (const r of res.projects) {
    const p = byCode.get(r.code);
    if (!p) continue; // 인트라넷에 없는 코드는 예산을 모름
    // 끝난 프로젝트 = 관리팀 승인(인트라넷 '최종완료건') 또는 대표 승인. 실제 자료(2026-11-30): 관리팀 승인 55건의 원가 ÷ 실행가 99.8%라 남은 예산을 더 쓰지 않는다.
    const closed = p.mgmtApproved || p.ceoApproved;
    // 예산(실행가)은 프로젝트 전체 몫이므로 작년에 쓴 원가도 쓴 돈에 넣는다(whole = 올해 + 작년).
    const spent = r.whole.cost, requested = Math.round(r.pending.amount / (1 + VAT));
    const committed = spent + requested;
    const amountUnknown = unknown.has(r.code);
    const remain = amountUnknown || p.budget === null ? null : p.budget - committed;
    const costEnd = amountUnknown ? null : closed || p.budget === null ? committed : Math.max(committed, p.budget);
    const pv = opts.vat?.byCode.get(r.code);
    const vatBasis: BudgetRow["vatBasis"] = pv !== undefined ? "project" : opts.vat?.company != null ? "company" : "default";
    const vatRate = pv ?? opts.vat?.company ?? VAT;
    const cash = !closed && remain !== null && remain > 0 ? Math.round(remain * (1 + vatRate)) : null;
    const due = cash === null ? [] : budgetDueDates(p.eventDate, cash, asOf);
    if (cash !== null && !due.length) undated.push(r.code);
    // 요청분: 끝난 프로젝트라도 요청한 돈은 나가야 하므로 넣는다.
    let requestCash = 0;
    for (const q of r.pending.items) {
      if (covered.has(q.id)) continue;
      requestCash += q.amount;
      const dated = q.date !== null && q.date > asOf;
      // 날짜: 요청서의 지급예정일(앞날) → 없으면 등록일 + 그 파트너의 실제 지급까지 걸린 날(중앙값, 2건 이상) → 회사 전체 중앙값 → 그날이 지났거나 모르면 다음 금요일.
      let date = dated ? q.date! : nextFriday(asOf);
      let when = dated ? `요청서의 지급예정일 ${md(q.date!)}.` : q.date !== null ? `요청서의 지급예정일 ${md(q.date)}이 지났는데 장부에 지급이 없어 다음 금요일.` : "지급예정일이 없어 다음 금요일.";
      if (q.date === null && q.reg) {
        const h = opts.timing?.byPartner.get(q.partner), c = opts.timing?.company;
        const d = h ?? c ?? null;
        if (d) {
          const due = addDays(q.reg, d.days);
          const base = h ? `이 파트너의 요청이 등록 뒤 실제로 나가기까지 걸린 날(장부, ${h.count}건 중앙값) ${h.days}일` : `회사 전체 요청이 등록 뒤 실제로 나가기까지 걸린 날(장부, ${c!.count}건 중앙값) ${c!.days}일`;
          if (due > asOf) { date = due; when = `지급예정일이 없어 등록일 ${md(q.reg)} + ${base}.`; }
          else when = `지급예정일이 없고 등록일 ${md(q.reg)} + ${base}이 이미 지나 다음 금요일.`;
        }
      }
      const ev: CashEvent = { id: `req:${q.id}`, date, direction: "out", amount: q.amount, source: "payment", label: `[${r.code}] ${q.partner} 지급 요청(장부·자금계획에 없음)`, cat: "지급 요청(장부에 없음)",
        how: `금액: 인트라넷 지급요청서 금액 그대로(부가세 포함). 이 프로젝트 장부 원가에 같은 금액(÷1.1·원천세 뗀 금액 포함) 줄이 없고 대표 승인 전. 날짜: ${when}` };
      if (!dated) ev.dateAssumed = true;
      events.push(ev);
    }
    const wonS = (v: number) => Math.round(v).toLocaleString("ko-KR");
    due.forEach((d, i) => events.push({ id: due.length > 1 ? `budget:${r.code}:${i + 1}` : `budget:${r.code}`, date: d.date, direction: "out", amount: d.amount, source: "budget", label: `[${r.code}] ${p.name} 남은 예산`, cat: "프로젝트 남은 예산",
      how: `인트라넷 실행가 ${wonS(p.budget!)}원 − 장부 원가 ${wonS(spent)}원 − 장부에 없는 지급 요청 ${wonS(requested)}원(÷1.1) = 남은 예산 ${wonS(remain!)}원. 부가세 ${(vatRate * 100).toFixed(1)}%(${vatBasis === "project" ? "이 프로젝트 장부의 실제 매입 부가세 비율" : vatBasis === "company" ? "회사 전체 장부의 실제 비율" : "기본 10%"})를 더해 ${wonS(cash!)}원${due.length > 1 ? `, ${due.length}번에 나눔` : ""}. 날짜: 행사일${p.eventDate ? ` ${md(p.eventDate)}` : ""} 다음 달 마지막 금요일(지났으면 남은 금요일들).` }));
    const reason = amountUnknown ? "금액을 읽지 못한 지급 요청이 있어 남은 예산을 모릅니다."
      : p.budget === null ? "실행가가 없어 남은 예산을 모릅니다."
      : closed ? "끝난 프로젝트라 지급 예정으로 잡지 않습니다."
      : remain !== null && remain <= 0 ? "예산을 다 썼거나 넘었습니다."
      : cash !== null && !due.length ? "행사일을 몰라 지급 날짜를 정하지 못했습니다." : "";
    rows.push({ code: r.code, name: p.name, closed, budget: p.budget, spent, requested, remain, cash, vatRate, vatBasis, due, requestCash, costEnd, reason });
  }
  const known = rows.filter((r) => r.remain !== null);
  return {
    projects: rows, events, undated,
    totals: { remain: known.length ? known.reduce((s, r) => s + r.remain!, 0) : null, remainUnknown: rows.length - known.length, cash: rows.reduce((s, r) => s + (r.cash ?? 0), 0), requestCash: rows.reduce((s, r) => s + r.requestCash, 0) },
  };
}
