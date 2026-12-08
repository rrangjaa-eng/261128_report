// 팀별 수익: 분개장 부서 코드(nm_dept 앞 [코드])로 매출·원가·판관비를 나눈다. 이름으로 잇지 않는다.
// 예전 프로그램(teamprofit.py, 사용자 2026-11-03): 팀 순수익 = 팀 매출총이익 − 그 팀 부서로 잡힌 급여 − 그 팀 판관비.
// 여기서는 판관비에 급여가 들어 있다(같은 계정 묶음). 매출이 없는 부서(경영관리 등)의 비용은 팀에 나누지 않고 따로 줄로 둔다.
// 감가상각비는 장부에 들어온 금액 그대로(회사 이익 표의 월할 감가상각과 다를 수 있음).
import { isRevenue, plSection } from "./accounts";
import type { JournalLine } from "./journal";
import { evIso, evWon, type CheckResult } from "./checks";

const EPS = 1e-6;
/** 급여 계정: 직원급여(802). 예전 프로그램 salary_codes 80200. */
const SALARY = /^802/;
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
  /** 영업외 수익·비용(이자·지원금 등). 이익(profit)에는 넣지 않고 따로 둔다. 경영관리 등 매출 없는 부서의 성과로 보인다(예전 프로그램, 사용자 2026-11-03·12-01). */
  nonOpIn: number; nonOpOut: number;
  /** sga 가운데 급여(직원급여 802 계정). 예전 프로그램 부서비용.csv 의 급여 칸과 같은 계정(사용자 2026-11-03). */
  salary: number;
  /** 평균 인원 = 기간의 달마다 그 부서 급여(802) 전표에 나온 사원 코드 수(그 달 합이 0보다 큰 사람)의 평균. 급여 줄이 없는 달은 0명.
   *  사원 코드 없는 급여 줄이 있는 달이 하나라도 있으면 null(모름, 0으로 치지 않음). 예전 프로그램과 같은 셈(convert_pl.build_dept). */
  heads: number | null;
  /** revenue − cost − sga */
  profit: number;
}
export interface TeamProfit { depts: DeptProfit[]; total: { revenue: number; cost: number; sga: number; profit: number }; check: CheckResult }

export function teamProfit(lines: JournalLine[], from: string, to: string): TeamProfit {
  const by = new Map<string, DeptProfit>();
  const tot = { revenue: 0, cost: 0, sga: 0, profit: 0 };
  // 인원: 부서 → 달 → 사원 코드 → 그 달 급여 합. 사원 코드 없는 급여 줄이 있는 부서·달은 nameless.
  const pay = new Map<string, Map<string, Map<string, number>>>(), nameless = new Set<string>();
  for (const l of lines) {
    if (l.date < from || l.date > to) continue;
    const rev = isRevenue(l.account);
    const sec = rev ? null : plSection(l.account);
    if (!rev && sec !== "원가" && sec !== "판관비" && sec !== "영업외수익" && sec !== "영업외비용") continue;
    const code = l.deptCode ?? "";
    let d = by.get(code);
    if (!d) { d = { code, name: code ? l.deptName || code : "부서 없음", revenue: 0, cost: 0, sga: 0, sgaProject: 0, nonOpIn: 0, nonOpOut: 0, salary: 0, heads: null, profit: 0 }; by.set(code, d); }
    if (rev) { const v = l.credit - l.debit; d.revenue += v; tot.revenue += v; }
    else if (sec === "영업외수익") d.nonOpIn += l.credit - l.debit;
    else if (sec === "영업외비용") d.nonOpOut += l.debit - l.credit;
    else if (sec === "원가") { const v = l.debit - l.credit; d.cost += v; tot.cost += v; }
    else {
      const v = l.debit - l.credit; d.sga += v; tot.sga += v; if (l.wehagoProject || l.projectCode) d.sgaProject += v;
      if (SALARY.test(l.account)) {
        d.salary += v;
        const ym = l.date.slice(0, 6);
        if (!l.empCode) nameless.add(`${code}|${ym}`);
        else { const byM = pay.get(code) ?? pay.set(code, new Map()).get(code)!; const e = byM.get(ym) ?? byM.set(ym, new Map()).get(ym)!; const k = l.empCode.replace(/^0+/, ""); e.set(k, (e.get(k) ?? 0) + v); }
      }
    }
  }
  const months = monthsBetween(from, to);
  const headsOf = (code: string): number | null => {
    if (!months.length || months.some((ym) => nameless.has(`${code}|${ym}`))) return null;
    const byM = pay.get(code);
    return months.reduce((n, ym) => n + [...(byM?.get(ym)?.values() ?? [])].filter((v) => v > EPS).length, 0) / months.length;
  };
  const depts = [...by.values()].map((d) => ({ ...d, heads: headsOf(d.code), profit: d.revenue - d.cost - d.sga + 0 }))
    // 매출 있는 팀 먼저(매출 큰 순), 그다음 비용만 있는 부서, 부서 없음은 맨 끝
    .sort((a, b) => (a.code === "" ? 1 : 0) - (b.code === "" ? 1 : 0) || (b.revenue > EPS ? 1 : 0) - (a.revenue > EPS ? 1 : 0) || b.revenue - a.revenue || b.sga + b.cost - a.sga - a.cost);
  tot.profit = tot.revenue - tot.cost - tot.sga;
  const sum = depts.reduce((s, d) => s + d.profit, 0);
  const none = depts.find((d) => d.code === "");
  const ok = Math.abs(sum - tot.profit) < EPS;
  const check: CheckResult = {
    id: "team-profit", title: "팀별 이익 합(분개장 부서 코드)",
    status: !ok ? "fail" : none ? "unknown" : "ok",
    detail: !ok ? `부서 합(${sum})이 회사 매출 − 원가 − 판관비(${tot.profit})와 다릅니다.`
      : none ? `부서 ${depts.length - 1}곳과 부서 없음을 더하면 회사 매출 − 원가 − 판관비와 같습니다. 부서 항목이 빈 매출 ${Math.round(none.revenue).toLocaleString("ko-KR")}원, 비용 ${Math.round(none.cost + none.sga).toLocaleString("ko-KR")}원.`
      : `부서 ${depts.length}곳 합이 회사 매출 − 원가 − 판관비와 같습니다.`,
    evidence: {
      facts: [["견준 것", "분개장 손익 행을 부서 코드로 나눈 (매출 − 원가 − 판관비) 합 = 회사 매출 − 원가 − 판관비"], ["기간", `${evIso(from)} ~ ${evIso(to)}`], ["회사 매출 − 원가 − 판관비", evWon(tot.profit)], ["부서 합", evWon(sum)], ["차이", evWon(sum - tot.profit)]],
      tables: [{ title: `부서 ${depts.length}곳`, heads: ["부서 코드", "부서", "매출(원)", "원가(원)", "판관비(원)", "이익(원)"], rows: [...depts.map((d) => [d.code, d.name, d.revenue, d.cost, d.sga, d.profit]), ["", "합계", tot.revenue, tot.cost, tot.sga, sum]] }],
    },
  };
  return { depts, total: tot, check };
}
