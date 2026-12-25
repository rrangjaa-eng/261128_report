// 「계산서 미발행」으로 셀지의 판정 한 곳(사용자 카드 2026-12-25 「첫 화면과 맞추기」).
// 첫 화면·확인할 것·대표 보고·경영관리 보고가 이 결과를 함께 읽는다. 예전에는 첫 화면만 7일·반대 근거를 보아 보고서 건수가 더 많았다.
import type { Billed } from "./gapclues";

/** 행사 뒤 이 날수까지는 계산서를 낼 시간으로 보고 미발행으로 세지 않는다. */
export const INVOICE_DAYS = 7;
/** 매출이 모자라지만 미발행으로 세지 않은 까닭: wait = 행사 뒤 7일 안, billed = 모자란 금액이 모두 다른 곳에 있음(gapclues billedElsewhere). */
export type NotDue = "wait" | "billed";
export const NOT_DUE_LABEL: Record<NotDue, string> = { wait: `행사 뒤 ${INVOICE_DAYS}일 안`, billed: "계산서가 다른 곳에 있거나 견적을 확인할 것" };
/** null = 계산서 미발행. */
export function notDue(u: { days: number; billed?: Billed }): NotDue | null {
  return u.days <= INVOICE_DAYS ? "wait" : u.billed?.all ? "billed" : null;
}
