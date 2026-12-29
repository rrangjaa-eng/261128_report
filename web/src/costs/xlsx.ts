// 비용표 → 첨부 양식(260722 상반기비용.xlsx) 모양의 엑셀. 숫자는 숫자 칸(#,##0), 비중은 0.0%.
// 양식: 묶음(행사비용·경비)마다 「기간 : … / 단위 “원”」 줄과 머리칸(항목·세부·합계·비중·달), 항목 칸은 세부 줄만큼 세로로 합침,
// 세부가 없으면 항목·세부 칸을 가로로 합침, 묶음 끝에 「… 합계」. 급여 줄은 달별 칸을 「개별내역 공개 불가」로(공유용, 끌 수 있음).
import { escapeText as esc } from "../escape";
import { zipStore } from "../transfer/xlsx";
import { hasSubs, isSalary, type CostTable } from "./table";

const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const col = (i: number) => String.fromCharCode(65 + i);   // 칸은 많아야 4 + 12 = 16(P)

// 스타일 번호(cellXfs 순서)
export const S = { text: 1, num: 2, pct: 3, head: 4, gText: 5, gNum: 6, gPct: 7, title: 8, vText: 9, vPct: 10, center: 11 } as const;
const STYLES = `${X}<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="0.0%"/></numFmts>
<fonts count="2"><font><sz val="10"/><name val="맑은 고딕"/></font><font><b/><sz val="10"/><name val="맑은 고딕"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"/><right style="thin"/><top style="thin"/><bottom style="thin"/><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="12">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"><alignment vertical="center"/></xf>
<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="3" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="1" fillId="2" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

export type Cell = { v: string | number | null; s: number };

export interface XlsxOpt { deptLabel: string; hideSalary: boolean }

/** 엑셀에 넣을 줄(칸 값·스타일)과 합칠 범위. 시험에서 이것만 본다. */
export function costSheet(t: CostTable, o: XlsxOpt): { rows: Cell[][]; merges: string[] } {
  const nm = t.months.length, width = 4 + nm, last = col(width - 1);
  const rows: Cell[][] = [], merges: string[] = [];
  const share = (v: number) => (t.total ? Math.round((v / t.total) * 10000) / 10000 : null);
  const num = (v: number, s: number = S.num): Cell => ({ v: v === 0 ? null : v, s });
  const period = `${t.months[0]!.slice(0, 4)}-${t.months[0]!.slice(4)} ~ ${t.months.at(-1)!.slice(0, 4)}-${t.months.at(-1)!.slice(4)}`;
  const monthHead = t.months.map((m) => ({ v: `${Number(m.slice(4))}월`, s: S.head }));
  for (const g of t.groups) {
    if (!g.parents.length) continue;
    if (rows.length) rows.push([]);
    const r0 = rows.length + 1;
    rows.push([{ v: ` 기간 : ${period} / 부서 : ${o.deptLabel} / 단위 “원”`, s: S.title }]);
    merges.push(`A${r0}:${last}${r0}`);
    rows.push([{ v: "항목", s: S.head }, { v: "", s: S.head }, { v: "합계", s: S.head }, { v: "비중", s: S.head }, ...monthHead]);
    merges.push(`A${r0 + 1}:B${r0 + 1}`);
    for (const p of g.parents) {
      const salary = o.hideSalary && isSalary(p.code);
      const monthCells = (ms: number[]): Cell[] => (salary ? [{ v: "개별내역 공개 불가", s: S.center }, ...Array(nm - 1).fill({ v: null, s: S.center })] : ms.map((v) => num(v)));
      const salaryMerge = (r: number) => { if (salary && nm > 1) merges.push(`E${r}:${last}${r}`); };
      if (!hasSubs(p)) {
        const r = rows.length + 1;
        rows.push([{ v: p.name, s: S.text }, { v: null, s: S.text }, num(p.total), { v: share(p.total), s: S.pct }, ...monthCells(p.months)]);
        merges.push(`A${r}:B${r}`); salaryMerge(r);
        continue;
      }
      const top = rows.length + 1;
      p.subs.forEach((s, i) => {
        const r = rows.length + 1;
        rows.push([{ v: i === 0 ? p.name : null, s: S.vText }, { v: s.name, s: S.text }, num(s.total), { v: i === 0 ? share(p.total) : null, s: S.vPct }, ...monthCells(s.months)]);
        salaryMerge(r);
      });
      const bottom = rows.length;
      if (bottom > top) merges.push(`A${top}:A${bottom}`, `D${top}:D${bottom}`);
    }
    const r = rows.length + 1;
    rows.push([{ v: `${g.label} 합계`, s: S.gText }, { v: null, s: S.gText }, num(g.total, S.gNum), { v: share(g.total), s: S.gPct }, ...g.months.map((v) => num(v, S.gNum))]);
    merges.push(`A${r}:B${r}`);
  }
  if (rows.length) {
    rows.push([]);
    const r = rows.length + 1;
    rows.push([{ v: "비용 합계", s: S.gText }, { v: null, s: S.gText }, num(t.total, S.gNum), { v: share(t.total), s: S.gPct }, ...t.monthsTotal.map((v) => num(v, S.gNum))]);
    merges.push(`A${r}:B${r}`);
  }
  return { rows, merges };
}

export function costXlsx(t: CostTable, o: XlsxOpt): Uint8Array {
  const { rows, merges } = costSheet(t, o);
  return bookXlsx("비용표", rows, [22, 18, 15, 8, ...t.months.map(() => 13)], merges);
}
/** 시트 하나짜리 엑셀(숫자 칸·합친 칸·칸 너비, A4 가로 한 쪽 너비로 인쇄). 비용표와 「엑셀로 받기」(sheetXlsx.ts)가 함께 쓴다. */
export function bookXlsx(name: string, rows: readonly Cell[][], widths: readonly number[], merges: readonly string[] = []): Uint8Array {
  const body = rows.map((r, i) => `<row r="${i + 1}">${r.map((c, j) => {
    const ref = `${col(j)}${i + 1}`;
    if (c.v === null || c.v === "") return `<c r="${ref}" s="${c.s}"/>`;
    if (typeof c.v === "number") return `<c r="${ref}" s="${c.s}"><v>${c.v}</v></c>`;
    return `<c r="${ref}" s="${c.s}" t="inlineStr"><is><t xml:space="preserve">${esc(c.v)}</t></is></c>`;
  }).join("")}</row>`).join("");
  const cols = `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>`;
  const mc = merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` : "";
  return zipStore([
    ["[Content_Types].xml", `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ["_rels/.rels", `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ["xl/workbook.xml", `${X}<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ["xl/styles.xml", STYLES],
    ["xl/worksheets/sheet1.xml", `${X}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>${cols}<sheetData>${body}</sheetData>${mc}<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`],
  ]);
}
