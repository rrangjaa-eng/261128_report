// 실제로 쓸 수 있는 자금: 통장 잔액 − 행사 전에 미리 받아 아직 쓰지 않은 선수금 − 곧 납부할 부가세·원천세.
// 남은 선수금 = 선수금 잔액 − 그 행사에 이미 지급한 선급금(행사마다 선수금까지만). 행사는 프로젝트 코드로만 잇는다.
// 이 몫(advanceHeld)은 대표 보고 항목과 결산의 「배당에 쓸 수 있는 현금」(closing/divadvice.ts)이 함께 쓴다.
import { inGroup } from "./accounts";
import type { TaxItem } from "./cashflow";
import type { JournalLine } from "./journal";
import { tradeKey } from "./keys";
import { accountBalances, type OpeningEntry } from "./ledger";
import type { Prepaid } from "./prepaid";

export interface AdvanceHeld {
  /** 선수금 잔액. */
  total: number;
  /** 그 행사들에 이미 지급한 선급금(행사마다 선수금까지만). */
  prepaid: number;
  /** 전표만 있고 아직 지급하지 않은 선급금(prepaid 에 넣지 않음, 남은 선수금까지만). 예정 출금을 따로 빼는 곳(배당 판단)이 두 번 빼지 않게 쓴다. */
  pending: number;
  /** 아직 쓰지 않은 몫 = total − prepaid. */
  held: number;
}
export interface Usable {
  balance: number; advance: AdvanceHeld;
  /** 기준일 다음 날부터 until 까지 납부할 부가세·원천세. 기간이 안 끝난 건은 자금 전망의 추정(없으면 지금까지 쌓인 금액)으로 넣고 taxRough, 그것도 없으면 넣지 않고 taxUnknown 으로 센다. */
  tax: number; taxRough: number; taxUnknown: number; until: string;
  amount: number;
  /** 한 달 고정비로 나눈 개월 수. 고정비를 모르면 null. */
  fixed: number | null; months: number | null;
}

const isAdvance = (l: { account: string }) => inGroup(l.account, "advanceReceived");
/** 선수금은 대변 잔액이라 장부 잔액(차변−대변)의 부호를 바꾼다. */
const advanceOf = (opening: OpeningEntry[], lines: JournalLine[], asOf: string) =>
  -[...accountBalances(opening, lines, asOf).values()].reduce((s, b) => s + b.balance, 0);

/**
 * opening·lines = 올해 초기이월과 분개장(잔액), allLines = 작년 + 올해 분개장(행사별로 나누기).
 * payables = 거래처별 미지급금 잔액. 선급금 전표는 미지급금으로 먼저 잡히므로, 그 거래처에 아직 남은 미지급금만큼은 지급 전으로 본다(늦은 전표부터).
 */
export function advanceHeld(o: { asOf: string; opening: OpeningEntry[]; lines: JournalLine[]; allLines: JournalLine[]; prepaid: Prepaid; payables: { tradeCode: string; balance: number }[] }): AdvanceHeld {
  const total = Math.max(0, advanceOf(o.opening.filter(isAdvance), o.lines.filter(isAdvance), o.asOf));
  const byProject = new Map<string, JournalLine[]>();
  for (const l of o.allLines) if (l.projectCode && isAdvance(l)) (byProject.get(l.projectCode) ?? byProject.set(l.projectCode, []).get(l.projectCode)!).push(l);
  const owed = new Map<string, number>();
  for (const p of o.payables) owed.set(tradeKey(p.tradeCode), (owed.get(tradeKey(p.tradeCode)) ?? 0) + Math.max(0, p.balance));
  const paid = new Map<string, { paid: number; pending: number }>();
  for (const { line, left } of [...o.prepaid.open].reverse()) {
    const t = tradeKey(line.tradeCode), unpaid = Math.min(left, owed.get(t) ?? 0);
    owed.set(t, (owed.get(t) ?? 0) - unpaid);
    if (!line.projectCode) continue;
    const p = paid.get(line.projectCode) ?? paid.set(line.projectCode, { paid: 0, pending: 0 }).get(line.projectCode)!;
    p.paid += left - unpaid; p.pending += unpaid;
  }
  let prepaid = 0, pending = 0;
  for (const [code, ls] of byProject) {
    const got = Math.max(0, advanceOf([], ls, o.asOf)), p = paid.get(code), used = Math.min(got, p?.paid ?? 0);
    prepaid += used; pending += Math.min(got - used, p?.pending ?? 0);
  }
  prepaid = Math.min(prepaid, total); pending = Math.min(pending, total - prepaid);
  return { total, prepaid, pending, held: total - prepaid };
}

/** 잔액을 모르면 null. until = 세금을 어디까지 볼지(다음 달 말, SoonCash.nextEnd 와 같은 날). */
export function usableCash(o: { asOf: string; until: string; balance: number | null; advance: AdvanceHeld; taxes: readonly TaxItem[]; fixed: number | null }): Usable | null {
  if (o.balance === null) return null;
  const due = o.taxes.filter((t) => t.due > o.asOf && t.due <= o.until && t.status !== "none");
  const guess = (t: TaxItem) => t.estimate ?? t.accrued, open = due.filter((t) => t.amount === null);
  const tax = due.reduce((s, t) => s + (t.amount ?? guess(t) ?? 0), 0), unknown = open.filter((t) => guess(t) === undefined).length, amount = o.balance - o.advance.held - tax;
  return { balance: o.balance, advance: o.advance, tax, taxRough: open.length - unknown, taxUnknown: unknown, until: o.until, amount, fixed: o.fixed, months: o.fixed ? amount / o.fixed : null };
}
