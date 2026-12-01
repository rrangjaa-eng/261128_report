// 팀별 수익: 분개장 부서 코드(nm_dept 앞 [코드])로 매출·원가·판관비를 나눈다. 이름으로 잇지 않는다.
// 예전 프로그램(teamprofit.py, 사용자 2026-11-03): 팀 순수익 = 팀 매출총이익 − 그 팀 부서로 잡힌 급여 − 그 팀 판관비.
// 여기서는 판관비에 급여가 들어 있다(같은 계정 묶음). 매출이 없는 부서(경영관리 등)의 비용은 팀에 나누지 않고 따로 줄로 둔다.
// 감가상각비는 장부에 들어온 금액 그대로(회사 이익 표의 월할 감가상각과 다를 수 있음).
import { isRevenue, plSection } from "./accounts";
import type { JournalLine } from "./journal";
import type { CheckResult } from "./checks";

const EPS = 1e-6;

export interface DeptProfit {
  /** 부서 코드. 부서 칸이 빈 줄은 "". */
  code: string; name: string;
  revenue: number; cost: number; sga: number;
  /** sga 가운데 프로젝트 칸에 코드가 있는 줄(출장비·운반비 등 그 행사에 쓴 판관비). 월간 보고 팀 비용에 넣는다(사용자 2026-12-01). */
  sgaProject: number;
  /** 영업외 수익·비용(이자·지원금 등). 이익(profit)에는 넣지 않고 따로 둔다. 경영관리 등 매출 없는 부서의 성과로 보인다(예전 프로그램, 사용자 2026-11-03·12-01). */
  nonOpIn: number; nonOpOut: number;
  /** revenue − cost − sga */
  profit: number;
}
export interface TeamProfit { depts: DeptProfit[]; total: { revenue: number; cost: number; sga: number; profit: number }; check: CheckResult }

export function teamProfit(lines: JournalLine[], from: string, to: string): TeamProfit {
  const by = new Map<string, DeptProfit>();
  const tot = { revenue: 0, cost: 0, sga: 0, profit: 0 };
  for (const l of lines) {
    if (l.date < from || l.date > to) continue;
    const rev = isRevenue(l.account);
    const sec = rev ? null : plSection(l.account);
    if (!rev && sec !== "원가" && sec !== "판관비" && sec !== "영업외수익" && sec !== "영업외비용") continue;
    const code = l.deptCode ?? "";
    let d = by.get(code);
    if (!d) { d = { code, name: code ? l.deptName || code : "부서 없음", revenue: 0, cost: 0, sga: 0, sgaProject: 0, nonOpIn: 0, nonOpOut: 0, profit: 0 }; by.set(code, d); }
    if (rev) { const v = l.credit - l.debit; d.revenue += v; tot.revenue += v; }
    else if (sec === "영업외수익") d.nonOpIn += l.credit - l.debit;
    else if (sec === "영업외비용") d.nonOpOut += l.debit - l.credit;
    else if (sec === "원가") { const v = l.debit - l.credit; d.cost += v; tot.cost += v; }
    else { const v = l.debit - l.credit; d.sga += v; tot.sga += v; if (l.wehagoProject || l.projectCode) d.sgaProject += v; }
  }
  const depts = [...by.values()].map((d) => ({ ...d, profit: d.revenue - d.cost - d.sga + 0 }))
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
      : none ? `부서 ${depts.length - 1}곳과 부서 없음을 더하면 회사 매출 − 원가 − 판관비와 같습니다. 부서 칸이 빈 매출 ${Math.round(none.revenue).toLocaleString("ko-KR")}원, 비용 ${Math.round(none.cost + none.sga).toLocaleString("ko-KR")}원.`
      : `부서 ${depts.length}곳 합이 회사 매출 − 원가 − 판관비와 같습니다.`,
  };
  return { depts, total: tot, check };
}
