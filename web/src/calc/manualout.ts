// 장부·인트라넷에 없지만 앞으로 나갈 예정인 출금(사용자 결정 2026-12-04: 자금 › 주별 예상 › 「예정 출금 직접 입력」 줄에서 넣음).
// 넣은 금액 그대로 그 날짜의 예상 출금으로 잡는다. 날짜가 기준일 이전이면 전망에서 빠진다(목록에는 남아 지울 수 있다).
// 장부의 전표와 잇지 않는다(이을 확실한 키가 없다): 장부에 들어오면 본인이 지운다.
import { byLocalDateId } from "./util";
import type { CashEvent } from "./cashflow";
import { normDate } from "./journal";
import type { Bank } from "./transfers";
import { wonT } from "./money";
import { updateStored, type Backend } from "../localstore";
import { howRows } from "./how";

/** 사이트 저장 열쇠. 값 = ManualOut[]. */
export const MANUAL_OUT_KEY = "manualOut";
export interface ManualOut {
  id: string; /** YYYYMMDD */ date: string; label: string; amount: number;
  /** 통장 간 이체면 보낸·받는 통장(calc/transfers Bank). 예상 출금에 넣지 않고 금요일 출금 표에 줄로만 보인다(사용자 2026-12-17). */
  from?: Bank; to?: Bank;
}
export const TRANSFER_LABEL = "통장 간 이체";
const bankOf = (v: unknown): Bank | null => {
  const b = v as Record<string, unknown> | null;
  return b && typeof b === "object" && typeof b.key === "string" && b.key && typeof b.name === "string" ? { key: b.key, name: b.name } : null;
};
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
    if (!(id && date && label && Number.isFinite(amount) && amount > 0)) continue;
    const from = bankOf(r.from), to = bankOf(r.to);
    out.push(from && to && from.key !== to.key ? { id, date, label, amount, from, to } : { id, date, label, amount });
  }
  return out.sort(byLocalDateId);
}

/** 넣거나 지운 한 줄만 저장 직전 값에 더하고 뺀다: 화면이 들고 있던 목록을 통째로 쓰면 다른 탭에서 넣은 줄이 지워진다. 돌려준 값이 새 목록. 실패 알림은 updateStored. */
export const saveManualOut = (backend: Backend, c: { add: ManualOut } | { del: string }): Promise<ManualOut[]> =>
  updateStored(backend, MANUAL_OUT_KEY, readManualOut, (cur) => ("add" in c ? readManualOut([...cur, c.add]) : cur.filter((x) => x.id !== c.del)));

export const isTransfer = (x: ManualOut): x is ManualOut & { from: Bank; to: Bank } => !!(x.from && x.to);

/** 기준일 뒤 날짜인 것만 예상 출금으로. asOf = YYYYMMDD. 통장 간 이체는 회사 밖으로 나가지 않으므로 넣지 않는다. */
export function manualOutEvents(xs: ManualOut[], asOf: string): CashEvent[] {
  return xs.filter((x) => x.date > asOf && !isTransfer(x)).map((x) => ({
    id: `manual:${x.id}`, date: x.date, direction: "out" as const, amount: x.amount, source: "manual" as const,
    label: x.label, cat: MANUAL_OUT_CAT, how: howRows(["직접 넣은 금액", x.amount, "자금 화면에서 입력한 금액·날짜 그대로"]),
  }));
}

/** 이번 금요일(payDate, YYYYMMDD)에 나갈 직접 넣은 출금(이체 빼고). 금요일 출금 표에 줄로·합계에 더하고, 4주 전망의 예상에서는 뺀다(사용자 카드 2026-12-17).
 *  금요일 당일(payDate = 기준일)도 이번 지급일이라 그날 줄을 넣는다(사용자 카드 2026-12-17). 장부와 잇지 않으므로 이미 이체해 장부에 들어왔으면 본인이 지운다(위 머리말). */
export function fridayManualOut(xs: ManualOut[], payDate: string, asOf: string): ManualOut[] {
  return xs.filter((x) => !isTransfer(x) && x.date === payDate && x.date >= asOf);
}

/** 날짜가 지나 전망에서 빠진 직접 넣은 출금(이체 빼고): 냈는지 묻는다(규칙은 docs/rules/cash.md, 2026-12-29 문제 분석 4-6). 이번 지급일(payDate) 줄은 금요일 출금 표에 있어 아직 묻지 않는다. */
export const pastManualOut = (xs: ManualOut[], payDate: string, asOf: string): ManualOut[] =>
  xs.filter((x) => !isTransfer(x) && x.date <= asOf && x.date !== payDate);
