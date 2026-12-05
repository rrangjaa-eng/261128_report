// 위 찾기 목록의 프로젝트 줄. 손익·프로젝트 표는 팀장 승인 끝난 것만 보이지만(규칙 3절),
// 찾기는 첫 화면 차이표의 번호를 모두 찾도록 팀장 승인 전 프로젝트도 넣고 꼬리표를 단다(2026-12-04 사용자 결정).
import type { FindItem } from "./shell";
import type { ReportModel } from "./report/model";
import { projectRates } from "./report/derive";

const PENDING = "팀장 승인 전";
/** 그릴 줄이 없는 프로젝트(팀장 승인 전인데 차이가 없음 등): 차이표는 차이 있는 줄만, 프로젝트 표는 승인 끝난 것만 그리므로 화면에 그 줄이 없다. 찾기 오른쪽 숫자로 답하고 Enter 는 손익·프로젝트로. */
const NO_ROW = "#results/proj";
const w = (n: number) => `${(Math.round(n) || 0).toLocaleString("ko-KR").replace(/^-/, "−")}원`;
const pc1 = (n: number | null) => (n == null ? "–" : `${n.toFixed(1).replace(/^-/, "−")}%`);
const diffW = (n: number) => (n > 0 ? "+" : "") + w(n);

export function projectFindItems(m: Pick<ReportModel, "projects" | "profitGap" | "evidence"> | undefined): FindItem[] {
  if (!m) return [];
  const gapOf = (id: string) => m.profitGap?.rows.find((q) => q.id === id || q.code === id);
  const items: FindItem[] = m.projects.map((x) => {
    const r = projectRates(x).ledger, rev = x.actualRevenue + (x.prior?.revenue ?? 0), cost = x.actualCost + (x.prior?.cost ?? 0), ev = m.evidence[`proj-${x.id}`]?.length ?? 0;
    const g = gapOf(x.id);
    return { kind: "프로젝트", title: `${x.id} ${x.name}`, sub: [x.client, x.done ? "완료" : "진행 중"].filter(Boolean).join(" · "),
      hash: !x.leadPending ? `#own/proj-${x.id}` : g?.diff ? `#own/gap-${g.id}` : NO_ROW, ans: `수익률 ${pc1(r)}`, ...(x.leadPending ? { tag: PENDING } : {}),
      detail: [["장부 매출", w(rev)], ["장부 원가", w(cost)], ["이익", w(rev - cost)], ["수익률", pc1(r)], ...(g ? [["인트라넷 이익", w(g.iProfit)], ["장부 − 인트라넷", diffW(g.diff)]] as [string, string][] : []), ["근거 전표", `${ev.toLocaleString("ko-KR")}행`]] };
  });
  // 장부 프로젝트 목록에 없는(장부에 아직 그 코드가 없는) 차이표 줄
  const known = new Set(m.projects.map((x) => x.id));
  for (const g of m.profitGap?.rows ?? []) {
    if (known.has(g.id) || known.has(g.code)) continue;
    items.push({ kind: "프로젝트", title: `${g.code} ${g.name}`, sub: g.approval, hash: g.diff ? `#own/gap-${g.id}` : NO_ROW, ans: `차이 ${diffW(g.diff)}`, ...(g.approval.includes(PENDING) ? { tag: PENDING } : {}),
      detail: [["인트라넷 이익", w(g.iProfit)], ["장부 이익", w(g.bProfit)], ["장부 − 인트라넷", diffW(g.diff)]] });
  }
  return items;
}
