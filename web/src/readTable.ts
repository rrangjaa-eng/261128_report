// 화면에 그려진 표의 줄을 그대로 읽어 종이(printpick.ts)와 엑셀(sheetXlsx.ts)로 옮기는 한 곳. 숫자를 다시 셈하지 않는다.
import { parseAmount } from "./calc/money";

/** 줄 종류: h 굵은 이름 · d 딸린 줄 · t 중간 합계 · f 마지막 합계. */
type Kind = "" | "h" | "d" | "t" | "f";
/** x = 글 칸(숫자가 아님) */
export interface PaperTable { title: string; unit: boolean; /** 빈 칸을 「—」로 채우지 않는다(화면에서 비워 둔 칸) */ blank?: boolean; first?: string; cols: { name: string; x: boolean }[]; rows: { name: string; kind: Kind; cells: string[] }[] }
/** est = 예상한 세금이 든 서류, note = 무엇으로 거른 표인지, 결산은 몇 년 결산인지. */
export interface PaperDoc { name: string; est: boolean; note?: string; tables: PaperTable[] }

/** 합친 칸을 펴서 칸 수를 머리줄과 맞춘다. 글은 첫 칸에. */
export const spread = (cells: readonly { text: string; span: number }[], n: number): string[] => {
  const xs = cells.flatMap((c) => [c.text, ...Array<string>(Math.max(c.span, 1) - 1).fill("")]).slice(0, n);
  return [...xs, ...Array<string>(n - xs.length).fill("")];
};

const flat = (t: string) => t.replace(/\s+/g, " ").trim();
/** 칸의 글. 화면에서 한 줄씩 나눈 칸(.ln, 세율 구간)은 종이에서도 한 줄씩. */
export const textOf = (e: Element | null | undefined): string => { const ln = Array.from(e?.querySelectorAll(".ln") ?? []); return ln.length ? ln.map((l) => flat(l.textContent ?? "")).join("\n") : flat(e?.textContent ?? ""); };
/** 이름 칸: 단추나 첫 글만(아래 짧은 뜻과 코드는 화면에만). */
export function nameOf(cell: Element): string {
  const c = cell.cloneNode(true) as Element;
  c.querySelectorAll("small, .ft-dir").forEach((s) => s.remove());
  return textOf(c);
}
/** 칸 이름과 그 옆 작은 글(「지금까지 1~11월」)은 사이를 띄운다. 정렬 방향 표시(▼)는 화면에만. */
const headOf = (h: Element) => { const c = h.cloneNode(true) as Element; c.querySelectorAll(".ft-dir").forEach((d) => d.remove()); return Array.from(c.childNodes, (n) => (n.textContent ?? "").trim()).filter(Boolean).join(" "); };
/** 목록 칸의 글: 누르는 단추와 화면 전용 글은 빼고, 고르고 적는 칸은 그 값만. 작은 글 앞뒤는 띄운다. */
function listText(cell: Element): string {
  const c = cell.cloneNode(true) as Element, q = "select, input:not([type='checkbox'], [type='radio'], [type='hidden'])";
  const typed = Array.from(cell.querySelectorAll<HTMLInputElement | HTMLSelectElement>(q), (e) => (e instanceof HTMLSelectElement ? textOf(e.selectedOptions[0]) : e.value));
  c.querySelectorAll(q).forEach((e, i) => e.replaceWith(typed[i]!));
  c.querySelectorAll(".vl-seg").forEach((g) => g.replaceWith(textOf(g.querySelector("[aria-pressed='true']"))));   // 나란한 고르기 단추는 고른 것만
  c.querySelectorAll(".btn, .tool-btn, .link-btn, .linklike, .no-print, [hidden], input, details").forEach((e) => e.remove());
  c.querySelectorAll("small, br").forEach((e) => { e.before(" "); e.after(" "); });
  return textOf(c);
}
function kindOf(tr: Element): Kind {
  for (const k of ["h", "d", "t", "f"] as const) if (tr.classList.contains(`fs-${k}`)) return k;
  return tr.matches(".sum, .ft-gh") ? "t" : tr.classList.contains("kid") ? "d" : "";
}
/** skip = 옮기지 않는 칸. list = 자금·프로젝트처럼 줄이 목록인 표: 이름 옆 작은 글(코드·건수)도 옮기고, 묶음 줄의 합친 칸은 펴서 넣는다(아니면 칸 수가 다른 줄은 화면에서만 보는 것이라 뺀다). 찾기로 거른 줄(ft-off)과 펼친 내역(xr)은 빼고, 접어 둔 묶음(「정한 값」은 data-in)과 휴대폰에서 아직 안 편 줄은 넣는다. */
export function readTable(table: HTMLTableElement, title: string, unit: boolean, skip: string, list = false): PaperTable {
  const heads = Array.from(table.tHead?.rows[0]?.cells ?? []), keep = heads.map((h, i) => (i > 0 && !(skip && h.matches(skip)) ? i : 0)).filter(Boolean);
  const rows = [...Array.from(table.tBodies).filter((b) => !b.matches(".no-print, [hidden]")), ...(table.tFoot ? [table.tFoot] : [])].flatMap((b) => Array.from(b.rows)).filter((r) => !r.matches(".xr, .ft-off, .no-print") && (!r.hidden || r.matches("[data-in]")) && (list || r.cells.length === heads.length));
  const cells = (r: HTMLTableRowElement) => (list ? spread(Array.from(r.cells, (c) => ({ text: listText(c), span: c.colSpan })), heads.length) : Array.from(r.cells, textOf));
  return {
    title, unit, blank: list, first: heads[0] ? nameOf(heads[0]) : "",
    cols: keep.map((i) => ({ name: headOf(heads[i]!), x: !heads[i]!.matches(".n") })),
    // 줄이 없으면 화면에 적힌 안내 한 줄을 그대로 옮긴다. 그 줄도 찾기로 숨었으면(「정한 값」) 없다고 적는다
    rows: !rows.length && table.tBodies[0]?.rows[0] ? [{ name: table.tBodies[0].rows[0].hidden ? "맞는 줄이 없습니다" : textOf(table.tBodies[0].rows[0]), kind: "", cells: [] }] : rows.map((r) => { const xs = cells(r); return { name: list ? xs[0]! : nameOf(r.cells[0]!), kind: kindOf(r), cells: keep.map((i) => xs[i]!) }; }),
  };
}
const shown = (box: ParentNode, q: string) => Array.from(box.querySelectorAll<HTMLElement>(q)).filter((e) => { const p = e.closest("[hidden]"); return !p || p === box || !box.contains(p); });
/** 표 한 장(.sheet-box)에서 지금 고른 보기의 표. 고른 팀과 찾은 말도 적는다(적지 않으면 일부 금액을 전체로 읽는다). */
function sheetOf(box: HTMLElement, name: string, est: boolean, read: (t: HTMLTableElement) => PaperTable): PaperDoc | null {
  const table = (shown(box, "table.csh, table.vl") as HTMLTableElement[]).find((t) => !t.matches(".csh-l"));
  if (!table) return null;
  const dept = shown(box, 'select[data-k="dept"]')[0] as HTMLSelectElement | undefined, find = shown(box, ".ft-find input, [data-values-find]")[0] as HTMLInputElement | undefined;
  const by = [...shown(box, ".ft-chip[data-ftk][aria-pressed='true']:not([data-ftk='all'])"), ...shown(box, ".ft-chip[data-ftg][aria-pressed='true']:not([data-ftg=''])")].map((b) => (b.firstChild?.textContent ?? "").trim());
  const year = table.matches(".vl") ? box.closest<HTMLElement>("[data-year]")?.dataset.year : "";   // 결산할 해는 기준일의 해와 다를 수 있다
  const notes = [year ? `${year}년 결산` : "", textOf(shown(box, ".cs-t h2")[0]), dept && dept.value !== "*" ? `${textOf(dept.selectedOptions[0])}만` : "", by.join(", "), find?.value.trim() ? `「${find.value.trim()}」으로 찾은 줄만` : ""].filter(Boolean);
  return { name, est, note: notes.join(", "), tables: [read(table)] };
}
/** 손익·비용표·경영 살핌: 확인할 것은 화면에만(경영 살핌은 까닭이 표의 뜻이라 함께). */
export const readSheet = (box: HTMLElement, name: string, est: boolean, why: boolean): PaperDoc | null => sheetOf(box, name, est, (t) => readTable(t, name, !why, why ? "" : ".wy"));
const inWon = (t: HTMLTableElement) => !t.matches(".csh-watch, .csh-wn, .csh-up, .csh-doc, .vl") && Array.from(t.tBodies).flatMap((b) => Array.from(b.rows)).filter((r) => !r.matches(".xr")).flatMap((r) => Array.from(r.cells)).filter((c) => c.matches(".n")).some((c) => Number.isInteger(parseAmount(textOf(c).replace(/^[−+-]/, ""))));
/** 자금·프로젝트·자료·할 일: 처리 단추 칸만 빼고 확인할 것까지. 금액이 든 숫자 칸이 있을 때만 「단위: 원」(줄 수·건수뿐인 표와, 줄마다 단위가 다른 경영 살핌은 적지 않는다). */
export const readList = (box: HTMLElement, name: string): PaperDoc | null => sheetOf(box, name, false, (t) => readTable(t, name, inWon(t), ".act", true));
/** 지금 보이는 화면의 표 한 장. 없으면 null. */
export function readScreen(name: string): PaperDoc | null {
  const box = Array.from(document.querySelectorAll<HTMLElement>(".page:not([hidden]) .sheet-box")).find((b) => b.getClientRects().length);
  return box ? readList(box, name) : null;
}
