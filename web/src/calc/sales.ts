// 매출·매입: 분개장 매출 계정(401~450)·비용 계정(451~900). 팀별 매출은 분개장 프로젝트 코드 → 인트라넷 프로젝트 팀.
import { isRevenue, plSection } from "./accounts";
import { projectCode, type JournalLine, type RawRow } from "./journal";
import { lineId } from "./util";
import { tradeKey } from "./keys";
import type { CheckResult } from "./checks";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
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
    const key = tradeKey(l.tradeCode) || l.tradeName || "";
    let r = m.get(key);
    if (!r) { r = { tradeCode: l.tradeCode, tradeName: l.tradeName || (key ? key : "거래처 없음"), amount: 0, evidence: [] }; m.set(key, r); }
    r.amount += side === "sales" ? revenueOf(l) : l.debit - l.credit;
    r.evidence.push(lineId(l));
  }
  return [...m.values()].filter((r) => Math.abs(r.amount) > EPS).sort((a, b) => b.amount - a.amount);
}

/** 인트라넷 프로젝트 원문 → 코드별 팀(팀 칸, 비면 국 칸). 같은 코드가 다른 팀이면 conflicts. */
export function teamMap(projects: RawRow[]): { teams: Map<string, string>; conflicts: string[]; codes: Set<string> } {
  const teams = new Map<string, string>();
  const bad = new Set<string>();
  const codes = new Set<string>();
  for (const p of projects) {
    const code = projectCode(p.행사명);
    if (!code) continue;
    codes.add(code);
    const team = projectTeam(p);
    if (!team) continue;
    const prev = teams.get(code);
    if (prev !== undefined && prev !== team) bad.add(code);
    else teams.set(code, team);
  }
  for (const c of bad) teams.delete(c);
  return { teams, conflicts: [...bad].sort(), codes };
}

/** 인트라넷 프로젝트 한 줄의 팀: 팀 칸, 비면 국 칸. 둘 다 비면 "". */
export const projectTeam = (p: RawRow) => str(p.팀) || str(p.국);

export interface TeamSales {
  teams: (Amount & { team: string })[];
  /** 팀을 모르는 매출: codes = 인트라넷에서 팀을 못 찾은 코드, noCode = 프로젝트 코드 없는 매출 금액. */
  unknown: Amount & { codes: string[]; noCode: number };
  total: number;
  unknownShare: number | null;
  conflicts: string[];
  check: CheckResult;
}

/** 팀별 매출. 점검 5: 팀 합 + 미상 = 전사 매출(salesTotal 로 따로 셈). */
export function teamSales(lines: JournalLine[], projects: RawRow[], from: string, to: string): TeamSales {
  const { teams: map, conflicts, codes: inIntranet } = teamMap(projects);
  const by = new Map<string, Amount>();
  const unknown = { amount: 0, evidence: [] as string[], codes: new Set<string>(), noCode: 0 };
  for (const l of lines) {
    if (!inRange(l, from, to) || !isRevenue(l.account)) continue;
    const team = l.projectCode ? map.get(l.projectCode) : undefined;
    if (team === undefined) {
      unknown.amount += revenueOf(l); unknown.evidence.push(lineId(l));
      if (l.projectCode) unknown.codes.add(l.projectCode); else unknown.noCode += revenueOf(l);
      continue;
    }
    let a = by.get(team);
    if (!a) { a = { amount: 0, evidence: [] }; by.set(team, a); }
    a.amount += revenueOf(l); a.evidence.push(lineId(l));
  }
  const teams = [...by.entries()].map(([team, a]) => ({ team, ...a })).sort((a, b) => b.amount - a.amount);
  const total = salesTotal(lines, from, to).amount;
  const sum = teams.reduce((s, t) => s + t.amount, 0) + unknown.amount;
  const ok = Math.abs(sum - total) < EPS;
  const why = teamUnknownWhy(projects, [...unknown.codes], inIntranet, map, conflicts, unknown.noCode);
  const check: CheckResult = {
    id: "team-sales", title: "팀별 매출 합",
    status: !ok ? "fail" : Math.abs(unknown.amount) > EPS ? "unknown" : "ok",
    detail: !ok ? `팀 합 + 미상(${sum})이 전사 매출(${total})과 다릅니다.`
      : Math.abs(unknown.amount) > EPS ? `팀 ${teams.length}개 합과 팀 모름을 더하면 전사 매출과 같습니다. 팀 모름 ${Math.round(unknown.amount).toLocaleString("ko-KR")}원: ${why}`
      : `팀 ${teams.length}개 합이 전사 매출과 같습니다.`,
  };
  return {
    teams, total,
    unknown: { amount: unknown.amount + 0, evidence: unknown.evidence, codes: [...unknown.codes].sort(), noCode: unknown.noCode + 0 },
    unknownShare: Math.abs(total) > EPS ? unknown.amount / total : null,
    conflicts, check,
  };
}

/** 팀을 모르는 매출이 왜 모르는지(코드·칸 이름만, 금액 원문은 안 씀). */
function teamUnknownWhy(projects: RawRow[], codes: string[], inIntranet: Set<string>, map: Map<string, string>, conflicts: string[], noCode: number): string {
  const out: string[] = [];
  if (!projects.length) return "인트라넷 프로젝트 목록을 받지 않았습니다.";
  const keys = new Set(projects.flatMap((p) => Object.keys(p)));
  if (!keys.has("팀") && !keys.has("국")) out.push(`인트라넷 프로젝트 목록에 '팀'·'국' 칸이 없습니다(받은 칸: ${[...keys].slice(0, 30).join(", ")})`);
  else if (![...map.values()].length) out.push("인트라넷 프로젝트의 '팀'·'국' 칸이 모두 비어 있습니다");
  if (Math.abs(noCode) > EPS) out.push(`분개장 프로젝트 [코드]가 없는 매출 ${Math.round(noCode).toLocaleString("ko-KR")}원`);
  const notIn = codes.filter((c) => !inIntranet.has(c));
  const noTeam = codes.filter((c) => inIntranet.has(c) && !conflicts.includes(c));
  const conf = codes.filter((c) => conflicts.includes(c));
  const list = (xs: string[]) => `${xs.slice(0, 10).join(", ")}${xs.length > 10 ? ` 외 ${xs.length - 10}개` : ""}`;
  if (notIn.length) out.push(`인트라넷 목록에 없는 코드 ${notIn.length}개(${list(notIn)})`);
  if (noTeam.length) out.push(`인트라넷에 있으나 팀 칸이 빈 코드 ${noTeam.length}개(${list(noTeam)})`);
  if (conf.length) out.push(`인트라넷에서 팀이 둘 이상인 코드 ${conf.length}개(${list(conf)})`);
  return out.join(" · ") || "이유를 못 찾음";
}
