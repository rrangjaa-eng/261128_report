// 위하고 자금계획 상세 줄에는 입금·지급(yn_inout)과 항목 이름(nm_fitem)이 없다(실제 자료 2026-11-30: 상세 142줄 모두 없음).
// 같은 달 자금계획 목록(wehago_plan)에 자금항목 코드(cd_fitem)마다 yn_inout·nm_fitem 이 있으므로 코드로 붙인다. 이름으로 맞추지 않는다.
import type { Captures } from "../localstore";
import type { RawRow } from "./journal";

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const monthOf = (partKey: string) => (new URLSearchParams(partKey).get("date") ?? "").replace(/\D/g, "").slice(0, 6);

type Item = { io: string; name: string };

// 같은 받은 자료면 같은 결과(새 객체를 매번 만들면 뒤의 계산 담아 두기(fromCaptures.ts)가 안 맞는다, 2026-12-04).
/** 상세 줄에 yn_inout 이 비었으면 같은 달 목록의 같은 cd_fitem 값을, 그 달 목록에 없으면 모든 달에서 그 코드의 값이 하나뿐일 때만 붙인다. */
const dirMemo = new WeakMap<Captures, Captures>();
export function withPlanDirection(c: Captures): Captures {
  let r = dirMemo.get(c);
  if (!r) { r = withPlanDirectionOnce(c); dirMemo.set(c, r); dirMemo.set(r, r); }
  return r;
}

function withPlanDirectionOnce(c: Captures): Captures {
  const det = c.wehago_plan_detail, list = c.wehago_plan;
  if (!det || !list) return c;
  const byMonth = new Map<string, Map<string, Item>>();
  const any = new Map<string, Item | null>();   // null = 달마다 달라 정할 수 없음
  for (const [key, p] of Object.entries(list.parts)) {
    const m = byMonth.get(monthOf(key)) ?? byMonth.set(monthOf(key), new Map()).get(monthOf(key))!;
    for (const r of p.rows as RawRow[]) {
      const code = str(r.cd_fitem), io = str(r.yn_inout);
      if (!code || !io) continue;
      const it = { io, name: str(r.nm_fitem) };
      m.set(code, it);
      const prev = any.get(code);
      any.set(code, prev === undefined || (prev && prev.io === io) ? (prev ?? it) : null);
    }
  }
  const parts = Object.fromEntries(Object.entries(det.parts).map(([key, p]) => {
    const m = byMonth.get(monthOf(key));
    const rows = (p.rows as RawRow[]).map((r) => {
      if (str(r.yn_inout)) return r;
      const code = str(r.cd_fitem);
      const it = m?.get(code) ?? any.get(code) ?? null;
      return it ? { ...r, yn_inout: it.io, nm_fitem: str(r.nm_fitem) || it.name } : r;
    });
    return [key, { ...p, rows }];
  }));
  return { ...c, wehago_plan_detail: { ...det, parts } };
}
