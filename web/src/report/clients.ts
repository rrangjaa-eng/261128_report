// 거래처 한눈에(사용자 선택 2026-12-02 「탭 추가」). 새 계산이 아니라 이미 있는 숫자를 거래처코드로 한 줄에 모은다.
import type { JournalLine } from "../calc/journal";
import { tradeKey } from "../calc/keys";
import type { ClientOut, ClientRow } from "./model";

interface Named { tradeCode: string; tradeName: string }
type Traded = Named & { amount: number; byProject: { code: string; amount: number }[] };
export interface ClientIn {
  sales: Traded[]; purchases: Traded[];
  ar: (Named & { balance: number })[]; ap: (Named & { balance: number })[];
  /** 약속일 지난 미수(거래처코드, 금액). */
  late: { tradeCode: string; amount: number }[];
  /** 앞으로 들어올 것: 입금 예정 표와 같은 줄(incoming.ts, key = "t:거래처코드"). */
  planIn: { key: string; client: string; due: string; amount: number }[];
  /** 앞으로 낼 것: 자금계획 출금 가운데 아직 안 낸 줄. */
  planOut: (Named & ClientOut)[];
  habits: { tradeCode: string; avgDays: number }[];
  projectName: (code: string) => string;
}

/** 매입 전표에서 그 거래처의 줄에 적힌 프로젝트 코드(겹치면 한 번). 한 전표에 다른 거래처가 함께 있어도 남의 프로젝트를 붙이지 않는다. */
export const payeeProjects = (lines: readonly JournalLine[], tradeCode: string): string[] => [...new Set(lines.filter((l) => tradeKey(l.tradeCode) === tradeKey(tradeCode)).map((l) => l.projectCode).filter((c): c is string => !!c))];

/** 열쇠는 거래처코드(앞 0 뗌). 코드 없는 장부 줄만 이름으로 묶고, 그런 줄에는 미수·미지급을 잇지 않는다(확실한 키만). */
export function clientRows(x: ClientIn, id: (k: string) => string): ClientRow[] {
  const m = new Map<string, ClientRow>();
  const get = (t: Named) => {
    const code = tradeKey(t.tradeCode), k = code || t.tradeName;
    if (!k) return null;
    let r = m.get(k);
    if (!r) m.set(k, r = { id: id(k), key: code ? `t:${code}` : "", client: t.tradeName || t.tradeCode, sales: 0, purchases: 0, ar: 0, arLate: 0, ap: 0, nextIn: null, outs: [], projects: [], avgDays: null });
    else if (!r.client && t.tradeName) r.client = t.tradeName;
    return r;
  };
  const byCode = (code: string) => { const k = tradeKey(code); return k ? m.get(k) ?? null : null; };
  const add = (ts: Traded[], side: "sales" | "purchases") => { for (const t of ts) {
    const r = get(t);
    if (!r) continue;
    r[side] += t.amount;
    for (const p of t.byProject) {
      const code = p.code && id(p.code);   // 프로젝트 줄 이름(#own/proj-…)과 같은 꼴
      let q = r.projects.find((y) => y.code === code);
      if (!q) r.projects.push(q = { code, name: x.projectName(p.code), sales: 0, purchases: 0 });
      q[side] += p.amount;
    }
  } };
  add(x.sales, "sales"); add(x.purchases, "purchases");
  for (const t of x.ar) { if (!t.balance || !tradeKey(t.tradeCode)) continue; const r = get(t); if (r) r.ar += t.balance; }
  for (const t of x.ap) { if (!t.balance || !tradeKey(t.tradeCode)) continue; const r = get(t); if (r) r.ap += t.balance; }
  for (const l of x.late) { const r = byCode(l.tradeCode); if (r) r.arLate += l.amount; }
  // 자금계획에만 있는 거래처(이자·세금·새 거래처 선급금 등)도 줄을 만든다: 다음에 오갈 날을 보이는 표라 빠지면 모른다.
  for (const p of [...x.planIn].sort((a, b) => a.due.localeCompare(b.due))) { const r = p.key.startsWith("t:") ? get({ tradeCode: p.key.slice(2), tradeName: p.client }) : null; if (!r) continue; if (!r.nextIn) r.nextIn = { date: p.due, amount: p.amount }; else if (r.nextIn.date === p.due) r.nextIn.amount += p.amount; }   // 같은 날 여러 건은 합계
  for (const { tradeCode, tradeName, ...o } of [...x.planOut].sort((a, b) => a.date.localeCompare(b.date))) { if (tradeKey(tradeCode)) get({ tradeCode, tradeName })?.outs.push(o); }
  for (const h of x.habits) { const r = byCode(h.tradeCode); if (r) r.avgDays = Math.round(h.avgDays); }
  for (const r of m.values()) r.projects = r.projects.filter((p) => p.sales || p.purchases);   // 매출과 취소가 상쇄된 프로젝트
  return [...m.values()].sort((a, b) => b.ar - a.ar || b.sales - a.sales || b.purchases - a.purchases);
}
