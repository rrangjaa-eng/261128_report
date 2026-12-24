// 지급 요청이 실제로 나가기까지 걸린 날: 지급요청일이 없는 요청의 예상 지급일에 쓴다.
// 실제 자료(2026-11-30): 지급요청일 없는 요청은 등록일 뒤 중앙값 64일에 나갔다. '다음 금요일' 가정의 오차 57.3일 → 파트너별 중앙값 33.2일.
// 잇는 키는 확실한 것만: 요청 ↔ 장부 원가 줄 = 프로젝트 코드 + 금액(projects.ts matched). 그 원가 전표의 외상매입금·미지급금·미지급비용 대변을
// 그 거래처코드의 지급(차변)과 짝지어(settleTrade), 다 지워진 날을 지급일로 본다. 전표에 예금 대변이 바로 있으면 그 전표일.
// 파트너별 습관은 인트라넷 파트너 칸 글자가 똑같은 요청끼리만 묶는다(인트라넷 안의 같은 값, 장부 거래처와 이름으로 잇지 않음).
import { inAny, inGroup, isCost, PAYABLES } from "./accounts";
import type { JournalLine, RawRow } from "./journal";
import { tradeKey, voucherKey, addVoucherLine, paidOriginDate } from "./keys";
import { daysBetween, lineId, median } from "./util";
import { openingTradeBalances } from "./openingtrade";

export interface PayTiming { byPartner: Map<string, { days: number; count: number }>; company: { days: number; count: number } | null }
export interface MatchedRequest { payId: string; partner: string; reg: string | null; line: JournalLine }

const isLiab = (l: JournalLine) => inAny(l.account, PAYABLES);

/** 거래처별 시작 잔액(외상매입금·미지급금·미지급비용, 대변 쪽 양수): 줄 첫날 앞에 이미 있던 몫. 초기이월에서. */
export type LiabStart = ReadonlyMap<string, number>;
/** openingRows: 올해 초기이월, prevLines: 작년 분개장(있으면 줄이 작년 초부터라, 작년 증감을 빼서 작년 초 잔액으로 거꾸로 구한다).
 *  초기이월이 없거나(아직 이월 전 포함) 거래처를 모르는 미지급이 섞여 있으면 null(모름). */
export function liabStartOf(openingRows: RawRow[] | null, prevLines: readonly JournalLine[] | null = null): Map<string, number> | null {
  if (!openingRows) return null;
  const op = openingTradeBalances(openingRows, (code) => inAny(code, PAYABLES));
  if (Math.abs(op.unknown) > 0.5) return null;
  const out = new Map([...op.byTrade].map(([t, x]) => [t, -x.bal + 0]));
  for (const l of prevLines ?? []) { const t = tradeKey(l.tradeCode); if (t && isLiab(l)) out.set(t, (out.get(t) ?? 0) - l.credit + l.debit); }
  if (!op.byTrade.size && [...out.values()].some((v) => Math.abs(v) > 0.5)) return null;   // 작년 미지급이 남았는데 올해 초기이월이 0원뿐 = 아직 이월 전
  return out;
}

/** 세운 줄이면 date = 마지막으로 낸 날(아직이면 ""), 지급이면 date = 낸 날(취소·언제 냈는지 모르면 ""). */
interface Open { id: string; date: string; left: number }
const EPS = 1e-6;
const sum = (xs: readonly { left: number }[]) => xs.reduce((a, x) => a + x.left, 0);
/**
 * 거래처 하나의 세운 미지급(대변) ↔ 지급(차변) 짝. 확실한 것부터:
 * ① 지급 적요에 원전표 날짜가 있으면 그 날짜·같은 금액 줄(다른 지급이 먼저 지우지 않게 맨 먼저). 나머지는 하루씩
 * ② 취소(음수 대변)는 같은 금액의 세운 줄을 없애고, 되돌린 지급(음수 차변)은 다시 낼 것으로 본다
 * ③ 그날 세운 합계 = 그날 지급 합계면 그날 것(더 오래된 같은 금액 줄이 있으면 아님) ④ 나머지는 먼저 생긴 것부터.
 * 지급이 세운 전표보다 먼저 들어왔으면(장부가 늦게 세움) 남겨 두었다가 뒤에 세운 줄을 지운다. 버리면 그 줄이 끝까지 남아 뒤 건이 모두 밀린다.
 * start: 줄 첫날 앞 미지급. 모르면(null) 남는 지급이 그 옛 미지급을 갚은 것일 수 있어 뒤로 넘기지 않는다.
 */
function settleTrade(ls: readonly JournalLine[], start: number | null, paidOn: Map<string, string>): void {
  let open: Open[] = [], ahead: Open[] = [];
  if (start !== null && start > EPS) open.push({ id: "", date: "", left: start });   // 시작 잔액: 지워져도 지급일로 남기지 않는다(그 전표는 이 줄들에 없음)
  if (start !== null && start < -EPS) ahead.push({ id: "", date: "", left: -start });   // 줄 첫날 앞에 더 낸 것: 언제 냈는지 모름
  const settle = (q: Open) => { q.left = 0; if (q.id && q.date) paidOn.set(q.id, q.date); };
  const use = (pays: Open[], owed: Open[]) => {
    for (const p of pays) for (const q of owed) {
      if (p.left <= EPS) break;
      if (q.left <= EPS) continue;
      const x = Math.min(p.left, q.left);
      p.left -= x; q.left -= x;
      if (p.date) q.date = p.date;
      if (q.left <= EPS) settle(q);
    }
  };
  const done = new Set<JournalLine>(), owedOn = new Map<string, JournalLine[]>();
  const owedKey = (date: string, amt: number) => `${date}|${Math.round(amt * 100)}`;
  for (const l of ls) if (l.credit > 0) { const k = owedKey(l.date, l.credit); (owedOn.get(k) ?? owedOn.set(k, []).get(k)!).push(l); }
  for (const p of ls) {
    const from = p.debit > 0 && paidOriginDate(p.remark);
    const q = from && owedOn.get(owedKey(from, p.debit))?.shift();
    if (q) { done.add(p).add(q); paidOn.set(lineId(q), p.date); }
  }
  const byDay = new Map<string, JournalLine[]>();
  for (const l of ls) if (!done.has(l)) (byDay.get(l.date) ?? byDay.set(l.date, []).get(l.date)!).push(l);
  for (const [date, day] of [...byDay].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const older = open.slice(), today = day.filter((l) => l.credit > 0).map((l) => ({ id: lineId(l), date: "", left: l.credit }));
    for (const l of day) if (l.debit < 0) today.push({ id: "", date: "", left: -l.debit });   // 지급을 되돌림: 다시 낼 것
    open.push(...today);
    const pays: Open[] = [];
    for (const l of day) {
      if (l.credit < 0) {
        const hit = open.filter((q) => Math.abs(q.left + l.credit) <= EPS).at(-1);
        if (hit) settle(hit); else pays.push({ id: "", date: "", left: -l.credit });   // 일부만 취소·이미 낸 것의 취소: 남은 것에서 뺀다(낸 날로 세지 않게 날짜 없이)
      }
      if (l.debit > 0) pays.push({ id: "", date, left: l.debit });
    }
    const total = sum(pays), same = (o: Open) => o.left > EPS && (Math.abs(o.left - total) <= EPS || pays.some((p) => Math.abs(o.left - p.left) <= EPS));
    if (total > EPS && Math.abs(total - sum(today)) <= EPS && !older.some(same)) use(pays, today);
    use([...ahead, ...pays], open);
    open = open.filter((o) => o.left > EPS);
    ahead = start === null ? [] : [...ahead, ...pays].filter((p) => p.left > EPS);
  }
}

/** lines: 작년 + 올해 분개장(장부일까지). start: 줄 첫날 앞 거래처별 미지급(있으면 먼저 지운다, 연도 넘어갈 때 점검 19번). */
interface PaidIndex { vouchers: Map<string, JournalLine[]>; paidOn: Map<string, string> }
// 같은 줄 배열·같은 시작 잔액이면 한 번만 계산(지급 요청 습관·원가 지급 습관이 함께 씀).
const paidMemo = new WeakMap<readonly JournalLine[], { start: LiabStart | null; idx: PaidIndex }>();
function paidIndex(lines: readonly JournalLine[], start: LiabStart | null = null): PaidIndex {
  const hit = paidMemo.get(lines);
  if (hit && hit.start === start) return hit.idx;
  const vouchers = new Map<string, JournalLine[]>();
  const byTrade = new Map<string, JournalLine[]>();
  for (const l of lines) {
    addVoucherLine(vouchers, l);
    const t = tradeKey(l.tradeCode);
    if (t && isLiab(l)) (byTrade.get(t) ?? byTrade.set(t, []).get(t)!).push(l);
  }
  // 거래처별: 세운 줄(대변) → 다 갚은 날
  const paidOn = new Map<string, string>();
  for (const [t, ls] of byTrade) {
    settleTrade(ls, start ? start.get(t) ?? 0 : null, paidOn);
  }
  const out = { vouchers, paidOn };
  paidMemo.set(lines, { start, idx: out });
  return out;
}

/** 전표 vls 의 원가가 실제로 나간 날: 예금 대변이 같은 전표에 있으면 그날, 아니면 세운 미지급이 다 지워진 날. 모르면 undefined. */
function paidDate(vls: JournalLine[], date: string, paidOn: Map<string, string>, t?: string): string | undefined {
  if (vls.some((l) => inGroup(l.account, "cash") && l.credit > 0)) return date;
  const liab = vls.filter((l) => l.credit > 0 && isLiab(l) && (!t || tradeKey(l.tradeCode) === t));
  const ds = liab.map((l) => paidOn.get(lineId(l)));
  return liab.length && ds.every((d): d is string => !!d) ? ds.sort().at(-1) : undefined;
}

export function requestPayTiming(matched: MatchedRequest[], lines: JournalLine[], start: LiabStart | null = null): PayTiming {
  const { vouchers, paidOn } = paidIndex(lines, start);
  const samples = new Map<string, number[]>(), all: number[] = [];
  for (const m of matched) {
    if (!m.reg) continue;
    const vls = vouchers.get(voucherKey(m.line)) ?? [];
    const paid = paidDate(vls, m.line.date, paidOn, tradeKey(m.line.tradeCode) || undefined);
    if (!paid) continue;
    const d = daysBetween(m.reg, paid);
    if (d < 0) continue;
    all.push(d);
    if (m.partner) (samples.get(m.partner) ?? samples.set(m.partner, []).get(m.partner)!).push(d);
  }
  const byPartner = new Map<string, { days: number; count: number }>();
  for (const [p, xs] of samples) if (xs.length >= 2) byPartner.set(p, { days: median(xs)!, count: xs.length });
  return { byPartner, company: all.length >= 5 ? { days: median(all)!, count: all.length } : null };
}

// ── 프로젝트 원가가 행사 달 뒤 몇 달에 나가는지(사용자 2026-12-05 「실제 습관에 맞춤」) ──
// 실제 자료(2026-12-05 되짚기, 3~10월 말 기준): 「행사 다음 달」에 실제로 나간 원가는 15%뿐. 금액 가중 중앙값(2달)으로 두면
// 원가 줄마다 예상 달과 실제 달의 차이가 1.51달 → 1.23달. 달마다 비율로 나누면 오히려 1.69달이라 한 날로 둔다.
// 2026-12-24 지급 짝을 바로잡은 뒤 실제 자료의 중앙값은 1달과 2달의 경계(1달까지 누적 약 50%)라, 전표가 더 들어오면 1과 2 사이에서 바뀔 수 있다.
export const COST_LAG_MIN = 20;
const COST_LAG_MATURE = 4;   // 행사 뒤 이만큼 지난 프로젝트만(아직 덜 낸 몫이 섞여 중앙값이 낮게 쏠리지 않게. 습관 중앙값이 2달이라 그 두 배)
export interface CostPayLag { months: number; count: number }
/** 원가 전표가 실제로 나간 날. requestPayTiming 과 달리 미지급금을 세운 전표면 수수료 같은 예금 대변이 섞여도 미지급금이 지워진 날로 본다. */
function costPaidDate(vls: JournalLine[], date: string, paidOn: Map<string, string>): string | undefined {
  if (vls.some((l) => l.credit > 0 && isLiab(l))) return paidDate(vls.filter((l) => !inGroup(l.account, "cash")), date, paidOn);
  return paidDate(vls, date, paidOn);
}
/** lines: 작년 + 올해 분개장(장부일까지). eventOf: 인트라넷 프로젝트 코드 → 행사일. 표본이 COST_LAG_MIN 보다 적으면 null.
 *  한 전표에 프로젝트가 여럿이면 프로젝트마다 제 행사 달로 센다. 무게가 반반으로 갈리면 짧은 쪽(달 수 무게 중앙값이라 건수 중앙값 calc/util median 과 다른 셈). */
export function costPayLag(lines: readonly JournalLine[], eventOf: Map<string, string>, asOf: string, start: LiabStart | null = null): CostPayLag | null {
  const { vouchers, paidOn } = paidIndex(lines, start);
  const mo = (d: string) => +d.slice(0, 4) * 12 + +d.slice(4, 6);
  const xs: { k: number; w: number }[] = [];
  for (const vls of vouchers.values()) {
    const byProj = new Map<string, number>();
    for (const l of vls) if (l.debit > 0 && isCost(l.account) && l.projectCode && eventOf.has(l.projectCode)) byProj.set(l.projectCode, (byProj.get(l.projectCode) ?? 0) + l.debit);
    if (!byProj.size) continue;
    const paid = costPaidDate(vls, vls[0]!.date, paidOn);
    if (!paid || paid > asOf) continue;
    for (const [pc, w] of byProj) {
      const ev = eventOf.get(pc)!;
      if (mo(ev) > mo(asOf) - COST_LAG_MATURE) continue;
      xs.push({ k: Math.max(0, mo(paid) - mo(ev)), w });
    }
  }
  if (xs.length < COST_LAG_MIN) return null;
  xs.sort((a, b) => a.k - b.k);
  const half = xs.reduce((a, x) => a + x.w, 0) / 2;
  let acc = 0;
  const med = xs.find((x) => (acc += x.w) >= half)!;
  return { months: Math.max(1, med.k), count: xs.length };
}
