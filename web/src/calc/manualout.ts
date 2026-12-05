// 장부·인트라넷에 없지만 앞으로 나갈 예정인 출금(사용자 결정 2026-12-04: 자금 현황 › 주별 예상 › 자세히에서 직접 넣음).
// 넣은 금액 그대로 그 날짜의 예상 출금으로 잡는다. 날짜가 기준일 이전이면 전망에서 빠진다(목록에는 남아 지울 수 있다).
// 장부의 전표와 잇지 않는다(이을 확실한 키가 없다): 장부에 들어오면 본인이 지운다.
import type { CashEvent } from "./cashflow";
import { normDate } from "./journal";

/** 사이트 저장 열쇠. 값 = ManualOut[]. */
export const MANUAL_OUT_KEY = "manualOut";
export interface ManualOut { id: string; /** YYYYMMDD */ date: string; label: string; amount: number }
export const MANUAL_OUT_CAT = "직접 넣은 예정 출금";

/** 저장된 값 읽기: 날짜·내용·0보다 큰 금액이 있는 줄만. */
export function readManualOut(v: unknown): ManualOut[] {
  if (!Array.isArray(v)) return [];
  const out: ManualOut[] = [];
  for (const x of v) {
    if (!x || typeof x !== "object") continue;
    const r = x as Record<string, unknown>;
    const id = typeof r.id === "string" ? r.id : "", date = typeof r.date === "string" ? normDate(r.date) : null;
    const label = typeof r.label === "string" ? r.label.trim() : "", amount = typeof r.amount === "number" ? Math.round(r.amount) : NaN;
    if (id && date && label && Number.isFinite(amount) && amount > 0) out.push({ id, date, label, amount });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
}

/** 기준일 뒤 날짜인 것만 예상 출금으로. asOf = YYYYMMDD. */
export function manualOutEvents(xs: ManualOut[], asOf: string): CashEvent[] {
  return xs.filter((x) => x.date > asOf).map((x) => ({
    id: `manual:${x.id}`, date: x.date, direction: "out" as const, amount: x.amount, source: "manual" as const,
    label: x.label, cat: MANUAL_OUT_CAT, how: `자금 현황에서 직접 입력한 예정 출금 ${x.amount.toLocaleString("ko-KR")}원(반영한 금액·날짜 그대로).`,
  }));
}
