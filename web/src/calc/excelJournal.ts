// 엑셀로 올린 분개장을 계산에 잇는다(제안서 2차 5-2 3번, 사용자 카드 2026-12-11 「확장 자료가 더 오래됐을 때만」).
// 엑셀 파일이 확장의 분개장보다 늦게 받은 것이면, 엑셀에 든 달만 엑셀 줄로 바꾼다(다른 달은 확장 줄 그대로).
// 엑셀 분개장에는 프로젝트·부서 칸이 없는 꼴이 있어, 같은 날짜·전표번호·계정·차변·대변의 확장 줄에서 이어받는다(없으면 비워 둠).
import type { RawRow } from "./journal";
import { normDate } from "./journal";
import { parseAmount } from "./money";

interface Part { at: string; rows: RawRow[] }
interface Src { parts?: Record<string, Part> }

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());
const pick = (r: RawRow, ...ks: string[]) => { for (const k of ks) if (str(r[k])) return r[k]; return ""; };
const amt = (v: unknown) => { if (!str(v)) return "0"; const n = parseAmount(v); return n === null ? str(v) : String(n); };
const voucher = (v: unknown) => str(v).replace(/^0+(?=\d)/, "");
const keyOf = (r: RawRow) => [r.da_date, voucher(r.no_acct), str(r.cd_acctit), amt(r.mn_bungae1), amt(r.mn_bungae2)].join("\u0000");
const KEEP = ["nm_project", "nm_dept", "nm_emp"] as const;

/** 엑셀 머리글 줄 → 위하고 분개장 줄 모양. 날짜를 못 읽으면 null. */
function toRaw(r: RawRow, lastDate: string | null): RawRow | null {
  const d = normDate(pick(r, "전표일자", "일자")) ?? (str(pick(r, "전표일자", "일자")) ? null : lastDate);
  if (!d) return null;
  const out: RawRow = {
    da_date: d, no_acct: str(pick(r, "전표번호")), cd_acctit: str(pick(r, "Code", "계정코드")), nm_acctit: str(pick(r, "계정과목")),
    mn_bungae1: pick(r, "차변"), mn_bungae2: pick(r, "대변"),
    cd_trade: str(pick(r, "Code_2", "거래처코드")), nm_trade: str(pick(r, "거래처", "거래처명")), nm_remark: str(pick(r, "적요")),
  };
  const proj = str(pick(r, "프로젝트")), dept = str(pick(r, "부서"));
  if (proj) out.nm_project = proj;
  if (dept) out.nm_dept = dept;
  return out;
}

const memo = new WeakMap<object, WeakMap<object, { rows: RawRow[]; months: string[] }>>();
const NONE = {};

/** 확장 분개장(ext)과 엑셀 분개장(excel) → 계산에 쓸 줄과 엑셀로 바꾼 달(YYYYMM). 엑셀을 안 쓰면 확장 줄 그대로. */
export function journalWithExcel(ext: Src | undefined, excel: Src | undefined): { rows: RawRow[]; months: string[] } {
  const a = (ext ?? NONE) as object, b = (excel ?? NONE) as object;
  let m = memo.get(a);
  if (!m) memo.set(a, (m = new WeakMap()));
  let r = m.get(b);
  if (!r) m.set(b, (r = build(ext, excel)));
  return r;
}

function build(ext: Src | undefined, excel: Src | undefined) {
  const extParts = Object.values(ext?.parts ?? {});
  const extRows = extParts.length === 1 ? extParts[0]!.rows : extParts.flatMap((p) => p.rows);
  const newest = extParts.map((p) => p.at).sort().at(-1) ?? "";
  // 늦게 받은 엑셀부터: 한 달은 그 달을 담은 가장 늦은 엑셀 파일 하나만 쓴다.
  const files = Object.values(excel?.parts ?? {}).filter((p) => p.at > newest).sort((x, y) => y.at.localeCompare(x.at));
  const byMonth = new Map<string, RawRow[]>();
  for (const f of files) {
    const got = new Map<string, RawRow[]>();
    let last: string | null = null;
    for (const r of f.rows) {
      const x = toRaw(r, last);
      if (!x) continue;
      last = x.da_date as string;
      const mo = last.slice(0, 6);
      if (byMonth.has(mo)) continue;
      (got.get(mo) ?? got.set(mo, []).get(mo)!).push(x);
    }
    for (const [mo, rows] of got) byMonth.set(mo, rows);
  }
  if (!byMonth.size) return { rows: extRows, months: [] };
  // 프로젝트·부서 이어받기: 같은 열쇠의 확장 줄(여럿이면 차례대로).
  const pool = new Map<string, RawRow[]>();
  for (const r of extRows) { const d = normDate(r.da_date); if (d && byMonth.has(d.slice(0, 6))) { const k = keyOf({ ...r, da_date: d }); (pool.get(k) ?? pool.set(k, []).get(k)!).push(r); } }
  const months = [...byMonth.keys()].sort();
  const fromExcel = months.flatMap((mo) => byMonth.get(mo)!.map((x) => {
    const src = pool.get(keyOf(x))?.shift();
    if (!src) return x;
    const add: RawRow = {};
    for (const k of KEEP) if (!str(x[k]) && str(src[k])) add[k] = src[k];
    return { ...x, ...add };
  }));
  const kept = extRows.filter((r) => { const d = normDate(r.da_date); return !(d && byMonth.has(d.slice(0, 6))); });
  return { rows: [...kept, ...fromExcel], months };
}
