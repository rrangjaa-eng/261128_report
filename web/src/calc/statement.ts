// 결산표(재무상태표·손익계산서)와 작년 손익. 모두 장부 값 그대로(추정·보정 없음).
//  - 결산표: 위하고 합계잔액시산표의 계정별 잔액. 시산표 기준일이 보고 기준일과 다르면 그 사이 분개장 줄을 더하고 뺀다(잔액 칸과 같은 방법).
//  - 작년 손익: 작년 분개장에서 결산 대체 전표(손익을 잉여금으로 넘기는 전표 등 자본 계정 줄이 낀 전표)를 통째로 빼고 손익 계정을 더한다.
//    그 전표를 넣으면 손익 계정이 0으로 지워져 매출·비용이 사라진다. 전표는 날짜 + 전표번호(코드)로만 가른다.
import type { JournalLine, RawRow } from "./journal";
import { groupOf, isCode, kindOf, plSection } from "./accounts";
import { groupOf as sectionOf, debitNormal, type Group } from "../closing/classify";
import { readPair } from "./money";

export type StatementSection = Group;
export interface StatementRow { code: string; name: string; section: StatementSection; amount: number }
/** 결산표 구분과 정상 방향은 결산 화면과 같은 규칙(closing/classify.ts)을 쓴다. */
const statementSection = (code: string): StatementSection | null => sectionOf(code);

/**
 * 시산표 계정별 잔액(차변 − 대변)에 기준일 사이 분개장 줄을 더하고 빼 asOf 날 잔액을 낸다. 세목은 앞 세 자리 묶음(xxx00)으로.
 * 시산표가 없거나 기준일을 모르거나 금액을 못 읽으면 null(틀린 표를 만들지 않는다).
 */
export function statementRows(trial: RawRow[] | null, trialAsOf: string | null, lines: JournalLine[], asOf: string): StatementRow[] | null {
  if (!trial || !trialAsOf) return null;
  const key = (code: string) => `${groupOf(code)}00`;
  const bal = new Map<string, { name: string; v: number }>();
  for (const t of trial) {
    const code = String(t.cd_acctit ?? "").trim();
    if (!/^\d{5}$/.test(code)) continue;
    const p = readPair(t.llp, t.rrp);
    if ("error" in p) return null;
    const k = key(code), b = bal.get(k) ?? { name: "", v: 0 };
    b.v += p.debit - p.credit;
    b.name ||= String(t.nm_acctitpr ?? t.nm_acctit ?? "").trim();
    bal.set(k, b);
  }
  const back = asOf < trialAsOf;
  for (const l of lines) {
    if (!(back ? l.date > asOf && l.date <= trialAsOf : l.date > trialAsOf && l.date <= asOf) || groupOf(l.account) === null) continue;
    const k = key(l.account), b = bal.get(k) ?? { name: "", v: 0 };
    b.v += (back ? -1 : 1) * (l.debit - l.credit);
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

/** 시산표의 자산·부채 총계(작년 말 비교용). 못 읽으면 null. */
export function trialTotals(trial: RawRow[] | null): { assets: number; liabilities: number } | null {
  const rows = statementRows(trial, "00000000", [], "00000000");
  if (!rows || !rows.length) return null;
  const sum = (ss: StatementSection[]) => rows.filter((r) => ss.includes(r.section)).reduce((a, r) => a + r.amount, 0);
  return { assets: sum(["유동자산", "비유동자산"]), liabilities: sum(["유동부채", "비유동부채"]) };
}

export interface PLSum { revenue: number; cost: number; nonOpIncome: number; nonOpExpense: number }

/**
 * 마감 대체 전표(결산 때 수익·비용을 손익 계정 400 이나 잉여금 등 자본 계정으로 넘기는 전표)를 뺀 줄. 손익 거래가 아니다.
 * 전표(날짜 + 전표번호)에 손익 계정(400…) 줄이 있거나, 손익 계정 줄과 자본 계정 줄만 있으면(현금·다른 자산·부채 줄 없음) 그 전표를 통째로 뺀다.
 * 현금 등이 함께 있는 전표(투자증권 처분·증자 수수료 등)는 일반 거래라 남긴다.
 * 손익 줄이 없는 자본 전표(자본금 납입·잉여금끼리 대체)와 결산 때 넣는 다른 전표(감가상각비 등)는 그대로 둔다.
 * 마감 전 해(올해)에는 이런 전표가 없어 줄이 그대로다. 판별 규칙은 여기 한 곳뿐(결산·보고·비용표가 함께 씀).
 */
export function withoutClosingTransfer(lines: JournalLine[]): JournalLine[] {
  const key = (l: JournalLine) => `${l.date}|${l.voucher}`;
  const has400 = new Set<string>(), hasEq = new Set<string>(), hasPL = new Set<string>(), hasOther = new Set<string>();
  for (const l of lines) {
    const k = key(l);
    if (isCode(l.account, "plSummary")) has400.add(k);
    else if (kindOf(l.account) === "자본") hasEq.add(k);
    else if (plSection(l.account)) hasPL.add(k);
    else hasOther.add(k);
  }
  const closing = new Set([...has400, ...[...hasEq].filter((k) => hasPL.has(k) && !hasOther.has(k))]);
  return closing.size ? lines.filter((l) => !closing.has(key(l))) : lines;
}

/** 작년 손익(작년 분개장). until(YYYYMMDD)까지. 마감 대체 전표는 뺀다(withoutClosingTransfer). cost = 원가 + 판관비(법인세 빼고). */
export function prevYearPL(lines: JournalLine[], until: string): PLSum {
  const s: PLSum = { revenue: 0, cost: 0, nonOpIncome: 0, nonOpExpense: 0 };
  for (const l of withoutClosingTransfer(lines)) {
    if (l.date > until) continue;
    const sec = plSection(l.account);
    if (sec === "매출") s.revenue += l.credit - l.debit;
    else if (sec === "영업외수익") s.nonOpIncome += l.credit - l.debit;
    else if (sec === "원가" || sec === "판관비") s.cost += l.debit - l.credit;
    else if (sec === "영업외비용") s.nonOpExpense += l.debit - l.credit;
  }
  return s;
}
