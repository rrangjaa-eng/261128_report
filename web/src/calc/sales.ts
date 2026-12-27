// 매출·매입: 분개장 매출 계정(401~450)·비용 계정(451~900). 팀별 매출은 분개장 부서 코드.
import type { JournalLine } from "./journal";
import { plRows, type PLRow } from "./profit";
import { lineId } from "./util";
import { hasTradeCode, NO_TRADE, tradeKey } from "./keys";
import { evIso, type CheckResult } from "./checks";
import { cnt, wonT } from "./money";
import type { TeamProfit } from "./teamprofit";

const EPS = 1e-6;
/** 기간(from~to 포함)의 손익 줄 가운데 secs 구분만. 금액 방향은 profit.ts plRows 한 곳. */
const rowsIn = (lines: JournalLine[], from: string, to: string, secs: readonly PLRow["sec"][]) =>
  plRows(lines).filter((x) => x.date >= from && x.date <= to && secs.includes(x.sec));

export interface Amount { amount: number; evidence: string[] }

/** 기간(from~to 포함) 매출 = 매출 계정 대변 − 차변. */
export function salesTotal(lines: JournalLine[], from: string, to: string): Amount {
  const xs = rowsIn(lines, from, to, ["매출"]);
  return { amount: xs.reduce((s, x) => s + x.v, 0) + 0, evidence: xs.map((x) => lineId(x.line)) };
}

export interface TradeRow { tradeCode: string; tradeName: string; amount: number; evidence: string[]; /** 그 금액을 프로젝트 코드로 나눈 것(코드 없는 줄은 ""). 합 = amount. */ byProject: { code: string; amount: number }[] }

/** 거래처별 매출(대변−차변) 또는 매입(원가·판관비 451~900 차변−대변, 영업외비용·법인세는 매입이 아니라 뺌). 거래처가 비면 '거래처 없음'. 큰 것부터. */
export function byTrade(lines: JournalLine[], from: string, to: string, side: "sales" | "purchase"): TradeRow[] {
  const m = new Map<string, TradeRow>();
  for (const x of rowsIn(lines, from, to, side === "sales" ? ["매출"] : ["원가", "판관비"])) {
    const l = x.line;
    const key = tradeKey(l.tradeCode);
    let r = m.get(key);
    if (!r) { r = { tradeCode: key ? l.tradeCode : "", tradeName: key ? l.tradeName || key : NO_TRADE, amount: 0, evidence: [], byProject: [] }; m.set(key, r); }
    r.amount += x.v;
    const code = l.projectCode ?? "", p = r.byProject.find((q) => q.code === code);
    if (p) p.amount += x.v; else r.byProject.push({ code, amount: x.v });
    r.evidence.push(lineId(l));
  }
  return [...m.values()].filter((r) => Math.abs(r.amount) > EPS).sort((a, b) => b.amount - a.amount);
}

/** 매출 거래처 쏠림: 숫자 거래처 코드가 있고(keys.ts hasTradeCode, 회수 성적표와 같은 거래처 범위) 기간 매출이 0보다 큰 곳(byTrade 매출, 큰 순). 몫은 비율(0.6 = 60%). 신용평가 집중도·경영 살핌이 이 한 값을 쓴다. */
export interface Concentration { rows: TradeRow[]; n: number; sum: number; top1: number; top3: number; top5: number }
export function salesConcentration(lines: JournalLine[], from: string, to: string): Concentration | null {
  const rows = byTrade(lines, from, to, "sales").filter((r) => hasTradeCode(r.tradeCode) && r.amount > 0);
  const sum = rows.reduce((a, r) => a + r.amount, 0);
  if (!(sum > EPS)) return null;
  const top = (k: number) => rows.slice(0, k).reduce((a, r) => a + r.amount, 0) / sum;
  return { rows, n: rows.length, sum, top1: top(1), top3: top(3), top5: top(5) };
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
 * 점검 5: 팀 합 + 모름 = 전사 매출. 부서별로 묶는 셈은 팀 손익(teamProfit) 하나 — 여기서는 그 결과를 전사 매출(salesTotal)과 견주기만 한다(전수 조사 묶음 5).
 */
export function teamSales(tp: TeamProfit, total: number, from: string, to: string): TeamSales {
  const teams = tp.depts.filter((d) => d.code && d.salesRows.length).map((d) => ({ code: d.code, team: d.name, amount: d.revenue, evidence: d.salesRows }));
  const none = tp.depts.find((d) => !d.code);
  const unknown = { amount: none?.revenue ?? 0, evidence: none?.salesRows ?? [] };
  teams.sort((a, b) => b.amount - a.amount);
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
