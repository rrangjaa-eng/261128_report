// 입금 습관: 거래처마다 매출 뒤 실제로 며칠 만에 돈을 받았나(예전 프로그램 insights 9).
// 다 받은 매출(receivables.ts settled: 먼저 난 매출부터 들어온 돈으로 지움)만 센다. 거래처는 거래처코드로만 묶는다.
// 전망(inflow.ts)은 자금계획에 없는 미수의 예상 입금일을 이 습관으로 잡는다(2026-11-30부터, 거래처 기록 2건 이상일 때). 이 점검은 60일 가정과 얼마나 달랐는지 보여 준다.
import { AR_DAYS } from "./inflow";
import type { TradeReceivable } from "./receivables";
import { evIso, type CheckResult } from "./checks";
import { hasTradeCode } from "./keys";
import { cnt } from "./money";

export interface CollectionHabit {
  tradeCode: string; tradeName: string;
  /** 다 받은 매출 건수·금액 */
  count: number; amount: number;
  /** 금액으로 가중한 평균 걸린 날 */
  avgDays: number;
  maxDays: number;
}

const EPS = 1e-6;
/** 다 받은 건 묶음의 건수·금액·금액 가중 평균 걸린 날(반올림)·가장 늦은 날. 입금까지 걸린 날은 모두 이 한 셈(회수 습관·회수 성적표·회사 평균). */
export function settledStats(xs: readonly { days: number; amount: number }[]): { count: number; amount: number; avgDays: number | null; maxDays: number | null } {
  const amount = xs.reduce((s, x) => s + x.amount, 0);
  return { count: xs.length, amount, avgDays: amount > EPS ? Math.round(xs.reduce((s, x) => s + x.days * x.amount, 0) / amount) : null,
    maxDays: xs.length ? Math.max(...xs.map((x) => x.days)) : null };
}

/**
 * from(YYYYMMDD) 이후에 다 받은 것만. assumedDays: 지금 전망에 쓰는 가정(매출일 + N일).
 * companyDays = 센 거래처의 모든 다 받은 건을 한꺼번에 금액 가중(자금 전망·신용평가 회수일이 이 값을 쓴다).
 */
export function collectionHabits(trades: TradeReceivable[], from: string, assumedDays = AR_DAYS): { habits: CollectionHabit[]; companyDays: number | null; check: CheckResult } {
  const habits: CollectionHabit[] = [], every: { days: number; amount: number }[] = [];
  for (const t of trades) {
    if (!hasTradeCode(t.tradeCode)) continue; // 코드 없는 거래처(이름 열쇠)는 안 셈
    const xs = t.settled.filter((s) => s.paidOn >= from && s.amount > 0);
    const st = settledStats(xs);
    if (st.avgDays === null || st.maxDays === null) continue;
    every.push(...xs);
    habits.push({ tradeCode: t.tradeCode, tradeName: t.tradeName, count: st.count, amount: st.amount, avgDays: st.avgDays, maxDays: st.maxDays });
  }
  habits.sort((a, b) => b.amount - a.amount);
  const slow = habits.filter((h) => h.avgDays > assumedDays);
  const all = settledStats(every).avgDays;
  const check: CheckResult = {
    id: "collection-days", title: `입금까지 걸린 날 · 가정(매출일 + ${assumedDays}일)과 비교`,
    ...(slow.length ? { brief: `${assumedDays}일보다 늦게 받는 거래처 ${cnt(slow.length)}곳 · 전체 평균 ${all}일\n이 거래처 미수는 예상 입금일을 실제 평균으로 잡습니다.` } : {}),
    status: !habits.length ? "unknown" : slow.length ? "unknown" : "ok",
    detail: !habits.length ? "올해 다 받은 매출이 없어 잴 수 없습니다."
      : `올해 다 받은 매출 ${cnt(habits.reduce((s, h) => s + h.count, 0))}건, 평균 ${all}일.${slow.length ? ` ${cnt(slow.length)}곳은 평균 ${assumedDays}일보다 늦게 받음: ${slow.slice(0, 3).map((h) => `${h.tradeName || h.tradeCode} ${h.avgDays}일`).join(", ")}${slow.length > 3 ? ` 외 ${cnt(slow.length - 3)}곳` : ""}. 자금계획에 없는 이 거래처 미수는 예상 입금일을 이 실제 평균으로 잡습니다.` : ` 모든 거래처가 ${assumedDays}일 안에 받았습니다.`}`,
    evidence: {
      facts: [["견준 것", `거래처마다 다 받은 매출(먼저 난 매출부터 입금으로 지움)의 매출일 → 입금일, 금액으로 가중한 평균이 ${assumedDays}일을 넘는지`], ["센 기간(입금일)", `${evIso(from)}부터`], ["거래처", `${cnt(habits.length)}곳`], ["전체 평균", all === null ? "모름" : `${all}일`], [`${assumedDays}일보다 늦은 거래처`, `${cnt(slow.length)}곳`]],
      tables: habits.length ? [{ title: `거래처 ${cnt(habits.length)}곳`, heads: ["거래처코드", "거래처", "다 받은 건", "평균 걸린 날", "가장 늦은 날", "금액(원)"], rows: habits.map((h) => [h.tradeCode, h.tradeName, String(h.count), String(h.avgDays), String(h.maxDays), h.amount]) }] : [],
    },
  };
  return { habits, companyDays: all, check };
}
