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
// 잇는 열쇠: 대체 = 같은 거래처코드 + 같은 금액(1원 미만 끝수)의 선급금 대변(대체 전표엔 프로젝트 코드가 거의 없어 코드로는 못 찾음, 137건 중 24건만 있음).
//   증빙 = 선급금 날 이후, 다른 전표의 같은 프로젝트 코드 + 같은 거래처코드 + 같은 금액 원가 차변. 한 줄은 한 번만 쓴다.
import { inAny, inGroup, isCost, TRADE_PAYABLES } from "./accounts";
import type { JournalLine } from "./journal";
import type { PlanItem } from "./cashflow";
import { tradeKey, type PlanLink } from "./keys";

export interface Prepayment {
  /** 선급금 차변 줄. */
  line: JournalLine;
  /** 원가(또는 미지급금)로 대체한 선급금 대변 줄. 아직이면 null. */
  settledBy: JournalLine | null;
  /** 대체 전에 들어온 증빙의 원가 줄. 없으면 null. */
  costBy: JournalLine | null;
}
export interface Prepaid {
  items: Prepayment[];
  /** 대체도 증빙도 없는 선급금(프로젝트 원가에 아직 없는 이미 낸 지출). */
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
  const items: Prepayment[] = ls.filter((l) => isPre(l) && l.debit > 0).sort(byDate).map((line) => ({ line, settledBy: null, costBy: null }));
  // 대체: 선급금 대변 → 같은 거래처·같은 금액의 가장 이른 열린 선급금(그날까지 낸 것).
  for (const c of ls.filter((l) => isPre(l) && l.credit > 0).sort(byDate)) {
    const t = tradeKey(c.tradeCode);
    if (!t) continue;
    const hit = items.find((p) => !p.settledBy && p.line.date <= c.date && tradeKey(p.line.tradeCode) === t && same(p.line.debit, c.credit));
    if (hit) hit.settledBy = c;
  }
  const preVouchers = new Set(ls.filter((l) => isPre(l) && l.credit > 0).map(vKey));
  const byVoucher = new Map<string, JournalLine[]>();
  for (const l of ls) (byVoucher.get(vKey(l)) ?? byVoucher.set(vKey(l), []).get(vKey(l))!).push(l);
  // 증빙: 대체 전 선급금에 같은 프로젝트·거래처·금액 원가 줄이 다른 전표로 들어온 것. 대체 전표의 원가 줄은 증빙으로 잡지 않는다(이미 대체됨).
  const used = new Set<JournalLine>();
  const costs = ls.filter((l) => l.debit > 0 && l.projectCode && isCost(l.account, l.accountName) && !preVouchers.has(vKey(l))).sort(byDate);
  const awaitingAp = new Set<JournalLine>();
  for (const p of items) {
    if (p.settledBy || !p.line.projectCode) continue;
    const t = tradeKey(p.line.tradeCode);
    if (!t) continue;
    const hit = costs.find((l) => !used.has(l) && l.date >= p.line.date && vKey(l) !== vKey(p.line) && l.projectCode === p.line.projectCode && tradeKey(l.tradeCode) === t && same(l.debit, p.line.debit));
    if (!hit) continue;
    used.add(hit); p.costBy = hit;
    for (const a of byVoucher.get(vKey(hit)) ?? []) if (a.credit > 0 && inAny(a.account, TRADE_PAYABLES) && tradeKey(a.tradeCode) === t) awaitingAp.add(a);
  }
  return { items, open: items.filter((p) => !p.settledBy && !p.costBy), awaitingAp };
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
