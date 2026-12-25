// 각 보고서가 고른 기간 안에서만 비교한다. 같은 잔액이면 먼저 나온 달을 유지한다.
export function lowestMonth<K extends "end" | "endExp" | "bal", T extends Record<K, number>>(
  months: readonly T[], balance: K,
): T | null {
  return months.reduce<T | null>((low, row) => !low || row[balance] < low[balance] ? row : low, null);
}
