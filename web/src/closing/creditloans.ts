// 차입금별 잔액·만기와 「결산일부터 1년 안에 갚을 금액」(옛 ceo_report/credit.py loans_at).
//   · 잔액·장기 몫·상환·만기는 calc/loans.ts loanBooks 한 곳에서 센다(자금 현황 차입금 표와 같은 값).
//     만기 = 사이트에서 직접 넣은 날 → 없으면 위하고 차입금현황(거래처코드로 잇는다). 차입금 계정끼리 대체(장기 → 유동성)는 상환으로 세지 않는다.
//   · 한 거래처에 차입금현황 줄이 여럿이면 장부 잔액을 나눌 수 없어 차입금현황 줄별 잔액·만기로 본다. 장부에 없는 차입금은 차입금현황 잔액(만기는 직접 넣은 날 먼저).
//   · 1년 안에 갚을 장기차입금(291·293)은 결산 재무상태표에서 유동부채(유동성장기부채)로 옮겨진다 → 유동비율 계산에 넣는다.
import { normDate, type RawRow } from "../calc/journal";
import type { LoanBooks } from "../calc/loans";
import { parseAmount } from "../calc/money";

export type LoanStatus = "만기 지남" | "1년 안" | "분할 일부" | "1년 넘음" | "만기 모름";
export interface LoanAt {
  name: string; trade: string;
  balance: number; balanceFrom: "장부" | "차입금현황";
  /** 그 가운데 장기차입금(291·293) 잔액. */
  long: number;
  due: string | null; kind: string;
  /** 결산일부터 1년 안에 갚을 금액. */
  within: number; status: LoanStatus;
}

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** lb: loanBooks 결과(장부 잔액·만기는 거기서만 센다). asOf: 기준일, year: 결산 연도(1년 = 다음 해 12-31까지). */
export function loansAt(lb: LoanBooks, asOf: string, year: number): LoanAt[] {
  const edge = `${year + 1}1231`;
  const out: LoanAt[] = [];
  const one = (name: string, trade: string, balance: number, from: LoanAt["balanceFrom"], long: number, due: string | null, kind: string, lastRepay: number) => {
    if (balance <= 0) return;
    let within = 0, status: LoanStatus;
    if (!due) status = "만기 모름";
    else if (due < asOf) { within = balance; status = "만기 지남"; }
    else if (due <= edge) { within = balance; status = "1년 안"; }
    else if (kind.includes("분할")) { within = Math.min(balance, lastRepay * 12); status = "분할 일부"; } // 최근 한 달 원금 × 12
    else status = "1년 넘음";
    out.push({ name, trade, balance, balanceFrom: from, long: Math.min(Math.max(long, 0), balance), due, kind, within, status });
  };
  const fromRow = (k: string, r: RawRow, due: string | null) =>
    one(str(r.nm_trade) || `거래처 코드 ${k}`, k, parseAmount(r.mn_janac) ?? 0, "차입금현황", 0, due, str(r.ty_refund2), 0);
  for (const [k, rows] of lb.listedRows) {
    // 한 거래처에 차입금현황 줄이 여럿이면 장부 잔액을 나눌 수 없어 줄별 잔액·만기로 본다.
    if (rows.length > 1) { for (const r of rows) fromRow(k, r, normDate(r.da_expire)); continue; }
    // 장부에 없는 차입금은 차입금현황 잔액, 만기는 직접 넣은 날 → 차입금현황.
    if (!lb.booked.has(k)) fromRow(k, rows[0]!, lb.dueInput[k] ?? normDate(rows[0]!.da_expire));
  }
  for (const b of lb.loans) {
    if ((lb.listedRows.get(b.key)?.length ?? 0) > 1) continue;
    const last = b.repayments.at(-1)?.date.slice(0, 6);
    const lastRepay = last ? b.repayments.filter((x) => x.date.startsWith(last)).reduce((a, x) => a + x.amount, 0) : 0;
    one(b.name || `거래처 코드 ${b.key}`, b.key, b.balance, "장부", b.long, b.due, b.kind, lastRepay);
  }
  return out.sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
}

/** 유동부채로 옮겨질 금액: 장기차입금(291·293) 잔액 한도 안에서 1년 안에 갚을 금액. 단기차입금·유동성장기부채는 이미 유동부채다. */
export const movedToCurrent = (loans: LoanAt[]) => loans.reduce((n, l) => n + Math.min(l.within, l.long), 0);
