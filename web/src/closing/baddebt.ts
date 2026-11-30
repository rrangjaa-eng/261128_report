// 대손충당금 예상. 이익에서 빼지 않는다 — "쌓으면 세금 −X"로만 보인다(사용자 결정 2026-11-30).
import type { Statements } from "./statements";
import { corpTax, rule } from "./rules";
import { won } from "./corptax";

export interface BadDebtHint { receivables: number; allowance: number; rate: number; amount: number; saving: number; text: string; ref: { law: string; jo: number } }

/** base = 연말 어림 과세표준. 쌓을 금액 = 받을 돈(외상매출금·받을어음·미수금) × 한도율 − 이미 쌓은 충당금. */
export function badDebtHint(st: Statements, base: number): BadDebtHint {
  const rate = rule<number>("대손충당금률", st.year).value;
  const amount = Math.max(0, Math.round(st.receivables * rate - st.allowance));
  const local = rule<number>("지방소득세비율", st.year).value;
  const tax = (b: number) => Math.round(corpTax(b, st.year) * (1 + local));
  const saving = Math.max(0, tax(base) - tax(Math.max(0, base - amount)));
  return {
    receivables: st.receivables, allowance: st.allowance, rate, amount, saving,
    text: amount ? `대손충당금 ${won(amount)}을 쌓으면 세금 −${won(saving)} (이익에서는 빼지 않음)` : "더 쌓을 대손충당금이 없습니다(한도만큼 쌓여 있음).",
    ref: { law: "법인세법 시행령", jo: 61 },
  };
}
