// 자금계획에 없는 '매달 꼭 나갈 돈'(카드 대금·급여·임차료·보험료·이자 등) → 예상 출금(사용자 결정 2026-11-30: 앞 석 달 평균).
// 예전 프로그램: 자금계획에 손으로 넣지 않은 고정 지출이 전망에서 빠져 잔액이 많게 보였다.
// - 장부에서 실제로 현금·예금이 나간 전표만 본다(현금·예금 대변이 있는 전표). 그 전표의 차변 줄로 무슨 돈인지 나눈다(코드로만).
//     판관비(801~900, 감가상각 제외) → sga:계정묶음[:거래처코드] · 영업외비용(931~997) → nonop:계정묶음[:거래처코드]
//     미지급금(253) → card:카드사 또는 ap:거래처코드 · 미지급비용(262) → acc:거래처코드 (거래처코드가 없는 줄은 한데 묶음)
//   전표의 현금 순출금을 차변 금액 비율로 나눈다(급여 전표: 급여 차변 100 / 예수금 대변 10 / 예금 대변 90 → 급여로 나간 돈 90).
// - 세지 않는 것(다른 규칙이 이미 셈): 외상매입금(251)·원가(451~799) = 프로젝트 남은 예산, 예수금·부가세(254·255·261) = 세금 납부,
//   차입금 원금 = 차입금 만기, 자산 취득·보증금·대여금 = 매달 나가는 돈이 아님.
// - 미지급금·미지급비용으로 나간 돈 중 원가 몫(그 미지급금을 세운 전표의 차변이 원가인 비율)은 뺀다(프로젝트 남은 예산과 겹치지 않게).
// - '매달' = 앞 석 달(끝난 달) 모두 나갔고 평균(원가 몫 뺀 뒤) 10만 원 이상. 금액 = 석 달 평균. 날짜 = 석 달의 마지막 지급일 가운데 값.
// - 자금계획에 같은 거래처코드의 지급이 그달에 있으면 넣지 않는다(inPlan). 거래처코드가 없는 돈(급여 등)은
//   그달 자금계획에 원전표·거래처코드가 없는 지급 줄이 평균의 50~150% 금액으로 있으면 그 줄일 수 있어 넣지 않고 확인 필요(check).
// - 확정 잔액에는 넣지 않는다. forecastWeeks·forecastMonths 의 expected 로만 넘긴다.
import { groupOf, inGroup, plSection } from "./accounts";
import type { CashEvent, PlanItem } from "./cashflow";
import type { JournalLine } from "./journal";
import { linkPlanToJournal, tradeKey, voucherKey } from "./keys";
import { thisWeekFriday } from "./inflow";
import { addMonths, endOfMonth, monthOf } from "./util";

const SMALL = 100_000;
const REST = 0.3; // 이번 달: 평균의 30% 이상이 아직 안 나갔으면 남은 만큼 넣는다
const cardCompany = (name: string) => /^([^_\s]+)_\d{3,4}$/.exec(name.trim())?.[1] ?? null;
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]!; };
const isAccrual = (l: JournalLine) => inGroup(l.account, "accrued") || groupOf(l.account) === "262";

export interface RecurringItem {
  key: string; label: string;
  /** 앞 석 달 평균(원가 몫을 뺀 뒤). 예상 출금에 넣는 금액. */
  average: number;
  /** 석 달 실제 지급(원가 몫 빼기 전). */
  paid: { month: string; amount: number }[];
  /** 미지급금으로 나간 돈 중 원가 몫 비율(0~1). 프로젝트 남은 예산과 겹쳐 뺀 부분. */
  costShare: number;
  usualDay: number;
  trades: string[];
}
export interface RecurringSkip { key: string; label: string; month: string; amount: number; reason: "inPlan" | "check"; planIds: string[] }

function keyOf(l: JournalLine): { key: string; label: string } | null {
  const g = groupOf(l.account), t = tradeKey(l.tradeCode);
  if (!g || l.debit <= 0) return null;
  const sec = plSection(l.account, l.accountName);
  const name = l.accountName ? l.accountName.replace(/\(.*\)$/, "") : g;
  if (sec === "판관비" && !inGroup(l.account, "depreciation")) return { key: `sga:${g}${t ? `:${t}` : ""}`, label: t ? `${name} ${l.tradeName || t}` : name };
  if (sec === "영업외비용") return { key: `nonop:${g}${t ? `:${t}` : ""}`, label: t ? `${name} ${l.tradeName || t}` : name };
  if (inGroup(l.account, "accrued")) {
    const card = cardCompany(l.tradeName);
    if (card) return { key: `card:${card}`, label: `${card} 카드 대금` };
    return { key: `ap:${t}`, label: t ? `${l.tradeName || t} 미지급금 지급` : "미지급금 지급(거래처코드 없음)" };
  }
  if (g === "262") return { key: `acc:${t}`, label: t ? `${l.tradeName || t} 미지급비용 지급` : "미지급비용 지급(거래처코드 없음)" };
  return null;
}
const accrualKey = (l: JournalLine): string | null => {
  const t = tradeKey(l.tradeCode);
  if (inGroup(l.account, "accrued")) { const card = cardCompany(l.tradeName); return card ? `card:${card}` : `ap:${t}`; }
  return groupOf(l.account) === "262" ? `acc:${t}` : null;
};

/**
 * to: 전망 끝 날(YYYYMMDD). history: 작년 분개장 줄(있으면, 1~3월에 앞 석 달을 채우는 데만).
 */
export function recurringOutflows(lines: JournalLine[], plan: PlanItem[], asOf: string, to: string, history: JournalLine[] = []): { items: RecurringItem[]; events: CashEvent[]; skipped: RecurringSkip[] } {
  const all = [...history, ...lines].filter((l) => l.date <= asOf);
  const cur = monthOf(asOf), curClosed = endOfMonth(cur) <= asOf;
  const lastClosed = curClosed ? cur : addMonths(cur, -1);
  const base = [2, 1, 0].map((k) => addMonths(lastClosed, -k));
  const from = addMonths(base[0]!, -1) + "01"; // 미지급금을 세운 달은 지급 한 달 앞까지 본다

  const vouchers = new Map<string, JournalLine[]>();
  for (const l of all) {
    if (l.date < from) continue;
    const k = voucherKey(l);
    (vouchers.get(k) ?? vouchers.set(k, []).get(k)!).push(l);
  }

  type S = { label: string; per: Map<string, { amount: number; lastDay: number }>; trades: Set<string>; accrued: number; accruedCost: number };
  const series = new Map<string, S>();
  const get = (key: string, label: string) => series.get(key) ?? series.set(key, { label, per: new Map(), trades: new Set(), accrued: 0, accruedCost: 0 }).get(key)!;
  for (const ls of vouchers.values()) {
    // 미지급금을 세운 전표: 차변이 원가인 비율.
    const exp = ls.filter((l) => l.debit > 0 && plSection(l.account, l.accountName) !== null && ["원가", "판관비", "영업외비용"].includes(plSection(l.account, l.accountName)!));
    const expSum = exp.reduce((s, l) => s + l.debit, 0), costSum = exp.filter((l) => plSection(l.account, l.accountName) === "원가").reduce((s, l) => s + l.debit, 0);
    for (const l of ls) {
      const k = l.credit > 0 && isAccrual(l) ? accrualKey(l) : null;
      if (!k || expSum <= 0) continue;
      const s = get(k, keyOf({ ...l, debit: l.credit })?.label ?? k);
      s.accrued += l.credit; s.accruedCost += l.credit * (costSum / expSum);
    }
    // 돈이 나간 전표.
    const cashOut = ls.reduce((s, l) => s + (inGroup(l.account, "cash") ? l.credit - l.debit : 0), 0);
    if (cashOut <= 0) continue;
    const debits = ls.filter((l) => l.debit > 0 && !inGroup(l.account, "cash"));
    const total = debits.reduce((s, l) => s + l.debit, 0);
    if (total <= 0) continue;
    const m = monthOf(ls[0]!.date), day = +ls[0]!.date.slice(6, 8);
    for (const l of debits) {
      const k = keyOf(l);
      if (!k) continue;
      const s = get(k.key, k.label);
      const t = tradeKey(l.tradeCode);
      if (t) s.trades.add(t);
      const c = s.per.get(m) ?? { amount: 0, lastDay: 0 };
      c.amount += Math.min(cashOut, total) * (l.debit / total); c.lastDay = Math.max(c.lastDay, day);
      s.per.set(m, c);
    }
  }

  const outs = plan.filter((p) => p.direction === "out");
  const links = new Map(linkPlanToJournal(outs, all).map((x) => [x.planId, x]));
  const fri = thisWeekFriday(asOf);
  const items: RecurringItem[] = [], events: CashEvent[] = [], skipped: RecurringSkip[] = [];
  const checked = new Set<string>(); // 확인 필요로 한 번 쓴 자금계획 줄은 다른 돈의 후보로 또 쓰지 않는다
  for (const [key, s] of [...series].sort((a, b) => a[0].localeCompare(b[0]))) {
    const paid = base.map((m) => ({ month: m, amount: Math.round(s.per.get(m)?.amount ?? 0) }));
    if (!paid.every((p) => p.amount > 0)) continue;
    const costShare = s.accrued > 0 ? s.accruedCost / s.accrued : 0;
    const average = Math.round((paid.reduce((a, p) => a + p.amount, 0) / 3) * (1 - costShare));
    if (average < SMALL) continue;
    const usualDay = median(base.map((m) => s.per.get(m)!.lastDay));
    const trades = [...s.trades].sort();
    items.push({ key, label: s.label, average, paid, costShare, usualDay, trades });

    for (let m = curClosed ? addMonths(cur, 1) : cur; m <= monthOf(to); m = addMonths(m, 1)) {
      let amount = average;
      const end = endOfMonth(m);
      let date = `${m}${String(Math.min(usualDay, +end.slice(6, 8))).padStart(2, "0")}`;
      if (m === cur) {
        amount = Math.round(average - (s.per.get(m)?.amount ?? 0) * (1 - costShare));
        if (amount < REST * average) continue; // 이번 달 몫은 이미 나갔다
        if (date <= asOf) date = fri;
      }
      if (date > to) continue;
      const inMonth = outs.filter((p) => monthOf(p.date) === m);
      const same = trades.length ? inMonth.filter((p) => trades.includes(tradeKey(p.tradeCode))) : [];
      if (same.length) { skipped.push({ key, label: s.label, month: m, amount, reason: "inPlan", planIds: same.map((p) => p.id) }); continue; }
      if (!trades.length) {
        const cand = inMonth.filter((p) => !checked.has(p.id) && !tradeKey(p.tradeCode) && !["하나", "여럿"].includes(links.get(p.id)!.status) && p.amount >= 0.5 * average && p.amount <= 1.5 * average);
        if (cand.length) { checked.add(cand[0]!.id); skipped.push({ key, label: s.label, month: m, amount, reason: "check", planIds: [cand[0]!.id] }); continue; }
      }
      const ev: CashEvent = { id: `rec:${key}:${m}`, date, direction: "out", amount, source: "recurring", label: `${s.label} (자금계획에 없음, 앞 석 달 평균)`, dateAssumed: true };
      events.push(ev);
    }
  }
  events.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id.localeCompare(b.id)));
  return { items, events, skipped };
}
