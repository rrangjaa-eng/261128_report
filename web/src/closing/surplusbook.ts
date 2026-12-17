// 이익잉여금을 장부 전표로 읽는다(옛 ceo_report/surplus.py collect·statements 와 같은 규칙, 계정은 이름이 아니라 코드로).
//   · 당기순이익: 그해 12/31 결산 전표(손익 계정 400 줄이 있는 전표)에서 이익잉여금 계정으로 옮긴 금액이 있으면 「확정」, 없으면 연말 어림 「예상」.
//   · 처분: 결산 전표가 아닌 전표에서 이익준비금·임의적립금·미지급배당금으로 옮긴 금액. Y년 계산서의 처분 = Y+1년(주총일)에 적힌 전표.
//   · 전기이월: 앞 해 계산서의 차기이월. 앞 해가 없으면 초기이월의 이익잉여금 − 그해에 적힌 처분, 회사 첫해면 0, 그것도 없으면 모름(지어내지 않음).
import type { JournalLine } from "../calc/journal";
import type { OpeningEntry } from "../calc/ledger";
import { isCode } from "../calc/accounts";
import { reserveBp, reserveFor, reserveNeed, reserveRoom } from "./reserve";
import { wonT } from "../calc/money";

/** 처분계산서 식(한 곳): Ⅰ 미처분이익잉여금 = 전기이월 − 중간배당 + 당기순이익. 모르는 값이 있으면 null. 계획(surplus.ts)·장부(이 파일)·위하고 대조(wehagoclose.ts)가 함께 쓴다. */
export const unappropriatedOf = (carried: number | null, interim: number, netIncome: number | null): number | null =>
  carried === null || netIncome === null ? null : carried - interim + netIncome;
/** Ⅳ 차기이월 미처분이익잉여금 = Ⅰ + 임의적립금 이입액 − 처분액. */
export const nextCarriedOf = (unappropriated: number | null, transfer: number, appropriated: number): number | null =>
  unappropriated === null ? null : unappropriated + transfer - appropriated;

const key = (l: JournalLine) => `${l.date}|${l.voucher}`;

export type SurplusState = "확정" | "예상" | "모름";
export interface SurplusVoucher { date: string; voucher: string; what: string; amount: number }
export interface YearSurplus {
  year: number;
  carried: number | null; carriedWhy: string;
  interim: number;
  netIncome: number | null; state: SurplusState; netWhy: string;
  /** 처분(다음 해 주총 전표). decided = 처분 전표가 있음. */
  reserve: number; dividend: number; voluntary: number; transfer: number; decided: boolean; dispWhy: string;
  unappropriated: number | null; appropriated: number; next: number | null;
  vouchers: SurplusVoucher[];
}
export interface SurplusCheck { label: string; ours: number | null; ledger: number | null; same: boolean | null; note: string }
export interface SurplusBook { years: YearSurplus[]; cur: YearSurplus; checks: SurplusCheck[] }

interface Raw { closing: number; closed: boolean; reserve: number; dividend: number; voluntary: number; transfer: number; interim: number; vouchers: SurplusVoucher[] }
const blank = (): Raw => ({ closing: 0, closed: false, reserve: 0, dividend: 0, voluntary: 0, transfer: 0, interim: 0, vouchers: [] });

/** 분개장 줄 → 해마다 결산 이익과 처분 금액. */
export function collectSurplus(lines: JournalLine[]): Map<number, Raw> {
  const closingVouchers = new Set(lines.filter((l) => isCode(l.account, "plSummary")).map(key));
  const out = new Map<number, Raw>();
  for (const l of lines) {
    const y = Number(l.date.slice(0, 4));
    const r = out.get(y) ?? blank();
    out.set(y, r);
    const a = l.credit - l.debit; // 대변 − 차변(잉여금이 늘면 +)
    const v = (what: string, amount: number) => r.vouchers.push({ date: l.date, voucher: l.voucher, what, amount });
    if (closingVouchers.has(key(l))) {
      if (isCode(l.account, "retained")) { r.closing += a; r.closed = true; v("결산 전표: 당기순이익", a); }
      continue;
    }
    if (isCode(l.account, "legalReserve")) { r.reserve += a; v("이익준비금", a); }
    else if (isCode(l.account, "voluntaryReserve")) { if (a >= 0) { r.voluntary += a; v("임의적립금", a); } else { r.transfer += -a; v("임의적립금 이입", -a); } }
    else if (isCode(l.account, "dividendPayable") && a > 0) { r.dividend += a; v("배당금", a); }
    else if (isCode(l.account, "interimDividend")) { r.interim += -a; v("중간배당", -a); }
  }
  return out;
}

export interface SurplusBookInput {
  /** 올해 분개장(결산 전표 포함)과 작년 분개장(없으면 null). */
  lines: JournalLine[]; prevLines: JournalLine[] | null;
  /** 올해 초기이월. */
  opening: OpeningEntry[];
  year: number;
  /** 회사 첫 사업연도(설립일 답). 모르면 null. */
  foundedYear: number | null;
  /** 올해 연말 어림 순이익과 그 계산식. */
  estimate: { amount: number; why: string };
}

export function surplusBook(i: SurplusBookInput): SurplusBook {
  const raw = collectSurplus([...(i.prevLines ?? []), ...i.lines]);
  const first = i.prevLines?.length ? i.year - 1 : i.year;
  const openRetained = i.opening.filter((o) => isCode(o.account, "retained"));
  const openSum = openRetained.length ? openRetained.reduce((n, o) => n + o.amount, 0) : null;
  const years: YearSurplus[] = [];
  let carry: number | null = null;
  for (let y = first; y <= i.year; y++) {
    const r = raw.get(y) ?? blank(), nx = raw.get(y + 1) ?? blank();
    let carried: number | null, carriedWhy: string;
    const carryIn: number | null = carry;
    if (y > first && carryIn !== null) { carried = carryIn; carriedWhy = `${y - 1}년 계산서의 차기이월`; }
    else if (y === i.year && openSum !== null) {
      // 초기이월 잔액은 작년 결산 뒤 금액이다. 올해 주총에서 작년 이익을 처분했으면 그만큼 뺀 것이 올해 계산서의 전기이월이다.
      const disp = r.reserve + r.dividend + r.voluntary - r.transfer;
      carried = openSum - disp;
      carriedWhy = disp ? `${y}년 초기이월 이익잉여금 ${wonT(openSum)} − ${y}년에 적힌 처분 ${wonT(disp)}` : `${y}년 초기이월의 이익잉여금 계정 잔액`;
    } else if (i.foundedYear !== null && y <= i.foundedYear) { carried = 0; carriedWhy = `회사 첫 사업연도(${i.foundedYear}년)`; }
    else { carried = null; carriedWhy = y === i.year ? "초기이월에 이익잉여금 계정이 없음" : `${y}년 이전 장부가 없고 설립 연도 답도 없음`; }

    let netIncome: number | null, state: SurplusState, netWhy: string;
    if (r.closed) { netIncome = r.closing; state = "확정"; netWhy = `${y}년 12월 31일 결산 전표에서 이익잉여금으로 옮긴 금액`; }
    else if (y === i.year) { netIncome = i.estimate.amount; state = "예상"; netWhy = i.estimate.why; }
    else { netIncome = null; state = "모름"; netWhy = "결산 전표가 없음"; }

    const decided = !!(nx.reserve || nx.dividend || nx.voluntary || nx.transfer);
    const unappropriated = unappropriatedOf(carried, r.interim, netIncome);
    const appropriated = nx.reserve + nx.dividend + nx.voluntary;
    const next = nextCarriedOf(unappropriated, nx.transfer, appropriated);
    years.push({
      year: y, carried, carriedWhy, interim: r.interim, netIncome, state, netWhy,
      reserve: nx.reserve, dividend: nx.dividend, voluntary: nx.voluntary, transfer: nx.transfer, decided,
      dispWhy: decided ? `${y + 1}년 주주총회 처분 전표` : "처분 전표가 아직 없음(전액 이월로 표시)",
      unappropriated, appropriated, next,
      vouchers: [...r.vouchers.filter((v) => v.what.startsWith("결산") || v.what === "중간배당"), ...nx.vouchers.filter((v) => !v.what.startsWith("결산") && v.what !== "중간배당")],
    });
    carry = next;
  }
  const cur = years[years.length - 1]!;
  // 장부 대조: 작년 계산서의 차기이월 = 올해 초기이월 이익잉여금 − 올해 적힌 처분(다른 길로 구한 두 값).
  const checks: SurplusCheck[] = [];
  const prev = years.length > 1 ? years[years.length - 2]! : null;
  if (prev) {
    const r = raw.get(i.year) ?? blank();
    const ledger = openSum === null ? null : openSum - (r.reserve + r.dividend + r.voluntary - r.transfer);
    checks.push({
      label: `${prev.year}년 차기이월 미처분이익잉여금`, ours: prev.next, ledger,
      same: prev.next === null || ledger === null ? null : prev.next === ledger,
      note: `${prev.year}년 분개장으로 계산한 값과 ${i.year}년 초기이월의 이익잉여금 계정`,
    });
  }
  return { years, cur, checks };
}

/**
 * 배당 한도(옛 dividend.div_limit): 배당 D 와 이익준비금 적립(D × 이익준비금 비율, 자본금의 절반까지)이 미처분이익잉여금 안에 들어가야 한다.
 * 더 쌓을 이익준비금이 D × 비율보다 작으면 미처분이익잉여금 − 더 쌓을 금액까지 배당할 수 있다. 비율은 그해 기준표(「이익준비금비율」)에서 읽는다.
 */
export function dividendLimit(unappropriated: number | null, capital: number | null, reserve: number | null, year: number): number | null {
  if (unappropriated === null) return null;
  if (unappropriated <= 0) return 0;
  // 비율·자본금 절반 한도는 reserve.ts 한 곳(처분계산서와 같은 값). d + 그 이익준비금(원 올림) ≤ 미처분이익잉여금인 가장 큰 d.
  const bp = reserveBp(year);
  let d = Math.floor(unappropriated * 10_000 / (10_000 + bp));
  if (capital !== null && reserve !== null && reserveFor(d, capital, reserve, year) < reserveNeed(d, year)) d = unappropriated - reserveRoom(capital, reserve);
  return d;
}
