// 프로젝트 이익 차이: 인트라넷 ↔ 장부 (사용자 2026-12-01, 예전 CEO_REPORT 2026-11-16 기능을 새 원칙으로).
// 기준은 장부다. 인트라넷 이익(견적 − 실행가)은 대어 보는 값으로만 쓰고 수익률·보고 숫자에 넣지 않는다.
// 차이 = 장부 이익 − 인트라넷 이익 = (장부 매출 − 견적) − (장부 원가 − 실행가). 원인별 금액을 더하면 차이와 원 단위로 같다.
// 프로젝트·요청은 코드로만 잇는다(projects.ts 결과를 그대로 씀). 이름으로 짐작하지 않는다.
import type { ProjectResults } from "./projects";
import type { JournalLine } from "./journal";
import { inGroup, isCost, groupOf } from "./accounts";
import { voucherKey } from "./keys";

export type GapCause =
  | "prior_missing" | "before" | "missing_book" | "intranet_blank"
  | "revenue_not_yet" | "revenue_diff"
  | "card_vat" | "pending" | "cost_less" | "cost_more";

/** 원인 이름 · 장부를 다 정리한 뒤에도 남는지 · 할 일. 순서 = 표의 줄 순서. */
export const GAP_CAUSES: { key: GapCause; name: string; stays: string; todo: string }[] = [
  { key: "prior_missing", name: "작년 분개장이 없어 작년 몫을 모름", stays: "자료를 받으면 없어짐", todo: "작년 분개장을 받으면 작년 매출·원가가 더해져 맞춰짐" },
  { key: "before", name: "행사 전 · 아직 전표 없음", stays: "시간이 지나면 없어짐", todo: "행사가 끝나고 계산서·원가 전표가 들어오면 맞춰짐" },
  { key: "missing_book", name: "행사 지났는데 장부에 전표 없음", stays: "고치면 없어짐", todo: "계산서 발행·원가 전표 입력이 빠졌는지, 전표에 프로젝트를 안 넣었는지 확인" },
  { key: "intranet_blank", name: "인트라넷 실행가가 비었거나 너무 작음", stays: "고치면 없어짐", todo: "인트라넷 실행가를 채우거나 고침" },
  { key: "revenue_not_yet", name: "매출 계산서 아직 안 끊음 (장부 매출 0)", stays: "시간이 지나면 없어짐", todo: "계산서를 발행하면 맞춰짐" },
  { key: "revenue_diff", name: "견적과 장부 매출이 다름", stays: "마감 뒤에도 남음",
    todo: "할인·추가 작업, 계산서를 나눠 끊는 중, 또는 계산서 1장을 여러 프로젝트에 나누지 않아 한 프로젝트에 몰린 것. 몰린 것이면 전표 프로젝트를 나눔" },
  { key: "card_vat", name: "카드 부가세 (인트라넷 실행가엔 포함, 장부엔 뺌)", stays: "마감 뒤에도 남음",
    todo: "장부는 공제받을 부가세를 원가에서 빼므로 정상. 인트라넷 실행가에 부가세 포함으로 올린 카드 사용분(그 프로젝트 카드 전표의 부가세대급금만큼만)" },
  { key: "pending", name: "승인 전 지급요청 (아직 장부 전)", stays: "시간이 지나면 없어짐", todo: "지급하고 전표가 들어오면 맞춰짐" },
  { key: "cost_less", name: "실행가가 장부 원가보다 많음", stays: "일부는 남음",
    todo: "실행가보다 덜 쓴 금액, 아직 안 들어온 증빙, 대표 승인은 끝났는데 장부에서 같은 금액 줄을 못 찾은 지급요청(아래 요청 번호), 또는 프로젝트를 안 넣은 원가 전표" },
  { key: "cost_more", name: "장부 원가가 실행가보다 많음", stays: "마감 뒤에도 남음",
    todo: "실행가에 없는 지출(추가 비용), 또는 다른 프로젝트 원가가 이 코드로 들어감. 실행가를 고치거나 전표 프로젝트를 고침" },
];

export interface GapRow {
  code: string; name: string;
  quote: number; budget: number;
  /** 장부 매출·원가(작년 몫 포함, 작년 분개장이 없으면 올해만). */
  revenue: number; cost: number;
  iProfit: number; bProfit: number; diff: number;
  parts: { key: GapCause; amount: number }[];
  /** 요청 금액 근거(÷1.1 전 원문 합): 대표 승인 끝났는데 장부에서 같은 금액 줄을 못 찾음(items = 요청마다 원문 금액), 승인 전.
   *  못 찾은 요청은 차이 금액에 이름 붙이지 않는다(사용자 2026-12-02: 실행가 차이로 자른 금액은 어느 요청 금액도 아님). 번호·금액 그대로만 보인다. */
  paidNotBooked: { ids: string[]; amount: number; items: { id: string; amount: number }[] }; pending: { ids: string[]; amount: number };
  /** 장부 원가 줄 후보가 여럿이라 장부에 있는지 못 정한 요청 수. */
  ambiguous: number;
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

const VAT = 1.1;
const r0 = (v: number) => Math.round(v) + 0;

/**
 * res: projectResults(+applyOldProjects) 결과. eventOf: 프로젝트 코드 → 행사일(YYYYMMDD, 지금·예전 인트라넷). closedOf: 끝난 프로젝트.
 * 요청 금액은 부가세 포함 원문이라 장부 원가와 견줄 때 ÷1.1(남은 예산 계산과 같음). 원가 차이(실행가 − 장부 원가)가 남는 만큼만 요청에 나눈다.
 */
export function profitGap(res: ProjectResults, opts: { asOf: string; hasPrev: boolean; eventOf: (code: string) => string | null; closedOf: (code: string) => boolean; cardVat?: Map<string, number> }): ProfitGap {
  const stale = new Map<string, GapRow["paidNotBooked"]>();
  for (const s of res.stalePayments) { const x = stale.get(s.code) ?? stale.set(s.code, { ids: [], amount: 0, items: [] }).get(s.code)!; x.ids.push(s.id); x.amount += s.amount; x.items.push({ id: s.id, amount: s.amount }); }
  const yearStart = `${opts.asOf.slice(0, 4)}0101`;
  const rows: GapRow[] = [];
  const uncompared: ProfitGap["uncompared"] = [];
  for (const r of res.projects) {
    const nLines = r.evidence.revenue.length + r.evidence.cost.length + (r.prior?.evidence.length ?? 0);
    if (!r.inIntranet && !r.old) { if (nLines) uncompared.push({ code: r.code, name: r.name, reason: "인트라넷 목록에 없음" }); continue; }
    if (r.plan.quote === null) { uncompared.push({ code: r.code, name: r.name, reason: "인트라넷 견적금액·사전견적 없음" }); continue; }
    const quote = r.plan.quote, budget = r.plan.budget ?? 0;
    const revenue = r0(r.whole.revenue), cost = r0(r.whole.cost);
    const iProfit = r0(quote - budget), bProfit = r0(revenue - cost), diff = r0(bProfit - iProfit);
    const sn = stale.get(r.code) ?? { ids: [], amount: 0, items: [] };
    const row: GapRow = { code: r.code, name: r.name, quote, budget, revenue, cost, iProfit, bProfit, diff, parts: [],
      paidNotBooked: sn, pending: { ids: r.pending.ids, amount: r.pending.amount }, ambiguous: r.ambiguous.length, closed: opts.closedOf(r.code) };
    rows.push(row);
    if (!diff) continue;
    const put = (key: GapCause, amount: number) => { const a = r0(amount); if (a) row.parts.push({ key, amount: a }); };
    const ev = opts.eventOf(r.code);
    if (!opts.hasPrev && ev && ev < yearStart) { put("prior_missing", diff); continue; }
    if (!nLines) { put(!ev || ev >= opts.asOf ? "before" : "missing_book", diff); continue; }
    if (!budget || budget < quote * 0.01) { put("intranet_blank", diff); continue; }
    const dr = revenue - quote;
    if (dr) put(revenue === 0 ? "revenue_not_yet" : "revenue_diff", dr);
    let gap = budget - cost;   // + 면 장부 원가가 적음(장부 이익이 큼)
    if (gap > 0) {
      // 실행가가 장부 원가보다 많은 만큼을 카드 부가세(있는 만큼)로 먼저 설명한다(예전 프로그램 2026-11-11 규칙).
      const v = Math.min(gap, r0(opts.cardVat?.get(r.code) ?? 0)); put("card_vat", v); gap -= r0(v);
      const b = Math.min(gap, r0(r.pending.amount / VAT)); put("pending", b); gap -= r0(b);
    }
    // 끝수: 원인별 합이 차이와 원 단위로 같게 나머지는 원가 차이에 넣는다.
    const rest = diff - row.parts.reduce((s, p) => s + p.amount, 0);
    if (rest) put(rest > 0 ? "cost_less" : "cost_more", rest);
  }
  rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.code.localeCompare(b.code));
  const balanced = rows.every((x) => Math.abs(x.parts.reduce((s, p) => s + p.amount, 0) - x.diff) < 1);
  return { rows, uncompared, unassigned: { revenue: r0(res.unassigned.revenue), cost: r0(res.unassigned.cost), lines: res.unassigned.evidence.length }, balanced };
}

/** 원인별 합계: 프로젝트 수(겹침), 금액. 금액 합 = 모든 줄 차이 합. */
export function gapSummary(g: ProfitGap): { key: GapCause; name: string; stays: string; todo: string; n: number; amount: number }[] {
  return GAP_CAUSES.map((c) => {
    const ps = g.rows.flatMap((r) => r.parts.filter((p) => p.key === c.key));
    return { ...c, n: ps.length, amount: ps.reduce((s, p) => s + p.amount, 0) };
  }).filter((c) => c.n);
}


const CARD_NAME = /^[^_\s]+_\d{3,4}$/;
/** 프로젝트 코드별 카드 전표의 부가세대급금(카드 전표 = 미지급금·미지급비용 줄의 거래처 이름이 '카드사_끝번호'인 전표, recurring.ts 와 같은 판별).
 *  한 전표에 여러 프로젝트 원가가 있으면 원가 비율로 나눈다. 설명에만 쓰고 장부 숫자는 바꾸지 않는다. */
export function projectCardVat(lines: JournalLine[], asOf: string): Map<string, number> {
  const vouchers = new Map<string, JournalLine[]>();
  for (const l of lines) { if (l.date > asOf) continue; const k = voucherKey(l); (vouchers.get(k) ?? vouchers.set(k, []).get(k)!).push(l); }
  const out = new Map<string, number>();
  for (const ls of vouchers.values()) {
    if (!ls.some((l) => (inGroup(l.account, "payable") || inGroup(l.account, "accrued") || groupOf(l.account) === "262") && CARD_NAME.test(l.tradeName.trim()))) continue;
    const cs = ls.filter((l) => !!l.projectCode && isCost(l.account, l.accountName));
    const c = cs.reduce((a, l) => a + l.debit - l.credit, 0);
    if (c <= 0) continue;
    const v = ls.filter((l) => inGroup(l.account, "vatReceivable")).reduce((a, l) => a + l.debit - l.credit, 0);
    if (v <= 0) continue;
    for (const l of cs) out.set(l.projectCode!, (out.get(l.projectCode!) ?? 0) + v * (l.debit - l.credit) / c);
  }
  return out;
}

export interface UnfoundCause { text: string; line?: JournalLine }
const FOREIGN = /usd|eur|jpy|cny|gbp|sgd|\$|외화|해외|환율/i;
const WAITING = /확인\s*중|미발행|발행\s*전|발행\s*예정|수취\s*전|미수취/;
/**
 * 대표 승인 끝났는데 장부에서 같은 금액 줄을 못 찾은 요청의 추정 원인(설명만, 짝짓지 않음. 사용자 2026-12-02 「원인을 추정해서 설명」).
 * free = 같은 프로젝트 코드의 원가 줄 중 다른 요청과 이어지지 않은 것. detail = 인트라넷 요청 상세의 세부사항.
 * ① 요청서 금액(또는 ÷1.1)과 3% 안쪽으로 다른 줄이 하나뿐이면 「다른 금액으로 적힌 것으로 보임」(외화 글자가 있으면 환율 차이)
 * ② 세부사항에 증빙을 기다린다는 글이 있으면 그 글 ③ 그 밖에는 「아직 안 적힌 것으로 보임」.
 */
export function unfoundCause(amount: number, free: JournalLine[], detail: string): UnfoundCause {
  const net = Math.round(amount / VAT), won = (v: number) => `${Math.round(v).toLocaleString("ko-KR")}원`;
  const near = free.filter((l) => l.debit > 0 && l.debit !== amount && l.debit !== net && (Math.abs(l.debit - amount) <= amount * 0.03 || Math.abs(l.debit - net) <= net * 0.03));
  if (near.length === 1) {
    const l = near[0]!, base = Math.abs(l.debit - amount) <= Math.abs(l.debit - net) ? amount : net, d = l.debit - base;
    const fx = FOREIGN.test(`${l.remark} ${l.tradeName}`);
    return { line: l, text: `장부에 다른 금액으로 적힌 것으로 보임: ${+l.date.slice(4, 6)}/${+l.date.slice(6, 8)} ${l.accountName} ${won(l.debit)}, 요청서${base === net ? "(부가세 뺀 값)" : ""}보다 ${won(Math.abs(d))} ${d > 0 ? "많음" : "적음"}${fx ? " · 외화 지급이라 환율 차이로 보임" : ""}` };
  }
  const dt = detail.replace(/\s+/g, " ").trim();
  if (WAITING.test(dt)) return { text: `증빙을 기다리는 중으로 보임: 요청 상세에 「${dt.slice(0, 40)}」 · 같은 프로젝트에 비슷한 금액 원가 줄 없음` };
  return { text: `장부에 아직 안 적혔거나 프로젝트 코드 없이 적힌 것으로 보임: 같은 프로젝트에 비슷한 금액 원가 줄 ${near.length ? `${near.length}개(하나로 못 정함)` : "없음"}` };
}
