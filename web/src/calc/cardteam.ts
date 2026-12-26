// 법인카드 팀별·항목별: 카드 거래처(keys.ts cardTradeOf) 미지급금·미지급비용(253·262)으로 잡힌 전표의 원가·판관비를 부서 코드로 묶는다. 다른 지급이 섞인 전표는 카드 몫(카드 대변 ÷ 대변 합계)만 센다. 장부에 반영된 사용만 센다.
import type { JournalLine } from "./journal";
import { voucherKey } from "./keys";
import { plRows } from "./profit";
import { cardOf } from "./recurring";
import { addMonths } from "./util";

export interface CardTeam { code: string; name: string; amount: number; before: number; /** 지난달보다 가장 많이 늘어난 계정. 늘어난 것이 없으면 null. */ up: { name: string; diff: number } | null }
export interface CardMonth { month: string; depts: CardTeam[]; amount: number; before: number }

/** lines = 작년 + 올해 분개장(1월에는 작년 12월과 견줌). 두 달 모두 카드 전표가 없으면 null. */
export function cardByTeam(lines: JournalLine[], month: string): CardMonth | null {
  const ym = month.replace("-", ""), pm = addMonths(ym, -1);
  const credit = new Map<string, { all: number; card: number }>();
  for (const l of lines) {
    if (!l.credit || !(l.date.startsWith(ym) || l.date.startsWith(pm))) continue;
    const k = voucherKey(l), c = credit.get(k) ?? credit.set(k, { all: 0, card: 0 }).get(k)!;
    c.all += l.credit;
    if (cardOf(l)) c.card += l.credit;
  }
  const share = (k: string) => { const c = credit.get(k); return c?.all ? Math.min(1, Math.max(0, c.card / c.all)) : 0; };
  type Acc = { name: string; now: number; before: number };
  const by = new Map<string, { name: string; accounts: Map<string, Acc> }>();
  for (const r of plRows(lines)) {
    if ((r.ym !== ym && r.ym !== pm) || (r.sec !== "원가" && r.sec !== "판관비")) continue;
    const part = share(voucherKey(r.line));
    if (!part) continue;
    const code = r.line.deptCode ?? "", d = by.get(code) ?? by.set(code, { name: code ? r.line.deptName : "부서 없음", accounts: new Map() }).get(code)!;
    const a = d.accounts.get(r.line.account) ?? d.accounts.set(r.line.account, { name: r.line.accountName, now: 0, before: 0 }).get(r.line.account)!;
    a[r.ym === ym ? "now" : "before"] += Math.round(r.v * part);
  }
  if (!by.size) return null;
  const depts = [...by].map(([code, d]): CardTeam => {
    const as = [...d.accounts.values()], top = as.map((a) => ({ name: a.name, diff: a.now - a.before })).sort((x, y) => y.diff - x.diff)[0]!;
    return { code, name: d.name, amount: as.reduce((s, a) => s + a.now, 0), before: as.reduce((s, a) => s + a.before, 0), up: top.diff > 0 ? top : null };
  }).sort((a, b) => b.amount - a.amount);
  return { month, depts, amount: depts.reduce((s, d) => s + d.amount, 0), before: depts.reduce((s, d) => s + d.before, 0) };
}
