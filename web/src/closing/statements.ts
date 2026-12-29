// 분개장·초기이월 → 올해 손익과 기준일 재무상태(어림). 결산 전이라 자본 = 자산 − 부채로 센다.
import { tradeKey, voucherKey } from "../calc/keys";
import type { JournalLine } from "../calc/journal";
import { accountBalances, type OpeningEntry } from "../calc/ledger";
import { debitNormal, groupOf, type Group } from "./classify";
import { inAny, isCode, LOANS, TRADE_RECEIVABLE, type CodeSet } from "../calc/accounts";
import { opProfitCogs, plRows } from "../calc/profit";
import { interimSeason } from "./rules";

/** 빌린 돈: 가수금 + 차입금(accounts.ts LOANS). */
const BORROWING: readonly CodeSet[] = ["suspense", ...LOANS];

export interface Statements {
  year: number; asOf: string; months: number;
  /** 손익·잔액을 센 마지막 날(기준일 뒤 날짜로 이미 넣은 그해 전표까지, calc/statement bookedTo). 지난 기간(months·elapsed)도 이 날까지. */
  to: string;
  /** 1월 1일부터 기준일까지 지난 달 수(소수: 12월 2일 = 11 + 2/31). 1년으로 늘리는 배수는 이 값으로 센다. */
  elapsed: number;
  /** 손익을 센 첫날(YYYYMMDD). 없으면 그해 1월 1일. 최근 1년 손익(trailingYear)일 때만 작년 날. */
  from?: string;
  revenue: number; cogs: number; sga: number; operating: number;
  nonOpIn: number; nonOpOut: number; interest: number; pretax: number; taxBooked: number;
  currentAssets: number; nonCurrentAssets: number; totalAssets: number;
  currentLiab: number; nonCurrentLiab: number; totalLiab: number; equity: number;
  receivables: number; allowance: number; borrowings: number;
  /** 올해 미리 낸 세금(136, 올해 전표만). 앞 해에서 넘어온 잔액은 넣지 않고, 법인세 결산분개로 덜어낸 몫은 빼지 않는다. */
  prepaidTax: number; officerLoan: number;
  /** 계정코드 → { name, balance(정상 방향), group } (기준일 잔액). */
  balances: Map<string, { name: string; balance: number; group: Group }>;
  /** 올해 손익 계정 → 정상 방향 합. */
  pl: Map<string, { name: string; amount: number; group: Group }>;
  unknownAccounts: string[];
}

/** 전표 하나의 세금 계정 합(차변 − 대변): 선납세금(prepaid)·법인세비용(tax)·미지급세금(payable). owed = 미지급세금 줄마다 납부처와 금액. */
interface TaxVoucher { date: string; prepaid: number; tax: number; payable: number; owed: { trade: string; n: number }[] }
/** 덜어낸 기록: 결산·신고로 정리한 것(settle)인지, 넘어온 몫·올해 낸 줄·모르는 몫(lost)에서 얼마씩인지. 되돌리면 그대로 채운다. */
interface Taken { l: JournalLine; settle: boolean; carried: number; from: { o: Paid; n: number }[]; lost: number }
interface Paid { l: JournalLine; left: number; accrued: boolean }

/** 올해 미리 낸 세금 = 올해 낸 줄에서 취소하고 남은 금액의 합(0보다 작아지지 않는다). 앞 해에서 넘어온 선납세금(carried)은 앞 해 신고에서 뺄 몫이라 세지 않는다.
 *  정리 전표(선납세금이 법인세비용·미지급세금과 반대쪽에 있는 전표)는 신고에 쓴 것이라 낸 금액을 깎지 않고 넘어온 몫에서만 덜어내며, 되돌리면 낸 것으로 세지 않고 덜어낸 곳에 채운다(2026-12-29).
 *  다만 중간예납 때(8~10월) 「선납세금 / 미지급세금」은 금액이 꼭 같은 되돌림이 아니면 새로 세운 중간예납이다.
 *  그 밖에 줄인 것은 ① 거래처(한쪽이 비어 있으면 금액만)·금액이 같은 올해 납부의 취소, ② 넘어온 몫, ③ 올해 낸 몫 차례로 뺀다.
 *  금액이 같은지는 줄과 전표 합계 둘 다로 본다(여러 줄로 적고 한 줄로 되돌리기도 함). */
function prepaidThisYear(all: JournalLine[], start: string, carried: number, vouchers: Map<string, TaxVoucher>): number {
  const amountOf = (l: JournalLine) => l.debit - l.credit, isMinus = (l: JournalLine) => l.debit < 0 || l.credit < 0;
  const sameTrade = (a: string, b: string) => !a || !b || a === b, same = (a: JournalLine, b: JournalLine) => sameTrade(tradeKey(a.tradeCode), tradeKey(b.tradeCode));
  const lastOf = <T>(xs: T[], ok: (x: T) => boolean) => xs.map(ok).lastIndexOf(true);
  const of = (l: JournalLine) => vouchers.get(voucherKey(l))!;
  const settles = (l: JournalLine) => (of(l).tax + of(l).payable) * amountOf(l) < 0;
  // 같은 날은 낸 것, 덜어낸 것, 되돌린 것(음수로 적었거나 법인세비용을 거꾸로 적은 것) 차례로 본다.
  const order = (l: JournalLine) => (isMinus(l) || (amountOf(l) > 0 && settles(l) && of(l).tax < 0) ? 2 : amountOf(l) < 0 ? 1 : 0);
  // 같은 칸에 음수로 적어 되돌린 줄은 되돌린 줄과 함께 지운다.
  const rows: JournalLine[] = [];
  for (const l of [...all].sort((x, y) => (x.date === y.date ? order(x) - order(y) : x.date < y.date ? -1 : 1))) {
    const i = isMinus(l) ? lastOf(rows, (x) => x.debit === -l.debit && x.credit === -l.credit && same(x, l)) : -1;
    if (i >= 0) rows.splice(i, 1); else rows.push(l);
  }
  const open: Paid[] = [], taken: Taken[] = [];
  /** 전표에서 같은 쪽(더한 것·줄인 것)에 적힌 선납세금 합계. */
  const totals = new Map<string, number>(), side = (l: JournalLine) => `${voucherKey(l)}|${amountOf(l) > 0}`;
  for (const l of rows) totals.set(side(l), (totals.get(side(l)) ?? 0) + amountOf(l));
  const total = (l: JournalLine) => Math.abs(totals.get(side(l))!);
  /** 두 전표의 선납세금 합계가 같고 거래처가 하나라도 맞는가. */
  const sameVoucher = (a: JournalLine, b: JournalLine) => total(a) === total(b) && rows.some((x) => side(x) === side(a) && rows.some((y) => side(y) === side(b) && same(x, y)));
  /** 미지급세금으로 세운 n 이 그 사이 같은 납부처로 실제로 나갔는가. 나눠 냈거나 다른 세금과 함께 냈어도 모두 합해 본다(나갔으면 뒤의 「미지급세금 / 선납세금」은 취소가 아니라 결산 정리). */
  const wasPaid = (o: Paid, n: number, l: JournalLine) => [...vouchers.values()].filter((v) => v.payable > 0 && v.prepaid >= 0 && v.tax === 0 && v.date >= o.l.date && v.date <= l.date)
    .flatMap((v) => v.owed).filter((x) => of(o.l).owed.some((y) => sameTrade(x.trade, y.trade))).reduce((m, x) => m + x.n, 0) >= n;
  /** 통장에서 바로 비용으로 낸 법인세가 그 전에 있는가(있으면 「선납세금 / 법인세비용」은 되돌린 것이 아니라 그 세금을 옮긴 것). */
  const spent = (n: number, l: JournalLine) => [...vouchers.values()].some((v) => v.date >= start && v.date <= l.date && v.prepaid === 0 && v.payable === 0 && v.tax >= n);
  /** 올해 낸 줄에서 오래된 것부터 n 만큼 뺀다. 못 뺀 나머지를 돌려준다. */
  const cut = (t: Taken, n: number, xs: Paid[]) => { for (const o of xs) { const k = Math.min(n, o.left); if (k > 0) { o.left -= k; n -= k; t.from.push({ o, n: k }); } } return n; };
  const cutCarried = (t: Taken, n: number) => { const k = Math.min(n, Math.max(0, carried)); carried -= k; t.carried += k; return n - k; };
  /** 되돌린 금액 n 을 최근에 덜어낸 것부터 제자리에 채우고, 채울 곳이 없는 나머지를 돌려준다. by = 이 줄과 금액(줄 또는 전표 합계)이 꼭 같은 것만. */
  const restore = (settle: boolean, n: number, by?: JournalLine) => {
    const left = (t: Taken) => t.carried + t.lost + t.from.reduce((m, f) => m + f.n, 0);
    for (const t of taken.filter((x) => x.settle === settle && (!by || left(x) === n || total(x.l) === total(by))).reverse()) {
      const lost = Math.min(n, t.lost); t.lost -= lost; n -= lost;
      for (const f of [...t.from].reverse()) { const k = Math.min(n, f.n); f.n -= k; f.o.left += k; n -= k; }
      const back = Math.min(n, t.carried); t.carried -= back; carried += back; n -= back;
    }
    return n;
  };
  for (const l of rows) {
    const n = amountOf(l), settle = settles(l), viaPayable = of(l).tax === 0;
    if (l.date < start) { carried += n; continue; }
    if (n >= 0) {
      let left = l.credit < 0 ? restore(settle, n) : settle ? restore(true, n, l) : n;
      if (left > 0 && settle && l.credit >= 0 && !(viaPayable ? interimSeason(l.date) : spent(left, l))) left = restore(true, left);
      if (left > 0) open.push({ l, left, accrued: settle && viaPayable });
      continue;
    }
    const t: Taken = { l, settle: settle && l.debit >= 0, carried: 0, from: [], lost: 0 };
    taken.push(t);
    if (l.debit < 0) { t.lost = cut(t, cutCarried(t, cut(t, -n, open.filter((o) => same(o.l, l)))), open); continue; }   // 낸 줄을 일부만 고친 것
    const may = (o: Paid, m: number) => o.left > 0 && (!settle || (viaPayable && o.accrued && !wasPaid(o, m, l)));
    const one = open[lastOf(open, (o) => o.left === -n && same(o.l, l) && may(o, -n))], whole = one ?? open[lastOf(open, (o) => sameVoucher(o.l, l) && may(o, total(l)))];
    if (whole) {
      t.settle = false;
      t.lost = cut(t, -n, one ? [one] : open.filter((o) => side(o.l) === side(whole.l)));
      continue;
    }
    // 넘어온 몫보다 많이 덜어냈으면 자료가 넘어온 몫을 몰랐던 것(초기이월 없음)이라, 나중에 낸 세금에서 빼지 않는다.
    t.lost = cutCarried(t, -n);
    if (!settle) t.lost = cut(t, t.lost, open);
  }
  return open.reduce((n, o) => n + o.left, 0);
}

export function statementsFrom(opening: OpeningEntry[], lines: JournalLine[], asOf: string, from?: string, toIn?: string): Statements {
  const to = toIn && toIn > asOf ? toIn : asOf;
  const year = Number(asOf.slice(0, 4)), start = from ?? `${year}0101`;
  // 지난 기간은 센 마지막 날(to)까지: 한도 나누기(접대비 등)·「1~N월」 이름이 센 전표의 기간과 같게.
  const months = Number(to.slice(4, 6));
  const daysInMonth = new Date(Date.UTC(year, months, 0)).getUTCDate();
  const elapsed = months - 1 + Number(to.slice(6, 8)) / daysInMonth;
  // 계정 잔액(초기이월 + 분개장, 차변−대변)은 calc/ledger.ts accountBalances 한 곳에서. 결산 묶음을 모르는 계정은 따로 모은다.
  const bal = accountBalances(opening, lines, to);
  const unknown = new Set<string>([...opening.map((o) => o.account), ...bal.keys()].filter((c) => !groupOf(c)));
  const plRaw = new Map<string, { name: string; amount: number }>();
  const vouchers = new Map<string, TaxVoucher>();
  for (const l of lines) {
    const has = isCode(l.account, "prepaidTax"), payable = isCode(l.account, "taxPayable"), tax = groupOf(l.account, l.accountName) === "법인세";
    if (l.date > to || !(has || payable || tax)) continue;
    const k = voucherKey(l), v = vouchers.get(k) ?? { date: l.date, prepaid: 0, tax: 0, payable: 0, owed: [] }, n = l.debit - l.credit;
    v[has ? "prepaid" : payable ? "payable" : "tax"] += n;
    if (payable) v.owed.push({ trade: tradeKey(l.tradeCode), n });
    vouchers.set(k, v);
  }
  const prepaid = prepaidThisYear(lines.filter((l) => l.date <= to && isCode(l.account, "prepaidTax")), start,
    opening.filter((o) => isCode(o.account, "prepaidTax")).reduce((n, o) => n + o.amount, 0), vouchers);
  // 손익 계정 금액(정상 방향)은 calc/profit.ts plRows 한 곳에서.
  for (const x of plRows(lines)) {
    if (x.date < start || x.date > to) continue;
    const r = plRaw.get(x.line.account) ?? { name: x.line.accountName, amount: 0 };
    r.amount += x.v; plRaw.set(x.line.account, r);
  }
  const balances: Statements["balances"] = new Map();
  for (const [code, b] of bal) {
    const g = groupOf(code);
    if (g) balances.set(code, { name: b.name, balance: (debitNormal(g) ? b.balance : -b.balance) + 0, group: g });
  }
  const pl: Statements["pl"] = new Map();
  for (const [code, r] of plRaw) {
    const g = groupOf(code, r.name)!;
    pl.set(code, { name: r.name, amount: r.amount + 0, group: g });
  }
  const sumPl = (g: Group) => [...pl.values()].filter((x) => x.group === g).reduce((n, x) => n + x.amount, 0);
  const sumBal = (g: Group) => [...balances.values()].filter((x) => x.group === g).reduce((n, x) => n + x.balance, 0);
  const sumCodes = (sets: readonly CodeSet[]) => [...balances].filter(([c]) => inAny(c, sets)).reduce((n, [, x]) => n + x.balance, 0);

  const revenue = sumPl("매출"), cogs = sumPl("원가"), sga = sumPl("판관비");
  const nonOpIn = sumPl("영업외수익"), nonOpOut = sumPl("영업외비용");
  const operating = opProfitCogs({ revenue, cogs, sga });
  const currentAssets = sumBal("유동자산"), nonCurrentAssets = sumBal("비유동자산");
  const currentLiab = sumBal("유동부채"), nonCurrentLiab = sumBal("비유동부채");
  const totalAssets = currentAssets + nonCurrentAssets, totalLiab = currentLiab + nonCurrentLiab;
  // 대손충당금은 자산 차감 계정이라 잔액이 음수로 잡힌다 → 양수로 보여 준다.
  const allowance = -[...balances].filter(([c]) => isCode(c, "allowance")).reduce((n, [, x]) => n + x.balance, 0) + 0;
  const officerLoan = [...balances].filter(([c]) => isCode(c, "officerLoan")).reduce((n, [, x]) => n + x.balance, 0);
  return {
    year, asOf, to, months, elapsed, ...(from ? { from } : {}), revenue, cogs, sga, operating, nonOpIn, nonOpOut,
    interest: [...pl].filter(([c]) => isCode(c, "interestExpense")).reduce((n, [, x]) => n + x.amount, 0),
    pretax: operating + nonOpIn - nonOpOut, taxBooked: sumPl("법인세"),
    currentAssets, nonCurrentAssets, totalAssets, currentLiab, nonCurrentLiab, totalLiab,
    equity: totalAssets - totalLiab,
    receivables: sumCodes(TRADE_RECEIVABLE), allowance, borrowings: sumCodes(BORROWING), prepaidTax: prepaid, officerLoan,
    balances, pl, unknownAccounts: [...unknown].sort(),
  };
}

/** 최근 1년 손익(기준일 1년 전 다음 날 ~ 기준일)으로 센 한 해 속도. 잔액·기준일은 base 그대로.
 *  1월처럼 끝난 달이 없을 때 며칠 치를 12달로 늘리지 않고 연말 어림의 세무조정·감가상각 속도·급여에 쓴다(사용자 카드 2026-12-17 「최근 1년 장부로」).
 *  lines 에는 작년 분개장(마감 대체 전표 뺌)과 올해 분개장을 함께 넣는다. elapsed = 12 라 1년으로 늘리는 배수는 1. */
export function trailingYear(base: Statements, lines: JournalLine[]): Statements {
  const y = Number(base.asOf.slice(0, 4)) - 1, md = base.asOf.slice(4, 8);
  const mo = Number(md.slice(0, 2)), dd = Math.min(Number(md.slice(2, 4)), new Date(Date.UTC(y, mo, 0)).getUTCDate());   // 2/29의 1년 전은 2/28
  const back = new Date(Date.UTC(y, mo - 1, dd + 1));
  const from = `${back.getUTCFullYear()}${String(back.getUTCMonth() + 1).padStart(2, "0")}${String(back.getUTCDate()).padStart(2, "0")}`;
  const f = statementsFrom([], lines.filter((l) => l.date >= from), base.asOf, from);
  return { ...base, from, elapsed: 12, revenue: f.revenue, cogs: f.cogs, sga: f.sga, operating: f.operating, nonOpIn: f.nonOpIn, nonOpOut: f.nonOpOut,
    interest: f.interest, pretax: f.pretax, taxBooked: f.taxBooked, pl: f.pl };
}

/** 마감 대체 전표 판별은 calc/statement.ts 한 곳(결산·보고·비용표가 같은 규칙). */
export { withoutClosingTransfer } from "../calc/statement";

/**
 * 작년 12월 31일 장부: 작년 초 잔액(작년 초기이월) + 작년 전표로 센 잔액이 올해 초기이월과 같을 때만(자산·부채 합과 유동 합이 같음). 다르면 null.
 * 작년이 첫 해면 작년 초 잔액은 없음([]). 둘째 해부터는 작년 초기이월이 있어야 맞는다(연도 넘어갈 때 점검 「가」).
 */
export function lastYearEnd(prevOpening: OpeningEntry[], prevLines: JournalLine[] | null, opening: OpeningEntry[], year: number): Statements | null {
  if (!prevLines?.length || !opening.length) return null;
  const last = statementsFrom(prevOpening, prevLines, `${year - 1}1231`), open = statementsFrom(opening, [], `${year}0101`);
  return last.totalAssets === open.totalAssets && last.totalLiab === open.totalLiab && last.currentAssets === open.currentAssets && last.currentLiab === open.currentLiab ? last : null;
}
