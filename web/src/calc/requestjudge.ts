// 지급 요청 하나의 판정 한 곳(판단 구조 2단계, 2026-12-25). 예전에는 거르는 조건을 차례로 대어 안 맞는 요청을 목록에서 빼기만 해서,
// 지급요청일이 빈 오래된 요청처럼 어디에도 안 보이는 것이 있었다. 금요일 출금 후보·지난 요청 점검·금액 모름 줄이 모두 이 규칙 이름(rule)을 읽는다.
import { ask, done, unsure, watch, type Verdict } from "./judge";
import { addDays } from "./util";

/** 지급요청일이 비었으면 등록일이 기준일보다 이만큼(날) 안쪽일 때만 이번 금요일 후보로 본다. */
const REG_DAYS = 14;

export interface RequestFacts {
  /** paid = 대표 승인 끝(이미 출금된 것), rejected = 대표 반려, before = 승인 전 */
  approval: "paid" | "rejected" | "before";
  /** 장부에서 이 요청의 전표(출금 또는 원가)를 찾음. 원가만 있으면 아직 안 냈을 수 있다 */
  booked: boolean;
  /** 승인이 끝났는데 장부에 맞는 전표가 없음(projects.ts stalePayments) */
  stale: boolean;
  amount: number | null;
  /** 자금계획에 남은 지급 줄과(장부에서 이미 나간 줄은 남은 것이 아니다): in = 짝지음, many = 남은 지급이 여럿이라 못 정함, unknown = 거래처 등을 못 정해 견주지 못함, none = 없음 */
  plan: "in" | "many" | "unknown" | "none";
  /** 지급요청일·등록일·기준일·이번 금요일. YYYYMMDD */
  due: string | null; reg: string | null; asOf: string; payDate: string;
}

/** 날짜 없는 요청을 확인함으로 내릴 때 적는 금액. 못 읽은 금액은 빈 글자(나중에 금액이 생기면 다시 묻는다). */
export const amountSig = (amount: number | null) => (amount === null ? "" : String(amount));
export function judgeRequest(x: RequestFacts): Verdict {
  if (x.approval === "rejected") return done("rejected", "대표가 반려한 요청입니다.");
  // 자금계획은 출금이 끝나면 줄이 없어지므로, 지급이 남아 있으면 장부에 전표가 있어도 아직 안 낸 것이다(사용자 카드 2026-12-27).
  if (x.approval === "before" && x.plan === "in") return watch("planned", "자금계획에 지급이 잡혀 있습니다.");
  const pick = () => ask("plan-many", "자금계획에 같은 거래처·금액 지급이 여럿이라 어느 것인지 골라야 합니다.");
  if (x.approval === "before" && x.plan === "many") return pick();
  if (x.booked) return done("booked", "장부에 출금·원가 전표가 있습니다.");
  if (x.approval === "paid") return x.stale ? ask("paid-unbooked", "대표 승인이 끝났는데 장부에서 전표를 찾지 못했습니다.")
    : unsure("paid-unclear", "대표 승인이 끝난 요청인데 어느 전표인지 정하지 못했습니다(후보가 여럿이거나 프로젝트를 모름).");
  if (x.plan === "unknown") return pick();
  const past = !!x.due && x.due < x.asOf, now = x.due ? !past && x.due <= x.payDate : !!x.reg && x.reg >= addDays(x.asOf, -REG_DAYS) && x.reg <= x.payDate;   // 금요일까지 등록된 것(기준일 뒤 등록도, 지급 주 고르기 2026-12-17)
  if (!now && !x.due && (!x.reg || x.reg < x.payDate)) return ask("no-date-old", "지급요청일이 없고 등록한 지 2주가 넘어 언제 낼지 알 수 없습니다.");   // 금액을 못 읽어도 날짜는 물을 수 있다
  const unread = "금액을 읽을 수 없어 장부·자금계획과 견줄 수 없습니다.";
  if (x.amount === null) return now ? unsure("unread-now", unread) : unsure("unread", unread);
  if (now) return ask("unplanned", "이번 금요일까지 낼 요청인데 자금계획에 없습니다.");
  if (past) return ask("past", "지급요청일이 지났는데 자금계획에도 장부 출금에도 없습니다.");
  return watch("later", "이번 금요일 뒤에 낼 요청입니다.");
}
