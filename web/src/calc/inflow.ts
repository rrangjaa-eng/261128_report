// 들어올 돈 예상(확정 잔액에 넣지 않고 '예상'으로 따로).
// - 자금계획 입금은 그대로 확정 일정(cashflow). 예정일이 지났는데 아직 남은 입금은 이번 주 금요일 '예상 입금'으로 옮긴다.
// - 미수(외상매출금 남은 매출)는 자금계획 입금과 먼저 잇는다. 이으면 자금계획 날짜·금액(확정 일정)만 센다.
//   1) 자금계획 비고(rmk_fplan)의 원전표(거래처코드·원전표일자)와 금액이 같은 미수.
//   2) 비고에 원전표가 없는 자금계획 입금은 거래처코드(tradeKey)·금액이 같은 미수. 그런 미수가 둘 이상이면 고르지 않고 '확인 필요'(ambiguous).
//   3) 같은 거래처의 자금계획 입금이 남았는데 금액·날짜가 안 맞으면 예상에 더하지 않고 '금액 다름(mismatch)'으로 보여 준다.
//   4) 자금계획에 그 거래처 입금이 없는 미수만 예상 입금일을 짐작(dateAssumed)하고 notInPlan 에 적는다(사용자 결정 2026-11-30: 오차 줄이기).
//      걸리는 날 = 그 거래처(코드)의 실제 입금 습관(다 받은 매출 2건 이상, 금액 가중 평균) → 없으면 회사 전체 실제 평균 → 그것도 없으면 60일.
//      그날이 지났으면 이번 주 금요일. 다만 그 거래처가 지금까지 가장 늦게 받은 날(습관 없으면 회사 평균의 두 배)보다 더 밀린 미수는
//      이번 주에 들어온다고 보지 않고 '밀린 미수'(stale)로 따로 둔다(예상 입금에 넣지 않음). 날짜 모르는 작년 잔액은 날짜 없음 목록.
// - 예정일이 지났는데 아직 남은 자금계획 지급도 같은 방식으로 이번 주 금요일 '예상 출금'(latePlanOutflows).
// - 거래처 이름은 쓰지 않는다. 정기예금 만기 해제는 예적금 자료를 모으지 않아 넣지 않는다.
import { inAny, TRADE_PAYABLES, type CodeSet } from "./accounts";
import type { CashEvent, PlanItem } from "./cashflow";
import { payables, receivables, type Receivables } from "./receivables";
import { addDays, daysBetween, weekdayOf, mdSlash as md, mdKo } from "./util";
import { payDayFrom, payFriday } from "./bizday";
import { openingGaps, type TradeChain } from "./openingtrade";
import { linkPlanToJournal, planOrigin, tradeKey, voucherKey } from "./keys";
import type { JournalLine, RawRow } from "./journal";
import { howRows } from "./how";
import { wonT } from "./money";

/** 매출 입금은 보통 세금계산서 작성일로부터 60일 뒤(사용자 업무 규칙). 회수 가정·늦은 거래처·성적표 「넘김」이 모두 이 값 하나(중복 계산 묶음 12). */
export const AR_DAYS = 60;
const weekday = weekdayOf;
/** 기준일 다음 날부터 첫 출금일(payDayFrom 한 규칙). 예상(어림) 날짜를 놓는 데 쓴다: 장부가 들어온 날은 지난 날로 본다.
 *  금요일 출금 표의 날은 bizday.ts payDayFrom(오늘) — 금요일 당일이면 그날(report/fromCalc.ts payDate). */
export const thisWeekFriday = (asOf: string): string => payDayFrom(addDays(asOf, 1));
/** 출금일(YYYYMMDD, thisWeekFriday 값)의 바로 앞 출금일. 그 전날을 기준일로 thisWeekFriday 를 세면 이 날이 된다(지급 주 고르기, 사용자 카드 2026-12-17). */
export function prevPayFriday(payDate: string): string {
  const fri = addDays(payDate, (5 - weekday(payDate) + 7) % 7);   // 출금일이 든 주의 금요일(당긴 날이면 그 주 금요일)
  return payFriday(addDays(fri, -7));
}

/**
 * 자금계획 줄이 장부에서 이미 끝났는지(지급·입금됨), 코드와 잔액으로만 확인한다.
 * 비고의 원전표(거래처코드·일자·금액)로 장부의 외상매입금·미지급금(지급) 또는 외상매출금(입금) 줄을 찾은 줄만 본다.
 * 그 거래처의 장부일 잔액(초기이월 + 분개장)을 같은 거래처 자금계획 줄에 예정일이 늦은 것부터 채워 보고, 잔액이 모자라 못 채운 줄을 끝난 것으로 본다
 * (장부에 줄 돈·받을 돈이 그만큼 남아 있지 않으므로). 초기이월이 없거나 원전표를 못 찾은 줄은 판단하지 않는다(끝나지 않은 것으로 둠).
 */
/** 장부: 올해 분개장·초기이월, 작년 분개장(원전표가 작년인 자금계획 줄을 잇고, 이월이 넘어왔는지 보는 데 씀), 작년 초 거래처별 잔액(tradeChain).
 *  bookDay·planDay: 장부·자금계획을 받은 날(fromCaptures). 다르면 겹치는 기간을 맞춘다. 모르면 비움. */
export interface Book { lines: JournalLine[]; openingRows: RawRow[] | null; prevLines?: JournalLine[] | null; tradeChain?: TradeChain | null; bookDay?: string | null; planDay?: string | null }
/** 장부를 자금계획보다 나중에 받았으면 자금계획을 받은 날(그 뒤 장부는 자금계획이 모름), 아니면 null. */
const planBehind = (b: Book): string | null => (b.bookDay && b.planDay && b.planDay < b.bookDay ? b.planDay : null);

export const settledPlanIds = (plan: PlanItem[], book: Book, asOf: string): Set<string> => planSettlement(plan, book, asOf).done;
/** done = 끝난 줄, judged = 판정할 수 있었던 줄. judged 에 없는 줄은 「안 끝남」이 아니라 「모름」이다.
 *  left = 일부만 받은 입금 줄에 남은 금액(그 거래처 미수가 그만큼만 남음). 지급은 줄이지 않는다(나갈 금액을 작게 보이지 않게). */
export interface PlanSettlement { done: Set<string>; judged: Set<string>; left: Map<string, number> }
export function planSettlement(plan: PlanItem[], book: Book, asOf: string): PlanSettlement {
  const { lines, openingRows, prevLines, tradeChain } = book;
  const done = new Set<string>(), judged = new Set<string>(), partly = new Map<string, number>();
  if (!openingRows) return { done, judged, left: partly };
  const bal = {
    out: new Map(payables(lines, openingRows, asOf).trades.map((t) => [tradeKey(t.tradeCode), t.balance])),
    in: new Map(receivables(lines, openingRows, asOf).trades.map((t) => [tradeKey(t.tradeCode), t.balance])),
  };
  const ok: Record<"in" | "out", readonly CodeSet[]> = { out: TRADE_PAYABLES, in: ["receivable"] };
  // 올해 초 거래처별 잔액을 모르면(초기이월이 거래처별로 안 나뉘었거나 아직 이월 전) 잔액 0은 「끝남」이 아니라 「모름」이다. 입금·지급 같은 규칙.
  const known = (dir: "in" | "out") => !openingGaps(openingRows, prevLines ?? null, (c) => inAny(c, ok[dir]), tradeChain).size;
  const sure = { in: known("in"), out: known("out") };
  // 자금계획을 받은 뒤 장부에 들어온 지급·입금 금액. 한 전표에서 여러 건을 따로 냈으면 건별로 보고,
  // 새로 생긴 줄이 같은 전표·거래처에 함께 있으면 순액으로 본다(외상매입금↔미지급금으로 옮긴 전표는 지급이 아님).
  // 그 뒤 새 매입·매출을 같은 금액으로 바로 끝낸 것은 옛 계획 줄을 끝낸 것이 아니라서 뺀다(2026-12-24).
  const since = planBehind(book), paidExact = new Map<string, number[]>();
  if (since) {
    const nets = new Map<string, { g: string; date: string; vals: number[] }>();
    for (const l of lines) {
      if (l.date <= since || l.date > asOf) continue;
      const dir = inAny(l.account, TRADE_PAYABLES) ? "out" : inAny(l.account, ok.in) ? "in" : null, t = tradeKey(l.tradeCode);
      if (!dir || !t) continue;
      const g = `${dir}|${t}`, k = `${voucherKey(l)}|${g}`, x = nets.get(k) ?? nets.set(k, { g, date: l.date, vals: [] }).get(k)!;
      x.vals.push(dir === "out" ? l.credit - l.debit : l.debit - l.credit);
    }
    const all = [...nets.values()].flatMap(({ g, date, vals }) => (vals.every((v) => v <= 0) ? vals : [vals.reduce((a, v) => a + v, 0)]).map((net) => ({ g, date, net }))).sort((a, b) => a.date.localeCompare(b.date)), used = new Set<object>();
    for (const x of all) if (x.net > 0) {
      const pay = all.find((p) => !used.has(p) && p.g === x.g && p.net === -x.net && p.date >= x.date);
      if (pay) used.add(pay);
    }
    for (const p of all) if (p.net < 0 && !used.has(p)) (paidExact.get(p.g) ?? paidExact.set(p.g, []).get(p.g)!).push(-p.net);
  }
  const links = linkPlanToJournal(plan, lines, prevLines);
  const groups = new Map<string, PlanItem[]>();
  plan.forEach((p, i) => {
    const k = links[i]!, t = tradeKey(p.tradeCode);
    if (k.originDate && k.originDate > asOf) return;   // 기준일 뒤 날짜로 미리 넣은 원전표는 그날 잔액에 아직 없다: 잔액이 모자란 것이 낸 증거가 아니다
    // 같은 키 원전표가 「여럿」이어도 거래처·금액·계정이 같아 어느 것이든 결과가 같다.
    if ((k.status !== "하나" && k.status !== "여럿") || !k.account || !inAny(k.account, ok[p.direction]) || !t) return;
    const g = `${p.direction}|${t}`;
    (groups.get(g) ?? groups.set(g, []).get(g)!).push(p);
  });
  for (const [g, ps] of groups) {
    const [dir, t] = g.split("|") as ["in" | "out", string];
    // 계획을 받은 뒤 그 금액을 그대로 낸 전표가 있는 줄은 끝난 것(예정일이 이른 줄부터). 새 매입이 남아 잔액이 커 보여도 상관없다.
    const byDate = [...ps].sort((a, b) => a.date.localeCompare(b.date)), exact = paidExact.get(g) ?? [];
    for (const p of byDate) {
      const i = exact.indexOf(p.amount);
      if (i >= 0) { exact.splice(i, 1); done.add(p.id); }
    }
    // 여러 줄을 한 번에 냈으면(실제로 흔함) 예정일 하루치 합, 또는 이어진 예정일 여러 날의 합이 그 금액과 꼭 같을 때 그 줄들이 끝난 것.
    for (const v of exact) {
      const open = byDate.filter((p) => !done.has(p.id)), days = [...new Set(open.map((p) => p.date))];
      const sumOf = (a: number, b: number) => open.filter((p) => p.date >= days[a]! && p.date <= days[b]!);
      search: for (let n = 0; n < days.length; n++) for (let a = 0; a + n < days.length; a++) {
        const run = sumOf(a, a + n);
        if (run.reduce((s, p) => s + p.amount, 0) === v) { for (const p of run) done.add(p.id); break search; }
      }
    }
    for (const p of ps) if (done.has(p.id)) judged.add(p.id);
    let left = bal[dir].get(t) ?? 0;
    if (!sure[dir]) continue;   // 그대로 둔다(위 paidExact 로 찾은 것만 끝난 것)
    for (const p of ps) judged.add(p.id);
    for (const p of byDate.reverse()) {
      if (done.has(p.id)) continue;
      if (left + 1e-6 >= p.amount) { left -= p.amount; continue; }
      if (dir === "in" && left > 0.5) { partly.set(p.id, left); left = 0; continue; }
      // 앞날 줄은 확실할 때만 끝난 것으로 본다. 일부만 냈거나 애매하면 남긴다(나갈 금액을 작게 보이지 않게).
      if (p.date > asOf && left > 0) continue;
      done.add(p.id);
    }
  }
  return { done, judged, left: partly };
}

/**
 * 앞날 예상에 쓸 자금계획 줄. 입금은 그 거래처에 남은 미수까지만 센다: 다 받은 앞날 줄은 빼고 일부만 받은 줄은 남은 금액으로 줄인다(4-3, 2026-12-29).
 * 지급은 자금계획을 장부보다 먼저 받았을 때만 그 사이 장부에서 끝난 앞날 줄(예정일이 기준일 뒤)을 뺀다.
 * 위하고 자금계획은 끝난 줄이 목록에서 없어지므로 나중에 받은 계획이면 볼 것이 없다. 지난 줄은 latePlanOutflows·expectedInflows 가 같은 판정으로 뺀다.
 * s: 받은 계획 전체로 한 번 판정한 것(planSettlement). 걸러 낸 목록으로 다시 판정하면 한 지급을 두 번 쓰게 되므로 뒤 계산도 이 판정을 함께 쓴다.
 */
export function openPlan(plan: PlanItem[], asOf: string, book: Book, s: PlanSettlement = planSettlement(plan, book, asOf)): PlanItem[] {
  const behind = !!planBehind(book);
  return plan.filter((p) => p.date <= asOf || !s.done.has(p.id) || (p.direction === "out" && !behind))
    .map((p) => { const left = s.left.get(p.id); return left == null ? p : { ...p, amount: left, billed: p.amount }; });
}
/** 장부와 자금계획을 받은 날이 다르면 알릴 한 줄. 같거나 모르면 null. */
export function receivedGap(bookDay: string | null, planDay: string | null): string | null {
  if (!bookDay || !planDay || bookDay === planDay) return null;
  return `장부는 ${mdKo(bookDay)}, 자금계획은 ${mdKo(planDay)}에 받은 것이라 그 사이 입금·출금이 예상에서 빠지거나 두 번 들어갈 수 있습니다. 자료 수집에서 함께 받아 주세요.`;
}

/**
 * 예정일이 지났는데(장부일 포함) 자금계획에 아직 남아 있는 지급 → 이번 주 금요일 '예상 출금'(사용자 결정 2026-11-30).
 * 지난 입금과 같은 방식. 확정 잔액에는 넣지 않고 forecastWeeks·forecastMonths 의 expected 로 넘긴다.
 * done(settledPlanIds, 받은 계획 전체로 한 번 판정한 것)을 주면 장부에서 이미 낸 것으로 확인되는 줄은 빼고 paid 에 적는다(예전 프로그램: 이미 낸 것을 또 나갈 돈으로 세던 문제).
 * 확인이 안 되는 줄은 아직 안 낸 것으로 본다.
 */
/** paid: 장부에서 이미 나간 것으로 찾은 줄(기준일까지). events: 아직 안 나간 지난 줄 → 다음 출금일 예상.
 *  payDate(금요일 출금일)가 기준일과 같으면(금요일 당일) 그날 줄은 금요일 출금(payouts)이라 예상에 넣지 않는다(paid 판정은 함께 함). */
export function latePlanOutflows(plan: PlanItem[], asOf: string, done: Set<string> = new Set(), payDate: string | null = null): { events: ExpectedOut[]; paid: string[] } {
  const fri = thisWeekFriday(asOf), today = payDate === asOf ? asOf : null;
  const late = plan.filter((p) => p.direction === "out" && p.date <= asOf);
  return {
    paid: late.filter((p) => done.has(p.id)).map((p) => p.id),
    events: late.filter((p) => !done.has(p.id) && p.date !== today).map((p) => ({
      id: `late:${p.id}`, planId: p.id, date: fri, direction: "out" as const, amount: p.amount, source: "plan" as const, label: `${p.label} (예정일 지남)`, lateFrom: p.date, cat: "예정일 지난 자금계획",
      how: howRows(["금액", p.amount, "자금계획 그대로"], ["넣은 까닭", `지급 예정일 ${md(p.date)}이 지났는데 자금계획에 남아 있음`], ["장부 확인", "이미 지급한 것으로 확인되지 않음"], ["날짜", "이번 주 금요일"]),
    })),
  };
}

export interface ExpectedOut extends CashEvent { lateFrom: string; planId: string }
/** client: 보일 거래처(없으면 자금항목). 보고는 label 글을 잘라 쓰지 않고 이 칸을 쓴다(땜빵 조사 묶음 2). */
export interface ExpectedIn extends CashEvent { lateFrom?: string; client?: string }
export interface InflowMismatch { tradeCode: string; tradeName: string; open: number[]; plan: { planId: string; date: string; amount: number }[] }

/** 거래처코드(tradeKey)별 실제 입금 습관. collection.ts collectionHabits 의 결과를 넘긴다. */
export interface InflowHabits { byTrade: Map<string, { avgDays: number; maxDays: number; count: number }>; companyDays: number | null }
const MIN_HABIT = 2;

/** 미수 한 줄(거래처의 i번째 남은 매출)의 이름. inPlan·stale·events 가 이 이름을 쓴다. */
export const arId = (tradeCode: string, i: number) => `ar:${tradeCode}:${i}`;
export function expectedInflows(inp: { plan: PlanItem[]; receivables: Receivables; asOf: string; done?: Set<string>; habits?: InflowHabits }): {
  /** 미수 → 자금계획에 잡힌 입금 예정일. 그 미수를 다 받는 계획이 아직 안 지난 날로 있을 때만. */
  planned: Map<string, string>;
  events: ExpectedIn[]; inPlan: { id: string; planId: string }[]; notInPlan: string[]; mismatch: InflowMismatch[];
  ambiguous: { planId: string; ids: string[] }[];
  /** 날짜를 짐작한(자금계획에 없는) 미수 금액 합. */
  assumedTotal: number;
  undated: { tradeName: string; amount: number }[];
  /** 그 거래처가 지금까지 받은 것보다 더 밀린 미수(예상 입금에 넣지 않음). */
  stale: { id: string; tradeName: string; date: string; amount: number; days: number; limit: number }[];
} {
  const { asOf } = inp;
  const fri = thisWeekFriday(asOf);
  const events: ExpectedIn[] = [];
  const inPlan: { id: string; planId: string }[] = [];
  const notInPlan: string[] = [];
  const mismatch: InflowMismatch[] = [];
  const ambiguous: { planId: string; ids: string[] }[] = [];
  const undated: { tradeName: string; amount: number }[] = [];
  const stale: { id: string; tradeName: string; date: string; amount: number; days: number; limit: number }[] = [];
  const daysFor = (key: string): { days: number; limit: number; basis: string } => {
    const h = key ? inp.habits?.byTrade.get(key) : undefined;
    if (h && h.count >= MIN_HABIT) return { days: h.avgDays, limit: Math.max(h.maxDays, h.avgDays), basis: `이 거래처 실제 평균 ${h.avgDays}일` };
    const c = inp.habits?.companyDays;
    if (c) return { days: c, limit: 2 * c, basis: `회사 실제 평균 ${c}일` };
    return { days: AR_DAYS, limit: Infinity, basis: `${AR_DAYS}일 가정` };
  };
  const planIn = inp.plan.filter((p) => p.direction === "in").map((p) => { const o = planOrigin(p.remark, p.tradeCode); return { p, key: tradeKey(p.tradeCode), origin: o.ok ? o.date : null }; });
  const used = new Set<string>();

  // 장부에서 이미 들어온 것으로 확인되는 지난 입금은 다시 세지 않는다(done = 받은 계획 전체로 한 번 판정한 끝난 줄).
  for (const { p } of planIn) if (p.date <= asOf && !inp.done?.has(p.id)) {
    events.push({ id: `late:${p.id}`, date: fri, direction: "in", amount: p.amount, source: "plan", label: `${p.label} (예정일 지남)`, client: p.tradeName || p.itemName, lateFrom: p.date, cat: "예정일 지난 자금계획",
      how: howRows(["금액", p.amount, p.billed ? `자금계획 ${wonT(p.billed)} 가운데 아직 안 들어온 미수` : "자금계획 그대로"], ["넣은 까닭", `입금 예정일 ${md(p.date)}이 지났는데 자금계획에 남아 있음`], ["장부 확인", "이미 들어온 것으로 확인되지 않음"], ["날짜", "이번 주 금요일"]) });
  }

  type Open = { t: Receivables["trades"][number]; key: string; id: string; date: string; amount: number };
  const opens: Open[] = [];
  for (const t of inp.receivables.trades) {
    t.open.forEach((o, i) => {
      if (o.amount <= 0) return;
      if (!o.date) { undated.push({ tradeName: t.tradeName, amount: o.amount }); return; }
      opens.push({ t, key: tradeKey(t.tradeCode), id: arId(t.tradeCode, i), date: o.date, amount: o.amount });
    });
  }
  const done = new Set<string>();
  const take = (o: Open, x: (typeof planIn)[number]) => { used.add(x.p.id); done.add(o.id); inPlan.push({ id: o.id, planId: x.p.id }); };
  // 1) 원전표(거래처코드·원전표일자)·금액. 같은 키 미수는 날짜·금액·거래처가 모두 같아 어느 쪽이든 결과가 같다.
  for (const o of opens) {
    const hit = o.key ? planIn.find((x) => !used.has(x.p.id) && x.origin === o.date && x.key === o.key && x.p.amount === o.amount) : undefined;
    if (hit) take(o, hit);
  }
  // 2) 원전표 없는 자금계획 입금: 거래처코드·금액이 같은 미수가 하나일 때만.
  for (const x of planIn) {
    if (used.has(x.p.id) || x.origin || !x.key) continue;
    const cands = opens.filter((o) => !done.has(o.id) && o.key === x.key && o.amount === x.p.amount);
    if (cands.length === 1) take(cands[0]!, x);
    else if (cands.length > 1) { used.add(x.p.id); cands.forEach((o) => done.add(o.id)); ambiguous.push({ planId: x.p.id, ids: cands.map((o) => o.id) }); }
  }

  // 짝이 정해진 미수는 그 계획의 날, 나머지는 거래처마다 남은 계획(예정일 순)으로 이른 미수부터 채운다(나눠 받기·한 번에 받기).
  const planned = new Map<string, string>(), dateOf = new Map(planIn.map((x) => [x.p.id, x.p.date])), paired = new Set(inPlan.map((x) => x.planId));
  for (const x of inPlan) if (dateOf.get(x.planId)! >= asOf) planned.set(x.id, dateOf.get(x.planId)!);
  const spare = new Map<string, { date: string; left: number }[]>();
  for (const x of planIn) if (x.key && !paired.has(x.p.id) && !inp.done?.has(x.p.id)) (spare.get(x.key) ?? spare.set(x.key, []).get(x.key)!).push({ date: x.p.date, left: x.p.amount });
  for (const ps of spare.values()) ps.sort((a, b) => a.date.localeCompare(b.date));
  const matched = new Set(inPlan.map((x) => x.id));
  for (const o of opens) {
    const ps = matched.has(o.id) ? undefined : spare.get(o.key);
    let need = o.amount, first = "", last = "";
    while (ps?.length && need > 0.5) { const p = ps[0]!, use = Math.min(p.left, need); first ||= p.date; last = p.date; need -= use; p.left -= use; if (p.left <= 0.5) ps.shift(); }
    if (last && need <= 0.5 && first >= asOf) planned.set(o.id, last);
  }

  const byTrade = new Map<string, InflowMismatch>();
  for (const o of opens) {
    if (done.has(o.id)) continue;
    const rest = o.key ? planIn.filter((x) => !used.has(x.p.id) && x.key === o.key) : [];
    if (rest.length) {
      const m = byTrade.get(o.key) ?? { tradeCode: o.t.tradeCode, tradeName: o.t.tradeName, open: [], plan: rest.map((x) => ({ planId: x.p.id, date: x.p.date, amount: x.p.amount })) };
      if (!byTrade.has(o.key)) { byTrade.set(o.key, m); mismatch.push(m); }
      m.open.push(o.amount);
      continue;
    }
    notInPlan.push(o.id);
    const d = daysFor(o.key);
    const age = daysBetween(o.date, asOf);
    if (age > d.limit) { stale.push({ id: o.id, tradeName: o.t.tradeName, date: o.date, amount: o.amount, days: age, limit: d.limit }); continue; }
    const due = addDays(o.date, d.days);
    const ev: ExpectedIn = { id: o.id, date: due > asOf ? due : fri, direction: "in", amount: o.amount, source: "receivable", client: o.t.tradeName, label: `${o.t.tradeName} 미수(매출 ${o.date}, 자금계획에 없음, ${d.basis})`, dateAssumed: true, cat: "자금계획에 없는 미수",
      how: howRows(["금액", o.amount, "장부 외상매출금(108)에 남은 이 거래처 미수"], ["남은 미수 세는 법", "먼저 난 매출부터 입금으로 지움"], ["입금까지 걸리는 날", d.basis],
        ["날짜", `매출일 ${md(o.date)} + ${d.days}일${due <= asOf ? "이 이미 지나 이번 주 금요일" : ""}`], ["날짜를 계산한 까닭", "자금계획에 이 거래처 입금이 없음"]) };
    if (due <= asOf) ev.lateFrom = due;
    events.push(ev);
  }
  const assumedTotal = events.filter((e) => e.source === "receivable").reduce((a, e) => a + e.amount, 0);
  return { planned, events, inPlan, notInPlan, mismatch, ambiguous, assumedTotal, undated, stale };
}
