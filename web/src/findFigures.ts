// 위 찾기 목록의 핵심 숫자 줄(2026-12-04 제안서 13번): 법인세 예상·현재 잔액·이번 금요일 출금.
// 새 계산은 하지 않는다. 결산 모델과 자금 현황이 쓰는 projection 값을 옮겨 적기만 한다.
import type { FindItem } from "./shell";

export interface FigureIn {
  tax: { nowPretax: number; yearPretax: number; nowPay: number | null; yearPay: number | null } | null;
  cash: { opening: number; payDate: string; payTotal: number; low: { date: string; balance: number } } | null;
}

const w = (n: number) => `${(Math.round(n) || 0).toLocaleString("ko-KR").replace(/^-/, "−")}원`;
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const pay = (n: number | null) => (n == null ? "미확인" : w(n));

export function figureFindItems(x: FigureIn): FindItem[] {
  const out: FindItem[] = [];
  const t = x.tax;
  if (t) out.push({ kind: "숫자", title: "법인세 예상", sub: "결산·세금", hash: "#closing/tax", ans: `연말 추정 추가 납부 ${pay(t.yearPay)}`,
    detail: [["세전이익(지금까지)", w(t.nowPretax)], ["세전이익(연말 추정)", w(t.yearPretax)], ["추가 납부(지금까지)", pay(t.nowPay)], ["추가 납부(연말 추정)", pay(t.yearPay)]] });
  const c = x.cash;
  if (c) {
    out.push({ kind: "숫자", title: "현재 잔액", sub: "자금 현황 · 계좌 잔액", hash: "#money/cash", ans: w(c.opening),
      detail: [["지금 잔액", w(c.opening)], ["가장 적은 날(확정)", `${md(c.low.date)} · ${w(c.low.balance)}`]] });
    out.push({ kind: "숫자", title: "이번 금요일 출금", sub: "자금 현황 · 지급 예정액", hash: "#own/pay", ans: `${md(c.payDate)} · ${w(c.payTotal)}`,
      detail: [["날짜", md(c.payDate)], ["출금 예정 합계", w(c.payTotal)]] });
  }
  return out;
}
