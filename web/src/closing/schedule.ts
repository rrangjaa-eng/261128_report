// 법인세·법인지방소득세·중간예납 납부 일정(자금 예상 출금에 넣음). 예전 프로그램 corptax.carry_rows 와 같은 세 줄.
// 12월 결산 중소기업: 기한은 rules.ts(corpTaxDue·corpLocalDue·interimDue), 중간예납 = 작년 총부담 − 원천징수의 6/12(rules.ts interimMin 미만이면 없음, 법인세법 63조).
import { isCode } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import type { CashEvent } from "../calc/cashflow";
import type { TaxEstimate } from "./corptax";
import type { PriorReturn } from "./credits";
import { wonT, pctT } from "../calc/money";
import { corpLocalDue, corpLocalRate, corpTaxDue, interimDue, interimMin } from "./rules";

export interface TaxDue extends CashEvent {
  paid: boolean;
  /** 기한 경과는 납부 증빙이 아니다. 예상 출금에서는 빼지만 확인 전까지 완료로 보이지 않는다. */
  overdue?: boolean;
  manual?: boolean;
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
  if (x.paid || x.direction !== "out" || records[x.id] !== signature(x)) return x;
  return { ...x, paid: true, manual: true };
}
/** 아직 낼 세금만(환급 = 받을 돈은 뺌). 납부 일정을 「낼 세금」으로 쓰는 곳은 모두 이것으로 거른다. */
export const taxToPay = <T extends { paid: boolean; overdue?: boolean; direction?: string }>(xs: T[]): T[] => xs.filter((x) => !x.paid && !x.overdue && x.direction !== "in");

/**
 * 그해 중간예납 전표: 8~10월 선납세금(136) 차변 가운데 한 줄 중간예납 최소 금액(rules.ts interimMin) 이상. 이자 원천징수처럼 작은 줄은 뺀다.
 * 10월까지 보는 까닭: 중소기업은 중간예납을 2개월 안(10/31)까지 나눠 낼 수 있다(법인세법 64조②).
 * 나눠 낸 둘째 몫은 작을 수 있으므로, 8~9월 중간예납과 같은 납부처(거래처 코드)로 10월에 낸 줄은 금액과 상관없이 넣는다.
 */
/** 중간예납 = (작년 총부담세액 − 원천징수) × 6/12(법인세법 63조의2, 12달 사업연도). 납부 확인·올해 일정·다음 해 일정이 이것만 쓴다. */
export const interimOf = (total: number, withheld: number) => Math.floor((total - withheld) * 6 / 12);
export const interimLines = (year: number, lines: JournalLine[]) => {
  const tax = lines.filter((l) => isCode(l.account, "prepaidTax") && l.debit > 0 && l.date >= `${year}0801` && l.date <= `${year}1031`);
  const min = interimMin(year);
  const office = new Set(tax.filter((l) => l.date <= `${year}0930` && l.debit >= min).map((l) => l.tradeCode).filter(Boolean));
  return tax.filter((l) => l.debit >= min || (l.date >= `${year}1001` && !!l.tradeCode && office.has(l.tradeCode)));
};

export interface PaidTax {
  date: string; voucher: string; kind: "법인세" | "법인지방소득세" | "법인세 중간예납";
  /** 어느 해 몫인가. */
  forYear: number;
  amount: number;
  /** 작년 신고서 값으로 계산한 금액(없으면 null)과 그 계산식. */
  expected: number | null; how: string;
  /** 세무서(중간예납 납부처)를 몰라 날짜로 가른 줄. */
  byDate?: true;
}

/**
 * 그해 장부에서 실제로 낸 법인세(오늘까지): 1~5월 미지급세금(261) 차변 = 작년분 법인세·지방소득세, 8~10월 선납세금(136) 차변 = 그해 중간예납(분납 포함).
 * 법인세와 지방소득세는 이름이 아니라 납부처 코드로 가른다: 중간예납(국세)을 낸 납부처(그해 또는 작년, prevLines = 작년 분개장)와 같으면 법인세, 다르면 지방소득세.
 * 1~5월엔 그해 중간예납이 아직 없어 작년 납부처를 쓴다. 납부처를 모르면 날짜로(법인세 신고 기한, 쉬는 날이면 다음 영업일까지 낸 것은 법인세).
 * 결산 일정의 「올해 장부에서 낸 작년 세금」(build.ts)도 이 목록을 더해 쓴다(중복 계산 묶음 4, 2026-12-17). 작년 신고서(prior)가 있으면 신고서 값과 견준다.
 */
export function corpTaxPaid(year: number, lines: readonly JournalLine[], prevLines: readonly JournalLine[], prior: PriorReturn | null, today: string): PaidTax[] {
  const interim = interimLines(year, [...lines]).filter((l) => l.date <= today);
  const office = new Set([...interim, ...interimLines(year - 1, [...prevLines])].map((l) => l.tradeCode).filter(Boolean));
  const corpDue = corpTaxDue(year - 1);
  const finals = lines.filter((l) => isCode(l.account, "taxPayable") && l.date >= `${year}0101` && l.date <= `${year}0531` && l.date <= today && l.debit > 0);
  const expCorp = prior?.total !== undefined ? prior.total + (prior.nong ?? 0) - (prior.paid ?? 0) : null;
  const out: PaidTax[] = finals.map((l) => {
    const byDate = !office.size;
    const kind = (byDate ? l.date <= corpDue : office.has(l.tradeCode)) ? "법인세" as const : "법인지방소득세" as const;
    const expected = kind === "법인세" ? expCorp : prior?.local ?? null;
    const how = (kind === "법인세" && expCorp !== null ? `작년 신고서 총부담세액 ${wonT(prior!.total!)} + 농어촌특별세 ${wonT(prior!.nong ?? 0)} − 기납부 세금 ${wonT(prior!.paid ?? 0)}`
      : kind === "법인지방소득세" && expected !== null ? "작년 신고서의 법인지방소득세" : "작년 신고서 값이 없어 비교하지 못했습니다")
      + (byDate ? `. 중간예납 납부처(세무서)를 몰라 날짜로 가름: 법인세 기한 ${+corpDue.slice(4, 6)}/${+corpDue.slice(6)}까지 낸 것은 법인세` : "");
    return { date: l.date, voucher: l.voucher, kind, forYear: year - 1, amount: l.debit, expected, how, ...(byDate ? { byDate: true as const } : {}) };
  });
  const expInterim = prior?.total !== undefined ? interimOf(prior.total, prior.paid ?? 0) : null;
  for (const l of interim) out.push({ date: l.date, voucher: l.voucher, kind: "법인세 중간예납", forYear: year, amount: l.debit, expected: expInterim,
    how: expInterim !== null ? `(작년 총부담세액 ${wonT(prior!.total!)} − 원천징수 ${wonT(prior!.paid ?? 0)}) × 6/12` : "작년 신고서 값이 없어 비교하지 못했습니다" });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * year = 결산할 해. e = 그해 연말 어림. prior = 작년 신고서(중간예납 계산), interimPaid = 그해 중간예납으로 낸 돈(답).
 * lines 가 있으면 그해 8~10월 선납세금(136) 차변으로 중간예납을 냈는지 본다. 오늘까지 실제 납부한 전표만 낸 것으로 둔다. 기한만 지나면 확인이 필요하다.
 */
/** guess = 그해 신고서 값·답·장부가 모두 없을 때 쓸 그해 중간예납 어림(1~8월에 작년 연말 추정으로 센 값, build.ts). 넣으면 확정 법인세에서도 뺀다. */
export function corpTaxSchedule(year: number, e: TaxEstimate, prior: PriorReturn | null, interimPaid: number | null, today: string, lines: JournalLine[] = [], guess: { amount: number; how: string } | null = null): TaxDue[] {
  const out: TaxDue[] = [];
  // 음수는 0으로 자르지 않는다: 낼 돈이 아니라 받을 돈(환급)이다(땜빵 조사 묶음 5 — 법인세 표는 환급세액을 보이는데 일정은 지웠다).
  const ev = (id: string, date: string, amount: number, label: string, how: string, paid: boolean): TaxDue => {
    const n = Math.round(amount);
    return { id: `tax:corp:${id}`, date, direction: n < 0 ? "in" : "out", amount: Math.abs(n), source: "tax", label, cat: "법인세", how, paid, ...(n > 0 && date < today ? { overdue: true } : {}) };
  };

  // 그해 중간예납(8/31): 장부에 낸 전표가 있으면 그 금액(장부가 기준) > 넣은 답 > 작년 신고서로 계산.
  const booked = interimLines(year, lines);
  const bookedSum = booked.reduce((n, l) => n + l.debit, 0);
  // 분납 전표가 오늘 앞뒤에 걸치면 납부 일정에는 잔액만 남긴다. 연말 계산은 전표 전체로 한다.
  const remaining = booked.reduce((sum, l) => l.date > today ? sum + l.debit : sum, 0);
  const priorInterim = prior?.total !== undefined ? interimOf(prior.total, prior.paid ?? 0) : null;
  const useGuess = !booked.length && interimPaid === null && priorInterim === null && !!guess;
  const interim = booked.length ? bookedSum : interimPaid ?? (priorInterim === null ? (useGuess ? guess!.amount : null) : priorInterim);
  if (interim !== null && interim >= interimMin(year))
    out.push(ev(`interim:${year}`, interimDue(year), remaining || interim, `법인세 중간예납 ${year}`,
      booked.length ? `장부 선납세금(136) 전표 ${booked.map((l) => `${l.date.slice(4, 6)}/${l.date.slice(6, 8)} ${wonT(l.debit)}`).join(", ")}${remaining && remaining < bookedSum ? `. 기납부 ${wonT(bookedSum - remaining)} 제외` : ""}`
        : interimPaid !== null ? `작년 신고서에 넣은 ${year}년 중간예납 ${wonT(interimPaid)}` : useGuess ? guess!.how : `(작년 총부담세액 ${wonT(prior!.total!)} − 원천징수 ${wonT(prior!.paid ?? 0)}) × 6/12`,
      booked.length > 0 && remaining === 0));

  // 그해 법인세(다음 해 3/31)·지방소득세(4/30). 법인세 = 감면 뒤 세액 + 농특세 − 선납세금 − 장부에 아직 없는 중간예납.
  // 장부에 없는 중간예납은 선납세금에 들어 있지 않으므로 따로 뺀다(코덱스 검토 H04: 예전엔 중간예납과 확정 신고에 두 번 셈).
  const pending = !booked.length && interim !== null && interim >= interimMin(year) ? interim : 0;
  const corp = e.afterCredits + e.nong - e.prepaid - pending;
  // 환급이면 날짜는 확정 신고 기한(받는 날은 세무서 결정에 따라 달라 모름) — 자금 전망에는 넣지 않는다(report/fromCalc.ts).
  out.push(ev(`final:${year}`, corpTaxDue(year), corp, corp < 0 ? `법인세 ${year} 환급(확정 신고)` : `법인세 ${year}(확정 신고)`,
    `연말 추정 법인세 ${wonT(e.afterCredits)} + 농어촌특별세 ${wonT(e.nong)} − 선납세금 ${wonT(e.prepaid)}${pending ? ` − 장부에 아직 없는 중간예납 ${wonT(pending)}` : ""}${corp < 0 ? ` = 환급 ${wonT(-corp)}(확정 신고 뒤 받으며 받는 날은 모름)` : ""}`, false));
  out.push(ev(`local:${year}`, corpLocalDue(year), e.local, `법인지방소득세 ${year}`, `연말 추정 산출세액 ${wonT(e.computed)} × ${pctT(corpLocalRate(year))}`, false));

  // 다음 해 중간예납(다음 해 8/31): 올해 총부담 − 원천징수(선납세금 − 장부의 중간예납)의 절반.
  // 선납세금에는 장부에 넣은 중간예납만 들어 있다: 장부에 없는 예상 중간예납까지 빼면 원천징수를 작게 센다.
  const withheld = Math.max(0, e.prepaid - bookedSum);
  const next = interimOf(e.afterCredits, withheld);
  if (next >= interimMin(year + 1))
    out.push(ev(`interim:${year + 1}`, interimDue(year + 1), next, `법인세 중간예납 ${year + 1}`,
      `(${year}년 연말 추정 총부담 ${wonT(e.afterCredits)} − 원천징수 추정 ${wonT(withheld)}) × 6/12`, false));
  return out.filter((x) => x.amount > 0);
}
