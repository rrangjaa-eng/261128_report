// 법인카드 팀별·항목별: 카드 거래처(keys.ts cardTradeOf) 미지급금·미지급비용(253·262)으로 잡힌 전표의 원가·판관비를 부서 코드로 묶는다. 다른 지급이 섞인 전표는 카드 몫(카드 대변 ÷ 대변 합계)만 세고, 카드 취소 전표(비용 대변)는 카드 차변 ÷ 차변 합계만큼 뺀다. 장부에 반영된 사용만 센다.
import type { JournalLine } from "./journal";
import { voucherKey } from "./keys";
import { plRows } from "./profit";
import { cardOf } from "./recurring";
import { addMonths } from "./util";

export interface CardTeam { code: string; name: string; amount: number; before: number; /** 지난달보다 가장 많이 늘어난 계정. 늘어난 것이 없으면 null. */ up: { name: string; diff: number } | null; /** 항목(계정)별 줄, 큰 순. 줄 합 = amount·before. */ accounts: { code: string; name: string; now: number; before: number }[] }
export interface CardMonth { month: string; depts: CardTeam[]; amount: number; before: number }

/** lines = 작년 + 올해 분개장(1월에는 작년 12월과 견줌). 두 달 모두 카드 전표가 없으면 null. */
export function cardByTeam(lines: JournalLine[], month: string): CardMonth | null {
  const ym = month.replace("-", ""), pm = addMonths(ym, -1);
  // 비용이 늘어난 줄(차변)은 대변의 카드 몫, 줄어든 줄(대변 = 카드 취소)은 차변의 카드 몫. 카드 대금을 낸 전표의 수수료는 대변에 카드가 없어 세지 않는다.
  const sums = new Map<string, { debit: number; credit: number; cardDebit: number; cardCredit: number }>();
  for (const l of lines) {
    if (!(l.date.startsWith(ym) || l.date.startsWith(pm))) continue;
    const k = voucherKey(l), c = sums.get(k) ?? sums.set(k, { debit: 0, credit: 0, cardDebit: 0, cardCredit: 0 }).get(k)!;
    c.debit += l.debit;
    c.credit += l.credit;
    if (!cardOf(l)) continue;
    c.cardDebit += l.debit;
    c.cardCredit += l.credit;
  }
  const share = (l: JournalLine) => {
    const c = sums.get(voucherKey(l))!, [card, all] = l.credit ? [c.cardDebit, c.debit] : [c.cardCredit, c.credit];
    return all ? Math.min(1, Math.max(0, card / all)) : 0;
  };
  type Acc = { name: string; now: number; before: number };
  const by = new Map<string, { name: string; accounts: Map<string, Acc> }>();
  for (const r of plRows(lines)) {
    if ((r.ym !== ym && r.ym !== pm) || (r.sec !== "원가" && r.sec !== "판관비")) continue;
    const part = share(r.line);
    if (!part) continue;
    const code = r.line.deptCode ?? "", d = by.get(code) ?? by.set(code, { name: code ? r.line.deptName : "부서 없음", accounts: new Map() }).get(code)!;
    const a = d.accounts.get(r.line.account) ?? d.accounts.set(r.line.account, { name: r.line.accountName, now: 0, before: 0 }).get(r.line.account)!;
    a[r.ym === ym ? "now" : "before"] += Math.round(r.v * part);
  }
  if (!by.size) return null;
  const depts = [...by].map(([code, d]): CardTeam => {
    const as = [...d.accounts].map(([code, a]) => ({ code, ...a })).sort((x, y) => y.now - x.now || y.before - x.before), top = as.map((a) => ({ name: a.name, diff: a.now - a.before })).sort((x, y) => y.diff - x.diff)[0]!;
    return { code, name: d.name, amount: as.reduce((s, a) => s + a.now, 0), before: as.reduce((s, a) => s + a.before, 0), up: top.diff > 0 ? top : null, accounts: as };
  }).sort((a, b) => b.amount - a.amount);
  return { month, depts, amount: depts.reduce((s, d) => s + d.amount, 0), before: depts.reduce((s, d) => s + d.before, 0) };
}
