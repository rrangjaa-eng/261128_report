// 법인세·법인지방소득세·중간예납 납부 일정(자금 예상 출금에 넣음). 예전 프로그램 corptax.carry_rows 와 같은 세 줄.
// 12월 결산 중소기업: 기한은 rules.ts(corpTaxDue·corpLocalDue·interimDue), 중간예납 = 작년 총부담 − 원천징수의 6/12(rules.ts interimMin 미만이면 없음, 법인세법 63조).
import { groupByVoucher, planTaxKind, tradeKey, type PlanLink } from "../calc/keys";
import { isCode, plSection } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import type { CashEvent, PlanItem } from "../calc/cashflow";
import { daysBetween, monthOf, mdPad, mdSlash } from "../calc/util";
import type { TaxEstimate } from "./corptax";
import type { PriorReturn } from "./credits";
import { wonT, pctT } from "../calc/money";
import { corpLocalDue, corpLocalRate, corpTaxDue, interimDue, interimMin, interimSeason, localTax, payWon } from "./rules";
import { howRows, type How } from "../calc/how";

export interface TaxDue extends CashEvent {
  paid: boolean;
  /** 기한 경과는 납부 증빙이 아니다. 예상 출금에서는 빼지만 확인 전까지 완료로 보이지 않는다. */
  overdue?: boolean;
  manual?: boolean;
  /** 장부에 확정 세액이 들어와 amount 가 그 금액일 때, 이 계산으로 예상한 금액(환급은 음수). 옆에 함께 적는다. */
  estimate?: number;
  /** 장부에 확정된 세액 전체(일부 냈으면 amount 는 남은 금액). */
  settled?: number;
}

/** 세목과 귀속연도(id), 기한과 잔액이 같을 때만 사용자가 확인한 납부로 본다. */
type SavedAnswers = Record<string, unknown>;
const signature = (x: TaxDue) => `${x.date}/${x.amount}`;
export function setTaxConfirmation(old: SavedAnswers, x: TaxDue, paid: boolean): SavedAnswers {
  const next = { ...old };
  if (paid && x.direction === "out") next[x.id] = signature(x);
  else delete next[x.id];
  return next;
}
export function confirmedTax(x: TaxDue, records: SavedAnswers): TaxDue {
  if (taxStatus(x).confirm !== true || records[x.id] !== signature(x)) return x;
  return { ...x, paid: true, manual: true };
}

type TaxFlags = Pick<TaxDue, "paid" | "overdue" | "manual"> & { direction?: string };

/** confirm은 버튼을 눌렀을 때 저장할 값(null은 변경 불가). 환급은 보고서 안내용으로만 남긴다. */
export function taxStatus(x: TaxFlags) {
  const report = !x.paid && !x.overdue;
  if (x.direction === "in") return { label: "환급 예정", confirm: null, report };
  if (x.paid) return { label: x.manual ? "납부 완료(직접 확인)" : "납부 완료", confirm: x.manual ? false : null, report };
  return { label: x.overdue ? "납부 확인 필요" : "납부 예정", confirm: true, report };
}
export const taxForReport = <T extends TaxFlags>(xs: readonly T[]): T[] => xs.filter((x) => taxStatus(x).report);
export const taxToPay = <T extends TaxFlags>(xs: readonly T[]): T[] => taxForReport(xs).filter((x) => x.direction !== "in");

const debitSum = (rows: readonly JournalLine[]) => rows.reduce((n, l) => n + l.debit, 0);
/**
 * 그해 장부 선납세금(136) 가운데 이자에서 미리 뗀 세금의 짝. 은행은 법인세와 그 10%(건마다 10원 아래 버림)인 지방소득세를 같은 날 따로 떼므로,
 * 같은 날 다른 거래처로 넣은 두 줄의 금액이 이 비율로 똑같이 맞을 때만 짝으로 본다. lines = 짝지은 줄 모두(중간예납이 아님), local = 그 가운데 지방소득세 합계.
 */
function withheldPairs(year: number, lines: readonly JournalLine[]) {
  const left = lines.filter((l) => isCode(l.account, "prepaidTax") && l.debit > 0 && l.date.startsWith(String(year))).sort((a, b) => b.debit - a.debit);
  const paired = new Set<JournalLine>();
  let local = 0;
  while (left.length) {
    const corp = left.shift()!, want = localTax(corp.debit, year);
    const i = want > 0 ? left.findIndex((l) => l.date === corp.date && l.debit === want && tradeKey(l.tradeCode) !== tradeKey(corp.tradeCode)) : -1;
    if (i < 0) continue;
    const mate = left.splice(i, 1)[0]!;
    local += mate.debit;
    paired.add(corp).add(mate);
  }
  return { lines: paired, local };
}

/**
 * 그해 중간예납 전표: 8~10월 선납세금(136) 차변 가운데 한 줄 중간예납 최소 금액(rules.ts interimMin) 이상. 이자 원천징수(작은 줄, 지방소득세와 짝을 이루는 줄)는 뺀다.
 * 10월까지 보는 까닭: 중소기업은 중간예납을 2개월 안(10/31)까지 나눠 낼 수 있다(법인세법 64조②).
 * 나눠 낸 둘째 몫은 작을 수 있으므로, 8~9월 중간예납과 같은 납부처(거래처 코드)로 10월에 낸 줄은 금액과 상관없이 넣는다.
 */
/** 중간예납 = (작년 총부담세액 − 원천징수) × 6/12(법인세법 63조의2, 12달 사업연도). 납부 확인·올해 일정·다음 해 일정이 이것만 쓴다. */
export const interimOf = (total: number, withheld: number) => Math.floor((total - withheld) * 6 / 12);
export const interimLines = (year: number, lines: readonly JournalLine[]) => {
  const withheld = withheldPairs(year, lines).lines;
  const tax = lines.filter((l) => isCode(l.account, "prepaidTax") && l.debit > 0 && !withheld.has(l) && l.date.startsWith(String(year)) && interimSeason(l.date));
  const min = interimMin(year);
  const office = new Set(tax.filter((l) => l.date <= `${year}0930` && l.debit >= min).map((l) => tradeKey(l.tradeCode)).filter(Boolean));
  return tax.filter((l) => l.debit >= min || (l.date >= `${year}1001` && !!l.tradeCode && office.has(tradeKey(l.tradeCode))));
};

/**
 * 자금 전망에 더할 법인세 일정: 같은 납부가 자금계획에 이미 있으면(원천세·부가세 taxPayments 와 같은 규칙: 같은 달·같은 세금) 계획 금액을 쓰고 일정은 뺀다.
 * 법인세인지는 원전표 계정(planTaxKind)으로, 원전표를 모르면 세무서 지급이고 기한과 7일 안일 때만. 법인세(세무서)와 지방소득세(구청)는 납부처로 가른다:
 * 장부로 아는 세무서(중간예납을 낸 거래처)가 있으면 그것만 쓴다. 없으면 법인세 기한 무렵 받는 거래처마다 받는 금액 합계가 법인세·지방소득세 일정 중 어느 금액에 가까운지로 본다
 * (지방소득세도 법인세 기한에 일찍 낼 수 있어 날짜만으로는 못 가른다). 그래도 모르는 거래처는 기한만 본다.
 * planIds = 법인세로 본 자금계획 줄(그 출금에 든 법인세를 셀 때 씀).
 */
export function corpTaxNotInPlan<T extends CashEvent>(events: readonly T[], plan: readonly PlanItem[], links: readonly PlanLink[], lines: JournalLine[]): { events: T[]; planIds: Set<string> } {
  const outs = plan.filter((p) => p.direction === "out"), linkOf = new Map(links.map((l) => [l.planId, l]));
  const kinds = new Map(outs.map((p) => [p.id, planTaxKind(linkOf.get(p.id)!, lines)]));
  const corp = outs.filter((p) => kinds.get(p.id) === "corp");
  const isLocal = (e: T) => e.id.startsWith("tax:corp:local:"), yearOf = (e: T) => +e.id.slice(-4);
  const inTime = (p: PlanItem, due: string) => Math.abs(daysBetween(p.date, due)) <= 7 || monthOf(p.date) === monthOf(due);
  const known = new Set([...new Set(lines.map((l) => +l.date.slice(0, 4)))].flatMap((y) => interimLines(y, lines)).map((l) => tradeKey(l.tradeCode)).filter(Boolean));
  /** 세무서인가(null = 모름). */
  const atOffice = (p: PlanItem): boolean | null => {
    const payee = tradeKey(p.tradeCode);
    if (known.size) return known.has(payee);
    if (!payee) return null;
    for (const e of events) {
      if (isLocal(e) || !corp.some((x) => tradeKey(x.tradeCode) === payee && inTime(x, e.date))) continue;
      const local = events.find((x) => x.id === `tax:corp:local:${yearOf(e)}` && e.id.startsWith("tax:corp:final:"));
      if (!local) return true;
      const sum = corp.reduce((n, x) => tradeKey(x.tradeCode) === payee && (inTime(x, e.date) || inTime(x, local.date)) ? n + x.amount : n, 0);
      const far = (amount: number) => Math.abs(Math.log(sum / amount));
      return far(e.amount) <= far(local.amount);
    }
    return null;
  };
  const planIds = new Set(corp.map((p) => p.id));
  const left = events.filter((e) => {
    const local = isLocal(e);
    const hits = outs.filter((p) => {
      const kind = kinds.get(p.id), office = atOffice(p);
      if (kind === null) return !local && office === true && Math.abs(daysBetween(p.date, e.date)) <= 7;
      if (kind !== "corp" || office === local) return false;
      return inTime(p, e.date) || (local && office === false && inTime(p, corpTaxDue(yearOf(e))));
    });
    for (const p of hits) planIds.add(p.id);
    return !hits.length;
  });
  return { events: left, planIds };
}

export interface PaidTax {
  date: string; voucher: string; kind: "법인세" | "법인지방소득세" | "법인세 중간예납";
  /** 어느 해 몫인가. */
  forYear: number;
  amount: number;
  /** 작년 신고서 값으로 계산한 금액(없으면 null)과 그 계산식. */
  expected: number | null; how: How;
  /** 세무서(중간예납 납부처)를 몰라 날짜로 가른 줄. */
  byDate?: true;
  /** 작년 분개장이 없어 기납부세액을 가르지 못해 견주지 못함(신고서 값을 더 넣어도 견줄 수 없음). */
  unsplit?: true;
}

/** 전액 납부하면 원금을, 일부만 납부하면 잔액을 표시한다. */
function taxBalance(total: number, remaining: number) {
  const paid = remaining <= 0;
  return { paid, amount: paid ? total : remaining };
}

/** 장부에 확정된 그해 세금(결산 전표): final = 법인세·농어촌특별세, local = 법인지방소득세, date = 마지막 전표 날. */
export interface SettledTax { final: number; local: number; date: string }
/** 세금을 낸 곳 가운데 세무서(법인세)를 고른다: 중간예납을 낸 곳. 모르면 둘 이상일 때 큰 쪽(지방소득세는 법인세보다 훨씬 작다), 한 곳뿐이면 가를 수 없어 빈 집합. 확정 세액과 낸 세금이 함께 쓴다. */
function officeOf(known: ReadonlySet<string>, by: ReadonlyMap<string, number>): ReadonlySet<string> {
  if (known.size || by.size < 2) return known;
  return new Set([[...by].sort((a, b) => b[1] - a[1])[0]![0]]);
}
const byTrade = (rows: readonly JournalLine[], amount: (l: JournalLine) => number) => {
  const by = new Map<string, number>();
  for (const l of rows) by.set(tradeKey(l.tradeCode), (by.get(tradeKey(l.tradeCode)) ?? 0) + amount(l));
  return by;
};
/**
 * 법인세 비용(998~999)과 같은 전표의 미지급세금(261)만 센다(261 에는 부가세 정리도 들어온다). 통장에서 나간 납부 전표는 뺀다(끝수를 998로 함께 적으면 낸 금액이 확정 세액에서 빠진다).
 * 그해 6월부터 다음 해 5월까지의 전표를 본다: 1~5월에 넣은 세금은 앞 해 몫이다(corpTaxPaid 가 낸 세금을 보는 때와 같음).
 * 법인세와 지방소득세는 낸 곳으로 가른다(officeOf). 둘로 가를 수 없으면 null(예상을 그대로 씀).
 */
export function settledTax(year: number, lines: readonly JournalLine[], nextLines: readonly JournalLine[], today: string): SettledTax | null {
  const inTerm = [...lines, ...nextLines].filter((l) => l.date >= `${year}0601` && l.date <= `${year + 1}0531` && l.date <= today);
  const hits = [...groupByVoucher(inTerm).values()].filter((v) => v.some((l) => plSection(l.account) === "법인세") && !v.some((l) => isCode(l.account, "cash"))).flat().filter((l) => isCode(l.account, "taxPayable"));
  const by = byTrade(hits, (l) => l.credit - l.debit);
  const office = officeOf(new Set(interimLines(year, lines).map((l) => tradeKey(l.tradeCode)).filter(Boolean)), by);
  let final = 0, local = 0;
  for (const [code, n] of by) if (office.has(code)) final += n; else local += n;
  return final > 0 && local > 0 ? { final, local, date: hits.reduce((d, l) => (l.date > d ? l.date : d), "") } : null;
}
/** 다음 해 중간예납(row = 연말 예상에서 센 줄)을 확정 세액에서 다시 센다: 총부담 − 원천징수 = 확정 법인세 − 농어촌특별세 + 그해 낸 중간예납. */
export function settledInterim(year: number, row: TaxDue | undefined, settled: SettledTax | null, lines: readonly JournalLine[], nong: number): TaxDue | null {
  if (!settled) return row ?? null;
  const paid = debitSum(interimLines(year, lines)), n = payWon(interimOf(settled.final - nong + paid, 0));
  // 예상이 최소 금액에 못 미쳐 줄이 없던 해: 확정 세액에서 센 금액이 최소를 넘으면 줄을 새로 둔다.
  if (!row && n < interimMin(year + 1)) return null;
  const was = row ?? interimDueRow("", year + 1, 0, [], false, "rough"), guess = was.amount;
  return { ...was, amount: n < interimMin(year + 1) ? 0 : n, estimate: guess, how: howRows([`장부에 확정된 ${year}년 법인세`, settled.final, "미지급세금(261) 전표"], !!nong && ["− 농어촌특별세", nong], !!paid && [`+ ${year}년 중간예납`, paid], ["× 6/12", "6개월분"], ["연말 예상으로 센 금액", guess, guess ? "견줘 보는 값" : "최소 금액보다 적어 내지 않음"]) };
}

/** 장부에 확정된 그해 법인세와 지방소득세(선납세금을 뺀 금액). 확정 전이면 null. 결산 머리글과 현황 확인표·손익 표가 함께 쓴다. */
export function settledSum(schedule: readonly TaxDue[], year: number): number | null {
  const rows = schedule.filter((x) => x.settled !== undefined && x.id.endsWith(`:${year}`));
  return rows.length ? rows.reduce((n, x) => n + x.settled!, 0) : null;
}

/** 작년 세금에서 올해 실제 지급분을 세목별로 뺀다. 잔액 변경 시 직접 확인도 다시 대조한다.
 *  장부에 확정 세액(settled)이 있으면 그 금액이 기준이고 예상은 estimate 로 옆에 남긴다(사용자 카드 2026-12-29). */
export function priorTaxSchedule(year: number, estimated: readonly TaxDue[], payments: readonly Pick<PaidTax, "kind" | "amount">[], settled: SettledTax | null = null, today = ""): TaxDue[] {
  const fixed = (kind: "final" | "local", date: string, label: string): TaxDue => {
    const id = `tax:corp:${kind}:${year}`, was = estimated.find((x) => x.id === id), estimate = was ? (was.direction === "in" ? -was.amount : was.amount) : 0;
    return { ...dueRow(today, `${kind}:${year}`, date, settled![kind], label, howRows(["장부에 확정된 세액", settled![kind], `${mdPad(settled!.date)} 미지급세금(261) 전표`], ["이 계산으로 예상한 금액", estimate, "견줘 보는 값"]), false), estimate, settled: settled![kind] };
  };
  const rows = settled ? [fixed("final", corpTaxDue(year), `법인세 ${year}(확정 신고)`), fixed("local", corpLocalDue(year), `법인지방소득세 ${year}`)] : estimated;
  const sum = (kind: PaidTax["kind"]) => payments.reduce((n, x) => x.kind === kind ? n + x.amount : n, 0);
  const amounts = new Map([[`tax:corp:final:${year}`, sum("법인세")], [`tax:corp:local:${year}`, sum("법인지방소득세")]]);
  return rows.filter((x) => amounts.has(x.id)).map((x): TaxDue => {
    const got = amounts.get(x.id)!;
    if (x.direction === "in" || got <= 0) return x;
    const balance = taxBalance(x.amount, got >= x.amount - 0.5 ? 0 : Math.round(x.amount - got));
    return { ...x, ...balance, manual: false, how: [...(x.how ?? []), balance.paid ? ["확인", "올해 장부 미지급세금(261) 납부 전표로 납부한 것으로 봄"] : ["− 이미 낸 금액", got, "올해 장부 납부 전표"]] };
  });
}

/** 작년에 이자에서 미리 뗀 법인세(corp)와 지방소득세(local). 신고서의 기납부세액에는 작년에 낸 중간예납도 들어 있으므로 작년 장부의 중간예납을 뺀다.
 *  작년 장부에서 미리 뗀 지방소득세를 못 찾으면 비율로 센다. 작년 분개장이 없고(prevLines null) 중간예납이 들어 있을 수 있는 금액이면 가를 수 없어 null. */
function priorWithheld(year: number, prevLines: readonly JournalLine[] | null, prior: PriorReturn | null) {
  const paid = prior?.paid ?? 0;
  if (!paid) return { corp: 0, local: 0 };
  if (!prevLines && paid >= interimMin(year - 1)) return null;
  const corp = Math.max(0, paid - debitSum(interimLines(year - 1, prevLines ?? [])));
  return { corp, local: withheldPairs(year - 1, prevLines ?? []).local || localTax(corp, year - 1) };
}
const UNSPLIT: How = [["비교", "못 함", "작년 분개장이 없어 기납부세액에서 중간예납을 가르지 못함"]];
const NO_PRIOR: How = [["비교", "못 함", "작년 신고서 값이 없음"]];
/** 중간예납 = (총부담 − 원천징수) × 6/12. 계산식을 보이는 한 곳. */
const interimHow = (totalName: string, total: number, held: number, heldName: string): How => [[totalName, total], [`− ${heldName}`, held], ["× 6/12", "6개월분"]];

/** 한 번 고른 중간예납 전표를 일정과 납부 내역이 공유한다. 연말 세액은 전체, 실제 납부는 today 까지다.
 *  today = 장부로 아는 마지막 날(받은 날 한도, build.ts taxLimit): 뒤 날짜로 미리 넣은 납부 전표는 장부를 다시 받기 전에는 낸 것으로 보지 않는다(2026-12-24). */
export function taxLedger(year: number, lines: readonly JournalLine[], prevLines: readonly JournalLine[] | null, prior: PriorReturn | null, today: string) {
  const booked = interimLines(year, lines);
  const settled = booked.filter(line => line.date <= today);
  // 선납세금 계정의 전표만 합산한다. 납부 일정과 연말 예상이 같은 전표 합계를 쓴다.
  const bookedSum = debitSum(booked), paidSum = debitSum(settled);
  const remaining = bookedSum - paidSum;
  const withheld = priorWithheld(year, prevLines, prior);
  const expected = prior?.total !== undefined && withheld ? interimOf(prior.total, withheld.corp) : null;
  const how = !withheld ? UNSPLIT : expected === null ? NO_PRIOR
    : interimHow("작년 총부담세액", prior!.total!, withheld.corp, "원천징수");
  return { year, lines, prevLines, prior, withheld, today, booked, settled, bookedSum, paidSum, remaining, expected, how };
}
type Ledger = ReturnType<typeof taxLedger>;

/**
 * 그해 장부에서 실제로 낸 법인세(오늘까지): 1~5월 미지급세금(261) 차변 = 작년분 법인세·지방소득세, 8~10월 선납세금(136) 차변 = 그해 중간예납(분납 포함).
 * 법인세와 지방소득세는 이름이 아니라 납부처 코드로 가른다: 중간예납(국세)을 낸 납부처(그해 또는 작년, prevLines = 작년 분개장)와 같으면 법인세, 다르면 지방소득세.
 * 1~5월엔 그해 중간예납이 아직 없어 작년 납부처를 쓴다. 납부처를 모르면 날짜나 금액으로(paidOffice).
 * 결산 일정의 「올해 장부에서 낸 작년 세금」(build.ts)도 이 목록을 더해 쓴다(중복 계산 묶음 4, 2026-12-17). 작년 신고서(prior)가 있으면 신고서 값과 견준다.
 */
export function corpTaxPaid(year: number, lines: readonly JournalLine[], prevLines: readonly JournalLine[] | null, prior: PriorReturn | null, today: string): PaidTax[] {
  return paidFromLedger(taxLedger(year, lines, prevLines, prior, today));
}
/** 낸 세금의 세무서. 납부처를 모르면: 법인세 기한까지 한 곳에만 내고 그곳에 다시 내지 않았거나, 기한까지 낸 전표에 낸 곳이 안 적힌 것이 있으면 빈 집합(날짜로 갈림). 한 달에 함께 냈거나 기한 뒤에도 같은 곳에 냈으면(분납) 날짜로는 못 가르므로, 기한까지 낸 곳 가운데 모두 합해 가장 많이 낸 곳. */
function paidOffice(known: ReadonlySet<string>, finals: readonly JournalLine[], due: string): ReadonlySet<string> {
  const coded = finals.filter((l) => tradeKey(l.tradeCode)), by = byTrade(coded, (l) => l.debit);
  const early = new Set(coded.filter((l) => l.date <= due).map((l) => tradeKey(l.tradeCode))), late = finals.filter((l) => l.date > due);
  if (known.size || !late.length) return officeOf(known, by);
  if (finals.some((l) => l.date <= due && !tradeKey(l.tradeCode))) return known;
  if (early.size < 2 && !late.some((l) => early.has(tradeKey(l.tradeCode)))) return known;
  return new Set([[...early].sort((a, b) => by.get(b)! - by.get(a)!)[0]!]);
}
export function paidFromLedger(ledger: Ledger): PaidTax[] {
  const { year, lines, prevLines, prior, today, settled } = ledger;
  const known = new Set([...settled, ...interimLines(year - 1, prevLines ?? [])].map((l) => tradeKey(l.tradeCode)).filter(Boolean));
  const corpDue = corpTaxDue(year - 1);
  const finals = lines.filter((l) => isCode(l.account, "taxPayable") && l.date >= `${year}0101` && l.date <= `${year}0531` && l.date <= today && l.debit > 0);
  const office = paidOffice(known, finals, corpDue);
  const expCorp = prior?.total !== undefined ? prior.total + (prior.nong ?? 0) - (prior.paid ?? 0) : null;
  const localPaid = ledger.withheld?.local ?? null;   // 지방소득세도 이자에서 미리 뗀 몫을 빼고 낸다
  const expLocal = prior?.local !== undefined && localPaid !== null ? prior.local - localPaid : null;
  const out: PaidTax[] = finals.map((l) => {
    const byDate = !office.size;
    const kind = (byDate ? l.date <= corpDue : office.has(tradeKey(l.tradeCode))) ? "법인세" as const : "법인지방소득세" as const;
    const expected = kind === "법인세" ? expCorp : expLocal;
    const how = howRows(...(kind === "법인세" && expCorp !== null ? [["작년 신고서 총부담세액", prior!.total!], ["+ 농어촌특별세", prior!.nong ?? 0], ["− 기납부 세금", prior!.paid ?? 0]] as const
      : kind === "법인지방소득세" && expected !== null ? [["작년 신고서 지방소득세", prior!.local!], !!localPaid && (["− 미리 뗀 지방소득세", localPaid] as const)] as const : kind === "법인지방소득세" && localPaid === null ? UNSPLIT : NO_PRIOR),
      byDate && ["세금 구분", `${mdSlash(corpDue)}까지 낸 것은 법인세`, "중간예납 납부처(세무서)를 몰라 법인세 기한으로 나눔"], !byDate && !known.size && ["세금 구분", "기한까지 낸 곳 가운데 많이 낸 곳이 법인세", "중간예납 납부처(세무서)를 몰라 낸 금액으로 나눔"]);
    return { date: l.date, voucher: l.voucher, kind, forYear: year - 1, amount: l.debit, expected, how, ...(expected === null && kind !== "법인세" && !ledger.withheld ? { unsplit: true as const } : {}), ...(byDate ? { byDate: true as const } : {}) };
  });
  for (const l of settled) out.push({ date: l.date, voucher: l.voucher, kind: "법인세 중간예납", forYear: year, amount: l.debit, expected: ledger.expected, how: ledger.how, ...(!ledger.withheld ? { unsplit: true as const } : {}) });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * year = 결산할 해. e = 그해 연말 어림. prior = 작년 신고서(중간예납 계산), interimPaid = 그해 중간예납으로 낸 돈(답).
 * lines 가 있으면 그해 8~10월 선납세금(136) 차변으로 중간예납을 냈는지 본다. 오늘까지 실제 납부한 전표만 낸 것으로 둔다. 기한만 지나면 확인이 필요하다.
 */
/** guess = 그해 신고서 값·답·장부가 모두 없을 때 쓸 그해 중간예납 어림(1~8월에 작년 연말 예상으로 센 값, build.ts). 넣으면 확정 법인세에서도 뺀다. */
export function corpTaxSchedule(year: number, e: TaxEstimate, prior: PriorReturn | null, interimPaid: number | null, today: string, lines: JournalLine[] = [], guess: InterimGuess = null): TaxDue[] {
  const ledger = taxLedger(year, lines, [], prior, today);
  return scheduleFromLedger(ledger, e, interimRow(ledger, interimPaid, guess));
}
/** 일정 한 줄. 음수는 0으로 자르지 않는다: 낼 돈이 아니라 받을 돈(환급)이다(땜빵 조사 묶음 5 — 법인세 표는 환급세액을 보이는데 일정은 지웠다). */
function dueRow(today: string, id: string, date: string, amount: number, label: string, how: How, paid: boolean, basis?: CashEvent["basis"]): TaxDue {
  const n = payWon(Math.round(amount));   // 낼·받을 금액 10원 아래 버림(국고금관리법 47조)
  return { id: `tax:corp:${id}`, date, direction: n < 0 ? "in" : "out", amount: Math.abs(n), source: "tax", label, cat: "법인세", how, paid, ...(basis ? { basis } : {}), ...(n > 0 && date < today ? { overdue: true } : {}) };
}
const interimDueRow = (today: string, year: number, amount: number, how: How, paid: boolean, basis?: CashEvent["basis"]) => dueRow(today, `interim:${year}`, interimDue(year), amount, `법인세 중간예납 ${year}`, how, paid, basis);
type InterimGuess = { amount: number; how: How } | null;
/** 그해 중간예납(8/31) 한 줄: 장부에 낸 전표가 있으면 그 금액(장부가 기준) > 넣은 답 > 작년 신고서로 계산 > 어림. 최소 금액보다 적으면 null. */
export function interimRow(ledger: Ledger, interimPaid: number | null, guess: InterimGuess): TaxDue | null {
  const { year, today, booked, bookedSum, paidSum, expected: priorInterim } = ledger;
  const interim = booked.length ? bookedSum : interimPaid ?? priorInterim ?? guess?.amount ?? null;
  if (interim === null || interim < interimMin(year)) return null;
  // 분납 전표가 오늘 앞뒤에 걸치면 납부 일정에는 잔액만 남긴다. 연말 계산은 전표 전체로 한다.
  const balance = taxBalance(interim, booked.length ? ledger.remaining : interim);
  const how = booked.length
    ? howRows(...booked.map((l) => ["장부 선납세금(136) 전표", l.debit, mdPad(l.date)] as const), !balance.paid && paidSum > 0 && ["− 이미 낸 금액", paidSum])
    : interimPaid !== null ? howRows([`${year}년 중간예납`, interimPaid, "작년 신고서에 넣은 값"]) : priorInterim !== null ? ledger.how : guess!.how;
  return interimDueRow(today, year, balance.amount, how, balance.paid, !booked.length && interimPaid === null && priorInterim === null ? "rough" : undefined);
}
/** 장부에는 아직 없지만 사용자가 냈다고 직접 확인한 그해 중간예납. 법인세 예상의 「추가 납부세액」에서 뺀다(납부 일정과 같은 답). */
export function interimPaidOffBook(ledger: Ledger, row: TaxDue | null, records: SavedAnswers): number {
  return row && !ledger.booked.length && confirmedTax(row, records).paid ? row.amount : 0;
}

export function scheduleFromLedger(ledger: Ledger, e: TaxEstimate, interim: TaxDue | null): TaxDue[] {
  const { year, today, booked, bookedSum } = ledger;
  const out: TaxDue[] = interim ? [interim] : [];
  const ev = (...a: [id: string, date: string, amount: number, label: string, how: How, paid: boolean]) => dueRow(today, ...a, "rough");   // 모두 연말 예상에서 낸 금액(주간 보고 4주 표 아래 줄에 「(추정)」)

  // 그해 법인세(다음 해 3/31)·지방소득세(4/30). 법인세 = 감면 뒤 세액 + 농특세 − 선납세금 − 장부에 아직 없는 중간예납.
  // 장부에 없는 중간예납은 선납세금에 들어 있지 않으므로 따로 뺀다(코덱스 검토 H04: 예전엔 중간예납과 확정 신고에 두 번 셈).
  const pending = interim && !booked.length ? interim.amount : 0;   // 중간예납 줄과 같은 금액
  // 선납세금의 원천징수에는 법인세와 지방소득세가 함께 들어 있다: 지방소득세 몫은 지방소득세에서 뺀다(합계는 그대로).
  const localHeld = withheldPairs(year, ledger.lines).local, withheld = Math.max(0, e.prepaid - bookedSum - localHeld);
  const corp = payWon(e.afterCredits - (e.prepaid - localHeld) - pending) + payWon(e.nong);   // 법인세·농특세는 따로 납부해 따로 버림
  // 환급이면 날짜는 확정 신고 기한(받는 날은 세무서 결정에 따라 달라 모름) — 자금 전망에는 넣지 않는다(report/fromCalc.ts).
  out.push(ev(`final:${year}`, corpTaxDue(year), corp, corp < 0 ? `법인세 ${year} 환급(확정 신고)` : `법인세 ${year}(확정 신고)`,
    howRows(["연말 예상 법인세", e.afterCredits], ["+ 농어촌특별세", e.nong, "법인세와 따로 10원 미만 버림"], ["− 선납세금", e.prepaid - localHeld, localHeld ? `지방소득세 몫 ${wonT(localHeld)} 제외` : ""],
      pending > 0 && ["− 중간예납", pending, "장부에 아직 없는 것"], corp < 0 && ["= 환급", -corp, "확정 신고 뒤 받으며 받는 날은 모름"]), false));
  out.push(ev(`local:${year}`, corpLocalDue(year), e.local - localHeld, `법인지방소득세 ${year}${e.local < localHeld ? " 환급(확정 신고)" : ""}`, howRows(["연말 예상 산출세액", e.computed], ["× 세율", pctT(corpLocalRate(year))], localHeld > 0 && ["− 미리 뗀 지방소득세", localHeld]), false));

  // 다음 해 중간예납(다음 해 8/31): 올해 총부담 − 원천징수(선납세금 − 장부의 중간예납 − 미리 뗀 지방소득세)의 절반.
  // 선납세금에는 장부에 넣은 중간예납만 들어 있다: 장부에 없는 예상 중간예납까지 빼면 원천징수를 작게 센다.
  const next = interimOf(e.afterCredits, withheld);
  if (next >= interimMin(year + 1))
    out.push(interimDueRow(today, year + 1, next, interimHow(`${year}년 연말 예상 총부담`, e.afterCredits, withheld, "원천징수 추정"), false, "rough"));
  return out.filter((x) => x.amount > 0);
}
