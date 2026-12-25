// 같은 건이 한 표에 두 번 나오는지 자동 점검. 표마다 줄을 가리키는 열쇠(id·코드·달)가 하나씩이어야 한다.
// 걸리면 본인 확인표 정합성 점검에 '어긋남'으로 보이고, 테스트도 이 함수로 모든 보고 표를 본다.
import type { Check, ReportModel } from "./model";

/** 표 이름 → 겹친 열쇠들. 겹친 게 없으면 빈 목록. */
export function repeatedKeys(m: ReportModel): { table: string; keys: string[] }[] {
  const lists: [string, string[]][] = [
    ["이번 금요일 출금 + 자금계획에 없는 요청", [...m.payouts.map((x) => x.id), ...m.unplannedRequests.map((x) => x.id)]],
    ["연체 외상매출금", m.overdue.map((x) => x.id)],
    ["계산서 낼 것", [...m.monthSales.invoicesDue, ...(m.monthSales.invoicesOther ?? [])].map((x) => x.id)],
    ["예상 금액", m.fourWeeks.expected.map((x) => x.id)],
    ["4주 날마다 자금계획", m.fourWeeks.flows.map((x) => x.date)],
    ["계좌 잔액", m.accounts.map((x) => x.id)],
    ["프로젝트", m.projects.map((x) => x.id)],
    ["팀", m.teams.map((x) => x.id)],
    ["거래처별 매출", m.trades.sales.map((x) => x.id)],
    ["거래처별 매입", m.trades.purchases.map((x) => x.id)],
    ["비용 계정별", m.costAccounts.map((x) => x.code)],
    ["지난달 입금", m.lastMonth.inItems.map((x) => x.label)],
    ["지난달 출금", m.lastMonth.outItems.map((x) => x.label)],
    ["올해 달마다 자금", m.yearMonths.map((x) => x.month)],
    ["앞으로 6개월", m.sixMonths.map((x) => x.month)],
    ["내년 상반기", m.nextYear.map((x) => x.month)],
    ["달마다 손익", m.plMonths.map((x) => x.month)],
  ];
  const out: { table: string; keys: string[] }[] = [];
  for (const [table, ks] of lists) {
    const seen = new Set<string>(), dup = new Set<string>();
    for (const k of ks) (seen.has(k) ? dup : seen).add(k);
    if (dup.size) out.push({ table, keys: [...dup] });
  }
  return out;
}

export function repeatsCheck(m: ReportModel): Check {
  const r = repeatedKeys(m);
  return r.length
    ? { status: "fail", title: "같은 건 두 번 · 표마다", detail: r.map((x) => `${x.table}: ${x.keys.slice(0, 3).join(", ")}${x.keys.length > 3 ? ` 외 ${x.keys.length - 3}` : ""}`).join(" / ") }
    : { status: "ok", title: "같은 건 두 번 · 표마다", detail: "모든 표에서 한 건이 한 줄입니다." };
}
