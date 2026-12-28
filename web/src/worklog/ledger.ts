// 장부 전표 건수(사용자 2026-11-30: "확정한 전표도 내가 확인하고 입력한 것" → 업무일지 처리량에 자동으로).
// 기준: 위하고 분개장 원문. 전표 1건 = 전표일자(da_date)+전표번호(no_acct). 줄(차변·대변) 수가 아니다.
// 입력일 = 그 전표 줄 중 가장 이른 입력 일시(dt_insert). 나중에 줄을 더해도 처음 입력한 날에 센다.
// 빼는 것: 결산전표·잉여금관련전표(연말 결산 분개, 실제 자료에서 세무 결산 때 한꺼번에 들어옴).
// 숫자는 원자료에서 센 값 그대로. 입력 일시가 없는 전표는 세지 않고 따로 센다.
import { str } from "../calc/str";
import type { JournalLine, RawRow } from "../calc/journal";
import { plRows } from "../calc/profit";
import { leadDate, normalizeJournal } from "../calc/journal";
import { readPair, wonT } from "../calc/money";
import { bookYears, joinYears } from "../calc/prev";
import { dottedDate, isoAddDays, isoMonthEnd, median, seoulDayOf, toIso, mdDot } from "../calc/util";
import { normDate } from "../../../server/ymd.mjs";
import type { LedgerEdit } from "./model";

export const LEDGER_EXCLUDED = ["결산전표", "잉여금관련전표"];
export interface LedgerVoucher { inserted: string; type: string; date?: string; card?: boolean; src?: string; time?: string; key?: string }   // key = facts 열쇠 YYYYMMDD-NNNNN   // time = 입력 시각 HH:MM(위하고 원문 그대로, 서울)   // inserted·date YYYY-MM-DD
/** 카드 전표 = 분개장 외부자료 코드(no_exter2) 88. 위하고 문서가 아니라 실제 자료로 확인한 것(2026-11-30):
 *  88 전표는 모두 대변 미지급비용·카드 계좌 거래처이고, 월별 건수가 신용카드 화면 확정 건수와 맞는다(1·3·5월 일치). */
export const CARD_EXTER = "88";
/** 자료 출처(외부자료 코드, 실제 자료로 확인 2026-11-30): 88 카드 · 86 전자세금계산서(대변 미지급금·매출) · 0 직접 입력. 그 밖은 기타. */
// 40 위하고 급여 연동(적요 급여등지급·4대보험 예수, 매달 1건) · 129 사업소득 연동(적요 사업소득지급시 소득세예수) — 2026 분개장으로 확인(2026-11-30).
export const SRC_NAME: Record<string, string> = { "88": "카드", "86": "전자세금계산서", "0": "직접 입력", "40": "급여", "129": "사업소득" };
export const SRC_ORDER = ["카드", "전자세금계산서", "직접 입력", "급여", "사업소득", "기타소득", "기타"];
/** 기타소득은 연동 코드가 없어 직접 입력(0) 전표 중 적요에 「기타소득…예수」가 있는 것(원천세 예수 줄)으로 나눈다(사용자 2026-11-30 질문, 2026 분개장 약 13건). */
export const OTHER_INCOME = /기타소득.*예수/;
export const srcName = (code: string) => SRC_NAME[code] ?? "기타";
/** 근거 전표(사용자 2026-11-30 「전표 번호도 장부에서 찾아 보여 줘」): 전표일자+전표번호로만 찾는다. 금액 = 차변 합계(원문 값 그대로). */
export interface VoucherFact { date: string; no: string; account: string; trade: string; amount: number }
export interface Ledger { vouchers: LedgerVoucher[]; noInsert: number; excluded: number; asOf: string | null /* 장부 받은 날(서울, YYYY-MM-DD) */; year?: string /* 올해 장부에 든 가장 앞 해(전표일자). 비었으면 없음 */; past?: { year: string; asOf: string | null }[] /* 지난해 장부마다 그 해와 받은 날 */; facts?: Map<string, VoucherFact>; years?: Set<string>; nonOp?: NonOpLine[] }
/** 영업외 수익 한 줄(분개장, 중복 뺀 줄). 부서는 부서 코드로만 묶는다. date YYYY-MM-DD, amount = 대변 − 차변. */
export interface NonOpLine { date: string; deptCode: string; deptName: string; account: string; accountName: string; amount: number; remark?: string /* 분개장 적요 */ }
/** 예전 프로그램(사용자 2026-11-03·12-01): 경영관리 등 매출 없는 부서로 잡힌 영업외 수익(정부지원금·이자 등)은 그 부서 성과. */
/** 올해·작년 분개장 원문 → 영업외 수익 줄. 1월에 여는 작년 업무 보고도 작년 장부로 센다(코덱스 검토 업무일지 M03).
 *  작년 12/31 결산 마감 대체 전표(손익 → 400)는 영업외 수익을 0으로 지우므로 뺀다. */
export function nonOpOfBooks(cur: RawRow[], prev: RawRow[] | null | undefined): NonOpLine[] {
  // 작년 분개장은 결산·대표 보고와 같은 점검을 거친 줄만(calc/prev.ts bookYears·joinYears).
  const b = bookYears(cur, prev);
  return nonOpFrom(b.year ? joinYears(b.prev?.lines ?? null, b.lines, b.year) : b.lines);
}
export function nonOpFrom(lines: JournalLine[]): NonOpLine[] {
  return plRows(lines).filter((x) => x.sec === "영업외수익").map(({ line: l, v }) => ({
    date: toIso(l.date), deptCode: l.deptCode ?? "", deptName: l.deptCode ? l.deptName || l.deptCode : "부서 없음",
    account: l.account, accountName: l.accountName, amount: v, remark: l.remark }));
}
/** 기간 안 영업외 수익을 부서 코드·계정으로 묶는다. 금액 큰 부서 먼저. */
export function nonOpByDept(xs: NonOpLine[], start: string, end: string) {
  const by = new Map<string, { code: string; name: string; total: number; accounts: Map<string, { name: string; amount: number }> }>();
  for (const x of xs) {
    if (x.date < start || x.date > end || !x.amount) continue;
    const d = by.get(x.deptCode) ?? { code: x.deptCode, name: x.deptName, total: 0, accounts: new Map() };
    d.total += x.amount;
    const a = d.accounts.get(x.account) ?? { name: x.accountName || x.account, amount: 0 };
    a.amount += x.amount; d.accounts.set(x.account, a); by.set(x.deptCode, d);
  }
  return [...by.values()].filter((d) => Math.abs(d.total) >= 0.5).sort((a, b) => b.total - a.total)
    .map((d) => ({ code: d.code, name: d.name, total: d.total, accounts: [...d.accounts.values()].filter((a) => Math.abs(a.amount) >= 0.5).sort((a, b) => b.amount - a.amount) }));
}

/** 복사전표[일반]·이동전표[일반]·복구전표[일반]은 일반전표로 센다(사용자 2026-11-30 「복사는 그냥 일반전표로」). */
export const typeName = (t: string) => (/\[일반\]$/.test(t) ? "일반전표" : t || "유형 없음");

/** 업무일지 전표 열쇠 「YYYYMMDD-NNNNN」(날짜는 달력 검사한 읽기, 번호는 다섯 자리). 근거 전표·장부 사실·고친 전표가 모두 이것만 쓴다(중복 계산 묶음 10). */
export function ledgerVoucherId(date: unknown, no: unknown): string | null {
  const d = normDate(date), n = str(no);
  return d && n ? `${d}-${n.padStart(5, "0")}` : null;
}

/** 받은 시각 → 받은 날(서울, YYYY-MM-DD). 없거나 읽을 수 없으면 null. */
const gotDay = (at: string | null | undefined) => { const d = at ? seoulDayOf(at) : ""; return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null; };
/** 분개장 원문 줄(같은 전표는 한 번만) → 전표 목록. at = 분개장 받은 시각, past = 지난해 분개장마다 줄과 그것을 받은 시각(작년·재작년, 해마다 따로 받으므로 따로 둔다). */
export function ledgerFrom(cur: RawRow[], at: string | null = null, ...past: { rows: RawRow[]; at: string | null }[]): Ledger {
  const olds = past.filter((x) => x.rows.length), rows = olds.length ? [cur, ...olds.map((x) => x.rows)].flat() : cur;
  const by = new Map<string, { ins: string; type: string; date: string; no: string; card: boolean; ex: string; oi: boolean }>();
  for (const r of rows) {
    const date = str(r.da_date), no = str(r.no_acct);
    if (!date || !no) continue;
    const k = ledgerVoucherId(date, no);
    if (!k) continue;   // 달력에 없는 날짜는 전표 열쇠를 만들지 않는다(장부 계산 normalizeJournal 도 빼고 알림)
    const ins = str(r.dt_insert), cur = by.get(k), ex = str(r.no_exter2) || "0", card = ex === CARD_EXTER, oi = OTHER_INCOME.test(str(r.nm_remark));
    if (!cur) by.set(k, { ins, type: str(r.nm_yuh), date, no, card, ex, oi });
    else { if (ins && (!cur.ins || ins < cur.ins)) cur.ins = ins; if (card) cur.card = true; if (cur.ex === "0" && ex !== "0") cur.ex = ex; if (oi) cur.oi = true; }
  }
  // 근거 전표용 사실: 대표 계정 = 부가세대급금을 뺀 차변 줄 중 가장 큰 금액, 거래처 = 그 줄(없으면 처음 나오는 거래처).
  const facts = new Map<string, VoucherFact>(), years = new Set<string>();
  const lines = new Map<string, RawRow[]>();
  for (const r of rows) { const k = ledgerVoucherId(r.da_date, r.no_acct); if (!k) continue; const xs = lines.get(k); if (xs) xs.push(r); else lines.set(k, [r]); }
  for (const [k, rs] of lines) {
    // 금액은 장부 계산과 같은 읽기(readPair): 못 읽는 줄은 장부 계산(normalizeJournal)도 빼고 점검에 알리므로 여기서도 뺀다(예전엔 0으로 셈).
    const dr = rs.filter((r) => str(r.nm_gubun_bungae) === "차변" && !("error" in readPair(r.mn_bungae1, r.mn_bungae2)));
    const num = (r: RawRow) => { const p = readPair(r.mn_bungae1, r.mn_bungae2); return "error" in p ? 0 : p.debit; };
    const main = [...dr].filter((r) => str(r.nm_acctit) !== "부가세대급금").sort((a, b) => num(b) - num(a))[0] ?? dr[0] ?? rs[0]!;
    const d = k.slice(0, 8);
    facts.set(k, { date: toIso(d), no: k.slice(9), account: str(main.nm_acctit), trade: str(main.nm_trade) || str(rs.find((r) => str(r.nm_trade))?.nm_trade), amount: dr.reduce((a, r) => a + num(r), 0) });
    years.add(d.slice(0, 4));
  }
  const vouchers: LedgerVoucher[] = [];
  let noInsert = 0, excluded = 0;
  for (const v of by.values()) {
    if (LEDGER_EXCLUDED.includes(v.type)) { excluded++; continue; }
    const d = leadDate(v.ins);
    if (!d) { noInsert++; continue; }
    const dd = leadDate(v.date);
    const tm = /[T ](\d{2}):(\d{2})/.exec(v.ins);
    const key = ledgerVoucherId(v.date, v.no)!;
    vouchers.push({ inserted: toIso(d), key, ...(tm ? { time: `${tm[1]}:${tm[2]}` } : {}), type: typeName(v.type), ...(dd ? { date: toIso(dd) } : {}), ...(v.card ? { card: true } : {}), src: v.ex === "0" && v.oi ? "기타소득" : srcName(v.ex) });
  }
  const pasts = olds.map((x) => ({ year: x.rows.map((r) => normDate(r.da_date)).find((d) => d)?.slice(0, 4) ?? "", asOf: gotDay(x.at) }));
  const year = [...years].filter((y) => !pasts.some((x) => x.year === y)).sort()[0];
  return { vouchers, noInsert, excluded, asOf: gotDay(at), ...(year ? { year } : {}), ...(pasts.length ? { past: pasts } : {}), facts, years };
}

/** start~end(YYYY-MM-DD, 양끝 포함)에 입력한 전표 수와 유형별 수(많은 순). */
export function ledgerCount(l: Ledger, start: string, end: string) {
  const xs = l.vouchers.filter((v) => v.inserted >= start && v.inserted <= end);
  const m = new Map<string, number>();
  for (const v of xs) m.set(v.type, (m.get(v.type) ?? 0) + 1);
  const sm = new Map<string, number>();
  for (const v of xs) sm.set(v.src ?? "기타", (sm.get(v.src ?? "기타") ?? 0) + 1);
  return { n: xs.length, byType: [...m].sort((a, b) => b[1] - a[1]).map(([type, n]) => ({ type, n })),
    bySrc: SRC_ORDER.filter((x) => sm.get(x)).map((src) => ({ src, n: sm.get(src)! })) };
}

/** 입력 소요일(전표일자 → 입력일, 중앙값) — 전표일자가 그 달(ym)인 전표, 출처별. 미리 넣은 전표(음수)도 그대로 센다. */
export function ledgerLag(l: Ledger, ym: string): { src: string; n: number; median: number }[] {
  const by = new Map<string, number[]>();
  for (const v of l.vouchers) {
    if (!v.date?.startsWith(ym)) continue;
    const d = Math.round((Date.parse(v.inserted) - Date.parse(v.date)) / 864e5), k = v.src ?? "기타";
    by.set(k, [...(by.get(k) ?? []), d]);
  }
  return SRC_ORDER.filter((k) => by.get(k)?.length).map((src) => {
    const xs = by.get(src)!;
    return { src, n: xs.length, median: median(xs)! };
  });
}

/** 그 날(YYYY-MM…)이 든 해의 장부를 받은 날. 작년·재작년이면 그 해 장부, 그 밖은 올해 장부. 그 해 장부를 받지 않았으면 null(올해 장부 받은 날로 답하지 않는다). */
export const gotFor = (l: Ledger, day: string): string | null => { const y = day.slice(0, 4), old = l.past?.find((x) => x.year === y); return old ? old.asOf : y < (l.year ?? l.asOf?.slice(0, 4) ?? "") ? null : l.asOf; };
/** 계산서·카드 입력 소요일(ledgerLag 중 두 출처) — 그 해 장부를 받은 날까지 다음 달 말일이 지난 달만(아직 못 받은 전표가 빠져 짧게 나오지 않게, 카드는 보통 다음 달 중순 입력).
 *  오늘·보고 끝 날이 아니라 장부 받은 날 기준(사용자 카드 2026-12-23), 받은 날을 모르면 빈 값.
 *  직접 입력은 성격이 섞여 뺀다. 업무 보고 「월별 관리 지표」와 경영 살핌 장부 정리 속도가 함께 쓰는 한 규칙. */
export function inputLag(l: Ledger, ym: string): { src: string; n: number; median: number }[] {
  const next = isoAddDays(isoMonthEnd(ym), 1).slice(0, 7);
  const got = gotFor(l, ym);
  return got && isoMonthEnd(next) < got ? ledgerLag(l, ym).filter((x) => x.src === "전자세금계산서" || x.src === "카드") : [];
}

/** 카드 전표를 사용 월(전표일자 달)별로: 전표 수, 사용 월 안에 입력한 수, 자료 받은 날(있으면) 전에 입력한 수, start~end 에 입력한 수.
 *  start~end 에 입력이 있었던 사용 월만. 미리 처리(사용자 2026-11-30 「월 중간마다 카드 전표를 미리 입력」)를 장부로 보인다. */
export function cardByUseMonth(l: Ledger, start: string, end: string, gotOf: (ym: string) => string | null = () => null) {
  const cards = l.vouchers.filter((v) => v.card && v.date);
  const months = [...new Set(cards.filter((v) => v.inserted >= start && v.inserted <= end).map((v) => v.date!.slice(0, 7)))].sort();
  return months.map((ym) => {
    const xs = cards.filter((v) => v.date!.startsWith(ym)), got = gotOf(ym);
    return { ym, n: xs.length, inMonth: xs.filter((v) => v.inserted.slice(0, 7) <= ym).length, got, beforeGot: got ? xs.filter((v) => v.inserted < got).length : null,
      inPeriod: xs.filter((v) => v.inserted >= start && v.inserted <= end).length };
  });
}

let current: Ledger | null = null;
/** 확정 전에 화면에서만: 장부를 받은 날이 기간 끝(또는 오늘)보다 앞이면 그 뒤 입력한 전표가 빠져 있다. 없으면 "". */
export function ledgerCutNote(l: Ledger | null, end: string, today: string): string {
  const got = l && gotFor(l, end);
  return got && got < (today < end ? today : end) ? `장부는 ${dottedDate(got)}에 받은 것입니다. 그 뒤 입력한 전표는 장부를 다시 받으면 들어갑니다.` : "";
}
export const setLedger = (l: Ledger | null) => { current = l; };
export const getLedger = () => current;

// ───────── 근거 전표 찾기 ─────────
/** 적은 전표 번호 → 열쇠 「YYYYMMDD-NNNNN」. 날짜와 전표번호를 함께 적어야 한다(예: 2026-11-03-12, 20261103 12). 못 읽으면 null. */
export function voucherKey(id: string): string | null {
  const m = /^(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})[\s\-#/·]+(?:no\.?\s*)?(\d{1,5})(?:번)?$/i.exec(id.trim());
  if (!m) return null;
  return ledgerVoucherId(`${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`, m[4]);
}
/** 장부 값 한 줄(보고서·화면 공용). */
export const voucherText = (f: VoucherFact) => `전표 ${mdDot(f.date)} ${+f.no}번 · ${f.account}${f.trade ? ` · ${f.trade}` : ""} · ${wonT(f.amount)}`;
export type VoucherState = "있음" | "바뀜" | "삭제됨" | "없음" | "장부 없음" | "번호 모양";
export interface VoucherCheck { key: string | null; state: VoucherState; text: string | null; note: string | null; fact: VoucherFact | null }
/** 근거 전표 하나를 지금 장부와 대조한다. seen = 처음 연결할 때 본 장부 값(있으면 바뀜·삭제를 알 수 있다). 장부가 늘 우선. */
export function checkVoucher(l: Ledger | null, id: string, seen?: { text: string } | null): VoucherCheck {
  const key = voucherKey(id);
  if (!key) return { key, state: "번호 모양", text: null, note: "전표 번호는 날짜와 번호를 함께 입력하세요(예: 2026-11-03-12)", fact: null };
  if (!l?.facts) return { key, state: "장부 없음", text: null, note: null, fact: null };
  const f = l.facts.get(key);
  if (f) {
    const text = voucherText(f);
    return seen && seen.text !== text ? { key, state: "바뀜", text, note: `장부 바뀜: ${seen.text} → 지금 값`, fact: f } : { key, state: "있음", text, note: null, fact: f };
  }
  if (!l.years?.has(key.slice(0, 4))) return { key, state: "장부 없음", text: null, note: `${key.slice(0, 4)}년 장부를 아직 미수령`, fact: null };
  return seen ? { key, state: "삭제됨", text: null, note: `장부에서 삭제됨(전에 본 값: ${seen.text})`, fact: null } : { key, state: "없음", text: null, note: "장부에 없음", fact: null };
}

// ───────── 고친·지운 전표(사용자 2026-12-09 카드 「고친·지운 전표도 남김」) ─────────
/** 받기 전(before)·후(after) 분개장 원문을 전표일+전표번호로 견준다. 줄(계정·차변·대변·거래처코드·프로젝트·적요)이 하나라도 다르면 고침,
 *  뒤 자료에 없으면 지움(뒤 자료에 그 해 장부가 있을 때만). 새 전표는 입력 일시로 따로 세므로 넣지 않는다. 바뀐 것이 없거나 앞 자료가 없으면 null. */
export function ledgerEditsOf(before: RawRow[], after: RawRow[], at: string): LedgerEdit | null {
  if (!before.length || !after.length) return null;
  const sigs = (rows: RawRow[]) => {
    const m = new Map<string, string[]>();
    for (const l of normalizeJournal(rows).lines) {
      const k = ledgerVoucherId(l.date, l.voucher)!, xs = m.get(k) ?? [];
      xs.push([l.account, l.debit, l.credit, l.tradeCode, l.project, l.remark].join("\u0000")); m.set(k, xs);
    }
    return new Map([...m].map(([k, xs]) => [k, xs.sort().join("\u0001")]));
  };
  const sb = sigs(before), sa = sigs(after), fb = ledgerFrom(before), fa = ledgerFrom(after);
  const text = (lg: Ledger, k: string) => { const f = lg.facts?.get(k); return f ? voucherText(f) : `전표 ${mdDot(k)} ${+k.slice(9)}번`; };
  const changed: LedgerEdit["changed"] = [], removed: LedgerEdit["removed"] = [];
  for (const [k, s] of sb) {
    const n = sa.get(k);
    if (n === undefined) { if (fa.years?.has(k.slice(0, 4))) removed.push({ key: k, was: text(fb, k) }); }
    else if (n !== s) changed.push({ key: k, was: text(fb, k), now: text(fa, k) });
  }
  const byKey = (a: { key: string }, b: { key: string }) => (a.key < b.key ? -1 : 1);
  return changed.length || removed.length ? { at, changed: changed.sort(byKey), removed: removed.sort(byKey) } : null;
}
