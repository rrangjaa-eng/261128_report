// 선급금(먼저 낸 대금)을 한 번만 세는 공통 규칙(사용자 2026-12-17 「같은 지출은 어디 있든 한 번만」, 「땜빵 말고 근원부터」).
// 업무 규칙(사용자): 선급금으로 먼저 낸 대금은 증빙이 들어오면 회계원장에서 원가(또는 미지급금)와 대체한다.
// 실제 장부 꼴(2026-12-17 버킷 자료):
//   선급금 전표 = 선급금 차변(프로젝트 코드) + 부가세대급금 차변 + 미지급금 대변. 그 미지급금을 자금계획대로 갚는다.
//   대체 전표 = 원가 차변(프로젝트 코드) + 선급금 대변(프로젝트 코드 없음이 대부분) — 올해 137건 중 134건.
//   가끔(3건) 증빙이 원가·미지급금으로 먼저 들어오고, 며칠 뒤 미지급금 차변 + 선급금 대변으로 대체한다.
// 여기서 정하는 것(쓰는 곳은 모두 이 결과 하나):
//   - open: 아직 원가로 대체되지 않았고 증빙(원가 줄)도 없는 선급금. 프로젝트 원가에는 없지만 이미 낸 지출이다.
//     → 지급요청과 잇는 장부 줄 후보(projects.ts), 남은 예산의 쓴 금액(budget.ts). 프로젝트 원가·수익률에는 넣지 않는다(장부 원가만).
//   - awaitingAp: 증빙으로 생긴 미지급금 중 선급금 대체를 기다리는 것. 돈은 선급금으로 이미 나갔으므로 앞으로 나갈 출금이 아니다.
//     → 그 미지급금에서 나온 자금계획 지급(prepaidPlanIds)과 미지급↔자금계획 점검(unplannedpay.ts)에서 뺀다.
// 잇는 열쇠: 대체 = 같은 거래처코드의 선급금 대변. 대체 한 번에 선급금 여러 건을 합계로 닫는 일이 흔해(실제 12-17: 거래처 36곳 중 28곳) 금액 1:1 로 잇지 않고,
//   거래처마다 대변 금액만큼 그날까지 낸 선급금을 오래된 것부터 닫는다. 대체 전표의 원가 줄(또는 대변 자신)에 프로젝트 코드가 있으면 그 프로젝트 선급금부터 닫는다.
//   대체 전표엔 프로젝트 코드가 거의 없어(137건 중 24건) 코드만으로는 못 찾는다. 남은 몫(left)만 열린 금액이다.
//   한계: 작년 초 선급금 잔액은 거래처별로 모른다. 작년 분개장보다 앞서 낸 선급금의 대체가 그 뒤 선급금을 닫을 수 있다 — 그만큼 「쓴 금액」을 덜 셀 뿐(고치기 전과 같은 쪽).
//   증빙 = 선급금 날 이후, 다른 전표의 같은 프로젝트 코드 + 같은 거래처코드 + 같은 금액 원가 차변. 한 줄은 한 번만 쓴다.
import { inAny, inGroup, isCost, TRADE_PAYABLES } from "./accounts";
import type { JournalLine } from "./journal";
import type { PlanItem } from "./cashflow";
import { tradeKey, type PlanLink } from "./keys";

export interface Prepayment {
  /** 선급금 차변 줄. */
  line: JournalLine;
  /** 아직 원가(또는 미지급금)로 대체되지 않은 금액. 0 이면 다 대체됨. */
  left: number;
  /** 대체 전에 들어온 증빙의 원가 줄. 없으면 null. */
  costBy: JournalLine | null;
}
export interface Prepaid {
  items: Prepayment[];
  /** 대체가 덜 됐고 증빙도 없는 선급금(프로젝트 원가에 아직 없는 이미 낸 지출). 열린 금액은 left. */
  open: Prepayment[];
  /** 선급금 대체를 기다리는 증빙 미지급금 대변 줄. */
  awaitingAp: Set<JournalLine>;
}

const vKey = (l: JournalLine) => `${l.date}|${l.voucher}`;
const same = (a: number, b: number) => Math.abs(a - b) < 1;   // 원 단위 끝수만(projects.ts sameWon 과 같음)
const byDate = (a: JournalLine, b: JournalLine) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.voucher < b.voucher ? -1 : a.voucher > b.voucher ? 1 : 0);

/** lines: 작년 + 올해 분개장. asOf(포함)까지만 본다. */
export function prepayments(lines: JournalLine[], asOf: string): Prepaid {
  const ls = lines.filter((l) => l.date <= asOf);
  const isPre = (l: JournalLine) => inGroup(l.account, "prepayment");
  const items: Prepayment[] = ls.filter((l) => isPre(l) && l.debit > 0).sort(byDate).map((line) => ({ line, left: line.debit, costBy: null }));
  const byVoucher = new Map<string, JournalLine[]>();
  for (const l of ls) (byVoucher.get(vKey(l)) ?? byVoucher.set(vKey(l), []).get(vKey(l))!).push(l);
  // 대체: 선급금 대변 금액만큼 같은 거래처의 그날까지 낸 선급금을 닫는다(프로젝트 코드가 보이면 그 프로젝트부터, 나머지는 오래된 것부터).
  const take = (c: JournalLine, t: string, code: string | null, amt: number) => {
    for (const p of items) {
      if (amt < 1) break;
      if (p.left < 1 || p.line.date > c.date || tradeKey(p.line.tradeCode) !== t || (code !== null && p.line.projectCode !== code)) continue;
      const k = Math.min(p.left, amt);
      p.left -= k; amt -= k;
    }
    return amt;
  };
  // 대체 전표 원가 줄의 거래처코드는 선급금 거래처와 다를 때가 있어(실제 자료) 거래처로 거르지 않는다 — 닫는 선급금은 어차피 이 거래처 것만.
  for (const c of ls.filter((l) => isPre(l) && l.credit > 0).sort(byDate)) {
    const t = tradeKey(c.tradeCode);
    if (!t) continue;
    let rest = c.credit;
    const hints = c.projectCode ? [{ code: c.projectCode, amt: rest }]
      : (byVoucher.get(vKey(c)) ?? []).filter((l) => l.debit > 0 && l.projectCode && isCost(l.account, l.accountName)).map((l) => ({ code: l.projectCode!, amt: l.debit }));
    for (const h of hints) { const want = Math.min(h.amt, rest); rest -= want - take(c, t, h.code, want); }
    take(c, t, null, rest);
  }
  for (const p of items) if (p.left < 1) p.left = 0;
  const preVouchers = new Set(ls.filter((l) => isPre(l) && l.credit > 0).map(vKey));
  // 증빙: 대체 전 선급금에 같은 프로젝트·거래처·금액 원가 줄이 다른 전표로 들어온 것. 대체 전표의 원가 줄은 증빙으로 잡지 않는다(이미 대체됨).
  const used = new Set<JournalLine>();
  const costs = ls.filter((l) => l.debit > 0 && l.projectCode && isCost(l.account, l.accountName) && !preVouchers.has(vKey(l))).sort(byDate);
  const awaitingAp = new Set<JournalLine>();
  for (const p of items) {
    if (p.left !== p.line.debit || !p.line.projectCode) continue;   // 일부라도 대체됐으면 증빙을 따로 찾지 않는다
    const t = tradeKey(p.line.tradeCode);
    if (!t) continue;
    const hit = costs.find((l) => !used.has(l) && l.date >= p.line.date && vKey(l) !== vKey(p.line) && l.projectCode === p.line.projectCode && tradeKey(l.tradeCode) === t && same(l.debit, p.line.debit));
    if (!hit) continue;
    used.add(hit); p.costBy = hit;
    for (const a of byVoucher.get(vKey(hit)) ?? []) if (a.credit > 0 && inAny(a.account, TRADE_PAYABLES) && tradeKey(a.tradeCode) === t) awaitingAp.add(a);
  }
  return { items, open: items.filter((p) => p.left > 0 && !p.costBy), awaitingAp };
}

/** 대체를 기다리는 미지급금의 거래처코드별 합(미지급↔자금계획 점검에서 뺄 몫). */
export function awaitingByTrade(p: Prepaid): Map<string, number> {
  const m = new Map<string, number>();
  for (const l of p.awaitingAp) { const t = tradeKey(l.tradeCode); if (t) m.set(t, (m.get(t) ?? 0) + l.credit); }
  return m;
}

/** 자금계획 지급 줄 중 원전표가 대체를 기다리는 증빙 미지급금인 것(선급금으로 이미 냄 → 앞으로 나갈 출금 아님). links 는 plan 과 같은 순서. */
export function prepaidPlanIds(plan: PlanItem[], links: PlanLink[], p: Prepaid): Set<string> {
  const out = new Set<string>();
  if (!p.awaitingAp.size) return out;
  plan.forEach((x, i) => {
    const k = links[i];
    if (x.direction === "out" && k?.status === "하나" && k.lines.some((l) => p.awaitingAp.has(l))) out.add(x.id);
  });
  return out;
}
