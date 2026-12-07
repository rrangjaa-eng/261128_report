// 장부에 갚을 돈(외상매입금·미지급금 잔액)이 있는데 자금계획에 그 거래처 지급이 없거나 모자란 곳(예전 프로그램 debts.py).
// 거래처코드로만 맞춘다. 전망에는 더하지 않는다(4주 나갈 돈은 자금계획만, 사용자 결정) — 목록으로만 보여 자금계획에 넣을지 본인이 정한다.
// 자금계획 지급은 아직 안 낸 줄(장부에서 이미 낸 것으로 확인된 줄은 뺌)만 센다.
// 매달 꼭 나갈 돈(recurring.ts)으로 이미 예상 출금에 든 거래처는 뺀다(카드 대금 등, 두 번 알리지 않게).
import type { PlanItem } from "./cashflow";
import type { CheckResult } from "./checks";
import { tradeKey } from "./keys";

export interface UnplannedPayable { tradeCode: string; tradeName: string; balance: number; planned: number; gap: number }

export function payablesNotInPlan(
  payables: { tradeCode: string; tradeName: string; balance: number }[],
  plan: PlanItem[], settledPlanIds: Set<string> | string[], skipTrades: Set<string> = new Set(),
): { items: UnplannedPayable[]; total: number; check: CheckResult } {
  const settled = settledPlanIds instanceof Set ? settledPlanIds : new Set(settledPlanIds);
  const planned = new Map<string, number>();
  for (const p of plan) {
    if (p.direction !== "out" || settled.has(p.id)) continue;
    const k = tradeKey(p.tradeCode);
    if (k) planned.set(k, (planned.get(k) ?? 0) + p.amount);
  }
  const items: UnplannedPayable[] = [];
  for (const t of payables) {
    // 장부 잔액은 코드가 없으면 이름을 열쇠로 쓰므로(receivables.ts payables) 숫자 거래처코드만 본다.
    const k = /^\d+$/.test(t.tradeCode.trim()) ? tradeKey(t.tradeCode) : "";
    if (!k || skipTrades.has(k) || t.balance <= 0) continue;
    const pl = planned.get(k) ?? 0;
    const gap = t.balance - pl;
    if (gap > 0.5) items.push({ tradeCode: t.tradeCode, tradeName: t.tradeName, balance: t.balance, planned: pl, gap });
  }
  items.sort((a, b) => b.gap - a.gap);
  const total = items.reduce((s, x) => s + x.gap, 0);
  const won = (n: number) => (Math.round(n) || 0).toLocaleString("ko-KR");
  const check: CheckResult = {
    id: "payables-not-in-plan", title: "장부의 미지급 채무 · 자금계획에 없음",
    ...(items.length ? { brief: `자금계획 지급이 없거나 모자란 거래처 ${items.length}곳 · ${won(total)}원\n4주 전망에는 들어 있지 않습니다(프로젝트 남은 예산과 겹칠 수 있음).` } : {}),
    status: items.length ? "unknown" : "ok",
    detail: items.length
      ? `외상매입금·미지급금이 남았는데 자금계획 지급이 없거나 모자란 거래처 ${items.length}곳, ${won(total)}원: ${items.slice(0, 3).map((x) => `${x.tradeName || x.tradeCode} ${won(x.gap)}원`).join(", ")}${items.length > 3 ? ` 외 ${items.length - 3}곳` : ""}. 4주 전망에는 들어 있지 않습니다(프로젝트 남은 예산 예상 출금과 겹칠 수 있음).`
      : "장부에 남은 미지급 채무는 모두 자금계획에 지급이 잡혀 있습니다(거래처코드 기준).",
  };
  return { items, total, check };
}
