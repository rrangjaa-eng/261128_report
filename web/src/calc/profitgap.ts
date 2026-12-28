// 프로젝트 이익 차이: 인트라넷 ↔ 장부 (사용자 2026-12-01, 예전 CEO_REPORT 2026-11-16 기능을 새 원칙으로).
// 기준은 장부다. 인트라넷 이익(견적 − 실행가)은 대어 보는 값으로만 쓰고 수익률·보고 숫자에 넣지 않는다.
// 차이 = 장부 이익 − 인트라넷 이익 = (장부 매출 − 견적) − (장부 원가 − 실행가). 원인별 금액을 더하면 차이와 원 단위로 같다.
// 프로젝트·요청은 코드로만 잇는다(projects.ts 결과를 그대로 씀). 이름으로 짐작하지 않는다.
import { unbookedPending, type ProjectResults } from "./projects";
import { netOfGross } from "./vat";
import { ask, done, REOPENED, seenDone, unsure, watch, type Verdict } from "./judge";
import { daysBetween } from "./util";

export type GapCause =
  | "prior_missing" | "intranet_blank"
  | "revenue_not_yet" | "revenue_diff"
  | "paid_not_booked" | "pending" | "cost_less" | "cost_more"
  | "unknown"
  | "out_lead" | "out_mgmt";

/** 원인별 대상 프로젝트(사용자 2026-12-04): 이 두 원인은 인트라넷 팀장 승인된 프로젝트만, 나머지 원인은 관리팀 승인 전 프로젝트 전부.
 *  대상이 아닌 원인 금액은 지우지 않고 out_lead·out_mgmt 한 줄로 모아 원인별 합 = 차이를 지킨다(gapScope). */
export const LEAD_ONLY_CAUSES: ReadonlySet<GapCause> = new Set<GapCause>(["paid_not_booked", "cost_more"]);

/** 원인 이름 · 장부를 다 정리한 뒤에도 남는지 · 할 일. 순서 = 표의 줄 순서. */
export const GAP_CAUSES: { key: GapCause; name: string; stays: string; todo: string }[] = [
  { key: "prior_missing", name: "작년 분개장이 없어 작년분 미확인", stays: "자료를 받으면 없어짐", todo: "작년 분개장을 받으면 작년 매출·원가가 더해져 맞춰짐" },
  { key: "intranet_blank", name: "인트라넷 실행가가 비었거나 너무 작음", stays: "수정하면 없어짐", todo: "인트라넷 실행가를 채우거나 수정" },
  { key: "revenue_not_yet", name: "매출 계산서 아직 안 끊음 (장부 매출 0)", stays: "시간이 지나면 없어짐", todo: "계산서를 발행하면 맞춰짐" },
  { key: "revenue_diff", name: "견적과 장부 매출이 다름", stays: "마감 뒤에도 남음",
    todo: "할인·추가 작업, 계산서를 나눠 끊는 중, 또는 계산서 1장을 여러 프로젝트에 나누지 않아 한 프로젝트에 몰린 것. 몰린 것이면 전표 프로젝트를 나눔" },
  { key: "paid_not_booked", name: "대표 승인까지 완료된 지급요청이 장부에 없음", stays: "수정하면 없어짐",
    todo: "이미 출금됐는데 같은 프로젝트·금액의 원가·판관비 전표가 없음. 전표 입력 누락이나 프로젝트 빠짐을 확인" },
  { key: "pending", name: "승인 전 지급요청 (아직 장부 전)", stays: "시간이 지나면 없어짐", todo: "지급하고 전표가 들어오면 맞춰짐" },
  { key: "cost_less", name: "장부 원가가 실행가보다 적음 (나머지)", stays: "일부는 남음",
    todo: "미반영 증빙, 프로젝트 미입력 원가 전표, 카드 사용분 부가세(실행가엔 포함, 장부엔 제외), 또는 실행가 대비 미사용액" },
  { key: "cost_more", name: "장부 원가가 실행가보다 많음", stays: "마감 뒤에도 남음",
    todo: "실행가에 없는 지출(추가 비용), 또는 다른 프로젝트 원가가 이 코드로 들어감. 실행가를 수정하거나 전표 프로젝트를 수정" },
  { key: "unknown", name: "원인 모름", stays: "확인 필요",
    todo: "원인별로 나눈 금액의 합이 차이와 다릅니다. 계산이 빠뜨린 원인이 있으니 이 프로젝트 코드를 알려 주세요" },
  { key: "out_lead", name: "팀장 승인 전 · 원가 차이는 안 봄", stays: "해당 없음", todo: "팀장 승인 뒤 원가 차이를 봄" },
  { key: "out_mgmt", name: "관리팀 승인 끝 · 원가 밖 차이는 안 봄", stays: "해당 없음", todo: "정산이 끝나 원가 두 원인만 봄" },
];

export interface GapRow {
  code: string; name: string;
  quote: number; budget: number;
  /** 장부 매출·원가(재작년·작년 몫 포함, 작년 분개장이 없으면 올해만). */
  revenue: number; cost: number;
  iProfit: number; bProfit: number; diff: number;
  parts: { key: GapCause; amount: number }[];
  /** 요청 금액 근거(÷1.1 전 원문 합): 대표 승인 끝났는데 장부 없음, 승인 전. */
  paidNotBooked: { ids: string[]; amount: number }; pending: { ids: string[]; amount: number };
  /** 장부 원가 줄 후보가 여럿이라 장부에 있는지 못 정한 요청 수. */
  ambiguous: number;
  closed: boolean;
}

/** 견주지 않은 프로젝트. 차이 목록에서 뺀 것(gapSkip)은 다시 볼 때를 정하려고 행사 끝난 날(모르면 null)과 견적을 함께 둔다. */
export interface Uncompared { code: string; name: string; reason: string; end?: string | null; quote?: number | null }
export interface ProfitGap {
  rows: GapRow[];
  /** 견주지 않은 프로젝트: 인트라넷 견적이 없거나 인트라넷 목록에 없음, 또는 차이 목록에서 뺀 것(gapSkip: 행사 시작 전·장부에 전표 없음). */
  uncompared: Uncompared[];
  /** 프로젝트 코드가 없는 장부 매출·원가(회사 전체 금액만, 프로젝트에 나누지 않음). */
  unassigned: { revenue: number; cost: number; lines: number };
  /** 모든 줄에서 원인별 금액 합 = 차이인지(1원 안쪽). */
  balanced: boolean;
}

const r0 = (v: number) => Math.round(v) + 0;

/** 행사 기간(YYYYMMDD). 하루짜리는 start = end(projects.ts eventSpanOf). */
export type EventSpan = { start: string; end: string };

/**
 * 차이 목록에서 뺄 프로젝트(사용자 2026-12-17 「행사가 시작되지 않았거나 전표가 없는 건은 차이 목록에서 삭제, 헷갈린다」). 뺄 까닭, 아니면 null.
 * 행사 시작 전 = 시작하는 날이 기준일 뒤(전표가 있어도). 장부에 전표 없음 = 이 프로젝트 코드의 매출·원가 전표가 올해·작년·재작년 모두 하나도 없음.
 * 행사일을 모르면 시작 전인지 알 수 없어 전표로만 가른다. 작년 분개장이 없어 작년 전표를 모르면(priorUnknown) 전표 없음으로 빼지 않는다.
 * 팀장·관리팀 승인 여부와 상관없이 같다. 프로젝트 표·예산·예상 출금은 이 판정을 쓰지 않는다(차이 목록만).
 */
export function gapSkip(x: { event: EventSpan | null; lines: number; asOf: string; priorUnknown: boolean }): "행사 시작 전" | "장부에 전표 없음" | null {
  if (x.event && x.event.start > x.asOf) return "행사 시작 전";
  if (!x.lines && !x.priorUnknown) return "장부에 전표 없음";
  return null;
}

/**
 * res: projectResults(+applyOldProjects) 결과. eventOf: 프로젝트 코드 → 행사 시작·끝(YYYYMMDD, 지금·예전 인트라넷). closedOf: 끝난 프로젝트.
 * 요청 금액은 부가세 포함 원문이라 장부 원가와 견줄 때 ÷1.1(남은 예산 계산과 같음). 원가 차이(실행가 − 장부 원가)가 남는 만큼만 요청에 나눈다.
 */
export function profitGap(res: ProjectResults, opts: { asOf: string; hasPrev: boolean; eventOf: (code: string) => EventSpan | null; closedOf: (code: string) => boolean }): ProfitGap {
  const stale = new Map<string, { ids: string[]; amount: number }>();
  for (const s of res.stalePayments) { const x = stale.get(s.code) ?? stale.set(s.code, { ids: [], amount: 0 }).get(s.code)!; x.ids.push(s.id); x.amount += s.amount; }
  const yearStart = `${opts.asOf.slice(0, 4)}0101`;
  const rows: GapRow[] = [];
  const uncompared: ProfitGap["uncompared"] = [];
  for (const r of res.projects) {
    const nLines = r.evidence.revenue.length + r.evidence.cost.length + (r.prior?.evidence.length ?? 0);
    if (!r.inIntranet && !r.old) { if (nLines) uncompared.push({ code: r.code, name: r.name, reason: "인트라넷 목록에 없음" }); continue; }
    const ev = opts.eventOf(r.code);
    const priorUnknown = !opts.hasPrev && !!ev && ev.end < yearStart;
    const skip = gapSkip({ event: ev, lines: nLines, asOf: opts.asOf, priorUnknown });
    // 뺄 까닭이 견적 없음보다 먼저다: 견적까지 빈 끝난 행사도 전표가 없으면 묻는다(judgeNoVoucher).
    if (skip) { uncompared.push({ code: r.code, name: r.name, reason: skip, end: ev?.end ?? null, quote: r.plan.quote === null ? null : r0(r.plan.quote) }); continue; }
    if (r.plan.quote === null) { uncompared.push({ code: r.code, name: r.name, reason: "인트라넷 견적금액·사전견적 없음" }); continue; }
    // 견적·실행가(예산 어림은 소수일 수 있음)를 먼저 원 단위로 맞춰, 원인별 금액 합이 차이와 셈으로 같게 한다(끝수를 한 원인에 몰지 않음).
    const quote = r0(r.plan.quote), budget = r0(r.plan.budget ?? 0);
    const revenue = r0(r.whole.revenue), cost = r0(r.whole.cost);
    const iProfit = r0(quote - budget), bProfit = r0(revenue - cost), diff = r0(bProfit - iProfit);
    const sn = stale.get(r.code) ?? { ids: [], amount: 0 };
    // 미리 넣은 원가 줄이나 미지급금으로 이미 장부에 있는 요청은 「승인 전 요청」으로 세지 않는다(사용자 카드 2026-12-17, unbookedPending).
    const open = unbookedPending(r), pend = { ids: open.map((q) => q.id), amount: open.reduce((a, q) => a + q.amount, 0) };
    const row: GapRow = { code: r.code, name: r.name, quote, budget, revenue, cost, iProfit, bProfit, diff, parts: [],
      paidNotBooked: sn, pending: pend, ambiguous: r.ambiguous.length, closed: opts.closedOf(r.code) };
    rows.push(row);
    if (!diff) continue;
    const put = (key: GapCause, amount: number) => { const a = r0(amount); if (a) row.parts.push({ key, amount: a }); };
    if (priorUnknown) { put("prior_missing", diff); continue; }
    if (!budget || budget < quote * 0.01) { put("intranet_blank", diff); continue; }
    const dr = revenue - quote;
    if (dr) put(revenue === 0 ? "revenue_not_yet" : "revenue_diff", dr);
    let gap = budget - cost;   // + 면 장부 원가가 적음(장부 이익이 큼)
    if (gap > 0) {
      const a = Math.min(gap, r0(netOfGross(sn.amount))); put("paid_not_booked", a); gap -= r0(a);
      const b = Math.min(gap, r0(netOfGross(pend.amount))); put("pending", b); gap -= r0(b);
    }
    // 원가 차이는 계산한 그대로(실행가 − 장부 원가 − 요청 몫). 남은 차이를 원가에 몰지 않는다(땜빵 조사 묶음 5):
    // 원인별 합이 차이와 다르면 「원인 모름」 줄로 남겨 보인다.
    if (gap) put(gap > 0 ? "cost_less" : "cost_more", gap);
    const rest = diff - row.parts.reduce((s, p) => s + p.amount, 0);
    if (rest) put("unknown", rest);
  }
  rows.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || a.code.localeCompare(b.code));
  const balanced = rows.every((x) => Math.abs(x.parts.reduce((s, p) => s + p.amount, 0) - x.diff) < 1);
  return { rows, uncompared, unassigned: { revenue: r0(res.unassigned.revenue), cost: r0(res.unassigned.cost), lines: res.unassigned.evidence.length }, balanced };
}

/**
 * 원인별 대상 프로젝트 나누기(사용자 2026-12-04). lead: 팀장 승인됨, mgmt: 관리팀 승인 끝(정산 끝).
 * 원인 p 는 LEAD_ONLY_CAUSES 면 lead 일 때만, 나머지는 !mgmt 일 때만 대상. 대상인 원인이 하나도 없고 mgmt 인 줄은 뺀다(excluded).
 * 남긴 줄에서 대상 아닌 원인 금액은 out_lead(팀장 승인 전)·out_mgmt(관리팀 승인 끝) 한 줄로 모아 합 = 차이를 지킨다.
 */
export function gapScope<R extends { code: string; parts: { key: GapCause; amount: number }[] }>(rows: R[], st: (code: string) => { lead: boolean; mgmt: boolean }): { kept: R[]; excluded: R[] } {
  const kept: R[] = [], excluded: R[] = [];
  for (const r of rows) {
    const { lead, mgmt } = st(r.code);
    // 원인 모름은 승인 단계와 상관없이 늘 보인다(다른 줄로 접어 숨기지 않음).
    const inScope = (k: GapCause) => (k === "unknown" ? true : LEAD_ONLY_CAUSES.has(k) ? lead : !mgmt);
    const ins = r.parts.filter((p) => inScope(p.key)), outs = r.parts.filter((p) => !inScope(p.key));
    if (mgmt && !ins.length) { excluded.push(r); continue; }
    const out = r0(outs.reduce((s, p) => s + p.amount, 0));
    kept.push(outs.length ? { ...r, parts: [...ins, ...(out ? [{ key: (mgmt ? "out_mgmt" : "out_lead") as GapCause, amount: out }] : [])] } : r);
  }
  return { kept, excluded };
}

/** 스스로 끝내도 되는지 따질 사실(프로젝트 코드마다). approved = 인트라넷 관리팀 승인까지 끝남, clue = 잘못 입력됐을 단서가 있음(gapclues), unread = 금액을 못 읽은 지급 요청이 있음. */
export interface GapFacts { approved: boolean; clue: boolean; unread: boolean }
/** seen = 본인이 정한 것(확인함·다시 엶), closed = 시스템이 처음 끝낼 때의 금액(calc/fixes.ts). */
export interface GapRecords { seen: Readonly<Record<string, { sig?: string }>>; closed: Readonly<Record<string, { sig: string }>> }
export const gapSeenKey = (code: string) => `gap:${code}`;
/** 끝낼 때의 네 금액. 하나라도 바뀌면 다시 연다(차이가 같아도 매출·원가가 함께 바뀌면 다른 일이다). */
export const gapSig = (r: Pick<GapRow, "quote" | "budget" | "revenue" | "cost">) => [r.quote, r.budget, r.revenue, r.cost].map(Math.round).join("|");

/** 지금 보는 원인: 승인 단계 때문에 안 보는 금액(out_lead·out_mgmt, gapScope)과 0원은 뺀다. */
const partsNow = (r: { parts: readonly { key: string; amount: number }[] }) => r.parts.filter((p) => p.amount !== 0 && p.key !== "out_lead" && p.key !== "out_mgmt");
/** 계산서 쪽 원인만 있는 차이(행사 지났는데 매출 아직·장부 매출이 적음): 계산서 판정(calc/unbilled.ts)이 같은 일을 말한다. */
export const invoiceOnly = (r: { parts: readonly { key: string; amount: number }[] }): boolean => {
  const ps = partsNow(r);
  return ps.length > 0 && ps.every((p) => p.key === "revenue_not_yet" || (p.key === "revenue_diff" && p.amount < 0));
};
/** 계산서 판정(프로젝트 코드마다)과 기준일. 지난 보고에는 주지 않는다. */
export interface GapInvoices { asOf: string; of: ReadonlyMap<string, Verdict> }
const INVOICE_WAITS: ReadonlySet<string> = new Set(["before", "wait", "more"]), INVOICE_ASKS: ReadonlySet<string> = new Set(["unbilled", "again", "billed"]);
const invoiceDone = () => done("invoice-done", "계산서를 이 금액으로 끝냈다고 답했습니다.");

/** 본인이 정한 것이 아니라 시스템이 스스로 끝낸 차이의 규칙. 까닭과 함께 목록에 남기고 다시 열 수 있게 한다. */
export const AUTO_ENDED: ReadonlySet<string> = new Set(["settled", "invoice-lead"]);

/** 행사 뒤 이 날수까지는 전표가 없어도 묻지 않는다(사용자 카드 2026-12-25 「30일 지나면 물어봄」). */
export const NO_VOUCHER_DAYS = 30;
export const noVoucherKey = (code: string) => `novouchers:${code}`;
export const noVoucherSig = (u: Pick<Uncompared, "quote" | "end">) => `${u.quote ?? ""}|${u.end ?? ""}`;
/** 장부에 전표가 하나도 없어 견주지 못한 프로젝트 하나. 차이 목록에서는 계속 빼고(2026-12-17), 오래되면 따로 묻는다. */
function judgeNoVoucher(u: Uncompared, inv: GapInvoices | undefined, seen: GapRecords["seen"]): Verdict {
  if (!inv) return watch("not-started", `${u.reason}이라 아직 견주지 않습니다.`);
  const iv = inv.of.get(u.code);
  if (iv?.rule === "inv-done") return invoiceDone();
  if (iv && (INVOICE_WAITS.has(iv.rule) || INVOICE_ASKS.has(iv.rule))) return watch("no-vouchers-invoice", "장부에 전표가 없습니다. 계산서 판단에서 함께 봅니다.");
  if (!u.end) return unsure("no-event", "장부에 전표가 없고 행사일도 알 수 없습니다.");
  const days = daysBetween(u.end, inv.asOf);
  if (days <= NO_VOUCHER_DAYS) return watch("no-vouchers-wait", `장부에 전표가 없습니다. 행사 뒤 ${NO_VOUCHER_DAYS}일까지는 전표가 들어올 시간으로 봅니다.`);
  return seenDone(ask("no-vouchers", `행사 뒤 ${days}일이 지났는데 장부에 이 프로젝트 전표가 하나도 없습니다.`), seen[noVoucherKey(u.code)]?.sig === noVoucherSig(u));
}

/** 차이가 있는 프로젝트 하나(판단 구조 3단계, 사용자 카드 2026-12-25 「스스로 끝내기」 (가)): 관리팀 승인 끝 + 전표 단서 없음이면 끝냄.
 *  지난 16일 치 자료로 되돌려 보니 단서 없는 14곳은 모두 금액이 그대로였고, 단서 있는 11곳 중 4곳은 바뀌었다. */
function judgeDiff(r: GapRow, f: GapFacts | undefined, mine: { sig?: string } | undefined, closed: { sig: string } | undefined, iv: Verdict | undefined): Verdict {
  const sig = gapSig(r);
  if (mine?.sig === sig) return done("gap-seen", "확인함으로 내렸습니다.");
  const changed = () => ((mine || closed) && closed?.sig !== sig ? ask("changed", "끝낸 뒤 견적·실행가·장부 매출·장부 원가 중 금액이 바뀌었습니다.") : null);
  if (mine?.sig === REOPENED) return ask("reopened", "직접 다시 연 프로젝트입니다.");
  if (r.parts.some((p) => p.key === "out_lead" && p.amount !== 0) && !partsNow(r).length) return watch("lead-wait", "원가 차이만 있습니다. 팀장 승인이 끝나면 봅니다.");
  if (iv && invoiceOnly(r)) {
    if (INVOICE_WAITS.has(iv.rule)) return watch("invoice-wait", iv.why);
    if (iv.rule === "inv-done") return invoiceDone();
    // 팀장 승인으로 끝난 계산서: 전표가 잘못 입력된 단서가 없을 때만 함께 끝낸다(시스템이 끝낸 목록에서 다시 열 수 있음).
    if (iv.rule === "lead" && f && !f.clue && !f.unread) return changed() ?? done("invoice-lead", "계산서 차이만 있고, 인트라넷 팀장 승인으로 정산이 끝났습니다.");
  }
  if (!f?.approved || f.clue || f.unread || r.parts.some((p) => p.key === "unknown")) return ask("differs", "인트라넷 이익과 장부 이익이 다릅니다.");
  return changed() ?? done("settled", "관리팀 승인까지 끝났고, 잘못 입력된 전표·지급 요청으로 보이는 단서가 없습니다.");
}

/** 프로젝트마다 차이 판정(판단 구조 2단계): 견줄 수 있었던 것·뺀 것·못 견준 것이 모두 상태와 까닭을 갖는다. scoped = gapScope 결과.
 *  close 를 주지 않으면(지난 보고) 스스로 끝내지 않는다. inv = 계산서 판정: 계산서 때문에 난 차이와 전표 없는 프로젝트가 계산서 판정과 다른 말을 하지 않게. */
export function judgeGaps(projects: readonly { code: string; name: string }[], gap: Pick<ProfitGap, "uncompared">, scoped: { kept: readonly GapRow[]; excluded: readonly GapRow[] },
  close: { facts: ReadonlyMap<string, GapFacts> } & GapRecords = { facts: new Map(), seen: {}, closed: {} }, inv?: GapInvoices): { code: string; name: string; v: Verdict }[] {
  const skipped = new Map(gap.uncompared.map((u) => [u.code, u])), kept = new Map(scoped.kept.map((r) => [r.code, r])), out = new Set(scoped.excluded.map((r) => r.code));
  const of = (code: string): Verdict => {
    const un = skipped.get(code), u = un?.reason, r = kept.get(code);
    if (un && u === "장부에 전표 없음") return judgeNoVoucher(un, inv, close.seen);
    if (u === "행사 시작 전") return watch("not-started", `${u}이라 아직 견주지 않습니다.`);
    if (u) return unsure("no-base", `${u}이라 견줄 수 없습니다.`);
    if (out.has(code)) return done("mgmt-done", "관리팀 승인까지 끝난 프로젝트입니다.");
    if (!r) return done("no-lines", "인트라넷 목록에도 없고 장부에 전표도 없습니다.");
    return r.diff ? judgeDiff(r, close.facts.get(code), close.seen[gapSeenKey(code)], close.closed[gapSeenKey(code)], inv?.of.get(code)) : done("same", "인트라넷 이익과 장부 이익이 같습니다.");
  };
  return projects.map((p) => ({ code: p.code, name: p.name, v: of(p.code) }));
}

/** 원인별 합계: 프로젝트 수(겹침), 금액. 금액 합 = 모든 줄 차이 합. */
/** 원인별 수·금액(차이 나는 줄의 까닭을 원인마다 더함). rows 는 전체든 일부(팀장 보고)든 같은 셈. */
export function gapSummary(rows: readonly { parts: readonly { key: string; amount: number }[] }[]): { key: GapCause; name: string; stays: string; todo: string; n: number; amount: number }[] {
  return GAP_CAUSES.map((c) => {
    const ps = rows.flatMap((r) => r.parts.filter((p) => p.key === c.key));
    return { ...c, n: ps.length, amount: ps.reduce((s, p) => s + p.amount, 0) };
  }).filter((c) => c.n);
}


/** 프로젝트 차이 합(수·차이 있는 수·인트라넷 이익·장부 이익·차이): 첫 화면 요약·본인 확인표·경영관리 근거·뺀 프로젝트가 함께 쓴다(보고서 안 다시 빼기 묶음). */
export interface GapTotals { n: number; diffN: number; iProfit: number; bProfit: number; diff: number }
export function gapTotals(rows: readonly { iProfit: number; bProfit: number; diff: number }[]): GapTotals {
  return rows.reduce<GapTotals>((a, r) => ({ n: a.n + 1, diffN: a.diffN + (r.diff ? 1 : 0), iProfit: a.iProfit + r.iProfit, bProfit: a.bProfit + r.bProfit, diff: a.diff + r.diff }), { n: 0, diffN: 0, iProfit: 0, bProfit: 0, diff: 0 });
}
