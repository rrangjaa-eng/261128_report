// 인트라넷 목록(프로젝트·지급 요청)이 빠짐없이 들어왔는지: 목록 번호는 1부터 가장 큰 번호까지 하나씩 있다.
// 2026-11-30 실제 자료: 확장 0.7.1 이 지급 요청 732건 중 80건, 프로젝트 152건 중 139건만 받았는데 아무 점검도 알리지 않았다.
import type { RawRow } from "./journal";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
/** 목록 줄 번호(정수). 맨 위 합계 줄(번호 칸에 '1,592,912,664' 같은 금액)은 null. */
export const listNo = (r: RawRow): number | null => (/^\d+$/.test(str(r.번호)) ? Number(str(r.번호)) : null);

/** 번호 칸이 있는 목록에서 번호가 정수가 아닌 줄(합계 줄)을 뺀다. 번호 칸이 없는 목록은 그대로. */
export function dropTotalRows<T extends RawRow>(rows: T[]): T[] {
  return rows.some((r) => listNo(r) !== null) ? rows.filter((r) => listNo(r) !== null) : rows;
}

/** 1..가장 큰 번호 중 없는 번호. 번호 칸이 없으면 null(볼 수 없음). */
export function listGaps(rows: RawRow[]): { max: number; have: number; missing: number[] } | null {
  const ns = new Set(rows.map(listNo).filter((x): x is number => x !== null));
  if (!ns.size) return null;
  const max = Math.max(...ns);
  const missing: number[] = [];
  for (let i = 1; i <= max; i++) if (!ns.has(i)) missing.push(i);
  return { max, have: ns.size, missing };
}
