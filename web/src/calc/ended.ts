// 보고 달에 끝난 행사 결산: 정산이 끝난 행사만 장부 매출·원가·이익을 보이고, 나머지는 「정산 중」 건수로 둔다.
// 이익은 장부 값만 쓴다(인트라넷 견적·실행가는 쓰지 않음). 고친 프로젝트 이름도 맞게 하려고 보고서를 그릴 때 모델에서 센다.
import type { Project, Won } from "../report/model";
import { isNoCost, ledgerCost, ledgerProfit, ledgerRevenue, projectRates } from "../report/derive";

export interface EndedRow { id: string; name: string; teamId: string; revenue: Won; cost: Won; profit: Won; /** 이익 ÷ 매출(%, 30 = 30%). 매출이 없으면 null. */ rate: number | null }
export interface Ended { rows: EndedRow[]; count: number; /** 정산 중(이익을 아직 확정하지 않음). */ open: number; loss: number; total: { revenue: Won; cost: Won; profit: Won } }

export function endedEvents(projects: readonly Project[], month: string, asOf: string): Ended {
  const all = projects.filter((p) => p.event?.startsWith(month) && p.event <= asOf);
  const rows = all.filter((p) => (p.done || p.leadDone) && !p.leadPending && !isNoCost(p) && (ledgerRevenue(p) || ledgerCost(p)))
    .map((p) => ({ id: p.id, name: p.name, teamId: p.teamId, revenue: ledgerRevenue(p), cost: ledgerCost(p), profit: ledgerProfit(p), rate: projectRates(p).ledger }))
    .sort((a, b) => a.profit - b.profit);
  const sum = (k: "revenue" | "cost" | "profit") => rows.reduce((s, r) => s + r[k], 0);
  return { rows, count: all.length, open: all.length - rows.length, loss: rows.filter((r) => r.profit < 0).length, total: { revenue: sum("revenue"), cost: sum("cost"), profit: sum("profit") } };
}
