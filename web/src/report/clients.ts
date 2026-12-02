// 거래처 한눈에 · 지급 요청 한눈에(사용자 선택 2026-12-02 「탭 추가」). 새 계산이 아니라 이미 있는 숫자를 거래처코드로 한 줄에 모은다.
import { tradeKey } from "../calc/keys";
import type { ClientRow } from "./model";

interface Named { tradeCode: string; tradeName: string }
export interface ClientIn {
  sales: (Named & { amount: number })[]; purchases: (Named & { amount: number })[];
  ar: (Named & { balance: number })[]; ap: (Named & { balance: number })[];
  /** 약속일 지난 미수(거래처코드, 금액). */
  late: { tradeCode: string; amount: number }[];
  /** 자금계획 입금(장부일 뒤). */
  planIn: { tradeCode: string; date: string; amount: number }[];
  habits: { tradeCode: string; avgDays: number }[];
}

/** 열쇠는 거래처코드(앞 0 뗌). 코드 없는 장부 줄만 이름으로 묶고, 그런 줄에는 미수·미지급을 잇지 않는다(확실한 키만). */
export function clientRows(x: ClientIn, id: (k: string) => string, iso: (d: string) => string): ClientRow[] {
  const m = new Map<string, ClientRow>();
  const get = (t: Named) => {
    const k = tradeKey(t.tradeCode) || t.tradeName;
    if (!k) return null;
    let r = m.get(k);
    if (!r) m.set(k, r = { id: id(k), client: t.tradeName || t.tradeCode, sales: 0, purchases: 0, ar: 0, arLate: 0, ap: 0, nextIn: null, avgDays: null });
    else if (!r.client && t.tradeName) r.client = t.tradeName;
    return r;
  };
  const byCode = (code: string) => { const k = tradeKey(code); return k ? m.get(k) ?? null : null; };
  for (const t of x.sales) { const r = get(t); if (r) r.sales += t.amount; }
  for (const t of x.purchases) { const r = get(t); if (r) r.purchases += t.amount; }
  for (const t of x.ar) { if (!t.balance || !tradeKey(t.tradeCode)) continue; const r = get(t); if (r) r.ar += t.balance; }
  for (const t of x.ap) { if (!t.balance || !tradeKey(t.tradeCode)) continue; const r = get(t); if (r) r.ap += t.balance; }
  for (const l of x.late) { const r = byCode(l.tradeCode); if (r) r.arLate += l.amount; }
  for (const p of [...x.planIn].sort((a, b) => a.date.localeCompare(b.date))) { const r = byCode(p.tradeCode); if (r && !r.nextIn) r.nextIn = { date: iso(p.date), amount: p.amount }; }
  for (const h of x.habits) { const r = byCode(h.tradeCode); if (r) r.avgDays = Math.round(h.avgDays); }
  return [...m.values()].sort((a, b) => b.ar - a.ar || b.sales - a.sales || b.purchases - a.purchases);
}
