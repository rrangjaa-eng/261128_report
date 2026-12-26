// 엑셀로 올린 분개장을 계산에 잇는다(제안서 2차 5-2 3번, 사용자 카드 2026-12-11 「확장 자료가 더 오래됐을 때만」).
// 엑셀 파일이 확장의 분개장보다 늦게 받은 것이면, 엑셀에 든 달만 엑셀 줄로 바꾼다(다른 달은 확장 줄 그대로).
// 엑셀 분개장에는 프로젝트·부서 칸이 없는 꼴이 있어, 같은 날짜·전표번호·계정·차변·대변·거래처의 확장 줄에서 이어받는다(없으면 비워 둠).
import { str } from "./str";
import type { RawRow } from "./journal";
import { normDate, receivedDay, receivedLimit } from "./journal";
import { journalMatcher, voucherNumber } from "./journalMatch";
import { cnt, readPair } from "./money";
import { dataParts, receivedAt } from "../profile";
import { addMonths } from "./util";

interface Part { at: string; rows: RawRow[] }
interface Src { parts?: Record<string, Part> }

const pick = (r: RawRow, ...ks: string[]) => { for (const k of ks) if (str(r[k])) return r[k]; return ""; };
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

/** lastDay: 이 줄들로 장부를 아는 마지막 날(YYYYMMDD) = 확장 분개장을 받은 날과 엑셀로 아는 날 중 늦은 날. 모르면 null.
 *  엑셀로 아는 날은 올린 날까지, 다만 엑셀이 담은 마지막 달이 끝난 다음 날까지(지난달만 담은 파일을 늦게 올려도 그 뒤 달을 받은 것이 되지 않게). */
type Out = { rows: RawRow[]; months: string[]; issues: string[]; /** 확장보다 늦게 올렸지만 확장 분개장에 없는 해라 안 쓴 것. */ unused: string[]; lastDay: string | null };
const memo = new WeakMap<object, WeakMap<object, Out>>();
const NONE = {};

/**
 * 확장 분개장(ext)과 엑셀 분개장(excel) → 계산에 쓸 줄, 엑셀로 바꾼 달(YYYYMM).
 * 엑셀을 안 쓰면 확장 줄 배열 그대로. 검토 반영(2026-12-11):
 * - 확장 분개장에 있는 해의 날짜만 쓴다(작년 엑셀이 올해 장부에 섞이지 않게). 확장 자료가 없으면 엑셀 그대로.
 * - 한 파일이 그달 일부 날짜만 담으면 그 파일의 첫 날짜~마지막 날짜 사이 확장 줄만 바꾼다.
 * - 전표번호는 확장 자료와 같은 자릿수로(0 채움), 줄마다 고유값(sq_acttax2 = x:파일:줄)을 붙여 똑같은 두 줄이 하나로 합쳐지지 않게.
 */
export function journalWithExcel(ext: Src | undefined, excel: Src | undefined): Out {
  const a = (ext ?? NONE) as object, b = (excel ?? NONE) as object;
  let m = memo.get(a);
  if (!m) memo.set(a, (m = new WeakMap()));
  let r = m.get(b);
  if (!r) m.set(b, (r = build(ext, excel)));
  return r;
}

function build(ext: Src | undefined, excel: Src | undefined): Out {
  const extParts = dataParts(ext).map(([, p]) => p);
  const extRows = extParts.length === 1 ? extParts[0]!.rows : extParts.flatMap((p) => p.rows);
  const newest = receivedAt(ext);
  const years = new Set<string>();
  const widths = new Set<number>();
  for (const r of extRows) {
    const d = normDate(r.da_date); if (d) years.add(d.slice(0, 4));
    const v = str(r.no_acct); if (/^\d+$/.test(v)) widths.add(v.length);
  }
  const width = widths.size === 1 ? [...widths][0]! : 0;
  const fixNo = (v: unknown) => { const n = voucherNumber(v); return width && /^\d+$/.test(n) ? n.padStart(width, "0") : n; };
  // 늦게 받은 엑셀부터: 한 달은 그 달을 담은 가장 늦은 엑셀 파일 하나만 쓴다. 바꾸는 날짜는 그 파일이 담은 첫~마지막 날짜.
  const files = Object.entries(excel?.parts ?? {}).filter(([, p]) => p.at > newest).sort(([, x], [, y]) => y.at.localeCompare(x.at));
  const issues: string[] = [];
  const unused: string[] = [];
  const original = { rows: extRows, months: [], issues, unused, lastDay: receivedDay(newest) };
  if (!files.length) return original;
  const match = journalMatcher(extRows);
  const byMonth = new Map<string, { rows: RawRow[]; from: string; to: string; at: string }>();
  for (const [name, f] of files) {
    const got = new Map<string, RawRow[]>();
    const pending: { row: RawRow; index: number }[] = [];
    const errors = new Map<string, number[]>();
    const error = (why: string, index: number) => (errors.get(why) ?? errors.set(why, []).get(why)!).push(index + 1);
    const other = new Set<string>();
    let last: string | null = null;
    f.rows.forEach((r, i) => {
      const x = toRaw(r, last);
      if (!x) { last = null; error("날짜 확인", i); return; }
      last = x.da_date as string;
      if (years.size && !years.has(last.slice(0, 4))) { other.add(last.slice(0, 4)); return; }
      const mo = last.slice(0, 6);
      if (byMonth.has(mo)) return;
      if (!x.cd_acctit) { error("계정코드 확인", i); return; }
      if ("error" in readPair(x.mn_bungae1, x.mn_bungae2)) { error("금액 확인", i); return; }
      x.no_acct = fixNo(x.no_acct);
      pending.push({ row: x, index: i });
      x.sq_acttax2 = `x:${name}:${i}`;
      (got.get(mo) ?? got.set(mo, []).get(mo)!).push(x);
    });
    if (other.size) unused.push(`${name}의 ${[...other].sort().join("·")}년 전표는 자동으로 받은 장부에 없는 해라 쓰지 않음`);
    for (const index of match(pending)) error("거래처·소속 확인", index);
    // 자료 줄 번호는 머리글·합계 등을 뺀 저장 자료 기준이다.
    if (errors.size) {
      const reasons = [...errors].map(([why, ns]) => `자료 행 번호 ${ns.slice(0, 5).join(", ")}${ns.length > 5 ? ` 외 ${cnt(ns.length - 5)}행` : ""} ${why}`);
      issues.push(`${name} 계산 반영 보류 · ${reasons.join(" / ")} 후 다시 올려 주세요`);
      continue;
    }
    for (const [mo, rows] of got) {
      const ds = rows.map((x) => x.da_date as string).sort();
      byMonth.set(mo, { rows, from: ds[0]!, to: ds.at(-1)!, at: f.at });
    }
  }
  if (!byMonth.size) return original;
  const replaced = (r: RawRow) => { const d = normDate(r.da_date); const b = d ? byMonth.get(d.slice(0, 6)) : undefined; return !!b && d! >= b.from && d! <= b.to; };
  const months = [...byMonth.keys()].sort();
  const fromExcel = months.flatMap((mo) => byMonth.get(mo)!.rows);
  const kept = extRows.filter((r) => !replaced(r));
  const days = months.map((mo) => { const d = receivedDay(byMonth.get(mo)!.at); return d && receivedLimit(d, `${addMonths(mo, 1)}01`); });
  const lastDay = [receivedDay(newest), ...days].filter((d): d is string => !!d).sort().at(-1) ?? null;
  return { rows: [...kept, ...fromExcel], months, issues, unused, lastDay };
}
