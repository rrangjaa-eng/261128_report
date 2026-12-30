// 프로젝트 예산: 남은 예산, 그 지급 예정(예상 일정).
// 팀장 승인까지 끝난 프로젝트의 남은 예산은 예상 출금에 넣지 않는다(사용자 2026-12-04). 장부에 없는 지급 요청은 그대로 넣는다.
// 예산(사용자 결정 2026-12-04, 예전 프로그램 방식 + 실행가 큰 쪽): 실행가는 쓸 때마다 늘어(실제: 4일 새 10건 늘고 줄어든 건 0, 행사 전 프로젝트는 실행가 ÷ 견적 중앙값 13%)
//   앞으로 나갈 원가를 미리 보기에 모자라므로, 예산 = max(실행가, 사전견적 × 원가율).
//   - 행사가 지난 프로젝트도 같다. 팀장 승인(= 정산 끝)이 나면 남은 예산을 예상 출금에서 뺀다(사용자 2026-12-04).
//   - 사전견적 칸이 비었거나 못 읽으면 견적금액.
//   - 원가율 = 1 − 그 팀(장부 부서 코드) 목표 수익률(본인이 넣은 값) → 없으면 그 팀의 끝난 프로젝트 장부 원가 ÷ 장부 매출(3개 이상)
//     → 없으면 회사 전체 끝난 프로젝트 같은 비율 → 없으면 70%(예전 프로그램 기본값).
// 예상 지급은 확정 잔액에 더하지 않고 '예상'으로 따로 둔다(전망의 expected).
// 가정(옛 CEO_REPORT calc.py D-54 따름, 새 자료로 확인 전):
// - 쓴 돈 = 분개장 프로젝트 원가(공급가) + 프로젝트 코드가 붙은 판관비 + 대체 전 선급금. 요청 = 장부에 아직 없는 지급 요청 금액 ÷ 1.1(부가세 포함으로 보고 공급가로).
// - 옛 '집행계획(미요청)'은 새 수집에 자료가 없어 넣지 않는다.
// - 끝난 프로젝트 = 인트라넷 관리팀 승인(최종완료) 또는 대표이사 승인.
// - 장부에 아직 없는 지급 요청은 남은 예산에서 빠지므로(요청), 그 돈이 예상에서 사라지지 않게 따로 '요청분 예상 지급'으로 둔다:
//   금액은 요청 금액 그대로(부가세 포함), 날짜는 요청서의 지급예정일(없으면 지급요청일). 그날이 없으면 등록일 + 파트너의 실제 지급까지 걸린 날(paytiming.ts),
//   그것도 지났거나 모르면 기준일 다음 금요일(dateAssumed).
//   자금계획에 이미 있거나 본인이 체크해 확정 전망에 넣은 요청(covered)은 두 번 세지 않게 뺀다.
// - 지급 예정 = 남은 예산 × (1 + 그 프로젝트의 실제 매입 부가세 비율), 행사 달 뒤 2달째 달 마지막 금요일(BUDGET_PAY_MONTHS).
//   부가세 비율(사용자 결정 2026-11-30: 오차 줄이기) = 그 프로젝트 원가 전표에 같이 든 부가세대급금 ÷ 원가(코드로만).
//   인건비·면세 매입이 많으면 10%보다 작다. 그 프로젝트 원가가 없으면 회사 전체 비율, 그것도 없으면 10%. 그날이 기준일 이전·당일이면 기준일 다음 금요일부터
//   그달 남은 금요일에 나누고, 남은 금요일이 하나뿐이면 다음 달 끝까지 나눈다.
import type { JournalLine } from "./journal";
import { inGroup, isCost } from "./accounts";
import { noProjectCost, plValue } from "./profit";
import { groupByVoucher } from "./keys";
import { type Project, type ProjectResult, type ProjectResults } from "./projects";
import { VAT_RATE, netOfGross } from "./vat";
import type { CashEvent } from "./cashflow";

/** 남은 예산 예상 출금의 추정 종류(보고서 붙임 묶음 이름). 이 이름은 여기 한 곳에서만 정한다. */
export const BUDGET_CAT = "프로젝트 남은 예산";
/** 남은 예산의 식 글(budgetLeft·BudgetRow.spent 와 같은 뜻). 대표 보고 붙임·경영관리 보고·프로젝트 표가 이 글을 읽는다. */
export const BUDGET_LEFT_HOW = "예산 − 쓴 금액 − 장부에 없는 지급 요청", SPENT_HOW = "장부 원가 + 판관비로 넣은 비용 + 선급금";
import { addDays, addMonths, endOfMonth, monthOf, weekdayOf, mdSlash as md } from "./util";
import type { PayTiming } from "./paytiming";
import { payDayFrom, payFriday } from "./bizday";
import { thisWeekFriday } from "./inflow";
import { cnt, pct, pctPtT, pctT, wonT } from "./money";
import { howRows, type HowRow } from "./how";


const VAT = VAT_RATE;
const weekday = weekdayOf;
const lastFriday = (m: string) => { const e = endOfMonth(m); return addDays(e, -((weekday(e) - 5 + 7) % 7)); };

/** 프로젝트 코드별 실제 매입 부가세 비율(부가세대급금 ÷ 원가). 한 전표에 여러 프로젝트 원가가 있으면 원가 비율로 나눈다. */
export function projectVatRates(lines: JournalLine[]): { byCode: Map<string, number>; company: number | null } {
  const vouchers = groupByVoucher(lines);
  const cost = new Map<string, number>(), vat = new Map<string, number>();
  let allCost = 0, allVat = 0;
  for (const ls of vouchers.values()) {
    const cs = ls.filter((l) => !!l.projectCode && isCost(l.account, l.accountName));
    const c = cs.reduce((a, l) => a + plValue(l), 0);
    if (c <= 0) continue;
    const v = ls.filter((l) => inGroup(l.account, "vatReceivable")).reduce((a, l) => a + l.debit - l.credit, 0);
    allCost += c; allVat += v;
    for (const l of cs) {
      const k = l.projectCode!, share = plValue(l) / c;
      cost.set(k, (cost.get(k) ?? 0) + plValue(l));
      vat.set(k, (vat.get(k) ?? 0) + v * share);
    }
  }
  const clamp = (x: number) => Math.min(VAT, Math.max(0, x));
  const byCode = new Map<string, number>();
  for (const [k, c] of cost) if (c > 0) byCode.set(k, clamp((vat.get(k) ?? 0) / c));
  return { byCode, company: allCost > 0 ? clamp(allVat / allCost) : null };
}

/** 남은 예산은 행사 달에서 이만큼 뒤 달에 나간다(사용자 2026-12-24 「거의 2달 뒤가 맞다」).
 *  장부에서 세지 않는 까닭: 나간 원가 전체로 세면 행사 전·행사 달에 미리 낸 것(실제 금액의 약 4할)까지 섞여 짧아진다. 남은 예산은 그 뒤에 나갈 몫이다. */
export const BUDGET_PAY_MONTHS = 2;
/** 남은 예산 지급 예정일과 나눈 금액. 행사일을 모르면 빈 목록. 끝전은 마지막 날에. */
export function budgetDueDates(eventDate: string | null, amount: number, asOf: string): { date: string; amount: number }[] {
  if (!eventDate) return [];
  // 금요일이 공휴일이면 그 전 영업일(payFriday): 대량이체·대표 보고와 같은 날.
  const due = payFriday(lastFriday(addMonths(monthOf(eventDate), BUDGET_PAY_MONTHS)));
  if (due > asOf) return [{ date: due, amount }];
  // 기준일 뒤 출금일부터 그달 마지막 출금일까지(첫 출금일이 그달 마지막이면 다음 달 마지막까지). 출금일은 bizday payDayFrom 한 곳.
  const first = thisWeekFriday(asOf);
  let end = payFriday(lastFriday(monthOf(first)));
  if (end <= first) end = payFriday(lastFriday(addMonths(monthOf(first), 1)));
  const days: string[] = [];
  for (let d = first; d <= end; d = payDayFrom(addDays(d, 1))) days.push(d);
  const each = Math.floor(amount / days.length);
  // 나눈 몫이 0원인 날은 넣지 않는다(실제: 남은 예산 몇 원이 금요일 셋에 0원씩 잡혔음).
  return days.map((date, i) => ({ date, amount: i === days.length - 1 ? amount - each * (days.length - 1) : each })).filter((d) => d.amount > 0);
}

export const DEFAULT_COST_RATE = 0.7;
const MIN_TEAM_DONE = 3;
export interface CostRate { rate: number; from: "팀 목표" | "팀 실제" | "회사 실제" | "기본"; basis: string }

/** 프로젝트 원가율 고르기. goalRate: 장부 부서 코드 → 목표 수익률(%, 본인이 넣은 값, 없으면 null). 끝난 프로젝트 = 관리팀·대표 승인 또는 예전 인트라넷. */
export function costRates(res: ProjectResults, projects: Project[], goalRate?: (teamCode: string) => number | null): (r: Pick<ProjectResult, "teamCode">) => CostRate {
  const byCode = new Map(projects.map((p) => [p.code, p]));
  const team = new Map<string, { rev: number; cost: number; n: number }>();
  let rev = 0, cost = 0, n = 0;
  for (const r of res.projects) {
    const p = byCode.get(r.code);
    const done = p ? p.mgmtApproved || p.ceoApproved : !!r.old;
    const w = r.wholeToday;   // 자금 전망의 바탕: 오늘까지 장부(기준일 뒤 날짜로 미리 넣은 전표 빼고)
    if (!done || w.revenue <= 0 || noProjectCost(w.cost)) continue;
    rev += w.revenue; cost += w.cost; n++;
    if (r.teamCode) { const t = team.get(r.teamCode) ?? { rev: 0, cost: 0, n: 0 }; t.rev += w.revenue; t.cost += w.cost; t.n++; team.set(r.teamCode, t); }
  }
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return (r) => {
    const g = r.teamCode ? goalRate?.(r.teamCode) ?? null : null;
    if (g !== null) {   // goalRate 는 calc/targets.ts goalRateOf(쓸 수 있는 값만)
      const rate = clamp(1 - g / 100); return { rate, from: "팀 목표", basis: `원가율 ${pctT(rate)} = 1 − 이 팀 목표 수익률 ${pctPtT(g, 2)}` }; }
    const t = r.teamCode ? team.get(r.teamCode) : undefined;
    if (t && t.n >= MIN_TEAM_DONE) { const rate = clamp(t.cost / t.rev); return { rate, from: "팀 실제", basis: `원가율 ${pctT(rate)} = 이 팀 완료된 프로젝트 ${cnt(t.n)}개의 장부 원가 ÷ 장부 매출` }; }
    if (n > 0) { const rate = clamp(cost / rev); return { rate, from: "회사 실제", basis: `원가율 ${pctT(rate)} = 회사 전체 완료된 프로젝트 ${cnt(n)}개의 장부 원가 ÷ 장부 매출${r.teamCode ? `(이 팀은 완료된 프로젝트가 ${cnt(t?.n ?? 0)}개라 회사 전체)` : "(장부에 팀이 아직 없어 회사 전체)"}` }; }
    return { rate: DEFAULT_COST_RATE, from: "기본", basis: `원가율 70%(완료된 프로젝트 장부 자료가 없어 예전 프로그램 기본값)` };
  };
}

export interface BudgetRow {
  code: string; name: string; closed: boolean;
  /** 예산 = max(실행가, 사전견적 × 원가율). 둘 다 없으면 null. */
  budget: number | null;
  /** 인트라넷 실행가(원문). */
  exec: number | null;
  /** 사전견적 × 원가율(사전견적이 없으면 견적금액). 견적이 없으면 null. */
  est: number | null; estFrom: "사전견적" | "견적금액" | null; costRate: CostRate;
  /** 팀장 승인까지 끝남(남은 예산을 예상 출금에 넣지 않음). */
  leadDone: boolean;
  /** est 를 예산에 썼는지(사전견적·견적금액이 있을 때). */
  estUsed: boolean;
  /** 매출(견적) 가운데 원가로 나갈 비율 = 예산 ÷ 견적(1까지), 견적이 없으면 원가율. 정산이 끝났으면(팀장 승인·완료) 더 나갈 것이 없어 0. */
  costShare: number;
  spent: number; requested: number;
  /** 금액을 못 읽은 승인 전 요청 건수(0 = 없음). 있으면 남은 예산은 모름. */
  requestUnknown: number;
  /** 예산 − 쓴 돈 − 요청(`budgetLeft`). 예산이 없거나 금액 모르는 요청이 있으면 null. */
  remain: number | null;
  /** 실행가 − 쓴 돈 − 요청(결산·세금 남은 달 원가 「실행가」 기준에서 씀). 금액을 못 읽은 요청은 빼지 않은 값이고, 몇 건인지는 requestUnknown 으로 따로 알린다. */
  remainExec: number | null;
  /** 지급 예정 현금(남은 예산 × (1 + 부가세 비율)). 끝났거나 남은 예산이 0 이하·모르면 null. */
  cash: number | null;
  /** 쓴 부가세 비율과 근거. */
  vatRate: number; vatBasis: "project" | "company" | "default";
  due: { date: string; amount: number }[];
  /** 장부·자금계획에 아직 없는 지급 요청 금액 합(부가세 포함). 예상 지급에 따로 들어간다. */
  requestCash: number;
  reason: string;
}

/** 예산 = max(실행가, 사전견적 × 원가율)(사용자 2026-12-04). 둘 다 없으면 모름(null). 계산과 보고(report/derive.ts budgetOf)가 함께 쓰는 한 식. */
export const budgetOfParts = (exec: number | null, est: number | null): number | null =>
  exec === null && est === null ? null : Math.max(exec ?? 0, est ?? 0);

/** 남은 예산 = − 쓴 돈 − 요청. 예산이 없거나 금액을 못 읽은 요청이 있으면 모름(null). 계산(budgetOutlook)과 보고(report/derive.ts projectBudget)가 함께 쓰는 한 식. */
export const budgetLeft = (budget: number | null, spent: number, requested: number, requestUnknown: boolean): number | null =>
  requestUnknown || budget === null ? null : budget - spent - requested;

/** 남은 예산·결산 남은 원가에서 요청으로 빼거나 더할 금액(공급가). 미지급금·판관비로 이미 장부에 있는 요청(liab)은 쓴 금액에 들어 있어 뺀다.
 *  미리 넣은 원가 줄과 이어진 요청(ahead)은 쓴 금액이 기준일까지라 아직 없으므로 넣는다. */
export const requestedNet = (r: Pick<ProjectResult, "pending">): number =>
  Math.round(netOfGross(r.pending.items.reduce((a, q) => a + (q.liab ? 0 : q.amount), 0)));

export function budgetOutlook(res: ProjectResults, projects: Project[], asOf: string, opts: { covered?: Iterable<string>; vat?: { byCode: Map<string, number>; company: number | null }; timing?: PayTiming; goalRate?: (teamCode: string) => number | null } = {}): {
  projects: BudgetRow[]; events: CashEvent[]; undated: string[];
  /** 그 프로젝트 매출 가운데 원가로 나갈 비율(BudgetRow.costShare). 예전 인트라넷의 끝난 행사는 0, 그 밖에 인트라넷에 없는 코드·코드를 모르는 금액은 회사 원가율. 선수금에서 남겨 둘 몫(usable.ts)이 쓴다. */
  costShare: (code: string | null) => number;
  totals: { remain: number | null; remainUnknown: number; cash: number; requestCash: number };
} {
  const covered = new Set(opts.covered ?? []);
  const rateOf = costRates(res, projects, opts.goalRate);
  const byCode = new Map(projects.map((p) => [p.code, p]));
  const rows: BudgetRow[] = [];
  const events: CashEvent[] = [];
  const undated: string[] = [];
  for (const r of res.projects) {
    const p = byCode.get(r.code);
    if (!p) continue; // 인트라넷에 없는 코드는 예산을 모름
    // 끝난 프로젝트 = 관리팀 승인(인트라넷 '최종완료건') 또는 대표 승인. 실제 자료(2026-11-30): 관리팀 승인 55건의 원가 ÷ 실행가 99.8%라 남은 예산을 더 쓰지 않는다.
    const closed = p.mgmtApproved || p.ceoApproved;
    // 예산(실행가)은 프로젝트 전체 몫이므로 앞선 해에 쓴 원가도 쓴 돈에 넣는다(whole = 올해 + 작년 + 재작년).
    // 프로젝트 코드를 붙여 판관비로 넣은 비용도 이미 쓴 것이다(사용자 카드 2026-12-29).
    // 아직 원가로 대체되지 않은 선급금도 이미 쓴 돈이다(prepaid.ts, 대체되면 원가로 옮겨 한 번만 셈). 둘 다 오늘(asOf)까지 — 남은 예산은 앞으로 나갈 출금 예상이다.
    const spent = r.wholeToday.cost + r.sgaToday + r.prepaid.amount, requested = requestedNet(r);
    const amountUnknown = res.unknownRequests.get(r.code) ?? 0;
    const costRate = rateOf(r);
    const [base, estFrom] = p.pre !== null && p.pre > 0 ? [p.pre, "사전견적" as const] : p.quote !== null && p.quote > 0 && p.quoteFrom === "견적금액" ? [p.quote, "견적금액" as const] : [null, null];
    const est = base === null ? null : Math.round(base * costRate.rate);
    // 행사가 지난 프로젝트도 사전견적 × 원가율로 잡는다(행사 뒤 대금 지급이 있음). 정산이 끝나면(팀장 승인) 남은 예산을 뺀다(사용자 2026-12-04).
    const estUsed = est !== null;
    const budget = budgetOfParts(p.budget, est);
    const remain = budgetLeft(budget, spent, requested, amountUnknown > 0);
    const remainExec = budgetLeft(p.budget, spent, requested, false);
    const pv = opts.vat?.byCode.get(r.code);
    const vatBasis: BudgetRow["vatBasis"] = pv !== undefined ? "project" : opts.vat?.company != null ? "company" : "default";
    const vatRate = pv ?? opts.vat?.company ?? VAT;
    // 팀장 승인까지 끝난 프로젝트는 남은 예산을 예상 출금에 넣지 않는다(사용자 2026-12-04). 요청분은 그대로 넣는다.
    const leadDone = p.leadDone;
    const cash = !closed && !leadDone && remain !== null && remain > 0 ? Math.round(remain * (1 + vatRate)) : null;
    const due = cash === null ? [] : budgetDueDates(p.eventDate, cash, asOf);
    if (cash !== null && !due.length) undated.push(r.code);
    // 요청분: 끝난 프로젝트라도 요청한 돈은 나가야 하므로 넣는다.
    let requestCash = 0;
    const costShare = closed || leadDone ? 0 : base !== null && budget !== null ? Math.min(1, budget / base) : costRate.rate;
    for (const q of r.pending.items) {
      if (covered.has(q.id)) continue;
      requestCash += q.amount;
      const dated = q.date !== null && q.date > asOf;
      // 날짜: 요청서의 지급예정일(앞날) → 없으면 등록일 + 그 파트너의 실제 지급까지 걸린 날(중앙값, 2건 이상) → 회사 전체 중앙값 → 그날이 지났거나 모르면 다음 금요일.
      let date = dated ? q.date! : thisWeekFriday(asOf);
      let when = dated ? `요청서의 지급예정일 ${md(q.date!)}` : q.date !== null ? `요청서의 지급예정일 ${md(q.date)}이 지났는데 장부에 지급이 없어 다음 금요일` : "지급예정일이 없어 다음 금요일", took: HowRow | null = null;
      if (q.date === null && q.reg) {
        const h = opts.timing?.byPartner.get(q.partner), c = opts.timing?.company;
        const d = h ?? c ?? null;
        if (d) {
          const due = addDays(q.reg, d.days);
          took = ["지급까지 걸린 날", `${d.days}일`, `${h ? "이 파트너" : "회사 전체"} 요청이 등록 뒤 실제로 나가기까지, 장부 ${cnt(d.count)}건 중앙값`];
          if (due > asOf) { date = due; when = `지급예정일이 없어 등록일 ${md(q.reg)} + ${d.days}일`; }
          else when = `지급예정일이 없고, 등록일 ${md(q.reg)} + ${d.days}일이 이미 지나 다음 금요일`;
        }
      }
      const ev: CashEvent = { id: `req:${q.id}`, date, direction: "out", amount: q.amount, source: "payment", label: `[${r.code}] ${q.partner} 지급 요청(장부·자금계획에 없음)`, cat: "지급 요청(장부에 없음)", project: { code: r.code, name: p.name },
        how: howRows(["금액", q.amount, "인트라넷 지급요청서 금액 그대로(부가세 포함)"], ["넣은 까닭", "대표 승인 전이고, 이 프로젝트의 장부 원가·판관비·미지급금에 같은 금액 전표가 없음"],
          ["같은 금액이란", "요청 금액, ÷1.1(부가세 뺀 금액), 원천세 뗀 금액"], took, ["날짜", when]) };
      if (!dated) ev.dateAssumed = true;
      events.push(ev);
    }
    due.forEach((d, i) => events.push({ id: due.length > 1 ? `budget:${r.code}:${i + 1}` : `budget:${r.code}`, date: d.date, direction: "out", amount: d.amount, source: "budget", project: { code: r.code, name: p.name }, label: `[${r.code}] ${p.name} 남은 예산`, cat: BUDGET_CAT,
      how: howRows(est !== null && ["사전견적으로 낸 예산", est, `${estFrom} ${wonT(base!)} × ${costRate.basis}`], p.budget !== null && ["인트라넷 실행가", p.budget],
        ["= 예산", budget!, est === null ? "사전견적이 없어 실행가" : p.budget === null ? "실행가가 없어 사전견적 기준" : "둘 중 큰 금액"],
        ["− 장부 원가", r.wholeToday.cost], !!r.sgaToday && ["− 판관비로 넣은 비용", r.sgaToday, "이 프로젝트 코드가 붙은 판관비 전표"], !!r.prepaid.amount && ["− 선급금", r.prepaid.amount, "원가로 대체되기 전 금액"], ["− 장부에 없는 지급 요청", requested, "요청 금액 ÷ 1.1"], ["= 남은 예산", remain!],
        ["+ 부가세", cash! - remain!, `${pct(vatRate, 1)}, ${vatBasis === "project" ? "이 프로젝트 장부의 실제 매입 부가세 비율" : vatBasis === "company" ? "회사 전체 장부의 실제 비율" : "기본 10%"}`],
        ["= 예상 출금", cash!, due.length > 1 ? `${cnt(due.length)}번에 나눔` : undefined],
        ["날짜", `행사일${p.eventDate ? ` ${md(p.eventDate)}` : ""} 행사 뒤 ${cnt(BUDGET_PAY_MONTHS)}달째 달 마지막 금요일(지났으면 남은 금요일들)`]) }));
    const reason = amountUnknown ? "금액을 읽지 못한 지급 요청이 있어 남은 예산을 알 수 없습니다."
      : budget === null ? "사전견적·실행가가 없어 남은 예산을 알 수 없습니다."
      : closed ? "완료된 프로젝트라 지급 예정으로 잡지 않습니다."
      : leadDone ? "팀장 승인까지 완료된 프로젝트라 남은 예산을 지급 예정으로 잡지 않습니다."
      : remain !== null && remain <= 0 ? "남은 예산이 0이라 지급 예정으로 잡지 않습니다."
      : cash !== null && !due.length ? "행사일을 몰라 지급 날짜를 정하지 못했습니다." : "";
    rows.push({ code: r.code, name: p.name, closed, budget, exec: p.budget, est, estFrom, costRate, estUsed, costShare, leadDone, spent, requested, requestUnknown: amountUnknown, remain, remainExec, cash, vatRate, vatBasis, due, requestCash, reason });
  }
  const known = rows.filter((r) => r.remain !== null);
  const shares = new Map([...res.projects.filter((r) => r.old).map((r) => [r.code, 0] as const), ...rows.map((r) => [r.code, r.costShare] as const)]), company = rateOf({ teamCode: null }).rate;
  return {
    projects: rows, events, undated, costShare: (code) => (code === null ? undefined : shares.get(code)) ?? company,
    totals: { remain: known.length ? known.reduce((s, r) => s + r.remain!, 0) : null, remainUnknown: rows.length - known.length, cash: rows.reduce((s, r) => s + (r.cash ?? 0), 0), requestCash: rows.reduce((s, r) => s + r.requestCash, 0) },
  };
}
