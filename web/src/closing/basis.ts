// 결산 기준일 정하기. build.ts 에서 그대로 옮겨 왔다(계산 바뀜 없음) — 자금 현황도 같은 날짜를 쓰려고 따로 둔다(cashshare.ts).
// limit = receivedLimit(장부 받은 날, 오늘)(calc/journal.ts): 받은 날 뒤는 장부를 모르므로 지난 날로 보지 않는다(2026-12-24).
/**
 * 기준일: 결산할 해(year)를 고르면 그해 12월 31일, 아니면 limit 까지 분개장에 있는 가장 늦은 날짜(빈 달을 세지 않게).
 * 분개장 날짜가 없으면 limit.
 */
export function pickAsOf(dates: string[], limit: string, year?: number | null): string {
  // 고른 해가 아직 안 끝났으면(올해) 12월 31일로 보지 않는다: 남은 달을 다 지난 것으로 세어 연말 어림이 장부 누계 그대로가 되던 것을 막는다.
  if (year && `${year}1231` <= limit) return `${year}1231`;
  const past = dates.filter((d) => d <= limit && (!year || d.startsWith(String(year))));
  return past.length ? past.reduce((a, b) => (b > a ? b : a)) : limit;
}

/**
 * 연말 어림의 비용 속도를 셀 끝 날짜(사용자 결정 2026-11-30): 진행 중인 달은 급여·카드 전표가 덜 들어와 이익이 부풀므로 속도는 끝난 달까지로만 센다.
 * 확정(지금까지 장부)은 이 날짜로 자르지 않는다 — 넣은 전표 전부(statement.ts bookedTo, 사용자 카드 2026-12-24).
 * 기준일이 달 마지막 날이고 그날이 지났으면(limit) 그대로. 마지막 날 당일은 아직 안 끝난 달이다
 *   (12/31 날짜로 미리 넣은 전표 하나로 남은 몫이 그날 한꺼번에 사라지던 것, 2026-12-24). 1월 중이면 끝난 달이 없어 기준일 그대로(closedOnly false).
 */
export function yearBasisDate(asOf: string, limit: string): { date: string; closedOnly: boolean } {
  const y = Number(asOf.slice(0, 4)), m = Number(asOf.slice(4, 6));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  if (Number(asOf.slice(6, 8)) === last && asOf < limit) return { date: asOf, closedOnly: true };
  if (m === 1) return { date: asOf, closedOnly: false };
  const pm = String(m - 1).padStart(2, "0");
  return { date: `${y}${pm}${String(new Date(Date.UTC(y, m - 1, 0)).getUTCDate()).padStart(2, "0")}`, closedOnly: true };
}
