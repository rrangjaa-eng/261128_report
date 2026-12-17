// 매출·매입: 분개장 매출 계정(401~450)·비용 계정(451~900). 팀별 매출은 분개장 부서 코드.
import { isRevenue, plSection } from "./accounts";
import type { JournalLine } from "./journal";
import { lineId } from "./util";
import { NO_TRADE, tradeKey } from "./keys";
import { evIso, type CheckResult } from "./checks";
import { cnt, wonT } from "./money";

const EPS = 1e-6;
const inRange = (l: JournalLine, from: string, to: string) => l.date >= from && l.date <= to;
const revenueOf = (l: JournalLine) => l.credit - l.debit;

export interface Amount { amount: number; evidence: string[] }

/** 기간(from~to 포함) 매출 = 매출 계정 대변 − 차변. */
export function salesTotal(lines: JournalLine[], from: string, to: string): Amount {
  const ls = lines.filter((l) => inRange(l, from, to) && isRevenue(l.account));
  return { amount: ls.reduce((s, l) => s + revenueOf(l), 0) + 0, evidence: ls.map(lineId) };
}

export interface TradeRow { tradeCode: string; tradeName: string; amount: number; evidence: string[] }

/** 거래처별 매출(대변−차변) 또는 매입(원가·판관비 451~900 차변−대변, 영업외비용·법인세는 매입이 아니라 뺌). 거래처가 비면 '거래처 없음'. 큰 것부터. */
export function byTrade(lines: JournalLine[], from: string, to: string, side: "sales" | "purchase"): TradeRow[] {
  const m = new Map<string, TradeRow>();
  for (const l of lines) {
    if (!inRange(l, from, to)) continue;
    const sec = side === "sales" ? null : plSection(l.account);
    const ok = side === "sales" ? isRevenue(l.account) : sec === "원가" || sec === "판관비";
    if (!ok) continue;
    const key = tradeKey(l.tradeCode);
    let r = m.get(key);
    if (!r) { r = { tradeCode: key ? l.tradeCode : "", tradeName: key ? l.tradeName || key : NO_TRADE, amount: 0, evidence: [] }; m.set(key, r); }
    r.amount += side === "sales" ? revenueOf(l) : l.debit - l.credit;
    r.evidence.push(lineId(l));
  }
  return [...m.values()].filter((r) => Math.abs(r.amount) > EPS).sort((a, b) => b.amount - a.amount);
}

export interface TeamSales {
  /** 팀 = 분개장 부서 코드(nm_dept 앞 [코드]). name 은 부서 이름(표시용). */
  teams: (Amount & { code: string; team: string })[];
  /** 부서 코드가 없는 매출. */
  unknown: Amount;
  total: number;
  unknownShare: number | null;
  check: CheckResult;
}

/**
 * 팀별 매출 = 분개장 매출 줄의 부서 코드로 나눔(이름으로 잇지 않음). 예전 프로그램도 팀 = 분개장 부서(사용자 2026-11-04).
 * 실제 자료(2026-11-30): 매출 줄 모두 '[0002]기획1팀'·'[0003]기획2팀' 처럼 부서 코드가 있음. 인트라넷 행사명 [코드]로 팀을 찾던 방식은
 * 분개장 nm_project 가 '[위하고코드][인트라넷코드]' 라 하나도 못 이었고, 3월 이전(예전 인트라넷) 프로젝트는 지금 인트라넷 목록에 없어 팀을 몰랐다.
 * 점검 5: 팀 합 + 모름 = 전사 매출.
 */
export function teamSales(lines: JournalLine[], from: string, to: string): TeamSales {
  const by = new Map<string, Amount & { code: string; team: string }>();
  const unknown = { amount: 0, evidence: [] as string[] };
  for (const l of lines) {
    if (!inRange(l, from, to) || !isRevenue(l.account)) continue;
    if (!l.deptCode) { unknown.amount += revenueOf(l); unknown.evidence.push(lineId(l)); continue; }
    let a = by.get(l.deptCode);
    if (!a) { a = { code: l.deptCode, team: l.deptName || l.deptCode, amount: 0, evidence: [] }; by.set(l.deptCode, a); }
    a.amount += revenueOf(l); a.evidence.push(lineId(l));
  }
  const teams = [...by.values()].sort((a, b) => b.amount - a.amount);
  const total = salesTotal(lines, from, to).amount;
  const sum = teams.reduce((s, t) => s + t.amount, 0) + unknown.amount;
  const ok = Math.abs(sum - total) < EPS;
  const hasUnknown = Math.abs(unknown.amount) > EPS;
  const check: CheckResult = {
    id: "team-sales", title: "팀별 매출 합(분개장 부서 코드)",
    status: !ok ? "fail" : hasUnknown ? "unknown" : "ok",
    detail: !ok ? `팀 합 + 미확인(${sum})이 전사 매출(${total})과 다릅니다.`
      : hasUnknown ? `팀 ${cnt(teams.length)}개 합과 부서 미지정을 더하면 전사 매출과 같습니다. 부서 코드가 없는 매출 ${cnt(unknown.evidence.length)}행 ${wonT(unknown.amount)}은 부서 미지정.`
      : `팀 ${cnt(teams.length)}개 합이 전사 매출과 같습니다.`,
    evidence: {
      facts: [["견준 것", "분개장 매출 행을 부서 코드로 나눈 합 + 부서 없는 매출 = 전사 매출"], ["기간", `${evIso(from)} ~ ${evIso(to)}`], ["전사 매출", wonT(total, "모름")], ["팀 합 + 부서 없음", wonT(sum, "모름")], ["차이", wonT(sum - total, "모름")]],
      tables: [{ title: `팀 ${cnt(teams.length)}개`, heads: ["부서 코드", "팀", "매출 행", "매출(원)"], rows: [...teams.map((t) => [t.code, t.team, String(t.evidence.length), t.amount]), ...(hasUnknown || unknown.evidence.length ? [["", "부서 없음", String(unknown.evidence.length), unknown.amount]] : []), ["", "합계", "", sum]] }],
    },
  };
  return { teams, total, unknown: { amount: unknown.amount + 0, evidence: unknown.evidence }, unknownShare: Math.abs(total) > EPS ? unknown.amount / total : null, check };
}
