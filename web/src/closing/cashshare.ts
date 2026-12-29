// 현금흐름표를 화면끼리 함께 쓰기(2026-12-07 제안서 2번).
// 결산·세금(build.ts)과 자금 현황(report/fromCalc.ts)이 같은 자료·같은 날짜면 한 번만 만든 현금흐름표를 함께 쓴다.
// 현금 보유 개월 수도 결산 「현금흐름표 › 재무 건전성 점검」의 유동성 줄(cashread.ts health) 그대로다. 여기서 새로 계산하지 않는다.
// 잔액은 오늘 것(SoonCash), 나누는 월평균 지출은 끝난 달까지의 현금흐름표에서.
import { type How } from "../calc/how";
import type { CheckInputs } from "../calc/fromCaptures";
import { normalizeJournal, receivedLimit } from "../calc/journal";
import { normalizeOpening } from "../calc/ledger";
import { pickAsOf, yearBasisDate } from "./basis";
import { health, type Level, type SoonCash } from "./cashread";
import { cashStatement, type CashStatement } from "./cashstmt";

const memo = new WeakMap<object, Map<string, CashStatement>>();
/** 받은 자료(inputsFromCaptures 결과)와 끝 날짜가 같으면 같은 현금흐름표를 돌려준다. */
export function cashStatementOf(inp: CheckInputs, date: string): CashStatement {
  let m = memo.get(inp);
  if (!m) memo.set(inp, (m = new Map()));
  let r = m.get(date);
  if (!r) {
    r = cashStatement(inp.opening ? normalizeOpening(inp.opening.rows).entries : null, normalizeJournal(inp.journalRows).lines, date);
    m.set(date, r);
  }
  return r;
}

export interface Runway { months: number; level: Level; how: How }
/** 현금 보유 개월 수: 오늘 잔액에서 이달 말까지 나갈 금액을 뺀 값 ÷ 월평균 지출(결산이 올해를 볼 때 쓰는 끝난 달까지의 현금흐름표). 최근 영업활동 지출이 없거나 끝난 달이 없거나 오늘 잔액을 모르면 null. */
export function runwayOf(inp: CheckInputs, today: string, soon: SoonCash | null): Runway | null {
  const { lines } = normalizeJournal(inp.journalRows);
  if (!lines.length) return null;
  const limit = receivedLimit(inp.bookDay, today);
  // 끝난 달이 없으면(1월 중) 며칠 치 지출로 나누게 되어 값이 부풀거나 줄어든다 → 내지 않는다.
  const basis = yearBasisDate(pickAsOf(lines.map((l) => l.date), limit), limit);
  if (!basis.closedOnly) return null;
  const cf = cashStatementOf(inp, basis.date);
  const h = health(cf, soon), row = h.rows.find((x) => x.q.startsWith("유동성"));
  return h.runway === null || !row ? null : { months: h.runway, level: row.level, how: row.how ?? [] };
}
