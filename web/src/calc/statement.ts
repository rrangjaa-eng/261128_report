// 결산표(재무상태표·손익계산서)와 작년 손익. 모두 장부 값 그대로(추정·보정 없음).
//  - 결산표: 위하고 합계잔액시산표의 계정별 잔액. 시산표 기준일이 보고 기준일과 다르면 그 사이 분개장 줄을 더하고 뺀다(잔액 칸과 같은 방법).
//  - 작년 손익: 작년 분개장에서 결산 대체 전표(손익을 잉여금으로 넘기는 전표 등 자본 계정 줄이 낀 전표)를 통째로 빼고 손익 계정을 더한다.
//    그 전표를 넣으면 손익 계정이 0으로 지워져 매출·비용이 사라진다. 전표는 날짜 + 전표번호(코드)로만 가른다.
import { voucherKey } from "./keys";
import type { JournalLine, RawRow } from "./journal";
import { groupOf, isCode, isInventory, kindOf, plSection, type PLSection, parentCode } from "./accounts";
import { plSum } from "./profit";
import { groupOf as sectionOf, debitNormal, type Group } from "../closing/classify";
import { readPair } from "./money";

export type StatementSection = Group;
export interface StatementRow { code: string; name: string; section: StatementSection; amount: number }
/** 결산표 구분과 정상 방향은 결산 화면과 같은 규칙(closing/classify.ts)을 쓴다. */
const statementSection = (code: string): StatementSection | null => sectionOf(code);

// ───────── 시산표 읽기 한 곳(2026-12-17 중복 계산 조사 M2) ─────────
// 위하고 합계잔액시산표 줄(llp 차변 잔액·rrp 대변 잔액)은 여기서만 읽는다(trial.guard.test 가 막음).
// 결산표·오늘 잔액·계좌 줄·시산표 대조(보고·결산·비용표·작년 말·초기이월)가 모두 이것을 쓴다.
export interface TrialNet { name: string; net: number | null; codes: string[] }
/**
 * 시산표 계정 줄(코드 5자리)만 key 로 묶어 차변 − 대변. keep 으로 계정을 고른다. 한쪽만 빈 칸은 0(readPair).
 * 못 읽는 줄이 든 열쇠는 net null(0 으로 채우지 않음 — 쓰는 쪽이 「모름」으로 다룬다). name = 처음 읽힌 계정 이름.
 */
export function trialNets(rows: readonly RawRow[] | null | undefined, o: { key?: (code: string) => string; keep?: (code: string) => boolean } = {}): Map<string, TrialNet> {
  const out = new Map<string, TrialNet>();
  for (const t of rows ?? []) {
    const code = String(t.cd_acctit ?? "").trim();
    if (!/^\d{5}$/.test(code) || (o.keep && !o.keep(code))) continue;
    const k = o.key ? o.key(code) : code, p = readPair(t.llp, t.rrp);
    const b = out.get(k) ?? { name: "", net: 0, codes: [] };
    b.net = "error" in p || b.net === null ? null : b.net + p.debit - p.credit;
    b.name ||= (String(t.nm_acctitpr ?? "").trim() || String(t.nm_acctit ?? "").trim());
    b.codes.push(code);
    out.set(k, b);
  }
  return out;
}
/** 시산표 기준일(trialAsOf)에서 asOf 로 옮길 분개장 줄: 앞으로면 (trialAsOf, asOf] 를 더하고(sign 1), 뒤로면 (asOf, trialAsOf] 를 뺀다(sign −1). */
export function rollLines(lines: readonly JournalLine[], trialAsOf: string, asOf: string, keep?: (code: string) => boolean): { sign: 1 | -1; lines: JournalLine[] } {
  const back = asOf < trialAsOf, lo = back ? asOf : trialAsOf, hi = back ? trialAsOf : asOf;
  return { sign: back ? -1 : 1, lines: lines.filter((l) => l.date > lo && l.date <= hi && (!keep || keep(l.account))) };
}

/** keep 계정의 「그날 다음 날 ~ to」 증감(차변 − 대변)을 날마다 묻는 함수. 줄은 한 번만 훑어 날짜별로 모아 두고 쓴다(날마다 장부를 다시 훑지 않게). */
export function netSince(lines: readonly JournalLine[], to: string, keep: (code: string) => boolean): (day: string) => number {
  const by = new Map<string, number>();
  for (const l of lines) if (l.date <= to && keep(l.account)) by.set(l.date, (by.get(l.date) ?? 0) + l.debit - l.credit);
  // 늦은 날부터 쌓은 합: tail[i] = days[i] 부터 to 까지
  const days = [...by.keys()].sort().reverse(), tail: number[] = [];
  let sum = 0;
  for (const d of days) tail.push((sum += by.get(d)!));
  return (day) => { let lo = 0, hi = days.length; while (lo < hi) { const m = (lo + hi) >> 1; if (days[m]! > day) lo = m + 1; else hi = m; } return lo ? tail[lo - 1]! : 0; };
}

/**
 * 시산표 계정별 잔액(차변 − 대변)에 기준일 사이 분개장 줄을 더하고 빼 asOf 날 잔액을 낸다. 세목은 앞 세 자리 묶음(xxx00)으로.
 * 시산표가 없거나 기준일을 모르거나 금액을 못 읽으면 null(틀린 표를 만들지 않는다).
 */
export function statementRows(trial: RawRow[] | null, trialAsOf: string | null, lines: JournalLine[], asOf: string): StatementRow[] | null {
  if (!trial || !trialAsOf) return null;
  const key = parentCode;
  const bal = new Map<string, { name: string; v: number }>();
  for (const [k, t] of trialNets(trial, { key })) {
    if (t.net === null) return null;
    bal.set(k, { name: t.name, v: t.net });
  }
  const roll = rollLines(lines, trialAsOf, asOf, (c) => groupOf(c) !== null);
  for (const l of roll.lines) {
    const k = key(l.account), b = bal.get(k) ?? { name: "", v: 0 };
    b.v += roll.sign * (l.debit - l.credit);
    if (!b.name && l.account === k) b.name = l.accountName;
    bal.set(k, b);
  }
  const out: StatementRow[] = [];
  for (const [code, b] of [...bal].sort((a, c) => a[0].localeCompare(c[0]))) {
    const section = statementSection(code);
    if (!section || Math.abs(b.v) < 0.5) continue;
    out.push({ code, name: b.name || code, section, amount: (debitNormal(section) ? b.v : -b.v) + 0 });
  }
  return out;
}

/**
 * 손익·재무상태를 셀 끝 날짜(사용자 카드 2026-12-17 「대표 보고도 전표 전부로」): 기준일 뒤 날짜로 이미 넣은 그해 전표가 있으면 그 가장 늦은 날짜, 없으면 기준일.
 * 위하고 결산자료입력·재무상태표처럼 장부에 넣은 올해 전표를 날짜와 상관없이 다 센다. 통장 잔액·앞으로의 예상은 이 날짜가 아니라 기준일(오늘)로 센다.
 */
export function bookedTo(lines: readonly { date: string }[], asOf: string): string {
  const end = `${asOf.slice(0, 4)}1231`;
  let to = asOf;
  for (const l of lines) if (l.date > to && l.date <= end) to = l.date;
  return to;
}

/** 시산표의 자산·부채 총계와 그 계정별 줄(작년 말 비교용). 못 읽으면 null. */
export function trialTotals(trial: RawRow[] | null): { assets: number; liabilities: number; rows: StatementRow[] } | null {
  const rows = statementRows(trial, "00000000", [], "00000000");
  if (!rows || !rows.length) return null;
  const sum = (ss: StatementSection[]) => rows.filter((r) => ss.includes(r.section)).reduce((a, r) => a + r.amount, 0);
  return { assets: sum(["유동자산", "비유동자산"]), liabilities: sum(["유동부채", "비유동부채"]), rows: rows.filter((r) => r.section.endsWith("자산") || r.section.endsWith("부채")) };
}

/** cost = 원가 + 판관비, sga = 그 가운데 판관비. */
export interface PLSum { revenue: number; cost: number; sga: number; nonOpIncome: number; nonOpExpense: number }

/**
 * 마감 대체 전표(결산 때 수익·비용을 손익 계정 400 이나 잉여금 등 자본 계정으로 넘기는 전표)를 뺀 줄. 손익 거래가 아니다.
 * 전표(날짜 + 전표번호)에 손익 계정(400…) 줄이 있거나, 손익 계정 줄과 자본 계정 줄만 있으면(현금·다른 자산·부채 줄 없음) 그 전표를 통째로 뺀다.
 * 현금 등이 함께 있는 전표(투자증권 처분·증자 수수료 등)는 일반 거래라 남긴다.
 * 손익 줄이 없는 자본 전표(자본금 납입·잉여금끼리 대체)와 결산 때 넣는 다른 전표(감가상각비 등)는 그대로 둔다.
 * 원가 대체 전표(그해 원가 계정을 진행중행사 같은 재고자산에 모았다가 행사매출원가 한 줄로 넘기는 전표)도 뺀다. 그대로 두면 계정별 원가가 모두 0원이 되고
 * 행사매출원가 한 줄만 남는다. 같은 날 그런 전표들의 재고자산이 계정마다 들어온 만큼 나가고, 나간 금액이 모두 매출원가로 갔을 때만 뺀다(원가 합은 그대로).
 * 진행 중인 행사가 남아 일부만 넘긴 해는 빼면 장부 원가가 달라지므로 둔다.
 * 마감 전 해(올해)에는 이런 전표가 없어 줄이 그대로다. 판별 규칙은 여기 한 곳뿐(결산·보고·비용표가 함께 씀).
 */
const opened = new WeakMap<JournalLine[], JournalLine[]>();   // 같은 분개장(배열)이면 한 번만(보고·결산·작년 비교가 함께 씀)
export function withoutClosingTransfer(lines: JournalLine[]): JournalLine[] {
  let out = opened.get(lines);
  if (!out) opened.set(lines, (out = dropClosing(lines)));
  return out;
}
function dropClosing(lines: JournalLine[]): JournalLine[] {
  const has400 = new Set<string>(), hasEq = new Set<string>(), hasPL = new Set<string>(), hasOther = new Set<string>();
  for (const l of lines) {
    const k = voucherKey(l);
    if (isCode(l.account, "plSummary")) has400.add(k);
    else if (kindOf(l.account) === "자본") hasEq.add(k);
    else if (plSection(l.account)) hasPL.add(k);
    else hasOther.add(k);
  }
  const closing = new Set([...has400, ...[...hasEq].filter((k) => hasPL.has(k) && !hasOther.has(k)), ...costTransfers(lines)]);
  return closing.size ? lines.filter((l) => !closing.has(voucherKey(l))) : lines;
}

/** 원가 대체 전표 열쇠: 원가 줄과 재고자산 줄만 있는 전표들. 같은 날 것을 모아 재고자산 계정마다 차변 = 대변이고 나간 금액이 모두 매출원가(45x)로 간 날만(위 withoutClosingTransfer). */
function costTransfers(lines: JournalLine[]): string[] {
  const stock = new Set<string>(), other = new Set<string>(), cost = new Set<string>();
  for (const l of lines) (isInventory(l.account) ? stock : plSection(l.account) === "원가" ? cost : other).add(voucherKey(l));
  const net = new Map<string, Map<string, number>>(), days = new Map<string, Set<string>>();
  for (const l of lines) {
    const k = voucherKey(l);
    if (!stock.has(k) || !cost.has(k) || other.has(k)) continue;
    (days.get(l.date) ?? days.set(l.date, new Set()).get(l.date)!).add(k);
    if (!isInventory(l.account)) continue;
    const m = net.get(l.date) ?? net.set(l.date, new Map()).get(l.date)!;
    m.set(l.account, (m.get(l.account) ?? 0) + l.debit - l.credit);
  }
  // 재고자산에서 나간 금액이 모두 매출원가(45x)로 갔는지: 다른 원가 계정으로 옮긴 재분류는 원가 대체가 아니다.
  const out = new Map<string, number>(), sold = new Map<string, number>();
  for (const l of lines) {
    if (!days.get(l.date)?.has(voucherKey(l))) continue;
    if (isInventory(l.account)) out.set(l.date, (out.get(l.date) ?? 0) + l.credit);
    else if (isCode(l.account, "soldCost")) sold.set(l.date, (sold.get(l.date) ?? 0) + l.debit - l.credit);
  }
  const same = (d: string) => Math.round((out.get(d) ?? 0) - (sold.get(d) ?? 0)) === 0;
  return [...days].flatMap(([d, ks]) => (same(d) && [...net.get(d)!.values()].every((v) => Math.round(v) === 0) ? [...ks] : []));
}

/** 작년 손익. book = 마감 대체 전표를 뺀 작년 줄(calc/prev.ts prevYearJournal 의 lines, 여기서 다시 빼지 않음). until(YYYYMMDD)까지. cost = 원가 + 판관비(법인세 빼고). */
export function prevYearPL(book: JournalLine[], until: string): PLSum {
  const by = plSum(book, { to: until, key: (x) => x.sec });
  const g = (k: PLSection) => by.get(k) ?? 0;
  return { revenue: g("매출"), cost: g("원가") + g("판관비"), sga: g("판관비"), nonOpIncome: g("영업외수익"), nonOpExpense: g("영업외비용") };
}
