// 마이너스로 남은 채무(판단 구조 4단계 후속, 사용자 카드 2026-12-25 「30일 넘으면 물어봄」).
// 줄 것·맡아 둔 것인데 장부 잔액이 0보다 작은 거래처: 비용 전표가 빠졌거나, 더 냈거나, 다른 거래처로 들어간 것이다.
// 지난 16일 치 자료에서 저절로 풀린 것은 모두 30일 안이었고, 30일을 넘긴 것은 하나도 풀리지 않았다.
// 잇는 열쇠는 거래처코드뿐. 장부 숫자는 바꾸지 않는다.
import { inAny, TRADE_PAYABLES, type CodeSet } from "./accounts";
import type { JournalLine, RawRow } from "./journal";
import { ask, done, seenDone, unsure, watch, type Verdict } from "./judge";
import { NO_TRADE, tradeKey } from "./keys";
import { cnt } from "./money";
import { openingGaps, openingTradeBalances, type TradeChain } from "./openingtrade";
import { daysBetween, toIso } from "./util";

export const MINUS_DAYS = 30;
/** 이보다 작은 마이너스는 끝전으로 보고 묻지 않는다. */
export const MINUS_MIN = 1_000;
/** 묶음마다 거래처별로 센다. 외상매입금과 미지급금은 장부 미지급 잔액(receivables.ts payables)과 같은 한 묶음. */
const GROUPS: readonly { id: string; name: string; sets: readonly CodeSet[] }[] = [
  { id: "ap", name: "미지급금", sets: TRADE_PAYABLES },
  { id: "accrued", name: "미지급비용", sets: ["accruedExpense"] },
  { id: "withholding", name: "예수금", sets: ["withholding"] },
];

/** account = 묶음 이름, amount = 마이너스 금액(0보다 큰 수), since = 1,000원 이상 마이너스가 이어진 첫날(끝전이면 빈 글자). */
export interface MinusBalance { key: string; account: string; tradeCode: string; tradeName: string; amount: number; since: string; days: number; /** 확인함이 맞는 동안: 금액과 시작한 날. 풀렸다가 같은 금액으로 다시 생긴 것은 새 일이다. */ sig: string; v: Verdict }

function judgeMinus(x: { code: string; amount: number; days: number; since: string }, openingKnown: boolean): Verdict {
  if (!openingKnown) return unsure("minus-opening", "잔액이 마이너스로 보이지만 작년에서 넘어온 거래처별 금액을 몰라 맞는지 알 수 없습니다.");
  if (x.amount < MINUS_MIN) return done("minus-small", "1,000원이 안 되는 끝전입니다.");
  if (!x.code) return unsure("minus-no-code", "거래처코드 없는 전표만 모으니 마이너스입니다. 어느 거래처 것인지 알 수 없습니다.");
  if (x.days <= MINUS_DAYS) return watch("minus-young", `잔액이 마이너스입니다(${toIso(x.since)}부터). ${MINUS_DAYS}일까지는 전표가 들어올 시간으로 봅니다.`);
  return ask("minus-old", `잔액이 ${cnt(x.days)}일째 마이너스입니다(${toIso(x.since)}부터).`);
}

/** 그 마이너스를 만든 장부 줄(열쇠의 묶음 계정·거래처코드, 장부일까지). */
export function minusLines(key: string, lines: readonly JournalLine[], asOf: string): JournalLine[] {
  const [, id, k = ""] = key.split(":"), g = GROUPS.find((x) => x.id === id);
  return g ? lines.filter((l) => l.date <= asOf && inAny(l.account, g.sets) && tradeKey(l.tradeCode) === k) : [];
}

/** openingRows = 거래처별로 나눈 올해 초기이월(openingtrade.ts), 없으면 null. tradeChain = 작년 초 거래처별 잔액(이월이 넘어왔는지 보는 데만). prevLines = 작년 분개장(시작한 날을 찾는 데만 쓴다). seen = 확인함(금액과 시작한 날이 그대로인 동안만). */
export function minusBalances(o: { lines: readonly JournalLine[]; prevLines: readonly JournalLine[] | null; openingRows: readonly RawRow[] | null; tradeChain?: TradeChain | null; asOf: string; seen: Readonly<Record<string, { sig?: string }>> }): MinusBalance[] {
  const year = +o.asOf.slice(0, 4), out: MinusBalance[] = [];
  const from = o.prevLines?.length ? `${year - 1}0101` : `${year}0101`;
  for (const g of GROUPS) {
    const mine = (ls: readonly JournalLine[]) => ls.filter((l) => l.date <= o.asOf && inAny(l.account, g.sets));
    const op = o.openingRows ? openingTradeBalances(o.openingRows, (c) => inAny(c, g.sets)) : null;
    const known = !!o.openingRows && !openingGaps(o.openingRows, o.prevLines, (c) => inAny(c, g.sets), o.tradeChain).size;
    // 잔액은 대변 − 차변(줄 것이 +). 작년 초 잔액 = 올해 초기이월 − 작년 전표 증감.
    const by = new Map<string, { code: string; name: string; start: number; bal: number; days: Map<string, number> }>();
    const of = (code: string, name: string) => { const k = tradeKey(code), x = by.get(k) ?? by.set(k, { code: k ? code : "", name: "", start: 0, bal: 0, days: new Map() }).get(k)!; if (name) x.name = name; return x; };
    for (const x of op?.byTrade.values() ?? []) { const t = of(x.code, x.name); t.start -= x.bal; t.bal -= x.bal; }
    const add = (l: JournalLine, prev: boolean) => { const t = of(l.tradeCode, l.tradeName), v = l.credit - l.debit; if (prev) t.start -= v; else t.bal += v; t.days.set(l.date, (t.days.get(l.date) ?? 0) + v); };
    for (const l of mine(o.prevLines ?? [])) add(l, true);
    for (const l of mine(o.lines)) add(l, false);
    // 거래처별로 안 나뉜 이월이 마이너스인 몫: 전표가 없으면 위에서 어느 거래처로도 나오지 않으므로 따로 남긴다. 계정끼리 상쇄하지 않는다.
    const loose = Math.round([...(op?.unsure.values() ?? [])].reduce((a, v) => a + Math.max(0, v), 0));
    if (loose >= 1) {
      const since = `${year}0101`, days = daysBetween(since, o.asOf);
      out.push({ key: `minus:${g.id}:이월`, account: g.name, tradeCode: "", tradeName: "거래처를 모르는 이월", amount: loose, since, days, sig: `${loose}:${since}`, v: judgeMinus({ code: "", amount: loose, days, since }, false) });
    }
    for (const [k, t] of by) {
      const amount = Math.round(-t.bal);
      if (amount < 1) continue;
      const low = (v: number) => -v > MINUS_MIN - 0.5;
      let run = t.start, since = low(run) ? from : "";
      for (const [d, v] of [...t.days].sort(([a], [b]) => a.localeCompare(b))) { run += v; since = low(run) ? since || d : ""; }
      const days = since ? daysBetween(since, o.asOf) : 0, key = `minus:${g.id}:${k}`, sig = `${amount}:${since}`;
      out.push({ key, account: g.name, tradeCode: t.code, tradeName: t.name || (k ? "" : NO_TRADE), amount, since, days, sig, v: seenDone(judgeMinus({ code: k, amount, days, since }, known), o.seen[key]?.sig === sig) });
    }
  }
  return out.sort((a, b) => b.amount - a.amount);
}
