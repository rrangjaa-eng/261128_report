// 회사 통장끼리 옮긴 이체(2026-12-17 사용자). 판별 규칙은 여기 한 곳에만 둔다.
// - 이체 = 줄이 둘 이상이고 모든 줄이 통장(현금·예금 계정)인 전표. 정기예금이 낀 전표는 이체가 아니다(따로 센다).
// - 통장은 거래처코드(은행)로 가른다: 대변 통장 = 보낸 통장, 차변 통장 = 받는 통장.
// - 입금·출금 합계에는 넣지 않는다(합계 잔액은 바뀌지 않음).
// - 예정 이체는 「예정 출금 직접 입력」에서 통장을 골라 넣고, 금요일 출금 표에 줄로만 보인다(합계·잔액에 안 넣음, 사용자 카드 2026-12-17).
//   장부에 같은 보낸·받는 통장·금액 이체가 예정일 앞뒤 3일 안에 들어오면 실행된 것으로 보고 예정에서 뺀다.
import type { JournalLine } from "./journal";
import { inGroup } from "./accounts";
import { tradeKey } from "./keys";
import { lineId } from "./util";

/** 전표 한 장(같은 날짜·전표번호 줄들)이 통장 간 이체인가. */
export function isBankTransfer(vls: JournalLine[]): boolean {
  return vls.length >= 2 && vls.every((l) => inGroup(l.account, "cash"));
}

export interface Bank { key: string; name: string }
export interface BankTransfer { date: string; voucher: string; from: Bank; to: Bank; amount: number; ids: string[] }

const bankOf = (l: JournalLine): Bank => ({ key: tradeKey(l.tradeCode) || `a:${l.account}`, name: l.tradeName || l.accountName || l.account });

/** 한쪽(보낸·받는) 통장들: 같은 통장 줄은 합친다. 여러 통장이면 이름을 이어 붙인다. */
function side(ls: JournalLine[]): Bank {
  const m = new Map<string, Bank>();
  for (const l of ls) { const b = bankOf(l); if (!m.has(b.key)) m.set(b.key, b); }
  const bs = [...m.values()];
  return { key: bs.map((b) => b.key).join("+"), name: bs.map((b) => b.name).join("+") };
}

/** from~to(YYYYMMDD, 둘 다 포함) 사이 통장 간 이체. 날짜·전표 순. 근거 줄은 보낸 쪽(대변) 줄. */
export function bankTransfers(lines: JournalLine[], from: string, to: string): BankTransfer[] {
  const byV = new Map<string, JournalLine[]>();
  for (const l of lines) if (l.date >= from && l.date <= to) { const k = `${l.date}\u0000${l.voucher}`; (byV.get(k) ?? byV.set(k, []).get(k)!).push(l); }
  const out: BankTransfer[] = [];
  for (const vls of byV.values()) {
    if (!isBankTransfer(vls)) continue;
    const cr = vls.filter((l) => l.credit - l.debit > 0), dr = vls.filter((l) => l.debit - l.credit > 0);
    const amount = cr.reduce((s, l) => s + l.credit - l.debit, 0);
    if (!cr.length || !dr.length || !amount) continue;
    out.push({ date: vls[0]!.date, voucher: vls[0]!.voucher, from: side(cr), to: side(dr), amount, ids: cr.map(lineId) });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.voucher.localeCompare(b.voucher));
}

/** 통장 이름에 붙은 계좌번호(다섯 자리 넘는 숫자)는 끝 4자리만. */
export const bankName = (s: string) => s.replace(/\d{5,}/g, (d) => `…${d.slice(-4)}`);

/** 장부 통장 줄의 통장(은행 거래처)마다 하나. 처음 나온 순. 예정 이체에서 고를 목록. */
export function cashBanks(lines: JournalLine[]): Bank[] {
  const m = new Map<string, Bank>();
  for (const l of lines) if (inGroup(l.account, "cash")) { const b = bankOf(l); if (!m.has(b.key)) m.set(b.key, { key: b.key, name: bankName(b.name) }); }
  return [...m.values()];
}

/** 예정 이체 맞추기 날짜 폭(앞뒤, 사용자 카드 2026-12-17). */
export const TRANSFER_MATCH_DAYS = 3;
const dayMs = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8));
export type TransferState = "done" | "past" | "todo";
/** 예정 이체 하나의 상태: done = 장부에 같은 보낸·받는 통장·금액 이체가 앞뒤 3일 안에 있음, past = 없고 예정일이 기준일 전, todo = 아직. 날짜는 YYYYMMDD. */
export function transferState(p: { date: string; amount: number; from: { key: string }; to: { key: string } }, ts: BankTransfer[], asOf: string): TransferState {
  const hit = ts.some((t) => t.from.key === p.from.key && t.to.key === p.to.key && Math.round(t.amount) === Math.round(p.amount)
    && Math.abs(dayMs(t.date) - dayMs(p.date)) <= TRANSFER_MATCH_DAYS * 86400000);
  return hit ? "done" : p.date < asOf ? "past" : "todo";
}
