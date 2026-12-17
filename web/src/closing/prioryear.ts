// 1~5월의 작년 결산(사용자 2026-12-04: 1월 1일부터 작년 법인세·지방소득세가 예상에서 빠지던 문제).
// 확장은 1월이 되면 올해 분개장만 새로 모으고 작년 것은 「작년 분개장」·「작년 말 시산표」로 둔다.
// 그 둘로 작년을 한 번 더 결산해, 아직 안 낸 작년 법인세(3/31)·지방소득세(4/30)를 올해 납부 일정에 더한다.
import type { Captures } from "../localstore";
import { normalizeJournal, normDate, type RawRow } from "../calc/journal";
import { readPair } from "../calc/money";
import { groupOf, kindOf, naturalAmount } from "../calc/accounts";

/** 작년 결산을 더하는 마지막 달은 보는 해 한 곳(calc/viewyear.ts)에서 정한다. */
export { PRIOR_UNTIL_MONTH } from "../calc/viewyear";

const first = (c: Captures, s: string) => Object.values(c[s]?.parts ?? {})[0] ?? null;
const rowsOf = (c: Captures, s: string) => Object.values(c[s]?.parts ?? {}).flatMap((p) => p.rows as RawRow[]);

/**
 * 작년 기초 잔액(초기이월) = 작년 말 시산표 잔액 − 작년 분개장 증감(자산·부채·자본, 앞 세 자리 묶음끼리).
 * 시산표가 없으면 빈 목록(손익만으로 결산: 법인세는 손익으로 낸다).
 * asOf(시산표 기준일)가 있으면 그 날까지 전표만 뺀다(분개장에 뒤 날짜 전표가 미리 들어 있을 수 있음, 실제 자료 2026-12-04).
 */
export function priorOpeningRows(prevTrial: RawRow[], prevJournal: RawRow[], asOf?: string | null): RawRow[] {
  const key = (code: string) => `${groupOf(code) ?? code.slice(0, 3)}00`;
  const bs = (code: string) => { const k = kindOf(code); return k === "자산" || k === "부채" || k === "자본"; };
  const bal = new Map<string, { name: string; v: number }>();
  for (const t of prevTrial) {
    const code = String(t.cd_acctit ?? "").trim();
    if (!/^\d{5}$/.test(code) || !bs(code)) continue;
    const p = readPair(t.llp, t.rrp);
    if ("error" in p) continue;
    const k = key(code), b = bal.get(k) ?? { name: String(t.nm_acctit ?? ""), v: 0 };
    b.v += p.debit - p.credit; bal.set(k, b);
  }
  if (!bal.size) return [];
  for (const l of normalizeJournal(prevJournal).lines) {
    if (!bs(l.account) || (asOf && l.date > asOf)) continue;
    const k = key(l.account), b = bal.get(k) ?? { name: l.accountName, v: 0 };
    b.v -= l.debit - l.credit; bal.set(k, b);
  }
  const out: RawRow[] = [];
  for (const [code, b] of bal) {
    const amt = naturalAmount(code, b.v, b.name);
    if (amt !== null && Math.abs(b.v) >= 0.5) out.push({ cd_acctit: code, nm_acctit: b.name, mn_amt: amt });
  }
  return out;
}

// 같은 모은 자료면 같은 작년 자료(객체)를 돌려준다 — 뒤 계산의 메모(WeakMap)가 맞게(검토 2026-12-04).
const priorMemo = new WeakMap<Captures, Captures | null>();
/** 작년 분개장이 있으면 작년을 「올해」로 본 자료. 없으면 null. 나머지 자료(인트라넷 등)는 그대로 둔다. */
export function priorYearCaptures(c: Captures): Captures | null {
  if (priorMemo.has(c)) return priorMemo.get(c)!;
  const out = priorYearOnce(c);
  priorMemo.set(c, out);
  return out;
}
function priorYearOnce(c: Captures): Captures | null {
  const pj = rowsOf(c, "wehago_journal_prev");
  if (!pj.length) return null;
  const tp = first(c, "wehago_trial_balance_prev");
  const { wehago_journal_prev: _j, wehago_trial_balance_prev: _t, wehago_opening: _o, wehago_trial_balance: _tb, upload_journal: _u, ...rest } = c;   // 올린 엑셀 분개장은 올해 것: 작년 자료에 넣지 않는다(검토 2026-12-11)
  const out: Captures = { ...rest, wehago_journal: { label: "작년 분개장", parts: { prev: { at: c.wehago_journal_prev!.parts ? Object.values(c.wehago_journal_prev!.parts)[0]!.at : "", rows: pj } } } };
  if (tp) {
    const asOf = normDate(tp.info?.기준일);
    out.wehago_trial_balance = { label: "작년 말 시산표", parts: { prev: { ...tp, info: { ...(tp.info ?? {}), 기준일: asOf ?? "" } } } };
    const op = priorOpeningRows(tp.rows as RawRow[], pj, asOf);
    if (op.length) out.wehago_opening = { label: "작년 초기이월(작년 말 시산표 − 작년 분개장)", parts: { "bsflist_01&prev": { at: tp.at, rows: op } } };
  }
  return out;
}
