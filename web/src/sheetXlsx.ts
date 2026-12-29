// 표 한 장 화면의 「엑셀로 받기」(9-6, 2026-12-29): 화면에 보이는 표(고른 보기·거르기·찾기 그대로)를 엑셀 한 장으로. 읽기는 종이와 같은 readTable.ts.
import { bookXlsx, S, type Cell } from "./costs/xlsx";
import { amt, parseLooseAmount } from "./calc/money";
import type { PaperDoc } from "./readTable";

/** 표 칸의 글이 온전히 숫자(또는 비율)면 그 값. 「3건」·「모름」처럼 글이 섞이면 null. */
export function numOf(t: string): { v: number; pct: boolean } | null {
  const s = t.trim(), pct = s.endsWith("%");
  if (!/^[−+-]?\d/.test(s)) return null;   // 괄호로 싼 글은 숫자 칸이 아니다
  const n = parseLooseAmount(s.replace(/^−/, "-").replace(/^\+/, ""), ["%"]);
  return n === null ? null : { v: pct ? Number((n / 100).toFixed(6)) : n, pct };
}
export function tableRows(d: PaperDoc, date: string): Cell[][] {
  const t = d.tables[0]!, unknown: string[] = [];
  // 「3,000 · 모름 1건」은 더한 값을 숫자로 두고(더하고 걸러 쓸 수 있게) 모름은 표 아래에 적는다
  const known = (v: string, row: string, col: string): string => { const m = /^(.*\S) · (모름 \S+건)$/.exec(v); if (!m || !numOf(m[1]!)) return v; unknown.push(`${row}의 ${col}: ${m[2]}은 더하지 않음`); return m[1]!; };
  const cell = (v: string, x: boolean, bold: boolean): Cell => {
    const n = x ? null : numOf(v);
    return n ? { v: n.v, s: n.pct ? (bold ? S.gPct : S.pct) : bold ? S.gNum : S.num } : { v: v === "—" || v === "" ? null : v, s: bold ? S.gText : S.vText };
  };
  return [
    [{ v: [d.name, `${date} 기준`, d.note, t.unit ? "단위: 원" : ""].filter(Boolean).join(" · "), s: S.title }],
    [t.first ?? "", ...t.cols.map((c) => c.name)].map((v) => ({ v, s: S.head })),
    ...t.rows.map((r) => { const b = r.kind === "t" || r.kind === "f"; return [cell(r.name, true, b), ...r.cells.map((c, i) => cell(t.cols[i]!.x ? c : known(c, r.name, t.cols[i]!.name), t.cols[i]!.x, b))]; }),
    ...unknown.map((v): Cell[] => [{ v, s: S.vText }]),
  ];
}
/** 칸 너비: 가장 긴 글에 맞추되 8~60(한글 한 글자는 두 칸). */
const widthOf = (vs: (string | number | null | undefined)[]) => Math.min(60, Math.max(8, ...vs.map((v) => (typeof v === "number" ? amt(v) : v ?? "").replace(/[^\x00-\xff]/g, "xx").length + 2)));
export function sheetXlsx(d: PaperDoc, date: string): Uint8Array {
  const rows = tableRows(d, date);
  return bookXlsx("표", rows, rows[1]!.map((_, i) => widthOf(rows.slice(1).map((r) => r[i]?.v))));
}
