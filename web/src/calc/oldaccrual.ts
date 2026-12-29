// 거래처별 미지급비용(262) 잔액과, 그 가운데 작년부터 그대로인 몫(사용자 카드 2026-12-29 「예상에서 빼고 한 번 묻기」).
// 자금 예상의 첫 지급은 장부 잔액이라(recurring.ts), 오래 안 준 잔액이 매주 확정 출금으로 되풀이됐다. 묵은 몫은 빼 두고 본인에게 한 번 묻는다.
// 묵은 몫 = 올해 1월 1일(적어도 90일 앞) 잔액 가운데 그 뒤로 한 번도 줄어들지 않은 금액(하루 끝 잔액이 가장 낮았던 금액). 올해 새로 생긴 미지급은 들어가지 않는다.
// 단, 처음 잔액과 꼭 같은 금액을 갚은 적이 있으면 그 잔액은 갚은 것이다(달마다 앞 달 몫을 갚고 새 몫이 쌓이면 잔액은 줄지 않는다).
// 장부에는 어느 미지급을 갚았는지 적히지 않는다. 그 밖의 애매한 거래처는 빼 두고 묻는다: 본인이 「줄 금액」이라 답하면 다시 들어간다.
// 잇는 열쇠는 거래처코드뿐. 장부 숫자는 바꾸지 않는다.
import { isCode } from "./accounts";
import type { JournalLine, RawRow } from "./journal";
import { ask, done, unsure, type Verdict } from "./judge";
import { tradeKey } from "./keys";
import { wonT } from "./money";
import { openingTradeBalances } from "./openingtrade";
import { addDays } from "./util";

/** 새해 석 달 동안은 이 날수만큼 작년 장부까지 거슬러 본다(12월에 생긴 미지급을 묵었다고 하지 않게). */
export const OLD_DAYS = 90;
/** 이보다 작은 묵은 몫은 끝전으로 보고 묻지도 빼지도 않는다. */
export const OLD_MIN = 10_000;
/** 본인 답: pay = 줄 금액(다시 확정 출금에 넣음), not = 줄 금액 아님(빼 둠). sig = 답할 때의 묵은 금액, 바뀌면 다시 묻는다. */
export interface OldPayAnswer { answer: "pay" | "not"; sig: string; at: string }
export const OLD_PAY_ANSWERS: Record<OldPayAnswer["answer"], string> = { pay: "줄 금액", not: "줄 금액 아님" };
/** balance = 장부 잔액(줄 것이 +), old = 묵은 몫(없으면 0), left = 예상 출금에 쓸 잔액(답에 따라 묵은 몫을 뺀 것), since = 이날 전부터 그대로. */
export interface OldAccrual { key: string; tradeCode: string; tradeName: string; balance: number; old: number; left: number; since: string; sig: string; v: Verdict }

function judgeOld(old: number, known: boolean, answer: OldPayAnswer["answer"] | null): Verdict {
  if (!known) return unsure("old-unknown", `새해 초라 ${OLD_DAYS}일을 거슬러 봐야 하는데 작년 장부가 모자라 묵은 미지급인지 알 수 없습니다.`);
  if (!old) return done("old-none", "작년부터 그대로인 미지급이 없습니다.");
  if (answer === "pay") return done("old-pay", `${OLD_PAY_ANSWERS.pay}이라고 답해 출금 예상에 넣었습니다.`);
  if (answer === "not") return done("old-not", `${OLD_PAY_ANSWERS.not}이라고 답해 출금 예상에서 뺐습니다.`);
  return ask("old-ask", `작년부터 그대로인 미지급비용 ${wonT(old)}을 출금 예상에서 빼 두었습니다. 줄 금액인지 정하세요.`);
}

/** 처음 잔액 start 와 꼭 같은 금액을 갚은 적이 있나(지급 한 줄, 또는 하루 지급 합계). 있으면 그 잔액은 갚은 것이다. */
function repaidWhole(start: number, days: Iterable<{ pays: number[] }>): boolean {
  const s = Math.round(start);
  for (const d of days) if (d.pays.includes(s) || d.pays.reduce((a, b) => a + b, 0) === s) return true;
  return false;
}

/** 거래처(tradeKey)마다 한 줄. openingRows = 거래처별로 나눈 올해 초기이월, 없거나 거래처별로 못 나눴으면 빈 표(잔액을 모름). */
export function oldAccruals(o: { lines: readonly JournalLine[]; prevLines: readonly JournalLine[] | null; openingRows: readonly RawRow[] | null; asOf: string; answers: Readonly<Record<string, OldPayAnswer>> }): Map<string, OldAccrual> {
  const out = new Map<string, OldAccrual>(), is = (c: string) => isCode(c, "accruedExpense");
  if (!o.openingRows) return out;
  const op = o.openingRows.filter((r) => is(String(r.cd_acctit ?? "")));
  if (op.length && !op.some((r) => tradeKey(r.cd_trade))) return out;
  const yearStart = `${o.asOf.slice(0, 4)}0101`, back = addDays(o.asOf, -OLD_DAYS), since = back < yearStart ? back : yearStart;
  const prev = o.prevLines ?? [], known = since === yearStart || prev.some((l) => l.date <= since);
  const by = new Map<string, { code: string; name: string; start: number; days: Map<string, { net: number; pays: number[] }> }>();
  const of = (code: string, name: string) => { const k = tradeKey(code), x = by.get(k) ?? by.set(k, { code, name: "", start: 0, days: new Map() }).get(k)!; if (name) x.name = name; return x; };
  for (const x of openingTradeBalances(op, is).byTrade.values()) of(x.code, x.name).start -= x.bal;
  const add = (l: JournalLine, last: boolean) => { const t = of(l.tradeCode, l.tradeName), v = l.credit - l.debit; if (last) t.start -= v; const d = t.days.get(l.date) ?? t.days.set(l.date, { net: 0, pays: [] }).get(l.date)!; d.net += v; if (v < 0) d.pays.push(Math.round(-v)); };
  if (since < yearStart) for (const l of prev) if (l.date >= since && is(l.account) && tradeKey(l.tradeCode)) add(l, true);
  for (const l of o.lines) if (l.date <= o.asOf && is(l.account) && tradeKey(l.tradeCode)) add(l, false);
  for (const [k, t] of by) {
    let run = t.start, low = run;
    for (const [, d] of [...t.days].sort(([a], [b]) => a.localeCompare(b))) { run += d.net; low = Math.min(low, run); }
    const balance = Math.round(run), lowest = Math.round(low), old = known && lowest >= OLD_MIN && !repaidWhole(t.start, t.days.values()) ? lowest : 0, sig = String(old);
    const said = o.answers[k], answer = said && said.sig === sig ? said.answer : null;
    out.set(k, { key: k, tradeCode: t.code, tradeName: t.name, balance, old, left: answer === "pay" ? balance : balance - old, since, sig, v: judgeOld(old, known, answer) });
  }
  return out;
}
