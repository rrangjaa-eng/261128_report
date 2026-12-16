// 차입금별 잔액·만기와 「결산일부터 1년 안에 갚을 금액」(옛 ceo_report/credit.py loans_at).
//   · 잔액은 장부(단기차입금 260·유동성장기부채 264·사채 291·장기차입금 293)의 거래처 코드별 잔액 = 거래처별 초기이월 + 분개장.
//   · 만기일은 사이트에서 직접 넣은 날(loanDue)이 먼저, 없으면 위하고 차입금현황(cd_trade 로 잇는다). 상환 방식은 차입금현황. 장부에 그 거래처 잔액이 없으면 차입금현황 잔액을 쓴다.
//   · 1년 안에 갚을 장기차입금(291·293)은 결산 재무상태표에서 유동부채(유동성장기부채)로 옮겨진다 → 유동비율 계산에 넣는다.
import { LOAN_GROUPS } from "../calc/loans";
import { normDate, type JournalLine, type RawRow } from "../calc/journal";
import { tradeKey } from "../calc/keys";
import { parseAmount } from "../calc/money";
import { codeIn } from "./classify";

export const LOAN_DETAIL = LOAN_GROUPS;
export const LONG_LOAN = ["291", "293"] as const;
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

/** dueInput: 사이트에서 직접 넣은 만기일(거래처 코드 → YYYYMMDD, calc/loans.ts readLoanDue). 차입금현황 만기일보다 우선한다(위하고에는 연장된 만기일을 넣을 수 없음). */
export function loansAt(loanRows: RawRow[], lines: JournalLine[], openingTrades: Map<string, RawRow[]> | null, asOf: string, year: number, dueInput: Record<string, string> | null = null): LoanAt[] {
  const dueOf = (k: string, listed: string | null) => dueInput?.[k] ?? listed;
  interface Book { bal: number; long: number; name: string; repaid: Map<string, number> }
  const book = new Map<string, Book>();
  const get = (k: string) => book.get(k) ?? book.set(k, { bal: 0, long: 0, name: "", repaid: new Map() }).get(k)!;
  for (const [account, rows] of openingTrades ?? []) {
    if (!codeIn(account, LOAN_DETAIL)) continue;
    for (const r of rows) {
      const k = tradeKey(r.cd_trade), amt = parseAmount(r.mn_tr);
      if (!k || amt === null) continue;
      const b = get(k);
      b.bal += amt; if (codeIn(account, LONG_LOAN)) b.long += amt;
    }
  }
  for (const l of lines) {
    if (l.date > asOf || !codeIn(l.account, LOAN_DETAIL)) continue;
    const k = tradeKey(l.tradeCode);
    if (!k) continue;
    const b = get(k), x = l.credit - l.debit;
    b.bal += x; if (codeIn(l.account, LONG_LOAN)) b.long += x;
    if (!b.name) b.name = l.tradeName;
    if (l.debit > 0) b.repaid.set(l.date.slice(0, 6), (b.repaid.get(l.date.slice(0, 6)) ?? 0) + l.debit);
  }
  const edge = `${year + 1}1231`;
  const out: LoanAt[] = [];
  const rowsBy = new Map<string, RawRow[]>();
  for (const r of loanRows) { const k = tradeKey(r.cd_trade); if (k) (rowsBy.get(k) ?? rowsBy.set(k, []).get(k)!).push(r); }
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
  for (const [k, rows] of rowsBy) {
    const b = book.get(k);
    const lastMonth = b ? [...b.repaid.keys()].sort().pop() : undefined;
    const lastRepay = b && lastMonth ? b.repaid.get(lastMonth)! : 0;
    if (rows.length === 1) {
      const r = rows[0]!, janac = parseAmount(r.mn_janac) ?? 0;
      one(str(r.nm_trade) || b?.name || `거래처 코드 ${k}`, k, b ? b.bal : janac, b ? "장부" : "차입금현황", b ? b.long : 0, dueOf(k, normDate(r.da_expire)), str(r.ty_refund2), lastRepay);
    } else {
      // 한 거래처에 차입금이 여럿이면 장부 잔액을 나눌 수 없어 차입금현황 잔액으로 본다.
      for (const r of rows) one(str(r.nm_trade) || `거래처 코드 ${k}`, k, parseAmount(r.mn_janac) ?? 0, "차입금현황", 0, normDate(r.da_expire), str(r.ty_refund2), 0);
    }
  }
  for (const [k, b] of book) if (!rowsBy.has(k)) one(b.name || `거래처 코드 ${k}`, k, b.bal, "장부", b.long, dueOf(k, null), "", 0);
  return out.sort((a, b) => (a.due ?? "9").localeCompare(b.due ?? "9"));
}

/** 유동부채로 옮겨질 금액: 장기차입금(291·293) 잔액 한도 안에서 1년 안에 갚을 금액. 단기차입금·유동성장기부채는 이미 유동부채다. */
export const movedToCurrent = (loans: LoanAt[]) => loans.reduce((n, l) => n + Math.min(l.within, l.long), 0);
