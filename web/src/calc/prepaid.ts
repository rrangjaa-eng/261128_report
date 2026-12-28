// 선급금(먼저 낸 대금)을 한 번만 세는 공통 규칙(사용자 2026-12-17 「같은 지출은 어디 있든 한 번만」, 「땜빵 말고 근원부터」).
// 업무 규칙(사용자): 선급금으로 먼저 낸 대금은 증빙이 들어오면 회계원장에서 원가(또는 미지급금)와 대체한다.
// 실제 장부 꼴(2026-12-17 버킷 자료):
//   선급금 전표 = 선급금 차변(프로젝트 코드) + 부가세대급금 차변 + 미지급금 대변. 그 미지급금을 자금계획대로 갚는다.
//   대체 전표 = 원가 차변(프로젝트 코드) + 선급금 대변(프로젝트 코드 없음이 대부분) — 올해 137건 중 134건.
//   가끔(3건) 증빙이 원가·미지급금으로 먼저 들어오고, 며칠 뒤 미지급금 차변 + 선급금 대변으로 대체한다.
// 여기서 정하는 것(쓰는 곳은 모두 이 결과 하나): open = 아직 원가로 대체되지 않은 선급금(남은 몫 left).
//   프로젝트 원가에는 없지만 이미 낸 지출이다 → 지급요청과 잇는 장부 줄 후보(projects.ts), 남은 예산의 쓴 금액(budget.ts).
//   프로젝트 원가·수익률에는 넣지 않는다(장부 원가만).
// 잇는 열쇠: 대체 = 같은 거래처코드의 선급금 대변. 대체 한 번에 선급금 여러 건을 합계로 닫는 일이 흔해(실제 12-17: 거래처 36곳 중 28곳)
//   거래처마다 대변 금액만큼 그날까지 낸 선급금을 닫는다(코드 없는 대변은 코드 없는 선급금만). 어느 선급금을 닫을지는 ① 대변·대체 전표 원가 줄의 프로젝트 코드(그 프로젝트부터)
//   ② 코드가 없으면 금액이 꼭 같은 열린 선급금이 하나뿐일 때 그것 ③ 그 밖엔 오래된 것부터. 거래처별 합계는 늘 맞고, 프로젝트 사이 나눔만 ②·③이 어림이다.
//   증빙이 대체보다 먼저 들어온 원가 줄은 선급금과 잇지 않는다: 같은 금액의 잔금 계산서와 가를 확실한 열쇠가 없다(사용자: 자료 연결은 확실한 키로).
//   그동안(보통 며칠) 같은 지출이 두 번 잡힌다(쓴 금액에 원가+선급금, 그 미지급금의 자금계획 지급도 남음) — 진짜 지급을 지우는 쪽보다 낫다.
//   한계: 받아 둔 앞선 해(재작년·작년) 장부보다 앞선 선급금 잔액은 거래처별로 모른다(전표로 설명 안 되는 금액은 prepaidAsks 가 「판단 못 함」으로 남긴다). 그보다 앞서 낸 선급금의 대체가 그 뒤 선급금을 닫으면 쓴 금액을 덜 셀 수 있다.
//   음수 전표(취소): 같은 거래처·같은 금액의 앞선 전표를 지운 뒤에 맞춘다. 여럿이면 같은 전표 → 같은 프로젝트의 가장 늦은 것 → 가장 늦은 것(오래된 것은 이미 대체됐을 때가 많다). 짝이 없으면 음수 차변은 대체처럼, 음수 대변은 새 선급금처럼 센다.
//   그래서 늘 열린 금액 − 더 대체한 금액(over) = 장부 선급금 증감이다.
import { inGroup, isCost } from "./accounts";
import type { JournalLine, RawRow } from "./journal";
import { ask, seenDone, unsure, watch, type Verdict } from "./judge";
import { tradeKey, voucherKey, groupByVoucher } from "./keys";
import { cnt, wonT } from "./money";
import { openingTradeBalances } from "./openingtrade";
import { daysBetween, toIso } from "./util";

export interface Prepayment {
  /** 선급금 차변 줄. */
  line: JournalLine;
  /** 아직 원가(또는 미지급금)로 대체되지 않은 금액. 0 이면 다 대체됨. */
  left: number;
}
export interface Prepaid {
  items: Prepayment[];
  /** 대체가 덜 된 선급금(프로젝트 원가에 아직 없는 이미 낸 지출). 열린 금액은 left. */
  open: Prepayment[];
  /** 낸 것으로 보이는 선급금보다 더 대체한 금액(거래처별). 더 앞선 해에 낸 것이거나 전표가 어긋난 것이다. */
  over: { tradeCode: string; tradeName: string; amount: number }[];
}

const paidBy = (l: JournalLine) => l.debit - l.credit;   // + = 먼저 낸 것, − = 원가로 대체한 것
const byDate = (a: JournalLine, b: JournalLine) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.voucher < b.voucher ? -1 : a.voucher > b.voucher ? 1 : 0);

/** lines: 재작년(있으면) + 작년 + 올해 분개장. asOf(포함)까지만 본다. */
export function prepayments(lines: JournalLine[], asOf: string): Prepaid {
  const ls = lines.filter((l) => l.date <= asOf);
  const isPre = (l: JournalLine) => inGroup(l.account, "prepayment");
  const pre = ls.filter(isPre).sort(byDate), gone = new Set<JournalLine>();
  for (const n of pre.filter((l) => l.debit < 0 || l.credit < 0)) {
    const side = n.debit < 0 ? "debit" : "credit", t = tradeKey(n.tradeCode);
    const same = pre.filter((l) => !gone.has(l) && l[side] === -n[side] && l.date <= n.date && tradeKey(l.tradeCode) === t).reverse();
    const hit = same.find((l) => voucherKey(l) === voucherKey(n)) ?? same.find((l) => l.projectCode === n.projectCode) ?? same[0];
    if (hit) { gone.add(hit); gone.add(n); }
  }
  const live = pre.filter((l) => !gone.has(l));
  const items: Prepayment[] = live.filter((l) => paidBy(l) > 0).map((line) => ({ line, left: paidBy(line) }));
  const over = new Map<string, Prepaid["over"][number]>();
  const byVoucher = groupByVoucher(ls);
  const openOf = (c: JournalLine, t: string, code: string | null) =>
    items.filter((p) => p.left >= 1 && p.line.date <= c.date && tradeKey(p.line.tradeCode) === t && (code === null || p.line.projectCode === code));
  const take = (ps: Prepayment[], amt: number) => {
    for (const p of ps) { if (amt < 1) break; const k = Math.min(p.left, amt); p.left -= k; amt -= k; }
    return amt;
  };
  // 대체 전표 원가 줄의 거래처코드는 선급금 거래처와 다를 때가 있어(실제 자료) 거래처로 거르지 않는다 — 닫는 선급금은 어차피 이 거래처 것만.
  for (const c of live.filter((l) => paidBy(l) < 0)) {
    const t = tradeKey(c.tradeCode);
    let rest = -paidBy(c);
    const hints = c.projectCode ? [{ code: c.projectCode, amt: rest }]
      : (byVoucher.get(voucherKey(c)) ?? []).filter((l) => l.debit > 0 && l.projectCode && isCost(l.account, l.accountName)).map((l) => ({ code: l.projectCode!, amt: l.debit }));
    for (const h of hints) { const want = Math.min(h.amt, rest); rest -= want - take(openOf(c, t, h.code), want); }
    if (rest < 1) continue;
    const all = openOf(c, t, null), exact = all.filter((p) => Math.abs(p.left - rest) < 1);
    rest = take(exact.length === 1 ? [exact[0]!, ...all.filter((p) => p !== exact[0])] : all, rest);
    if (rest < 1) continue;
    const o = over.get(t) ?? over.set(t, { tradeCode: c.tradeCode, tradeName: c.tradeName, amount: 0 }).get(t)!;
    o.amount += rest;
  }
  for (const p of items) if (p.left < 1) p.left = 0;
  return { items, open: items.filter((p) => p.left > 0), over: [...over.values()] };
}

/** 낸 지 이 날수가 넘도록 원가로 안 바뀌면 묻는다(사용자 카드 2026-12-25 「60일 지나면」). 지난 16일 치 자료에서 60일을 넘긴 것은 하나도 저절로 풀리지 않았다. */
export const PREPAID_DAYS = 60;
/** days = 낸 날부터 장부일까지, end = 그 프로젝트 행사가 끝나는 날(YYYYMMDD, 모르면 null). */
export function judgePrepaid(f: { days: number; code: string | null; end: string | null; asOf: string }): Verdict {
  if (f.days <= PREPAID_DAYS) return watch("prepaid-young", `선급금입니다. 낸 지 ${PREPAID_DAYS}일까지는 증빙이 들어올 시간으로 봅니다.`);
  if (f.end && f.end >= f.asOf) return watch("prepaid-event", `선급금입니다. 행사가 아직 끝나지 않았습니다(${toIso(f.end)}까지).`);
  return ask("prepaid-old", `낸 지 ${cnt(f.days)}일이 지났는데 원가로 바뀌지 않았습니다.${f.code && !f.end ? "\n행사일을 알 수 없어 낸 날로만 셌습니다." : ""}`);
}
export interface PrepaidAsk { key: string; tradeCode: string; tradeName: string; code: string | null; date: string; voucher: string; amount: number; days: number; v: Verdict }
/**
 * 올해 초기이월 선급금 가운데 불러온 앞선 해 전표(prevLines: 작년, 있으면 재작년까지)로 설명되지 않는 몫. 0 이면 다 설명됨, null = 초기이월을 못 받았거나 못 읽어 모름.
 * + = 불러온 분개장보다 앞서 낸 것(작년 분개장이 없으면 이월 전부), − = 아직 이월 전이거나 이월이 전표보다 적음.
 * 장부 잔액 = 열린 금액 − 더 대체한 금액 + 이 몫. 앞선 해 것을 나중에 대체하면 더 대체한 거래처(over)로 나오므로 그만큼은 뺀다.
 */
function carriedLeft(over: Prepaid["over"], openingRows: readonly RawRow[] | null, prevLines: readonly JournalLine[] | null): number | null {
  const isPre = (c: string) => inGroup(c, "prepayment"), op = openingRows && openingTradeBalances(openingRows, isPre);
  if (!op || op.unread) return null;
  const rest = (prevLines ?? []).reduce((a, l) => a - (isPre(l.account) ? paidBy(l) : 0), op.total);
  return rest > 0 ? Math.max(0, rest - over.reduce((a, x) => a + x.amount, 0)) : rest;
}
/** 선급금 대상 전부의 판정: 열린 선급금(같은 전표·거래처·프로젝트는 한 건), 더 대체한 거래처, 전표로 설명되지 않는 이월. seen = 확인함(금액이 그대로인 동안만). */
export function prepaidAsks(pre: Pick<Prepaid, "open" | "over">, asOf: string, endOf: (code: string) => string | null, seen: Readonly<Record<string, { sig?: string }>>, carried: { openingRows: readonly RawRow[] | null; prevLines: readonly JournalLine[] | null }): PrepaidAsk[] {
  const rest = carriedLeft(pre.over, carried.openingRows, carried.prevLines);
  const by = new Map<string, Omit<PrepaidAsk, "v">>();
  for (const { line: l, left } of pre.open) {
    const key = `prepaid:${voucherKey(l)}:${tradeKey(l.tradeCode)}:${l.projectCode ?? ""}`;
    const x = by.get(key) ?? by.set(key, { key, tradeCode: l.tradeCode, tradeName: l.tradeName, code: l.projectCode, date: l.date, voucher: l.voucher, amount: 0, days: daysBetween(l.date, asOf) }).get(key)!;
    x.amount += left;
  }
  return [
    ...[...by.values()].map((x) => ({ ...x, v: seenDone(judgePrepaid({ days: x.days, code: x.code, end: x.code ? endOf(x.code) : null, asOf }), seen[x.key]?.sig === String(Math.round(x.amount))) })),
    ...pre.over.map((o) => ({ key: `prepaid-over:${tradeKey(o.tradeCode)}`, tradeCode: o.tradeCode, tradeName: o.tradeName, code: null, date: "", voucher: "", amount: o.amount, days: 0,
      v: unsure("prepaid-over", `낸 선급금보다 ${wonT(o.amount)} 더 원가로 바꿨습니다. 더 앞선 해에 낸 것인지, 전표가 어긋난 것인지 이 자료로는 알 수 없습니다.`) })),
    ...(rest !== null && Math.abs(rest) < 1 ? [] : [{ key: "prepaid-carried", tradeCode: "", tradeName: "작년에서 넘어온 선급금", code: null, date: "", voucher: "", amount: Math.abs(rest ?? 0), days: 0,
      v: unsure("prepaid-carried", rest === null ? "초기이월을 받지 못했거나 금액을 읽지 못해 작년에서 넘어온 선급금이 남았는지 알 수 없습니다."
        : `초기이월의 선급금이 앞선 해 전표로 센 것보다 ${wonT(Math.abs(rest))} ${rest > 0 ? "많습니다. 더 앞선 해에 낸 것이면 어느 거래처 것인지 이 자료로는 알 수 없습니다." : "적습니다. 아직 이월 전이거나 이월 금액이 전표와 다릅니다."}`) }]),
  ];
}
