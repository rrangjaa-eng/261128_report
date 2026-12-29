// 입금 예정 표가 읽는 자료: 자금계획 입금 줄과 약속한 날이 지난 입금마다, 그 계산서 전표에서 읽은 날짜·프로젝트·부가세와 거래처가 지금까지 준 날.
// 원전표로 전표 하나가 정해질 때만 적고, 못 이으면 비운다(짐작하지 않음).
import type { InvoiceInfo, ReportModel } from "./model";
import type { JournalLine } from "../calc/journal";
import type { PlanItem } from "../calc/cashflow";
import { arId } from "../calc/inflow";
import { TRADE_RECEIVABLE, inAny, isCode, kindOf } from "../calc/accounts";
import { soleVoucherLines, tradeKey, voucherKey, type PlanLink } from "../calc/keys";
import type { TradeReceivable } from "../calc/receivables";
import { plValue } from "../calc/profit";
import { lineId, toIso } from "../calc/util";

/** 매출 전표 한 장에서: 날짜 · 부가세 뺀 금액(매출 대변) · 부가세(예수금 대변) · 프로젝트 코드. 외상매출금 줄이 하나가 아니면 어느 몫인지 몰라 금액은 비운다. */
export function invoiceOf(lines: readonly JournalLine[]): Pick<InvoiceInfo, "invoice" | "net" | "vat"> & { codes: string[] } {
  const sales = lines.filter((l) => kindOf(l.account) === "매출"), vat = (xs: readonly JournalLine[]) => xs.reduce((a, l) => a + l.credit - l.debit, 0);
  const one = sales.length > 0 && lines.filter((l) => l.debit > 0 && inAny(l.account, TRADE_RECEIVABLE)).length === 1;
  return { invoice: lines[0] ? toIso(lines[0].date) : null, net: one ? sales.reduce((a, l) => a + plValue(l), 0) : null, vat: one ? vat(lines.filter((l) => isCode(l.account, "vatPayable"))) : null,
    codes: [...new Set(sales.map((l) => l.projectCode).filter(Boolean))] as string[] };
}

export interface IncomingInput {
  plan: PlanItem[]; done: ReadonlySet<string>; links: PlanLink[]; vouchers: ReadonlyMap<string, readonly JournalLine[]>; trades: TradeReceivable[];
  /** 약속한 날이 지난 입금(미수): 화면 id 와 계산에서 쓰는 id(late:계획 줄 · ar:거래처:순번). */
  late: { id: string; src: string }[];
  asOf: string; end4: string; rid: (id: string) => string; projectName: (code: string) => string;
}
/** 거래처가 준 날은 가까운 것부터 이만큼만 보인다. */
const PAID_SHOWN = 5;

export function incomingOf(x: IncomingInput): NonNullable<ReportModel["incoming"]> {
  const link = new Map(x.links.map((l) => [l.planId, l])), item = new Map(x.plan.map((p) => [p.id, p]));
  const trade = (code: string | undefined) => { const t = tradeKey(code ?? ""); return t ? `t:${t}` : ""; };
  const info = (lines: readonly JournalLine[], key: string, day: string | null = null, ref: string | null = null): InvoiceInfo => {
    const { codes, ...v } = invoiceOf(lines);
    return { ...v, invoice: v.invoice ?? (day && toIso(day)), projects: codes.map((c) => ({ code: x.rid(c), name: x.projectName(c) })), key, ...(ref ? { ref } : {}) };
  };
  const ofPlan = (id: string) => { const l = link.get(id); return info(soleVoucherLines(l, x.vouchers), trade(item.get(id)?.tradeCode), l?.originDate ?? null, item.get(id)?.ref); };
  const voucherOfLine = new Map<string, readonly JournalLine[]>();
  for (const ls of x.vouchers.values()) for (const l of ls) if (l.debit > 0 && inAny(l.account, TRADE_RECEIVABLE)) voucherOfLine.set(lineId(l), ls);
  const open = new Map<string, { o: TradeReceivable["open"][number]; key: string }>(x.trades.flatMap((t) => t.open.map((o, i) => [arId(t.tradeCode, i), { o, key: trade(t.tradeCode) }] as const)));
  const ofLate = (src: string) => { const a = open.get(src); return a ? { ...info(voucherOfLine.get(a.o.evidence) ?? [], a.key, a.o.date), guess: true } : ofPlan(src.replace(/^late:/, "")); };

  // 오늘 들어올 것도 아직 안 들어왔으면 보인다(주간 보고의 4주 일정은 내일부터라 거기엔 없다).
  const rows = x.plan.filter((p) => p.direction === "in" && (p.date > x.asOf || (p.date === x.asOf && !x.done.has(p.id))))
    .map((p) => ({ src: p.id, id: x.rid(`in:${p.id}`), key: trade(p.tradeCode) || `item:${p.itemCode}`, client: p.tradeName || p.itemName || p.label, due: toIso(p.date), amount: p.amount, in4w: p.date <= x.end4 }))
    .sort((a, b) => a.due.localeCompare(b.due) || b.amount - a.amount);
  const paid = Object.fromEntries(x.trades.flatMap((t) => { const k = trade(t.tradeCode), xs = t.settled.filter((s) => s.paidOn <= x.asOf && s.amount > 0).sort((a, b) => b.paidOn.localeCompare(a.paidOn)).slice(0, PAID_SHOWN);
    return k && xs.length ? [[k, xs.map((s) => ({ ...s, date: toIso(s.date), paidOn: toIso(s.paidOn) }))]] : []; }));
  return { rows: rows.map(({ src: _s, ...r }) => r), of: Object.fromEntries([...rows.map((r) => [r.id, ofPlan(r.src)]), ...x.late.map((l) => [l.id, ofLate(l.src)])]), paid };
}
