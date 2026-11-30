// 지급 요청이 실제로 나가기까지 걸린 날: 지급요청일이 없는 요청의 예상 지급일에 쓴다.
// 실제 자료(2026-11-30): 지급요청일 없는 요청은 등록일 뒤 중앙값 64일에 나갔다. '다음 금요일' 가정의 오차 57.3일 → 파트너별 중앙값 33.2일.
// 잇는 키는 확실한 것만: 요청 ↔ 장부 원가 줄 = 프로젝트 코드 + 금액(projects.ts matched). 그 원가 전표의 외상매입금·미지급금·미지급비용 대변을
// 그 거래처코드의 지급(차변)으로 먼저 생긴 것부터 지워, 다 지워진 날을 지급일로 본다. 전표에 예금 대변이 바로 있으면 그 전표일.
// 파트너별 습관은 인트라넷 파트너 칸 글자가 똑같은 요청끼리만 묶는다(인트라넷 안의 같은 값, 장부 거래처와 이름으로 잇지 않음).
import { groupOf, inGroup } from "./accounts";
import type { JournalLine } from "./journal";
import { tradeKey, voucherKey } from "./keys";
import { daysBetween, lineId } from "./util";

export interface PayTiming { byPartner: Map<string, { days: number; count: number }>; company: { days: number; count: number } | null }
export interface MatchedRequest { payId: string; partner: string; reg: string | null; line: JournalLine }

const isLiab = (l: JournalLine) => inGroup(l.account, "payable") || inGroup(l.account, "accrued") || groupOf(l.account) === "262";
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)]!; };

/** lines: 작년 + 올해 분개장(장부일까지). */
export function requestPayTiming(matched: MatchedRequest[], lines: JournalLine[]): PayTiming {
  const vouchers = new Map<string, JournalLine[]>();
  const byTrade = new Map<string, JournalLine[]>();
  for (const l of lines) {
    const k = voucherKey(l);
    (vouchers.get(k) ?? vouchers.set(k, []).get(k)!).push(l);
    const t = tradeKey(l.tradeCode);
    if (t && isLiab(l)) (byTrade.get(t) ?? byTrade.set(t, []).get(t)!).push(l);
  }
  // 거래처별: 세운 줄(대변) → 다 갚은 날
  const paidOn = new Map<string, string>();
  for (const ls of byTrade.values()) {
    const sorted = [...ls].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (b.credit > 0 ? 1 : 0) - (a.credit > 0 ? 1 : 0)));
    const queue: { id: string; left: number }[] = [];
    for (const l of sorted) {
      if (l.credit > 0) queue.push({ id: lineId(l), left: l.credit });
      let pay = Math.max(l.debit, 0);
      while (pay > 1e-6 && queue.length) {
        const q = queue[0]!, use = Math.min(q.left, pay);
        q.left -= use; pay -= use;
        if (q.left <= 1e-6) { queue.shift(); paidOn.set(q.id, l.date); }
      }
    }
  }
  const samples = new Map<string, number[]>(), all: number[] = [];
  for (const m of matched) {
    if (!m.reg) continue;
    const vls = vouchers.get(voucherKey(m.line)) ?? [];
    const t = tradeKey(m.line.tradeCode);
    let paid: string | undefined;
    if (vls.some((l) => inGroup(l.account, "cash") && l.credit > 0)) paid = m.line.date;
    else {
      const liab = vls.filter((l) => l.credit > 0 && isLiab(l) && (!t || tradeKey(l.tradeCode) === t));
      const ds = liab.map((l) => paidOn.get(lineId(l)));
      if (liab.length && ds.every((d): d is string => !!d)) paid = ds.sort().at(-1);
    }
    if (!paid) continue;
    const d = daysBetween(m.reg, paid);
    if (d < 0) continue;
    all.push(d);
    if (m.partner) (samples.get(m.partner) ?? samples.set(m.partner, []).get(m.partner)!).push(d);
  }
  const byPartner = new Map<string, { days: number; count: number }>();
  for (const [p, xs] of samples) if (xs.length >= 2) byPartner.set(p, { days: median(xs), count: xs.length });
  return { byPartner, company: all.length >= 5 ? { days: median(all), count: all.length } : null };
}
