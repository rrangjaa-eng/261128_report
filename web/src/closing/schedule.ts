// 법인세·법인지방소득세·중간예납 납부 일정(자금 예상 출금에 넣음). 예전 프로그램 corptax.carry_rows 와 같은 세 줄.
// 12월 결산 중소기업: 법인세 다음 해 3/31, 지방소득세 4/30, 중간예납 8/31(작년 총부담 − 원천징수의 6/12, 50만 원 미만이면 없음, 법인세법 63조).
import type { JournalLine } from "../calc/journal";
import type { CashEvent } from "../calc/cashflow";
import type { TaxEstimate } from "./corptax";
import type { PriorReturn } from "./credits";

export interface TaxDue extends CashEvent { paid: boolean }
const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;
const MIN_INTERIM = 500_000;

/**
 * year = 결산할 해. e = 그해 연말 어림. prior = 작년 신고서(중간예납 계산), interimPaid = 그해 중간예납으로 낸 돈(답).
 * lines 가 있으면 그해 8~9월 선납세금(136) 차변으로 중간예납을 냈는지 본다. today 이전 날짜는 낸 것으로(paid) 둔다.
 */
export function corpTaxSchedule(year: number, e: TaxEstimate, prior: PriorReturn | null, interimPaid: number | null, today: string, lines: JournalLine[] = []): TaxDue[] {
  const out: TaxDue[] = [];
  const ev = (id: string, date: string, amount: number, label: string, how: string, paid: boolean): TaxDue =>
    ({ id: `tax:corp:${id}`, date, direction: "out", amount: Math.max(0, Math.round(amount)), source: "tax", label, cat: "법인세", how, paid: paid || date < today });

  // 그해 중간예납(8/31)
  const booked = lines.filter((l) => l.account.startsWith("136") && l.date >= `${year}0801` && l.date <= `${year}0930`).reduce((n, l) => n + l.debit, 0);
  const priorBase = prior?.total !== undefined ? prior.total - (prior.paid ?? 0) : null;
  const interim = interimPaid ?? (priorBase === null ? null : Math.floor(priorBase * 6 / 12));
  if (interim !== null && interim >= MIN_INTERIM)
    out.push(ev(`interim:${year}`, `${year}0831`, interim, `법인세 중간예납 ${year}`,
      interimPaid !== null ? `작년 신고서에 넣은 ${year}년 중간예납 ${won(interimPaid)}` : `(작년 총부담세액 ${won(prior!.total!)} − 원천징수 ${won(prior!.paid ?? 0)}) × 6/12`,
      interimPaid !== null || booked > 0));

  // 그해 법인세(다음 해 3/31)·지방소득세(4/30). 법인세 = 감면 뒤 세액 + 농특세 − 선납세금.
  const corp = e.afterCredits + e.nong - e.prepaid;
  out.push(ev(`final:${year}`, `${year + 1}0331`, corp, `법인세 ${year}(확정 신고)`,
    `연말 어림 법인세 ${won(e.afterCredits)} + 농어촌특별세 ${won(e.nong)} − 선납세금 ${won(e.prepaid)}`, false));
  out.push(ev(`local:${year}`, `${year + 1}0430`, e.local, `법인지방소득세 ${year}`, `연말 어림 산출세액 ${won(e.computed)} × 10%`, false));

  // 다음 해 중간예납(다음 해 8/31): 올해 총부담 − 원천징수(선납세금 − 중간예납)의 절반.
  const withheld = Math.max(0, e.prepaid - (interim ?? 0));
  const next = Math.floor((e.afterCredits - withheld) * 6 / 12);
  if (next >= MIN_INTERIM)
    out.push(ev(`interim:${year + 1}`, `${year + 1}0831`, next, `법인세 중간예납 ${year + 1}`,
      `(${year}년 연말 어림 총부담 ${won(e.afterCredits)} − 원천징수 어림 ${won(withheld)}) × 6/12`, false));
  return out.filter((x) => x.amount > 0);
}
