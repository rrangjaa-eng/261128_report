// 프로젝트: 계획(인트라넷 견적금액·실행가·수익률) 대 실제(분개장 nm_project 코드의 매출·원가).
// 지급 요청 중 아직 장부에 없는 것은 예정 비용으로 따로 적고, 확정 원가와 더하지 않는다.
import { parseLooseAmount, parsePercent, isBlank } from "./money";
import { isRevenue, isCost } from "./accounts";
import { normDate, projectCode, type JournalLine, type RawRow, type Unreadable } from "./journal";
import { daysBetween, lineId } from "./util";
import { buildTradeIndex, resolveTrade } from "./trades";
import { tradeKey } from "./keys";
import type { CheckResult } from "./checks";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const EPS = 1e-6;

export interface Project {
  code: string; name: string; client: string; dept: string; team: string;
  eventDate: string | null;
  /** 계산서 칸: 비었거나 0 이면 미발행으로 봄. 글자(예: '발행')면 발행으로 봄(가정, 실제 값 모양 확인 전). */
  invoicedRaw: string;
  quote: number | null; quoteFrom: "견적금액" | "사전견적" | null;
  budget: number | null; planRate: number | null;
  ceoApproved: boolean;
  /** 값이 적혀 있는데 못 읽은 칸. */
  warnings: string[];
}

/** 인트라넷 프로젝트 원문 → 프로젝트. 행사명 맨 앞 [코드]가 없으면 unreadable. 견적금액이 비거나 0 이면 사전견적. */
export function parseProjects(rows: RawRow[]): { items: Project[]; unreadable: Unreadable[] } {
  const items: Project[] = [];
  const unreadable: Unreadable[] = [];
  for (const r of rows) {
    const code = projectCode(r.행사명);
    if (!code) { unreadable.push({ row: r, reason: `행사명에 [코드]가 없음: ${str(r.행사명)}` }); continue; }
    const warnings: string[] = [];
    const read = (k: string) => {
      const n = parseLooseAmount(r[k]);
      if (n === null && !isBlank(r[k])) warnings.push(`${k}을 읽을 수 없음: ${str(r[k])}`);
      return n;
    };
    const q = read("견적금액"), pre = read("사전견적"), budget = read("실행가");
    const planRate = parsePercent(r.수익률);
    if (planRate === null && !isBlank(r.수익률)) warnings.push(`수익률을 읽을 수 없음: ${str(r.수익률)}`);
    // 견적금액이 비었거나 0 일 때만 사전견적. 적혀 있는데 못 읽으면 바꾸지 않고 모름.
    const qBlank = isBlank(r.견적금액) || q === 0;
    const [quote, quoteFrom] = q !== null && q !== 0 ? [q, "견적금액" as const] : qBlank && pre !== null ? [pre, "사전견적" as const] : [null, null];
    items.push({
      code, name: str(r.행사명).replace(/^\s*\[[^\]]*\]\s*/, ""), client: str(r.클라이언트), dept: str(r.국), team: str(r.팀),
      eventDate: normDate(r.행사일), invoicedRaw: str(r.계산서),
      quote, quoteFrom, budget, planRate,
      ceoApproved: !isBlank(r.대표이사), warnings,
    });
  }
  return { items, unreadable };
}

export interface ProjectResult {
  code: string; name: string; team: string; inIntranet: boolean;
  revenue: number; cost: number; profit: number; rate: number | null;
  plan: { quote: number | null; budget: number | null; profit: number | null; rate: number | null };
  /** 확정 원가 ÷ 실행가. 실행가를 모르면 null. */
  budgetUse: number | null;
  pending: { amount: number; ids: string[] };
  /** 장부 원가 줄 후보가 둘 이상이라 장부에 있는지 정하지 못한 요청(확인 필요). 예정 비용에 넣지 않음. */
  ambiguous: string[];
  evidence: { revenue: string[]; cost: string[] };
}

export interface ProjectResults {
  projects: ProjectResult[];
  unassigned: { revenue: number; cost: number; evidence: string[] };
  totals: { revenue: number; cost: number };
  unassignedShare: { revenue: number | null; cost: number | null };
  unreadablePayments: Unreadable[];
  check: CheckResult;
}

/**
 * asOf(포함)까지 분개장 줄로 프로젝트별 확정 매출(매출 계정)·원가(accounts.ts isCost). 판관비는 프로젝트 원가가 아님.
 * 지급 요청이 이미 장부에 있는지: 파트너 이름으로 분개장 이름→거래처코드 표에서 코드를 찾고(여럿이면 확인 필요), 같은 프로젝트의 원가 줄 중 그 코드이고 금액이 요청액 또는 요청액÷1.1(부가세 뺌, 반올림)과 같은 줄.
 * 장부 줄 하나는 요청 하나에만 맞춘다. 후보가 둘 이상이면 맞추지 않고 ambiguous(확인 필요). 점검 6: 프로젝트 원가 합 + 미지정 = 전사 원가(따로 셈).
 */
export function projectResults(lines: JournalLine[], projects: Project[], payments: RawRow[], asOf: string): ProjectResults {
  const intranet = new Map(projects.map((p) => [p.code, p]));
  const by = new Map<string, ProjectResult>();
  const get = (code: string) => {
    let r = by.get(code);
    if (!r) {
      const p = intranet.get(code);
      r = { code, name: p?.name ?? "", team: p?.team ?? "", inIntranet: !!p, revenue: 0, cost: 0, profit: 0, rate: null,
        plan: { quote: null, budget: null, profit: null, rate: null }, budgetUse: null, pending: { amount: 0, ids: [] }, ambiguous: [], evidence: { revenue: [], cost: [] } };
      by.set(code, r);
    }
    return r;
  };
  for (const p of projects) get(p.code);
  const unassigned = { revenue: 0, cost: 0, evidence: [] as string[] };
  const costLines = new Map<string, JournalLine[]>();
  for (const l of lines) {
    if (l.date > asOf) continue;
    const rev = isRevenue(l.account), cost = !rev && isCost(l.account, l.accountName);
    if (!rev && !cost) continue;
    if (!l.projectCode) {
      if (rev) unassigned.revenue += l.credit - l.debit; else unassigned.cost += l.debit - l.credit;
      unassigned.evidence.push(lineId(l));
      continue;
    }
    const r = get(l.projectCode);
    if (rev) { r.revenue += l.credit - l.debit; r.evidence.revenue.push(lineId(l)); }
    else {
      r.cost += l.debit - l.credit; r.evidence.cost.push(lineId(l));
      (costLines.get(l.projectCode) ?? costLines.set(l.projectCode, []).get(l.projectCode)!).push(l);
    }
  }

  const unreadablePayments: Unreadable[] = [];
  const used = new Set<JournalLine>(), reserved = new Set<JournalLine>();
  const idx = buildTradeIndex(lines);
  for (const pay of payments) {
    const code = projectCode(pay.행사명);
    if (!code) continue;
    const amt = parseLooseAmount(pay.금액);
    if (amt === null) { unreadablePayments.push({ row: pay, reason: `금액을 읽을 수 없음: ${str(pay.금액)}` }); continue; }
    const net = Math.round(amt / 1.1);
    const r = get(code);
    const t = resolveTrade(idx, str(pay.파트너));
    if (t.status === "ambiguous") { r.ambiguous.push(`pay:${str(pay.번호)}`); continue; }
    // 장부·자금계획에 없는 이름 = 장부에 아직 없는 거래처 → 장부에 없는 요청.
    const cands = t.status === "ok" ? (costLines.get(code) ?? []).filter((l) => !used.has(l) && tradeKey(l.tradeCode) === t.code && (l.debit === amt || l.debit === net)) : [];
    // 후보가 여럿이거나, 앞서 정하지 못한 요청의 후보와 겹치면 확인 필요(후보는 따로 잡아 둠).
    if (cands.length > 1 || cands.some((l) => reserved.has(l))) { r.ambiguous.push(`pay:${str(pay.번호)}`); cands.forEach((l) => reserved.add(l)); continue; }
    if (cands.length === 1) { used.add(cands[0]!); continue; }
    r.pending.amount += amt; r.pending.ids.push(`pay:${str(pay.번호)}`);
  }

  for (const r of by.values()) {
    r.revenue += 0; r.cost += 0;
    r.profit = r.revenue - r.cost + 0;
    r.rate = Math.abs(r.revenue) > EPS ? r.profit / r.revenue : null;
    const p = intranet.get(r.code);
    if (p) {
      const profit = p.quote !== null && p.budget !== null ? p.quote - p.budget : null;
      r.plan = { quote: p.quote, budget: p.budget, profit, rate: profit !== null && p.quote ? profit / p.quote : null };
      r.budgetUse = p.budget ? r.cost / p.budget : null;
    }
  }

  const totals = { revenue: 0, cost: 0 };
  for (const l of lines) {
    if (l.date > asOf) continue;
    if (isRevenue(l.account)) totals.revenue += l.credit - l.debit;
    else if (isCost(l.account, l.accountName)) totals.cost += l.debit - l.credit;
  }
  const list = [...by.values()].sort((a, b) => b.revenue - a.revenue || a.code.localeCompare(b.code));
  const sumCost = list.reduce((s, r) => s + r.cost, 0) + unassigned.cost;
  const sumRev = list.reduce((s, r) => s + r.revenue, 0) + unassigned.revenue;
  const ok = Math.abs(sumCost - totals.cost) < EPS && Math.abs(sumRev - totals.revenue) < EPS;
  const check: CheckResult = {
    id: "project-cost", title: "프로젝트별 원가·매출 합", status: ok ? "ok" : "fail",
    detail: ok ? `프로젝트 ${list.length}개 합과 미지정을 더하면 전사 원가·매출과 같습니다.` : `프로젝트 합 + 미지정(원가 ${sumCost}, 매출 ${sumRev})이 전사(원가 ${totals.cost}, 매출 ${totals.revenue})와 다릅니다.`,
  };
  return {
    projects: list, unassigned, totals, unreadablePayments, check,
    unassignedShare: {
      revenue: Math.abs(totals.revenue) > EPS ? unassigned.revenue / totals.revenue : null,
      cost: Math.abs(totals.cost) > EPS ? unassigned.cost / totals.cost : null,
    },
  };
}

/** 행사일이 asOf 전인데 계산서 칸이 비었거나 0 인 프로젝트. 오래된 것부터. */
export function uninvoiced(projects: Project[], asOf: string): { code: string; name: string; eventDate: string; days: number }[] {
  return projects
    .filter((p) => p.eventDate !== null && p.eventDate < asOf && (p.invoicedRaw === "" || parseLooseAmount(p.invoicedRaw) === 0))
    .map((p) => ({ code: p.code, name: p.name, eventDate: p.eventDate!, days: daysBetween(p.eventDate!, asOf) }))
    .sort((a, b) => b.days - a.days);
}
