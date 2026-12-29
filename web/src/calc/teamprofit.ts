// 팀별 수익: 분개장 부서 코드(nm_dept 앞 [코드])로 매출·원가·판관비를 나눈다. 이름으로 잇지 않는다.
// 예전 프로그램(teamprofit.py, 사용자 2026-11-03): 팀 순수익 = 팀 매출총이익 − 그 팀 부서로 잡힌 급여 − 그 팀 판관비.
// 여기서는 판관비에 급여가 들어 있다(같은 계정 묶음). 매출이 없는 부서(경영관리 등)의 비용은 팀에 나누지 않고 따로 줄로 둔다.
// 감가상각비는 장부에 들어온 금액 그대로(회사 이익 표의 월할 감가상각과 다를 수 있음).
import { inAny, isCode, SALARY } from "./accounts";
import { opProfit, plRows } from "./profit";
import type { JournalLine } from "./journal";
import { evIso, type CheckResult } from "./checks";
import { cnt, wonT } from "./money";
import { lineId } from "./util";
import { staffPayOf, type StaffPay } from "../closing/headcount";

const EPS = 1e-6;
/** from~to(YYYYMMDD) 사이의 달 YYYYMM 목록. */
function monthsBetween(from: string, to: string): string[] {
  const out: string[] = [];
  let y = +from.slice(0, 4), m = +from.slice(4, 6);
  const end = to.slice(0, 6);
  for (let i = 0; i < 240; i++) { const ym = `${y}${String(m).padStart(2, "0")}`; if (ym > end) break; out.push(ym); if (++m > 12) { m = 1; y++; } }
  return out;
}

export interface DeptProfit {
  /** 부서 코드. 부서 칸이 빈 줄은 "". */
  code: string; name: string;
  revenue: number; cost: number; sga: number;
  /** sga 가운데 프로젝트 칸에 코드가 있는 줄(출장비·운반비 등 그 행사에 쓴 판관비). 월간 보고 팀 비용에 넣는다(사용자 2026-12-01). */
  sgaProject: number;
  /** 매출 줄(lineId) — 팀 매출 점검(calc/sales teamSales)의 근거. 부서별 매출은 이 셈 하나에서만 묶는다. */
  salesRows: string[];
  /** 영업외 수익·비용(이자·지원금 등). 이익(profit)에는 넣지 않고 따로 둔다. 경영관리 등 매출 없는 부서의 성과로 보인다(예전 프로그램, 사용자 2026-11-03·12-01). */
  nonOpIn: number; nonOpOut: number;
  /** sga 를 팀이 아닐 때의 규칙(sgaKind team=false)으로 나눈 급여·상여·퇴직급여(801~806·808)와 그 밖. sga = labor + expense.
   *  projectLabor = labor 가운데 프로젝트 코드 붙은 몫. 팀(매출 있는 부서)이면 teamCosts 가 프로젝트 몫을 행사 쪽으로 옮긴다(같은 sgaKind 규칙). */
  labor: number; expense: number; projectLabor: number;
  /** sga 가운데 프로젝트 코드 없는 급여(직원급여 802 계정). 예전 프로그램 부서비용.csv 의 급여 칸과 같은 계정(사용자 2026-11-03). */
  salary: number;
  /** 프로젝트 코드 붙은 직원급여(802). 팀이면 sgaProject 안에 있고, 팀이 아니면 급여로 본다(teamSplit). */
  projectSalary: number;
  /** 평균 인원 = 기간의 달마다 그 부서 직원 인건비(802~805) 전표에 나온 사원 코드 수(그 달 합이 0보다 큰 사람)의 평균. 급여 줄이 없는 달은 0명.
   *  사원 코드 없는 급여 줄이 있는 달이 하나라도 있으면 null(모름, 0으로 치지 않음). 예전 프로그램과 같은 셈(convert_pl.build_dept). */
  heads: number | null;
  /** revenue − cost − sga */
  profit: number;
}
/** 판관비 한 줄이 팀 표의 어디에 드는가(한 규칙: 팀 이익·결산 팀 예산·경영 살핌 ③ 이 함께 씀).
 *  project = 팀의 프로젝트 코드 붙은 판관비(팀 총이익에서 뺌, 사용자 2026-12-01), labor = 급여·상여·퇴직급여(801~806·808), expense = 그 밖.
 *  team = 그 줄의 부서가 팀(매출 있는 부서)으로 셈해지는가. 팀이 아니면 프로젝트 코드가 붙어도 급여·기타로 둔다(코덱스 검토 M08). */
export function sgaKind(l: JournalLine, team: boolean): "project" | "labor" | "expense" {
  if (team && (l.wehagoProject || l.projectCode)) return "project";
  return inAny(l.account, SALARY) ? "labor" : "expense";
}

export interface TeamProfit { depts: DeptProfit[]; total: { revenue: number; cost: number; sga: number; profit: number }; check: CheckResult }

/** sp: 직원 인건비(802~805) 줄을 묶은 것(headcount.ts). 여러 기간을 잇달아 셀 때(teamMonths) 한 번 묶은 것을 넘긴다. */
export function teamProfit(lines: JournalLine[], from: string, to: string, sp: StaffPay = staffPayOf(lines, from, to)): TeamProfit {
  const by = new Map<string, DeptProfit>();
  const tot = { revenue: 0, cost: 0, sga: 0, profit: 0 };
  for (const x of plRows(lines)) {
    if (x.date < from || x.date > to) continue;
    const sec = x.sec, l = x.line, v = x.v;
    if (sec === "법인세") continue;
    const code = l.deptCode ?? "";
    let d = by.get(code);
    if (!d) { d = { code, name: code ? l.deptName || code : "부서 없음", revenue: 0, cost: 0, sga: 0, sgaProject: 0, salesRows: [], labor: 0, expense: 0, projectLabor: 0, nonOpIn: 0, nonOpOut: 0, salary: 0, projectSalary: 0, heads: null, profit: 0 }; by.set(code, d); }
    if (sec === "매출") { d.revenue += v; tot.revenue += v; d.salesRows.push(lineId(l)); }
    else if (sec === "영업외수익") d.nonOpIn += v;
    else if (sec === "영업외비용") d.nonOpOut += v;
    else if (sec === "원가") { d.cost += v; tot.cost += v; }
    else {
      d.sga += v; tot.sga += v;
      const project = sgaKind(l, true) === "project", k = sgaKind(l, false);
      if (project) d.sgaProject += v;
      if (k === "labor") { d.labor += v; if (project) d.projectLabor += v; } else d.expense += v;
      // 급여: 프로젝트 코드 없는 직원급여(802). 예전 프로그램 salary_codes 80200. 프로젝트 코드 붙은 급여는 sgaProject(총이익에서 뺌)에만 — 두 번 빼지 않게(결산 팀 예산 sgaKind 순서와 같음).
      if (isCode(l.account, "staffPay")) { if (project) d.projectSalary += v; else d.salary += v; }
    }
  }
  // 인원: 직원 수 세기 한 곳(closing/headcount.ts) — 부서마다 달마다 직원 인건비(802~805) 받은 사원 수의 평균.
  const months = monthsBetween(from, to);
  const headsOf = (code: string): number | null => {
    if (!months.length || months.some((ym) => sp.nameless(ym, code))) return null;
    return months.reduce((n, ym) => n + sp.count(ym, { dept: code }), 0) / months.length;
  };
  const depts = [...by.values()].map((d) => ({ ...d, heads: headsOf(d.code), profit: opProfit(d) + 0 }))
    // 매출 있는 팀 먼저(매출 큰 순), 그다음 비용만 있는 부서, 부서 없음은 맨 끝
    .sort((a, b) => (a.code === "" ? 1 : 0) - (b.code === "" ? 1 : 0) || (b.revenue > EPS ? 1 : 0) - (a.revenue > EPS ? 1 : 0) || b.revenue - a.revenue || b.sga + b.cost - a.sga - a.cost);
  tot.profit = opProfit(tot);
  const sum = depts.reduce((s, d) => s + d.profit, 0);
  const none = depts.find((d) => d.code === "");
  const ok = Math.abs(sum - tot.profit) < EPS;
  const check: CheckResult = {
    id: "team-profit", title: "팀별 이익 합(분개장 부서 코드)",
    status: !ok ? "fail" : none ? "unknown" : "ok",
    detail: !ok ? `부서 합(${sum})이 회사 매출 − 원가 − 판관비(${tot.profit})와 다릅니다.`
      : none ? `부서 ${cnt(depts.length - 1)}곳과 부서 없음을 더하면 회사 매출 − 원가 − 판관비와 같습니다. 부서 항목이 빈 매출 ${wonT(none.revenue)}, 비용 ${wonT(none.cost + none.sga)}.`
      : `부서 ${cnt(depts.length)}곳 합이 회사 매출 − 원가 − 판관비와 같습니다.`,
    evidence: {
      facts: [["견준 것", "분개장 손익 행을 부서 코드로 나눈 (매출 − 원가 − 판관비) 합 = 회사 매출 − 원가 − 판관비"], ["기간", `${evIso(from)} ~ ${evIso(to)}`], ["회사 매출 − 원가 − 판관비", wonT(tot.profit, "모름")], ["부서 합", wonT(sum, "모름")], ["차이", wonT(sum - tot.profit, "모름")]],
      tables: [{ title: `부서 ${cnt(depts.length)}곳`, heads: ["부서 코드", "부서", "매출(원)", "원가(원)", "판관비(원)", "이익(원)"], rows: [...depts.map((d) => [d.code, d.name, d.revenue, d.cost, d.sga, d.profit]), ["", "합계", tot.revenue, tot.cost, tot.sga, sum]] }],
    },
  };
  return { depts, total: tot, check };
}

/** 달마다 팀 이익(teamProfit 한 규칙, 그 달 인원 = 그 달 직원 인건비 받은 사원 수). 급여 줄은 기간 전체로 한 번만 묶는다. */
export function teamMonths(lines: JournalLine[], from: string, to: string): { ym: string; tp: TeamProfit }[] {
  const sp = staffPayOf(lines, from, to);
  return monthsBetween(from, to).map((ym) => ({ ym, tp: teamProfit(lines, `${ym}01` > from ? `${ym}01` : from, `${ym}31` < to ? `${ym}31` : to, sp) }));
}

/** 경영 살핌 ③ 팀별 비용 한 줄: teamProfit 의 부서 값을 화면 꼴로(더하기만, 장부를 다시 읽지 않음). */
export interface TeamCostRow {
  code: string; name: string; revenue: number;
  /** 인건비 = labor, 행사 원가 = 원가 + 프로젝트 코드 붙은 판관비, 팀 경비 = expense. total = 셋 합 = 원가 + 판관비. */
  labor: number; event: number; expense: number; total: number;
  /** total ÷ 매출(매출 0 이하면 null), total ÷ 평균 인원(인원 모름·0 이면 null). */
  share: number | null; perHead: number | null;
  heads: number | null;
  /** 팀 총이익 = 매출 − 원가 − 프로젝트 코드 붙은 판관비(대표 월간 팀 표와 같은 규칙). */
  gp: number;
}
/** 팀 = 매출이 0보다 큰 부서. 팀별 비용·결산 팀 예산·대표 월간 부서 표가 모두 이 한 규칙을 쓴다. */
export function isTeam(d: { revenue: number }): boolean { return d.revenue > 0; }

/** 팀 총이익 = 매출 − 원가 − 프로젝트 코드 붙은 판관비(월간 대표 보고 팀 표·경영관리 보고·다음 해 예산 — 모든 화면이 이 셈 하나만 쓴다). */
export const teamGp = (d: { revenue: number; cost: number; sgaProject?: number }): number => d.revenue - d.cost - (d.sgaProject ?? 0);

/** 팀 표 한 줄의 총이익·급여·그 밖 판관비(sgaKind 와 같은 규칙 하나, 월간 대표 보고 팀 표가 씀).
 *  팀: 프로젝트 코드 붙은 판관비(급여 포함)는 총이익에서 빼고 급여·그 밖에 넣지 않는다. 팀이 아니면 프로젝트 코드가 붙어도 급여·그 밖에 둔다(코덱스 검토 M08).
 *  어느 쪽이든 총이익 − 급여 − 그 밖 = 매출 − 원가 − 판관비(영업이익). */
export function teamSplit(d: { revenue: number; cost: number; sga: number; sgaProject?: number; salary?: number; projectSalary?: number }, team: boolean): { gp: number; salary: number; other: number } {
  const sp = team ? d.sgaProject ?? 0 : 0, salary = (d.salary ?? 0) + (team ? 0 : d.projectSalary ?? 0);
  return { gp: teamGp({ revenue: d.revenue, cost: d.cost, sgaProject: sp }), salary, other: d.sga - salary - sp };
}

/** 팀(isTeam): 프로젝트 코드 붙은 판관비는 행사 원가로. 팀이 아니면 급여·경비로 둔다(sgaKind 한 규칙). */
export function teamCosts(tp: TeamProfit): TeamCostRow[] {
  return tp.depts.map((d) => {
    const team = isTeam(d);
    const labor = team ? d.labor - d.projectLabor : d.labor, expense = team ? d.expense - (d.sgaProject - d.projectLabor) : d.expense;
    const event = d.cost + (team ? d.sgaProject : 0), total = event + labor + expense;
    return { code: d.code, name: d.name, revenue: d.revenue, labor, event, expense, total,
      share: d.revenue > EPS ? total / d.revenue : null, perHead: d.heads ? total / d.heads : null, heads: d.heads, gp: teamGp(d) };
  });
}
