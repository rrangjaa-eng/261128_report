// 모은 자료를 "어떤 칸이 있고 얼마나 채워졌나"로만 요약한다. 금액 같은 값은 결과에 담지 않는다.

import { parseAmount } from "./calc/money";
import { partYear } from "../../server/source-merge.mjs";

export type Kind = "날짜" | "숫자" | "글자" | "빈칸";
/** info: 확장 0.4.0이 화면 조각에 붙이는 설명(기준일·받은시각·받은줄수·전체건수 등). */
/** at = 받은 때(화면에 보임), put = 백업에서 되돌린 때(다른 PC와 견줄 때만 씀). */
export interface Part { at: string; put?: string; rows: Record<string, unknown>[]; info?: Record<string, string | number> }
export interface Capture { label: string; parts: Record<string, Part>; at?: string; removed?: Record<string, string> }

/** 「진단」 조각: 확장이 못 받은 까닭을 남긴 것. 받은 자료가 아니다. */
export const DIAG_PART = "진단";
/** 자료 조각(「진단」 조각을 뺀 것)만. 조각을 도는 곳은 모두 이것을 쓴다. */
export const dataParts = <P>(src: { parts?: Record<string, P> } | null | undefined): [string, P][] =>
  Object.entries(src?.parts ?? {}).filter(([k]) => k !== DIAG_PART);
/** 받은 때 = 가장 늦게 받은 자료 조각의 시각. 없으면 "". 「진단」 조각은 받은 것이 아니므로 넣지 않는다(중복 계산 조사 묶음 2, 2026-12-17). */
export const receivedAt = <P extends { at?: string }>(src: { parts?: Record<string, P> } | null | undefined): string =>
  dataParts(src).map(([, p]) => String(p.at ?? "")).filter(Boolean).sort().at(-1) ?? "";
/** 카드 목록의 받은 때. 한 자리에 여러 해를 두고 1~3월에는 작년 것도 다시 받으므로, 가장 늦은 해의 조각만 본다.
 *  해가 바뀌었는데 작년 것만 받았으면(올해 것을 못 받음) 그해 마지막 날까지만 받은 것이다. */
const cardReceivedAt = (c: Capture): string => {
  const ps = dataParts(c.parts ? c : null).map(([k, p]) => ({ y: String(partYear(k) || ""), p })), last = ps.map((x) => x.y).sort().at(-1) ?? "";
  const at = receivedAt({ parts: Object.fromEntries(ps.filter((x) => x.y === last).map((x, i) => [String(i), x.p])) }), end = `${last}-12-31T14:59:59Z`;
  return last && at > end ? end : at;
};
/** 자료 하나의 받은 때(화면의 「마지막 받은 때」와 확장의 자동 수집이 함께 씀). */
export const updatedAtOf = (source: string, c: Capture): string => (source === "wehago_card" ? cardReceivedAt(c) : receivedAt(c));
export interface Column { name: string; filled: number; kind: Kind }
export interface Summary {
  source: string; label: string; rows: number; parts: number; updatedAt: string;
  dateRange: { column: string; from: string; to: string } | null;
  columns: Column[];
}

// 연도 1990~2099, 월 01~12, 일 01~31 인 것만 날짜로 본다(8자리 금액·코드를 날짜로 보지 않게).
const DATE = /^((?:199|20\d)\d)[-./]?(0[1-9]|1[0-2])[-./]?(0[1-9]|[12]\d|3[01])(?:\D|$)/;
const isBlank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";

/** 채워진 값의 80% 이상이 날짜면 날짜, 숫자면 숫자, 아니면 글자. 다 비었으면 빈칸. */
export function kindOf(values: unknown[]): Kind {
  const vals = values.filter((v) => !isBlank(v)).map((v) => String(v).trim());
  if (!vals.length) return "빈칸";
  const share = (ok: (v: string) => boolean) => vals.filter(ok).length / vals.length;
  if (share((v) => DATE.test(v)) >= 0.8 && vals.every((v) => v.replace(/\D/g, "").length >= 8)) return "날짜";
  if (share((v) => parseAmount(v) !== null) >= 0.8) return "숫자";
  return "글자";
}

const isoDate = (v: unknown) => {
  const m = DATE.exec(String(v).trim());
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

const once = <T>(make: () => T) => { let got: { v: T } | null = null; return () => (got ??= { v: make() }).v; };

export function profile(captures: Record<string, Capture>): Summary[] {
  return Object.entries(captures).map(([source, c]) => {
    const parts = Object.values(c.parts);
    const rows = parts.flatMap((p) => p.rows);
    // 항목과 기간은 자료 화면만 쓴다. 값 수십만 개를 읽는 일이라 볼 때 한 번만 센다(2026-12-28 사이트 느림).
    const cols = once((): Column[] => [...new Set(rows.flatMap((r) => Object.keys(r)))].map((name) => {
      const vals = rows.map((r) => r[name]);
      return { name, filled: rows.length ? vals.filter((v) => !isBlank(v)).length / rows.length : 0, kind: kindOf(vals) };
    }));
    const range = once((): Summary["dateRange"] => {
      const dateCol = cols().filter((x) => x.kind === "날짜").sort((a, b) => b.filled - a.filled)[0];
      if (!dateCol) return null;
      const ds = rows.map((r) => isoDate(r[dateCol.name])).filter((d): d is string => !!d).sort();
      return ds.length ? { column: dateCol.name, from: ds[0]!, to: ds[ds.length - 1]! } : null;
    });
    const updatedAt = updatedAtOf(source, c);
    return { source, label: c.label, rows: rows.length, parts: parts.length, updatedAt, get dateRange() { return range(); }, get columns() { return cols(); } };
  });
}
