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
//   거래처마다 대변 금액만큼 그날까지 낸 선급금을 닫는다. 어느 선급금을 닫을지는 ① 대변·대체 전표 원가 줄의 프로젝트 코드(그 프로젝트부터)
//   ② 코드가 없으면 금액이 꼭 같은 열린 선급금이 하나뿐일 때 그것 ③ 그 밖엔 오래된 것부터. 거래처별 합계는 늘 맞고, 프로젝트 사이 나눔만 ②·③이 어림이다.
//   증빙이 대체보다 먼저 들어온 원가 줄은 선급금과 잇지 않는다: 같은 금액의 잔금 계산서와 가를 확실한 열쇠가 없다(사용자: 자료 연결은 확실한 키로).
//   그동안(보통 며칠) 같은 지출이 두 번 잡힌다(쓴 금액에 원가+선급금, 그 미지급금의 자금계획 지급도 남음) — 진짜 지급을 지우는 쪽보다 낫다.
//   한계: 작년 초 선급금 잔액은 거래처별로 모른다. 작년 분개장보다 앞서 낸 선급금의 대체가 그 뒤 선급금을 닫으면 쓴 금액을 덜 셀 수 있다.
import { inGroup, isCost } from "./accounts";
import type { JournalLine } from "./journal";
import { tradeKey } from "./keys";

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
}

const vKey = (l: JournalLine) => `${l.date}|${l.voucher}`;
const byDate = (a: JournalLine, b: JournalLine) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.voucher < b.voucher ? -1 : a.voucher > b.voucher ? 1 : 0);

/** lines: 작년 + 올해 분개장. asOf(포함)까지만 본다. */
export function prepayments(lines: JournalLine[], asOf: string): Prepaid {
  const ls = lines.filter((l) => l.date <= asOf);
  const isPre = (l: JournalLine) => inGroup(l.account, "prepayment");
  const items: Prepayment[] = ls.filter((l) => isPre(l) && l.debit > 0).sort(byDate).map((line) => ({ line, left: line.debit }));
  const byVoucher = new Map<string, JournalLine[]>();
  for (const l of ls) (byVoucher.get(vKey(l)) ?? byVoucher.set(vKey(l), []).get(vKey(l))!).push(l);
  const openOf = (c: JournalLine, t: string, code: string | null) =>
    items.filter((p) => p.left >= 1 && p.line.date <= c.date && tradeKey(p.line.tradeCode) === t && (code === null || p.line.projectCode === code));
  const take = (ps: Prepayment[], amt: number) => {
    for (const p of ps) { if (amt < 1) break; const k = Math.min(p.left, amt); p.left -= k; amt -= k; }
    return amt;
  };
  // 대체 전표 원가 줄의 거래처코드는 선급금 거래처와 다를 때가 있어(실제 자료) 거래처로 거르지 않는다 — 닫는 선급금은 어차피 이 거래처 것만.
  for (const c of ls.filter((l) => isPre(l) && l.credit > 0).sort(byDate)) {
    const t = tradeKey(c.tradeCode);
    if (!t) continue;
    let rest = c.credit;
    const hints = c.projectCode ? [{ code: c.projectCode, amt: rest }]
      : (byVoucher.get(vKey(c)) ?? []).filter((l) => l.debit > 0 && l.projectCode && isCost(l.account, l.accountName)).map((l) => ({ code: l.projectCode!, amt: l.debit }));
    for (const h of hints) { const want = Math.min(h.amt, rest); rest -= want - take(openOf(c, t, h.code), want); }
    if (rest < 1) continue;
    const all = openOf(c, t, null), exact = all.filter((p) => Math.abs(p.left - rest) < 1);
    take(exact.length === 1 ? [exact[0]!, ...all.filter((p) => p !== exact[0])] : all, rest);
  }
  for (const p of items) if (p.left < 1) p.left = 0;
  return { items, open: items.filter((p) => p.left > 0) };
}
