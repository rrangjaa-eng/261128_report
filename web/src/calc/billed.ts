// 프로젝트 이익 차이 → 건별 단서 → 「계산서가 다른 곳에 있음」까지 이어지는 셈 한 곳.
// 본인 확인표·대표 보고(report/fromCalc.ts)와 결산의 남은 매출(closing/build.ts)이 같은 셈을 쓴다. 예전에는 fromCalc 안에만 있어, 첫 화면이 「다른 곳에 모두 잡힘」으로 본 매출을 결산이 또 더했다(2026-12-29).
import { parseLooseAmount } from "./money";
import { isCeoRejected } from "./approval";
import { billedElsewhere, gapClues, type Billed, type Clue, type ClueInput, type CluePay } from "./gapclues";
import { gapScope, profitGap, type GapRow, type ProfitGap } from "./profitgap";
import { payIdOf, payReg } from "./payreq";
import { payProject } from "./payments";
import type { Project, ProjectResults } from "./projects";
import { buildTradeIndex, resolveTrade } from "./trades";
import type { RawRow } from "./journal";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** 프로젝트 코드로 묻는 것(지금 인트라넷 먼저, 없으면 예전 인트라넷). */
export function projectFacts(projects: readonly Project[], res: Pick<ProjectResults, "projects">) {
  const now = new Map(projects.map((p) => [p.code, p])), old = new Map(res.projects.map((r) => [r.code, r.old]));
  return {
    event: (code: string) => now.get(code) ?? old.get(code),
    client: (code: string) => now.get(code)?.client || old.get(code)?.client,
    /** 팀장 승인까지 끝난 프로젝트(인트라넷에 없으면 막지 않음, 사용자 2026-12-02). */
    lead: (code: string) => now.get(code)?.leadApproved ?? true,
    /** 관리팀 승인까지 끝난 프로젝트(사용자 2026-12-01: 정산이 끝나 차이 분석에서 뺌). */
    mgmt: (code: string) => !!(now.get(code) ?? old.get(code))?.mgmtApproved,
  };
}
export type ProjectFacts = ReturnType<typeof projectFacts>;

/** 프로젝트 이익 차이(인트라넷 ↔ 장부). 견줄 프로젝트가 없으면 null. closedOf: 끝난 프로젝트(budget.ts closed). */
export function gapOf(i: { res: ProjectResults; facts: ProjectFacts; projects: readonly Project[]; asOf: string; hasPrev: boolean; closedOf: (code: string) => boolean | undefined }): ProfitGap | null {
  if (!i.projects.length && !i.res.projects.some((r) => r.old)) return null;
  const old = new Set(i.res.projects.filter((r) => r.old).map((r) => r.code));
  return profitGap(i.res, { asOf: i.asOf, hasPrev: i.hasPrev,
    eventOf: (code) => { const p = i.facts.event(code); return p?.eventDate && p.eventStart ? { start: p.eventStart, end: p.eventDate } : null; },
    closedOf: (code) => i.closedOf(code) ?? old.has(code) });
}

/** 원인별 대상(사용자 2026-12-04): 「장부에 원가 없음」·「장부 원가가 실행가보다 많음」은 팀장 승인된 프로젝트만, 나머지 원인은 관리팀 승인 전 프로젝트 전부. */
export const scopeOf = (gap: ProfitGap | null, facts: ProjectFacts) => (gap ? gapScope(gap.rows, (code) => ({ lead: facts.lead(code), mgmt: facts.mgmt(code) })) : null);

/** 건별 추정 원인(사용자 2026-12-08 「약 40만원 적게 차이 → 어떤 건이 다르게 입력됨」, gapclues.ts)과 계산서가 다른 곳에 있다는 근거.
 *  clues = 차이 표의 줄(kept = scopeOf 의 kept, 차이 있는 것만)마다. lines = 작년 + 올해, now = 올해(거래처 이름은 올해 장부의 코드로 먼저 찾고 없을 때만 작년), older = 재작년, to = 장부 매출·원가를 센 마지막 날.
 *  billed = 견적보다 매출이 모자란 모든 프로젝트(관리팀 승인 끝난 것 뺌). 차이 표는 행사 전이거나 전표가 없거나 이익 차이가 0이면 빠지지만, 그 프로젝트의 계산서도 다른 곳에 들어가 있을 수 있다. */
export function cluesOf(i: { kept: readonly GapRow[]; res: ProjectResults; projects: Project[]; facts: ProjectFacts; pays: readonly RawRow[]; plan: Parameters<typeof buildTradeIndex>[1]; links: Parameters<typeof buildTradeIndex>[2]; now: ClueInput["lines"] } & Pick<ClueInput, "asOf" | "to" | "lines" | "older" | "dupSeen" | "cards">): { clues: Map<string, Clue[]>; billed: Map<string, Billed> } {
  const { res, facts } = i, trades = buildTradeIndex(i.now, i.plan, i.links, i.lines), st = new Map<string, CluePay["status"]>();
  for (const x of res.matched) st.set(x.payId, "matched");
  for (const x of res.bookedByLiability) st.set(x.payId, "liab");
  for (const x of res.stalePayments) st.set(x.id, "stale");
  for (const r of res.projects) { for (const q of r.pending.items) st.set(q.id, q.liab ? "liab" : "pending"); for (const id of r.ambiguous) st.set(id, "ambiguous"); }
  for (const x of res.matchedAhead) st.set(x.payId, "matched");   // 미리 넣은 원가 줄에 이미 들어간 요청(장부와 견줄 때는 장부에 있음)
  // 금액을 못 읽은 요청은 금액으로 장부 줄과 견줄 수 없어 단서 후보에서 뺀다(0원으로 맞추지 않음, 사용자 카드 Q3 2026-12-23).
  const pays: CluePay[] = i.pays.flatMap((pay) => { const id = payIdOf(pay), t = resolveTrade(trades, str(pay.파트너)), amount = parseLooseAmount(pay.금액);
    return amount === null ? [] : [{ id, no: str(pay.번호), code: payProject(pay, i.projects).code, trade: t.status === "ok" ? t.code : null, amount, partner: str(pay.파트너), reg: payReg(pay),
      status: isCeoRejected(pay) ? "rejected" as const : st.get(id) ?? "other" as const }]; });
  const clientTrade = (code: string) => { const n = facts.client(code), t = n ? resolveTrade(trades, n) : null; return t?.status === "ok" ? t.code : null; };
  const rows = i.kept.filter((g) => g.diff).map((g) => ({ code: g.code, quote: g.quote, budget: g.budget, revenue: g.revenue, cost: g.cost, diff: g.diff, parts: g.parts, costScope: facts.lead(g.code), event: facts.event(g.code)?.eventDate ?? null }));
  const shown = new Set(rows.map((r) => r.code));
  // 차이 표에 없는 모자란 프로젝트는 매출 근거만 보고, 단서는 내보내지 않는다.
  const rest = res.projects.filter((r) => !shown.has(r.code) && r.plan.quote !== null && (r.plan.unbilled ?? 0) > 1 && !facts.mgmt(r.code))
    .map((r) => ({ code: r.code, quote: Math.round(r.plan.quote!), budget: 0, revenue: Math.round(r.whole.revenue), cost: 0, diff: 0, parts: [], costScope: false, event: facts.event(r.code)?.eventDate ?? null }));
  const all = gapClues({ asOf: i.asOf, to: i.to, pays, dupSeen: i.dupSeen, cards: i.cards, linked: new Set([...res.matched, ...res.matchedAhead].map((x) => x.line)), lines: i.lines, older: i.older,
    projects: res.projects.flatMap((r) => (r.plan.quote === null ? [] : [{ code: r.code, quote: Math.round(r.plan.quote), revenue: Math.round(r.whole.revenue), client: clientTrade(r.code), start: facts.event(r.code)?.eventStart ?? null }])),
    rows: [...rows, ...rest] });
  return { clues: new Map([...all].filter(([code]) => shown.has(code))), billed: billedElsewhere(all) };
}
