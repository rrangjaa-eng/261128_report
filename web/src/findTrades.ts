// 위 찾기 목록의 거래처 줄. 답은 눌러 가는 표와 같은 금액이어야 한다(사용자 선택 2026-12-02 「찾기에서 바로 답」).
// 거래처 표(#own/cl-…)로 가는 매출처는 그 표의 줄(기준일까지, 미수·미지급과 같은 날), 나머지는 매출·매입 표의 줄.
import type { FindItem } from "./shell";
import type { ReportModel } from "./report/model";
import { wonT } from "./calc/money";
import { NO_TRADE } from "./calc/keys";

export function tradeFindItems(m: Pick<ReportModel, "trades" | "clients"> | undefined): FindItem[] {
  if (!m) return [];
  const month = m.trades.monthLabel;
  const named = (t: { client: string }) => !!t.client && t.client !== NO_TRADE;
  const sales = m.trades.sales.filter(named).map((t): FindItem => {
    // 거래처 탭과 같은 줄(코드로 이은 것)이 있으면 미수·다음 입금·미지급까지. 없으면 이름으로 미수를 다시 셈하지 않는다(코드로만 잇기, 코덱스 검토 화면 틀 M15).
    const c = m.clients?.find((q) => q.id === t.id), year = c ? c.sales : t.ytd;
    return { kind: "거래처", title: t.client, sub: "매출처", hash: c ? `#own/cl-${t.id}` : `#own/sale-${t.id}`, ans: `올해 매출 ${wonT(year)}`,
      detail: [["올해 매출", wonT(year)], [`${month} 매출`, wonT(t.month)], ...(c ? [["미수", c.ar ? wonT(c.ar) : "없음"], ["약속일 지난 미수", c.arLate ? wonT(c.arLate) : "없음"],
        ["다음 입금 예정", c.nextIn ? `${c.nextIn.date.slice(5).replace("-", "/")} · ${wonT(c.nextIn.amount)}` : "없음"], ["미지급", c.ap ? wonT(c.ap) : "없음"]] as [string, string][] : [])] };
  });
  const purchases = m.trades.purchases.filter(named).map((t): FindItem => ({ kind: "거래처", title: t.client, sub: "매입처", hash: `#own/buy-${t.id}`, ans: `올해 매입 ${wonT(t.ytd)}`,
    detail: [["올해 매입", wonT(t.ytd)], [`${month} 매입`, wonT(t.month)]] }));
  return [...sales, ...purchases];
}
