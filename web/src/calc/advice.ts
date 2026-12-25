// 조언: 계산 결과에 규칙을 대어 PC(브라우저) 안에서 만든다. 자료를 밖으로 보내지 않는다.
// 모르는 값(null)은 규칙을 건너뛴다. 0 으로 보지 않는다.
import type { CheckResult } from "./checks";
import { heldBy, heldNames, partFor, type Hold, type JudgeKind } from "./freshness";
import { AR_DAYS } from "./inflow";
import type { Billed } from "./gapclues";
import { tradeKey } from "./keys";
import { cnt, wonT } from "./money";

export type Level = "주의" | "확인" | "참고";
export interface Advice { id: string; level: Level; text: string }

export interface AdviceInput {
  weeks?: { lowest: { date: string; balance: number } | null };
  months?: { lowest: { date: string; balance: number } | null };
  /** 가수금(대표 등) 잔액. 모르면 null. */
  suspense?: number | null;
  receivables?: { tradeCode: string; tradeName: string; open: { date: string | null; amount: number; ageDays: number | null }[] }[];
  /** 행사 뒤 7일이 넘은 것만(calc/unbilled.ts 가 가린다) */
  uninvoiced?: { code: string; name: string; eventDate: string; days: number; /** 미발행의 반대 근거(gapclues.ts billedElsewhere) */ billed?: Billed }[];
  requestsNotInPlan?: { payId: string; partner: string; amount: number }[];
  /** 본인이 확인함으로 내려 위 목록에서 뺀 건수. */
  requestsSeen?: number;
  checks?: CheckResult[];
  /** 판단에 쓰지 않을 자료(freshness.ts). 이 자료에 기대는 판단은 하지 않고 자료마다 「판단 보류」 한 줄만 낸다. */
  holds?: readonly Hold[];
  /** 중복 입력 의심 전표 묶음(dupvouchers.ts). */
  duplicates?: { date: string; amount: number; tradeName: string; vouchers: string[] }[];
  /** 장부에 갚을 돈이 있는데 자금계획에 없는 거래처(unplannedpay.ts). */
  unplannedPayables?: { items: { tradeName: string; gap: number }[]; total: number; seen?: number };
}

export interface AdviceRules {
  /** 지켜야 할 최저 잔액. 본인이 정함. null = 정하지 않음: 0원 아래로 갈 때만 알림. */
  minCash: number | null;
}

const md = (d: string) => `${+d.slice(4, 6)}월 ${+d.slice(6, 8)}일`;
const ORDER: Record<Level, number> = { 주의: 0, 확인: 1, 참고: 2 };

/** 4주 잔액 부족 판단(이 한 곳): 최소 보유현금을 정했으면 그보다 낮을 때, 빈칸이면 0원 아래로 갈 때(사용자 카드 2026-12-17). 조언과 현황 확인표가 함께 쓴다. null = 부족하지 않거나 판단 보류. */
export function cashLowText(low: { date: string; balance: number } | null | undefined, minCash: number | null, holds: readonly Hold[]): string | null {
  if (!low || heldBy("cash-low", holds).length || low.balance >= (minCash ?? 0)) return null;
  const part = partFor("cash-low", holds), note = part.length ? ` ${part.map((h) => h.name).join("·")} 일부가 빠진 값입니다.` : "";
  return minCash === null ? `${md(low.date)} 잔액이 ${wonT(-low.balance)} 모자랍니다.${note}` : `${md(low.date)} 잔액이 ${wonT(low.balance)}으로 기준(${wonT(minCash)})보다 낮아집니다.${note}`;
}

export function advise(inp: AdviceInput, rules: AdviceRules): Advice[] {
  // 미수 확인 = 계산서(장부 매출) 뒤 입금 가정 날(AR_DAYS)을 넘긴 몫.
  const agingDays = AR_DAYS;
  // 이름 끝 글자에 받침이 있으면 「이」, 없으면 「가」(한글이 아니면 「이」).
  const iGa = (s: string) => { const c = s.trim().charCodeAt(s.trim().length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 === 0 ? "가" : "이"; };
  const less = (n: number | undefined, unit: string) => (n ? ` 확인함으로 내린 ${cnt(n)}${unit}은 뺐습니다.` : "");
  const out: Advice[] = [];
  const checkAdvice: Advice[] = [];
  const holds = inp.holds ?? [], can = (k: JudgeKind) => !heldBy(k, holds).length;
  for (const h of holds) out.push({ id: `hold:${h.id}`, level: "주의", text: `판단 보류: ${h.why} 그때까지 이 자료로 하는 판단(${heldNames(h).join("·")})은 하지 않습니다.${h.checks ? ` 이 자료에 기대는 점검 ${cnt(h.checks)}개${h.rows ? `(처리할 것 ${cnt(h.rows)}건)` : ""}도 보류합니다.` : ""}` });

  // 분개장이 오래돼 보류 줄이 있으면 「분개장 최신 여부」 점검은 같은 말이라 따로 내지 않는다.
  for (const c of inp.checks ?? []) if (c.status === "fail" && !(c.id === "freshness" && holds.some((h) => h.id === "book" && h.state === "오래됨"))) checkAdvice.push({ id: `check:${c.id}`, level: "주의", text: `정합성 점검 「${c.title}」${iGa(c.title)} 맞지 않습니다. 관련 숫자를 믿기 전에 먼저 확인하세요.` });

  // 빈칸 = 정하지 않음(사용자 카드 2026-12-17): 최소 보유현금과 견주지 않고, 잔액이 0 아래로 갈 때만 알린다(보고서 「부족」과 같은 기준).
  if (rules.minCash === null) {
    out.push({ id: "min-cash-unset", level: "참고", text: "최소 보유현금을 정하지 않아 잔액이 0원 아래로 갈 때만 알립니다." });
  }
  const cashLow = cashLowText(inp.weeks?.lowest, rules.minCash, holds);
  if (cashLow) out.push({ id: "cash-low", level: "주의", text: cashLow });
  if (rules.minCash !== null) {
    const m = inp.months?.lowest;
    if (can("suspense") && m && inp.suspense && inp.suspense > 0 && m.balance - inp.suspense >= rules.minCash) {
      out.push({ id: "suspense", level: "참고", text: `가수금 ${wonT(inp.suspense)}을 지금 상환해도 6개월 최저 잔액이 ${wonT(m.balance - inp.suspense)}으로 기준 위입니다.` });
    }
  }


  if (can("aging")) for (const t of inp.receivables ?? []) {
    const late = t.open.filter((o) => o.ageDays !== null && o.ageDays > agingDays);
    if (!late.length) continue;
    const sum = late.reduce((s, o) => s + o.amount, 0);
    const oldest = Math.max(...late.map((o) => o.ageDays!));
    out.push({ id: `aging:${tradeKey(t.tradeCode)}`, level: "확인", text: `${t.tradeName} 미수 ${wonT(sum)}이 ${agingDays}일 넘게 남아 있습니다(가장 오래된 것 ${oldest}일).` });
  }

  if (can("invoice")) for (const u of inp.uninvoiced ?? []) {
    out.push({ id: `invoice:${u.code}`, level: "확인", text: `[${u.code}] ${u.name} 행사 뒤 ${u.days}일이 지났는데 장부 매출이 견적보다 적습니다${u.billed?.all ? `. 계산서를 안 낸 것이 아닐 수 있습니다: ${u.billed.text}` : `(계산서 미발행으로 보임).${u.billed ? ` 다만 ${u.billed.text}` : ""}`}` });
  }

  const dups = inp.duplicates ?? [];
  if (can("dup") && dups.length) out.push({ id: "dup", level: "확인", text: `두 번 입력된 것 같은 전표 ${cnt(dups.length)}묶음(${wonT(dups.reduce((s, d) => s + d.amount, 0))}). 가장 큰 것: ${md(dups[0]!.date)} ${dups[0]!.tradeName} ${wonT(dups[0]!.amount)}(전표 ${dups[0]!.vouchers.join("·")}).` });

  const up = inp.unplannedPayables;
  if (can("unplanned-payables") && up && up.items.length) out.push({ id: "unplanned-payables", level: "확인", text: `장부에 미지급 채무가 남았는데 자금계획에 없는 거래처 ${cnt(up.items.length)}곳(${wonT(up.total)}). 4주 전망에 빠져 있습니다. 가장 큰 곳: ${up.items[0]!.tradeName} ${wonT(up.items[0]!.gap)}.${less(up.seen, "곳")}` });

  const rq = inp.requestsNotInPlan ?? [];
  if (can("unplanned-requests") && rq.length) out.push({ id: "unplanned-requests", level: "확인", text: `자금계획에 없는 지급 요청 ${cnt(rq.length)}건(${wonT(rq.reduce((s, r) => s + r.amount, 0))}). 반영할 것만 체크하세요.${less(inp.requestsSeen, "건")}` });

  out.sort((a, b) => ORDER[a.level] - ORDER[b.level]);
  return [...checkAdvice, ...out];
}
