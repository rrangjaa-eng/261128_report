// 위 찾기 목록의 핵심 숫자 줄(2026-12-04 제안서 13번): 법인세 예상·현재 잔액·이번 금요일 출금.
// 새 계산은 하지 않는다. 결산 모델과 자금 현황이 쓰는 projection 값을 옮겨 적기만 한다.
import type { FindItem } from "./shell";
import { wonT } from "./calc/money";

export interface FigureIn {
  tax: { nowPretax: number; yearPretax: number; nowPay: number | null; yearPay: number | null } | null;
  cash: { opening: number; payDate: string; payTotal: number; low: { date: string; balance: number }; payNote?: string } | null;
}

const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;

export function figureFindItems(x: FigureIn): FindItem[] {
  const out: FindItem[] = [];
  const t = x.tax;
  if (t) out.push({ kind: "숫자", title: "법인세 예상", sub: "결산·세금", hash: "#closing/tax", ans: `연말 추정 추가 납부 ${wonT(t.yearPay, "미확인")}`,
    detail: [["세전이익(지금까지)", wonT(t.nowPretax)], ["세전이익(연말 추정)", wonT(t.yearPretax)], ["추가 납부(지금까지)", wonT(t.nowPay, "미확인")], ["추가 납부(연말 추정)", wonT(t.yearPay, "미확인")]] });
  const c = x.cash;
  if (c) {
    out.push({ kind: "숫자", title: "현재 잔액", sub: "자금 현황 · 계좌 잔액", hash: "#money/cash", ans: wonT(c.opening),
      detail: [["지금 잔액", wonT(c.opening)], ["가장 적은 날(확정)", `${md(c.low.date)} · ${wonT(c.low.balance)}`]] });
    out.push({ kind: "숫자", title: "이번 금요일 출금", sub: "자금 현황 · 지급 예정액", hash: "#own/pay", ans: `${md(c.payDate)} · ${wonT(c.payTotal)}${c.payNote ?? ""}`,
      detail: [["날짜", md(c.payDate)], ["출금 예정 합계", `${wonT(c.payTotal)}${c.payNote ?? ""}`]] });
  }
  return out;
}
