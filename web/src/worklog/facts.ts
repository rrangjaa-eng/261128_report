// 근거 번호 → 원자료에 적힌 사실(가-3, 제안 2). 지급요청은 요청 id(pay:q<quo_num>, payreq.ts)나 화면에 보이는 목록 「번호」(R-12, 2027-5)로 찾는다(이름으로 맞추지 않음).
// 날짜·금액은 자료 값 그대로. 못 찾으면 아무것도 쓰지 않는다.
import type { Captures } from "../localstore";
import { inputsFromCaptures } from "../calc/fromCaptures";
import type { CheckFixes } from "../calc/fixes";
import { normDate } from "../calc/journal";
import { parseLooseAmount } from "../calc/money";
import { payIdOf } from "../calc/payreq";
import type { FactsOf } from "./draft";
import { checkVoucher, getLedger } from "./ledger";
import { failed } from "../failNote";

const str = (v: unknown) => (v == null ? "" : String(v).trim());
const md = (d: string) => `${+d.slice(4, 6)}. ${+d.slice(6, 8)}.`;

/** fixes: 점검에서 직접 정한 것(직접 넣은 지급요청일 등). 본인 확인표·대표 보고와 같은 값을 쓰게 꼭 넘긴다. */
export function factsFrom(all: Captures, fixes: CheckFixes | undefined): FactsOf | null {
  let rows: Record<string, unknown>[] = [];
  try { rows = (inputsFromCaptures(all, fixes).paymentRows ?? []) as Record<string, unknown>[]; } catch (e) { failed("업무일지 근거(지급요청)를 읽지 못했습니다")(e); rows = []; }
  const by = new Map<string, Record<string, unknown>>();
  for (const r of rows) { by.set(payIdOf(r), r); if (str(r.번호) && !by.has(str(r.번호))) by.set(str(r.번호), r); }
  // 전표 번호: 지금 장부(분개장) 값 그대로(원장 우선). 못 찾으면 쓰지 않는다(화면에서 「장부에 없음」으로 알림).
  return (kind, id) => {
    if (kind === "전표") return checkVoucher(getLedger(), id).text;
    if (kind !== "지급요청") return null;
    const r = by.get(id.trim()) ?? by.get(id.replace(/^(R-|pay:)/i, "").trim());
    if (!r) return null;
    const due = normDate(str(r.지급예정일) || str(r.지급요청일)), amt = parseLooseAmount(r.금액);
    if (!due && amt == null) return null;
    return `지급요청 ${str(r.번호)}번${due ? ` ${md(due)} 지급 예정` : ""}${amt != null ? ` ${amt.toLocaleString("ko-KR")}원` : ""}`;
  };
}
