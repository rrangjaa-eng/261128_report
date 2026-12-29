// 같은 날 한 원전표가 여러 지급으로 나뉘어도 각 줄의 체크를 따로 남긴다.
// 원전표가 없는 줄도 기존 planKey가 같으면 순번을 붙이고 파일 생성 직전에 다시 확인한다.
import { tradeKey } from "../calc/keys";
import { planKey } from "../calc/fixes";
import type { PlanItem } from "../calc/cashflow";

const prefix = (base: string) => `part:${encodeURIComponent(base)}:`;

// 체크는 지급일별로, 요청 연결은 전체 기간에서, 이체 경고는 원전표의 날짜 이동까지 추적한다.
function identity(p: PlanItem) {
  const base = planKey(p);
  const group = `${prefix(base)}${p.amount}:${encodeURIComponent(p.itemCode)}`;
  return { base, group, pair: `pair:${p.date}:${group}`, transfer: `${base}@${p.amount}` };
}

/** 예전 전표 단위 선택도 후보가 하나일 때만 적용한다. 구별 불가능한 줄은 선택지에서 뺀다. */
export function planPairIndex(rows: PlanItem[]) {
  const candidates = new Map<string, PlanItem[]>();
  const byId = new Map<string, string>();
  for (const p of rows) {
    if (p.direction !== "out") continue;
    const { base, pair } = identity(p);
    for (const k of [pair, base]) {
      const group = candidates.get(k) ?? [];
      group.push(p);
      candidates.set(k, group);
    }
    byId.set(p.id, pair);
  }
  for (const [id, k] of byId) if (candidates.get(k)!.length > 1) byId.delete(id);
  const resolve = (k: string) => {
    const group = candidates.get(k);
    return group?.length === 1 ? group[0] : undefined;
  };
  return { candidates, byId, resolve };
}

/** 실제 입출금 미확인 표시는 입금과 지급 모두 대상이다. 똑같은 줄을 한꺼번에 숨기지 않는다. */
export function planActualKeys(rows: PlanItem[], seen: Record<string, unknown>) {
  const counts = new Map<string, number>();
  const keys = rows.map(p => {
    const { base, pair } = identity(p);
    const key = `noactual:${p.direction}:${pair}`, legacy = `noactual:${base}`;
    for (const k of [key, legacy]) counts.set(k, (counts.get(k) ?? 0) + 1);
    return { id: p.id, key, legacy };
  });
  const byId = new Map<string, string>();
  for (const { id, key, legacy } of keys) {
    if (counts.get(key) !== 1) continue;
    byId.set(id, !seen[key] && seen[legacy] && counts.get(legacy) === 1 ? legacy : key);
  }
  return byId;
}

export function payoutKeys(rows: PlanItem[]) {
  const counts = new Map<string, number>();
  const keys = rows.map(p => {
    const { base, group, transfer } = identity(p);
    const old = [p.date, tradeKey(p.tradeCode), p.amount, p.itemCode].join("|");
    for (const k of [group, transfer, old]) counts.set(k, (counts.get(k) ?? 0) + 1);
    const key = `${group}:${counts.get(group)}`;
    return { key, legacy: base, group, transfer, oldSig: `${old}|${counts.get(old)}` };
  });
  return keys.map(({ key, legacy, group, transfer, oldSig }) => ({
    key, legacy, oldSig,
    ambiguous: counts.get(group)! > 1,
    sig: counts.get(transfer)! > 1 ? key : transfer,
  }));
}

/** 서로 구분되지 않는 같은 지급의 묶음(끝 순번을 뗀 열쇠). */
export const payoutGroup = (key: string) => key.replace(/:\d+$/, "");

/** 재수집 뒤 같은 그룹의 줄 수·순서가 달라질 수 있다. 예전 순번만으로 후보를 제외하지 않는다. */
export function matchesPayout(p: { key: string; sig: string; oldSig?: string; legacy?: string; amount: number }, stored: string) {
  if (stored === p.sig || stored === p.oldSig) return true;
  if (stored.startsWith("part:")) return payoutGroup(stored) === payoutGroup(p.key);
  if (p.legacy && stored.replace(/#\d+$/, "") === `${p.legacy}@${p.amount}`) return true;
  return !!p.oldSig && stored.replace(/\|\d+$/, "") === p.oldSig.replace(/\|\d+$/, "");
}

/** 저장된 지급 표가 같은 지급들 가운데 몇째 줄인가. 한 건뿐일 때의 표(순번 없음)와 예전 꼴은 첫 줄이라, 두 건으로 늘어난 뒤의 「…:1」과 같은 한 건이다. */
export const payoutNth = (stored: string) => Number((stored.startsWith("part:") ? /:(\d+)$/ : /@-?\d+/.test(stored) ? /#(\d+)$/ : /\|(\d+)$/).exec(stored)?.[1] ?? 1);

/** 저장된 지급 표가 가리키는 원전표(ref:…). 원전표 없는 줄이나 2026-12-17 전 꼴은 알 수 없어 빈 글. 금액이 바뀐 같은 전표를 알아보는 데만 쓴다. */
export function voucherOfSig(stored: string): string {
  const base = stored.startsWith("part:") ? decodeURIComponent(stored.split(":")[1]!) : stored.replace(/@-?\d+(#\d+)?$/, "");
  return base.startsWith("ref:") ? base : "";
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
