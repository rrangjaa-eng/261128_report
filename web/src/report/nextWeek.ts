// 주간 대표 보고의 「다음 지급 주 · 예상」(사용자 지시 2026-12-30). 새로 계산하지 않고 이번 보고 모델에서 한 주를 굴린다:
// 이번 주 입출금 예정을 모두 반영한 끝 잔액이 시작 잔액이고, 다음 지급일의 출금·4주 창은 fromCalc 가 같은 규칙으로 만든 것(nextPay)이다.
import { payoutsOf, type ViewState } from "./docs";
import { projectFourWeeks, takenReqIds } from "./derive";
import type { ReportModel } from "./model";
import { weekRows } from "./proofs";

/** raw: 고치기 전 이번 모델(「고친 곳」의 원래 값이 맞게 이것을 바탕으로 한다). now: 고친 값까지 넣은 이번 주 모델, st: 이번 주에 체크한 요청. 지난 보고면 null. */
export function nextWeekModel(raw: ReportModel, now: ReportModel, st: ViewState): ReportModel | null {
  const n = raw.nextPay;
  if (!n) return null;
  const { payouts, unplannedRequests, unreadRequests, expected, ...win } = n, fw = now.fourWeeks, pays = payoutsOf(now, st), taken = takenReqIds(pays);
  const weeks = projectFourWeeks(fw, pays).weeks.filter((w) => w.to < n.weeks[0]!.from), last = weeks.at(-1)!;
  const { plan: _p, flows: _f, ...rest } = fw;
  return { ...raw, payouts, unplannedRequests, unreadRequests, nextPay: undefined, fourWeeks: { ...rest, ...win, expected: expected.filter((e) => !taken.has(e.id)), opening: last.end, openingExp: last.endExp,
    ahead: { from: weeks[0]!.from, plan: (fw.plan ?? []).filter((x) => x.date <= last.to), payDate: fw.payDate, until: last.to, today: fw.opening, in: weeks.reduce((s, w) => s + w.in, 0), out: weeks.reduce((s, w) => s + w.out, 0),
      lines: weekRows(now, st, { from: weeks[0]!.from, to: last.to }).filter((r) => !r.rough).map(({ date, label, sign, amount }) => ({ date, label, sign, amount })) } } };
}
