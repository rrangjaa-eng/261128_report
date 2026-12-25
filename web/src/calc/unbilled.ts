// 「계산서 미발행」으로 셀지의 판정 한 곳(사용자 카드 2026-12-25 「첫 화면과 맞추기」).
// 프로젝트 하나하나가 상태와 까닭을 얻고, 첫 화면·확인할 것·대표 보고·경영관리 보고가 이 결과를 함께 읽는다. 예전에는 첫 화면만 7일·반대 근거를 보아 보고서 건수가 더 많았다.
import { INVOICE_SLACK, type Billed } from "./gapclues";
import { ask, done, unsure, watch, type Verdict } from "./judge";
import { daysBetween } from "./util";

/** 행사 뒤 이 날수까지는 계산서를 낼 시간으로 보고 미발행으로 세지 않는다. */
export const INVOICE_DAYS = 7;
/** 매출이 모자라지만 미발행으로 세지 않은 까닭: wait = 행사 뒤 7일 안, billed = 모자란 금액이 모두 다른 곳에 있음(gapclues billedElsewhere). */
export type NotDue = "wait" | "billed";
export const NOT_DUE_LABEL: Record<NotDue, string> = { wait: `행사 뒤 ${INVOICE_DAYS}일 안`, billed: "계산서가 다른 곳에 있거나 견적을 확인할 것" };
export interface InvoiceFacts {
  /** 인트라넷 목록에 있는 프로젝트인지. 장부에만 있으면 견적을 모른다. */
  known: boolean;
  /** 관리팀·대표 승인까지 끝남, 또는 예전 인트라넷 */
  closed: boolean;
  eventDate: string | null; asOf: string;
  quote: number | null; revenue: number;
  /** 견적 − 장부 매출. 견적이 없고 매출도 없으면 null(금액 모름). */
  rest: number | null;
  billed?: Billed;
}
/** 프로젝트 하나의 판정. 금액 모름(견적·매출 둘 다 없음)도 행사 뒤 7일이 넘으면 묻는다. 인트라넷 「계산서」 칸은 쓰지 않는다(원장 우선). */
export function judgeInvoice(x: InvoiceFacts): Verdict {
  if (x.closed) return done("closed", "정산이 끝난 프로젝트입니다.");
  if (!x.known) return unsure("not-listed", "인트라넷 목록에 없어 견적을 알 수 없습니다.");
  if (!x.quote && x.revenue > 0) return unsure("no-quote", "인트라넷 견적이 없어 매출이 다 끊겼는지 알 수 없습니다.");
  if (x.rest !== null && x.rest <= INVOICE_SLACK) return done("enough", "장부 매출이 견적과 맞습니다(10만 원 안).");
  if (!x.eventDate) return unsure("no-event", "행사일을 알 수 없습니다.");
  if (x.eventDate >= x.asOf) return watch("before", "행사가 아직 끝나지 않았습니다.");
  const days = daysBetween(x.eventDate, x.asOf);
  if (days <= INVOICE_DAYS) return watch("wait", `행사 뒤 ${days}일입니다. ${INVOICE_DAYS}일까지는 계산서를 낼 시간으로 봅니다.`);
  return x.billed?.all ? ask("billed", x.billed.text) : ask("unbilled", `행사 뒤 ${days}일이 지났는데 장부 매출이 견적보다 적습니다.`);
}
/** 매출이 모자란 프로젝트(보고 모델의 「계산서 낼 것」과 그 밖의 줄)에 드는 규칙. */
export const SHORT_RULES: ReadonlySet<string> = new Set(["wait", "billed", "unbilled"]);
