// 프로젝트 수익 비교: 인트라넷 ↔ 장부 (사용자 2026-12-02: 단순하게).
// 인트라넷은 견적 대비 실행가, 장부는 매출 대비 장부 원가로 각각 셈해 나란히 견준다.
// 실행가·지급요청은 앞으로 나갈 출금을 어림하는 용도일 뿐이라, 지급요청을 장부 원가 줄과 이어 「누락」「손해」로 판정하지 않는다.
// 차이 = 장부 이익 − 인트라넷 이익 = (장부 매출 − 견적) + (실행가 − 장부 원가). 두 줄을 더하면 차이와 원 단위로 같다.
// 프로젝트는 코드로만 잇는다(projects.ts 결과를 그대로 씀). 이름으로 짐작하지 않는다.
import type { ProjectResults } from "./projects";

export type GapCause = "revenue_more" | "revenue_less" | "cost_less" | "cost_more";

/** 차이를 이루는 두 가지(매출 쪽·원가 쪽). 순서 = 표의 줄 순서. 판정·할 일은 붙이지 않는다. */
export const GAP_CAUSES: { key: GapCause; name: string }[] = [
  { key: "revenue_more", name: "장부 매출이 견적보다 많음" },
  { key: "revenue_less", name: "장부 매출이 견적보다 적음" },
  { key: "cost_less", name: "장부 원가가 실행가보다 적음" },
  { key: "cost_more", name: "장부 원가가 실행가보다 많음" },
];

export interface GapRow {
  code: string; name: string;
  quote: number; budget: number;
  /** 장부 매출·원가(작년 몫 포함, 작년 분개장이 없으면 올해만). */
  revenue: number; cost: number;
  iProfit: number; bProfit: number; diff: number;
  parts: { key: GapCause; amount: number }[];
  closed: boolean;
}

export interface ProfitGap {
  rows: GapRow[];
  /** 견주지 못한 프로젝트: 인트라넷 견적이 없거나 인트라넷 목록에 없음. */
  uncompared: { code: string; name: string; reason: string }[];
  /** 프로젝트 코드가 없는 장부 매출·원가(회사 전체 금액만, 프로젝트에 나누지 않음). */
  unassigned: { revenue: number; cost: number; lines: number };
  /** 모든 줄에서 원인별 금액 합 = 차이인지(1원 안쪽). */
  balanced: boolean;
}

const r0 = (v: number) => Math.round(v) + 0;

/** res: projectResults(+applyOldProjects) 결과. closedOf: 끝난 프로젝트. */
export function profitGap(res: ProjectResults, opts: { closedOf: (code: string) => boolean }): ProfitGap {
  const rows: GapRow[] = [];
  const uncompared: ProfitGap["uncompared"] = [];
  for (const r of res.projects) {
    const nLines = r.evidence.revenue.length + r.evidence.cost.length + (r.prior?.evidence.length ?? 0);
    if (!r.inIntranet && !r.old) { if (nLines) uncompared.push({ code: r.code, name: r.name, reason: "인트라넷 목록에 없음" }); continue; }
    if (r.plan.quote === null) { uncompared.push({ code: r.code, name: r.name, reason: "인트라넷 견적금액·사전견적 없음" }); continue; }
    const quote = r.plan.quote, budget = r.plan.budget ?? 0;
    const revenue = r0(r.whole.revenue), cost = r0(r.whole.cost);
    const iProfit = r0(quote - budget), bProfit = r0(revenue - cost), diff = r0(bProfit - iProfit);
    const row: GapRow = { code: r.code, name: r.name, quote, budget, revenue, cost, iProfit, bProfit, diff, parts: [], closed: opts.closedOf(r.code) };
    rows.push(row);
    // 매출 쪽 차이, 나머지(끝수 포함)는 원가 쪽 차이: 두 줄 합 = 차이.
    const dr = r0(revenue - quote), dc = diff - dr;
    if (dr) row.parts.push({ key: dr > 0 ? "revenue_more" : "revenue_less", amount: dr });
    if (dc) row.parts.push({ key: dc > 0 ? "cost_less" : "cost_more", amount: dc });
  }
  rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.code.localeCompare(b.code));
  const balanced = rows.every((x) => Math.abs(x.parts.reduce((s, p) => s + p.amount, 0) - x.diff) < 1);
  return { rows, uncompared, unassigned: { revenue: r0(res.unassigned.revenue), cost: r0(res.unassigned.cost), lines: res.unassigned.evidence.length }, balanced };
}

/** 원인별 합계: 프로젝트 수(겹침), 금액. 금액 합 = 모든 줄 차이 합. */
export function gapSummary(g: ProfitGap): { key: GapCause; name: string; n: number; amount: number }[] {
  return GAP_CAUSES.map((c) => {
    const ps = g.rows.flatMap((r) => r.parts.filter((p) => p.key === c.key));
    return { ...c, n: ps.length, amount: ps.reduce((s, p) => s + p.amount, 0) };
  }).filter((c) => c.n);
}

