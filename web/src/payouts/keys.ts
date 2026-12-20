// 같은 날 한 원전표가 여러 지급으로 나뉘어도 각 줄의 체크를 따로 남긴다.
// 원전표가 없는 줄도 기존 planKey가 같으면 순번을 붙이고 파일 생성 직전에 다시 확인한다.
import { planKey } from "../calc/fixes";
import type { PlanItem } from "../calc/cashflow";

const prefix = (base: string) => `part:${encodeURIComponent(base)}:`;

export function payoutKeys(rows: PlanItem[]) {
  const counts = new Map<string, number>();
  const keys = rows.map(p => {
    const base = planKey(p);
    const group = `${prefix(base)}${p.amount}:${encodeURIComponent(p.itemCode)}`;
    const n = (counts.get(group) ?? 0) + 1;
    counts.set(group, n);
    return { base, group, n };
  });
  return keys.map(({ base, group, n }) => ({
    key: `${group}:${n}`,
    legacy: base,
    ambiguous: counts.get(group)! > 1,
  }));
}

/** 예전 자료는 전표 통째로 제외되어 있다. 개별 선택을 바꾸기 전까지 그 뜻을 유지한다. */
export function payoutOff(off: Set<string>, key: string, legacy?: string): boolean {
  return off.has(key) || (!!legacy && off.has(legacy));
}

/** 재수집하면서 금액·항목·개수가 바뀌면 예전에 뺀 줄을 대응시키기 어렵다. */
export function unmatchedPayouts(off: Set<string>, rows: { key: string; legacy?: string }[]) {
  const present = new Set(rows.map(r => r.key));
  const missing = new Set([...off].filter(k => k.startsWith("part:") && !present.has(k))
    .map(k => k.slice(0, k.indexOf(":", 5) + 1)));
  return new Set(rows.filter(r => r.legacy && missing.has(prefix(r.legacy))).map(r => r.key));
}
