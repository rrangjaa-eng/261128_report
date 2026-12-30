// 실제로 쓸 수 있는 자금: 통장 잔액 − 다음 달 말까지 나갈 확정 출금(세금·보험료 포함) − 선수금 가운데 앞으로 행사 원가로 나갈 몫(사용자 2026-12-30 「월간에 나갈 금액까지 빼서 계산하게 해」).
// 확정 출금은 자금 전망의 건별 줄 그대로다(어림 예상과 들어올 금액은 넣지 않음). 선수금 원가 몫 가운데 그 출금에 이미 든 것(AdvanceHeld.pending)은 한 번만 뺀다.
// 선수금도 매출이라 전액이 아니라 원가로 나갈 몫만 남겨 둔다(사용자 2026-12-27 「원가율만큼 비용으로 사용할거잖아」).
// 행사마다 선수금 × 원가 비율(budget.ts costShare) − 그 행사에 이미 지급한 선급금, 0 아래로는 내려가지 않는다. 행사는 프로젝트 코드로만 잇고, 코드가 없는 선수금은 회사 원가율로 센다.
// 선수금은 부가세를 뺀 금액이다(받은 부가세는 예수금 → 아래 세금 줄). 매입 부가세는 돌려받으므로 더하지 않는다.
// 이 몫(advanceHeld)은 대표 보고 항목과 결산의 「배당에 쓸 수 있는 현금」(closing/divadvice.ts)이 함께 쓴다.
import { inGroup } from "./accounts";
import { taxName, type CashEvent, type PlanItem, type TaxItem } from "./cashflow";
import type { JournalLine } from "./journal";
import { tradeKey } from "./keys";
import { accountBalances, type OpeningEntry } from "./ledger";
import type { Prepaid } from "./prepaid";

/** 선수금 한 줄(대표 보고 근거): got 선수금, cost = got × share, paid 먼저 지급한 선급금(cost 까지만). 줄 합이 AdvanceHeld 의 total·cost·prepaid 이다.
 *  「코드 모름」 = 행사 코드가 없는 선수금(회사 비율), 「코드 없이 상계」 = 어느 행사인지 모르고 줄어든 몫(빼는 줄). */
export interface AdvanceRow { kind: "행사" | "코드 모름" | "코드 없이 상계"; code: string | null; got: number; /** 원가 비율. 상계 줄은 없음. */ share: number | null; cost: number; paid: number; /** 예정 출금에 이미 든 몫(줄 합 = AdvanceHeld.pending). */ pending: number }
export interface AdvanceHeld {
  /** 선수금 잔액. */
  total: number;
  /** 선수금 가운데 행사 원가로 쓸 몫(행사마다 선수금 × 원가 비율). */
  cost: number;
  /** 그 행사들에 이미 지급한 선급금(행사마다 원가 몫까지만). */
  prepaid: number;
  /** 원가 몫 가운데 예정 출금에 이미 든 것(남은 원가 몫까지만): 아직 지급하지 않은 선급금의 지급 예정(planned) + 그 행사의 지급 요청(requests). prepaid 에는 넣지 않는다. 예정 출금을 따로 빼는 곳(쓸 수 있는 자금·배당 판단)이 두 번 빼지 않게 쓴다. */
  pending: number;
  /** 앞으로 원가로 나갈 몫 = cost − prepaid. */
  held: number;
  rows: AdvanceRow[];
}
/** 다음 달 말까지 나갈 확정 출금 한 건. amount = 뺀 금액(금액을 모르는 세금은 null, 빼지 않음). tax = 세금·보험료. */
export interface UsableOut { id: string; date: string; name: string; from: string; tax: boolean; amount: number | null; state: "확정" | "추정" | "미정" }
export interface Usable {
  balance: number; advance: AdvanceHeld;
  /** 기준일 다음 날부터 until 까지 나갈 확정 출금(날짜 순). 줄 합 = out + tax. */
  outs: UsableOut[]; until: string;
  /** 세금·보험료를 뺀 예정 출금. */
  out: number;
  /** 납부할 세금·보험료(부가세·원천세·4대보험·법인세). 기간이 안 끝난 건은 자금 전망의 추정으로 넣고 taxRough, 추정도 없으면 넣지 않고 taxUnknown 으로 센다. */
  tax: number; taxRough: number; taxUnknown: number;
  /** 뺀 선수금 원가 몫 = advance.held − advance.pending. */
  held: number;
  amount: number;
  /** 한 달 고정비로 나눈 개월 수. 고정비를 모르면 null. */
  fixed: number | null; months: number | null;
}

const isAdvance = (l: { account: string }) => inGroup(l.account, "advanceReceived");
/** 선수금은 대변 잔액이라 장부 잔액(차변−대변)의 부호를 바꾼다. */
const advanceOf = (opening: OpeningEntry[], lines: JournalLine[], asOf: string) =>
  -[...accountBalances(opening, lines, asOf).values()].reduce((s, b) => s + b.balance, 0);

/**
 * opening·lines = 올해 초기이월과 분개장(잔액), allLines = 재작년 + 작년 + 올해 분개장(행사별로 나누기).
 * payables = 거래처별 미지급금 잔액. 선급금 전표는 미지급금으로 먼저 잡히므로, 그 거래처에 아직 남은 미지급금만큼은 지급 전으로 본다(늦은 전표부터).
 * share = 그 행사 매출 가운데 원가로 나갈 비율(budgetOutlook().costShare, 코드를 모르면 null).
 * planned = 곧 나갈 자금계획 지급(거래처별). 그 거래처의 다른 미지급금을 먼저 채우고 남은 만큼만 선급금 지급으로 본다.
 * requests = 곧 나갈 지급 요청 가운데 장부·자금계획에 없는 것(행사 코드, 공급가). 장부에 원가로 이미 잡힌 미지급금은 매출로 바뀐 몫의 원가라 여기 세지 않는다.
 */
export function advanceHeld(o: { asOf: string; opening: OpeningEntry[]; lines: JournalLine[]; allLines: JournalLine[]; prepaid: Prepaid; payables: { tradeCode: string; balance: number }[]; planned: { tradeCode: string; amount: number }[]; requests: { code: string; amount: number }[]; share: (code: string | null) => number }): AdvanceHeld {
  const total = Math.max(0, advanceOf(o.opening.filter(isAdvance), o.lines.filter(isAdvance), o.asOf));
  const byProject = new Map<string, JournalLine[]>();
  for (const l of o.allLines) if (l.projectCode && isAdvance(l)) (byProject.get(l.projectCode) ?? byProject.set(l.projectCode, []).get(l.projectCode)!).push(l);
  const owed = new Map<string, number>();
  for (const p of o.payables) owed.set(tradeKey(p.tradeCode), (owed.get(tradeKey(p.tradeCode)) ?? 0) + Math.max(0, p.balance));
  const paid = new Map<string, { paid: number; pending: number }>(), waits: { trade: string; code: string | null; unpaid: number }[] = [];
  for (const { line, left } of [...o.prepaid.open].reverse()) {
    const t = tradeKey(line.tradeCode), unpaid = Math.min(left, owed.get(t) ?? 0);
    owed.set(t, (owed.get(t) ?? 0) - unpaid);
    if (unpaid) waits.push({ trade: t, code: line.projectCode, unpaid });
    if (!line.projectCode) continue;
    const p = paid.get(line.projectCode) ?? paid.set(line.projectCode, { paid: 0, pending: 0 }).get(line.projectCode)!;
    p.paid += left - unpaid;
  }
  // owed 에는 이제 선급금이 아닌 미지급금만 남아 있다.
  const plan = new Map<string, number>();
  for (const x of o.planned) plan.set(tradeKey(x.tradeCode), (plan.get(tradeKey(x.tradeCode)) ?? 0) + Math.max(0, x.amount));
  for (const w of waits) {
    if (!w.trade) continue;   // 거래처 코드가 없으면 어느 지급 예정인지 알 수 없다
    const part = Math.min(w.unpaid, Math.max(0, (plan.get(w.trade) ?? 0) - (owed.get(w.trade) ?? 0)));
    plan.set(w.trade, (plan.get(w.trade) ?? 0) - part);
    if (w.code) paid.get(w.code)!.pending += part;
  }
  for (const q of o.requests) (paid.get(q.code) ?? paid.set(q.code, { paid: 0, pending: 0 }).get(q.code)!).pending += Math.round(q.amount);
  const rows: AdvanceRow[] = [];
  let prepaid = 0, pending = 0, cost = 0, known = 0;
  for (const [code, ls] of byProject) {
    const got = Math.max(0, advanceOf([], ls, o.asOf)), share = o.share(code), need = Math.round(got * share), p = paid.get(code), used = Math.min(need, p?.paid ?? 0), wait = Math.min(need - used, p?.pending ?? 0);
    known += got; cost += need;
    prepaid += used; pending += wait;
    if (got) rows.push({ kind: "행사", code, got, share, cost: need, paid: used, pending: wait });
  }
  rows.sort((a, b) => b.got - a.got);
  // 장부 잔액과 행사별 합의 차이: 남으면 행사 코드를 모르는 선수금(회사 비율), 모자라면 코드 없이 상계한 몫(어느 행사인지 몰라 같은 비율로 줄임).
  const need = cost, used = prepaid, wait = pending, share = known > total ? null : o.share(null);
  cost = share === null ? Math.round(cost * total / known) : cost + Math.round((total - known) * share);
  prepaid = Math.min(prepaid, cost);
  pending = Math.min(pending, cost - prepaid);
  if (total !== known) rows.push({ kind: share === null ? "코드 없이 상계" : "코드 모름", code: null, got: total - known, share, cost: cost - need, paid: prepaid - used, pending: pending - wait });
  return { total, cost, prepaid, pending, held: cost - prepaid, rows };
}

/** 잔액을 모르면 null. until = 어디까지 나갈 금액을 볼지(다음 달 말, SoonCash.nextEnd 와 같은 날). outs = 자금 전망에 넣은 확정 입출금 줄, taxes = 그 전망의 세금 목록(어느 줄이 세금인지와 금액 미정 건수). */
export function usableCash(o: { asOf: string; until: string; balance: number | null; advance: AdvanceHeld; outs: readonly CashEvent[]; taxes: readonly TaxItem[]; taxPlanIds?: ReadonlySet<string>; fixed: number | null }): Usable | null {
  if (o.balance === null) return null;
  const inSpan = (d: string) => d > o.asOf && d <= o.until, taxOf = new Map(o.taxes.flatMap((t) => [t.id, `${t.id}:accrued`, ...(t.planId ? [t.planId, `late:${t.planId}`] : [])].map((id) => [id, t] as const)));
  const outs = [
    ...o.outs.filter((e) => e.direction === "out" && inSpan(e.date)).map((e): UsableOut => {
      const t = taxOf.get(e.id), p = e as Partial<PlanItem>, plan = e.source === "plan";
      return { id: e.id, date: e.date, name: t ? taxName(t) : (plan && (p.tradeName || p.itemName)) || e.label, from: e.cat ?? (plan ? "자금계획" : e.source === "tax" ? "세금" : "그 밖"),
        tax: !!t || e.source === "tax" || !!o.taxPlanIds?.has(e.id.replace(/^late:/, "")), amount: e.amount, state: e.basis ? "추정" : "확정" };
    }),
    // 기간이 안 끝났고 추정할 자료도 없는 세금: 빼지 않고 있다는 것만 남긴다.
    ...o.taxes.filter((t) => t.status === "unknown" && inSpan(t.due) && (t.estimate ?? t.accrued) === undefined).map((t): UsableOut => ({ id: t.id, date: t.due, name: taxName(t), from: "세금", tax: true, amount: null, state: "미정" })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const sum = (tax: boolean) => outs.reduce((s, x) => s + (x.tax === tax ? x.amount ?? 0 : 0), 0), n = (state: UsableOut["state"]) => outs.filter((x) => x.tax && x.state === state).length;
  const out = sum(false), tax = sum(true), held = o.advance.held - o.advance.pending, amount = o.balance - out - tax - held;
  return { balance: o.balance, advance: o.advance, outs, until: o.until, out, tax, taxRough: n("추정"), taxUnknown: n("미정"), held, amount, fixed: o.fixed, months: o.fixed ? amount / o.fixed : null };
}
