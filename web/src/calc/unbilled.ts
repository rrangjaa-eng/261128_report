// 「계산서 미발행」으로 셀지의 판정 한 곳(사용자 카드 2026-12-25 「첫 화면과 맞추기」).
// 프로젝트 하나하나가 상태와 까닭을 얻고, 첫 화면·확인할 것·대표 보고·경영관리 보고가 이 결과를 함께 읽는다. 예전에는 첫 화면만 7일·반대 근거를 보아 보고서 건수가 더 많았다.
import { INVOICE_SLACK, type Billed } from "./gapclues";
import { ask, done, unsure, watch, type Verdict } from "./judge";
import { daysBetween, seoulDayOf, toYmd } from "./util";

/** 행사 뒤 이 날수까지는 계산서를 낼 시간으로 보고 미발행으로 세지 않는다(사용자 2026-12-25 「기준을 한달로 바꿔」, 보고서도 같음).
 *  「더 끊을 것」이라고 답한 뒤에도 이 날수가 지나도록 안 끊기면 다시 묻는다. */
export const INVOICE_DAYS = 30;
/** 매출이 모자라지만 미발행으로 세지 않은 까닭: lead = 인트라넷 팀장 승인(정산 끝, 사용자 카드 2026-12-28 「미발행에서도 빼기」), wait = 행사 뒤 30일 안, billed = 모자란 금액이 모두 다른 곳에 있음(gapclues billedElsewhere). */
export type NotDue = "lead" | "wait" | "billed";
export const NOT_DUE_LABEL: Record<NotDue, string> = { lead: "팀장 승인으로 정산이 끝남", wait: `행사 뒤 ${INVOICE_DAYS}일 안`, billed: "계산서가 다른 곳에 있거나 견적을 확인할 것" };
/** 본인 답: more = 더 끊을 것, done = 이 금액으로 끝났음. sig = 답할 때의 견적·장부 매출(invoiceSig). at = 답한 시각. */
export interface InvoiceAnswer { answer: "more" | "done"; sig: string; at: string }
/** 답 단추 글자(첫 화면·「직접 정한 것」이 함께 씀). */
export const INVOICE_ANSWERS: Record<InvoiceAnswer["answer"], string> = { more: "더 끊을 것", done: "이 금액으로 끝났음" };
/** 답이 맞는 금액. 견적이나 장부 매출이 바뀌면 답을 쓰지 않고 다시 묻는다. */
export const invoiceSig = (x: { quote: number | null; revenue: number }) => `${x.quote ? Math.round(x.quote) : ""}|${Math.round(x.revenue)}`;
/** 지금 금액에 맞는 답(없거나 금액이 바뀌었으면 null). 첫 화면·보고서 판정과 결산의 남은 매출이 이 한 곳을 읽는다. */
export const validAnswer = (a: InvoiceAnswer | undefined, x: { quote: number | null; revenue: number }) => (a && a.sig === invoiceSig(x) ? a : null);
/** 매출이 끝났다고 보는 까닭(없으면 null): 답 = 「이 금액으로 끝났음」, 다른 곳 = 모자란 금액이 모두 다른 곳에 이미 잡힘(gapclues billedElsewhere), 팀장 승인 = 정산 끝(사용자 2026-12-04).
 *  계산서 미발행 판정·결산의 남은 매출·수주 잔고·진행 단계가 이 한 곳을 읽는다. */
export type SalesEnd = "답" | "다른 곳" | "팀장 승인";
export const SALES_END_LABEL: Record<SalesEnd, string> = { 답: `「${INVOICE_ANSWERS.done}」이라고 답함`, "다른 곳": "모자란 금액이 다른 곳에 이미 잡혔거나 견적이 부가세 포함", "팀장 승인": NOT_DUE_LABEL.lead };
export function salesEnd(x: { quote: number | null; revenue: number; leadDone?: boolean; billed?: Billed; answer?: InvoiceAnswer }): SalesEnd | null {
  return validAnswer(x.answer, x)?.answer === "done" ? "답" : x.billed?.all ? "다른 곳" : x.leadDone ? "팀장 승인" : null;
}
export interface InvoiceFacts {
  /** 인트라넷 목록에 있는 프로젝트인지. 장부에만 있으면 견적을 모른다. */
  known: boolean;
  /** 관리팀·대표 승인까지 끝남, 또는 예전 인트라넷 */
  closed: boolean;
  /** 인트라넷 팀장 승인까지 끝남(정산 끝). */
  leadDone?: boolean;
  eventDate: string | null; asOf: string;
  quote: number | null; revenue: number;
  /** 견적 − 장부 매출. 견적이 없고 매출도 없으면 null(금액 모름). */
  rest: number | null;
  billed?: Billed;
  answer?: InvoiceAnswer;
}
/** 프로젝트 하나의 판정. 금액 모름(견적·매출 둘 다 없음)도 행사 뒤 30일이 넘으면 묻는다. 인트라넷 「계산서」 칸은 쓰지 않는다(원장 우선). */
export function judgeInvoice(x: InvoiceFacts): Verdict {
  if (x.closed) return done("closed", "정산이 끝난 프로젝트입니다.");
  if (!x.known) return unsure("not-listed", "인트라넷 목록에 없어 견적을 알 수 없습니다.");
  if (!x.quote && x.revenue > 0) return unsure("no-quote", "인트라넷 견적이 없어 매출이 다 끊겼는지 알 수 없습니다.");
  if (x.rest !== null && x.rest <= INVOICE_SLACK) return done("enough", "장부 매출이 견적과 맞습니다(10만 원 안).");
  const said = validAnswer(x.answer, x), end = salesEnd(x);
  if (end === "답") return done("inv-done", "이 금액으로 끝났다고 답했습니다.");
  if (!x.eventDate) return unsure("no-event", "행사일을 알 수 없습니다.");
  if (x.eventDate >= x.asOf) return watch("before", "행사가 아직 끝나지 않았습니다.");
  // 다른 코드에 들어간 계산서(billed)는 미발행이 아니라 전표 코드·견적을 고칠 일이라, 팀장 승인이어도 그대로 알린다.
  if (end === "팀장 승인") return done("lead", "인트라넷 팀장 승인으로 정산이 끝났습니다.");
  const days = daysBetween(x.eventDate, x.asOf);
  if (days <= INVOICE_DAYS) return watch("wait", `행사 뒤 ${days}일입니다. ${INVOICE_DAYS}일까지는 계산서를 낼 시간으로 봅니다.`);
  if (end === "다른 곳") return ask("billed", x.billed!.text);
  if (said) {
    const since = daysBetween(toYmd(seoulDayOf(said.at)), x.asOf);
    return since <= INVOICE_DAYS ? watch("more", `계산서를 더 끊을 것이라고 답했습니다. ${INVOICE_DAYS}일 안에 끊기지 않으면 다시 묻습니다.`)
      : ask("again", `계산서를 더 끊을 것이라고 답한 지 ${since}일이 지났는데 장부 매출이 그대로입니다.`);
  }
  return ask("unbilled", `행사 뒤 ${days}일이 지났는데 장부 매출이 견적보다 적습니다.`);
}
/** 「계산서 미발행」으로 세는 규칙(첫 화면·보고서 같음). 더 끊을 것(more)은 아직 안 끊긴 것이라 보고서에는 세고, 묻지는 않는다. */
export const INVOICE_DUE: ReadonlySet<string> = new Set(["unbilled", "again", "more"]);
/** 매출이 모자란 프로젝트(보고 모델의 「계산서 낼 것」과 그 밖의 줄)에 드는 규칙. */
export const SHORT_RULES: ReadonlySet<string> = new Set(["lead", "wait", "billed", ...INVOICE_DUE]);
