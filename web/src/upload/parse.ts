// 올린 엑셀의 표(칸 목록) → 저장할 줄 목록. 화면·저장소·네트워크에 손대지 않는 순수 함수다.
// 머리글 이름과 모양은 위하고 엑셀 저장 파일에 맞춘 것이다. 계산은 하지 않고 줄만 옮긴다.
import type { Capture } from "../profile";
import { scrubRow } from "./scrub";
import { cnt } from "../calc/money";

export type Grid = unknown[][];
export type UploadKind = "upload_journal" | "upload_sales_purchase" | "upload_tax_invoice" | "upload_fundplan" | "upload_old_projects";

export const KINDS: Record<UploadKind, { label: string; short: string; need: string }> = {
  upload_journal: { label: "위하고 분개장(엑셀)", short: "분개장(엑셀)", need: "전표번호·계정과목·차변·대변" },
  upload_sales_purchase: { label: "위하고 매입매출장(엑셀)", short: "매입매출장(엑셀)", need: "구분·전표일자·공급가액·부가세·매입/매출유형" },
  upload_tax_invoice: { label: "전자세금계산서(엑셀)", short: "전자세금계산서(엑셀)", need: "일자·공급가액·부가세·차변계정·대변계정" },
  upload_fundplan: { label: "자금계획서(엑셀)", short: "자금계획서(엑셀)", need: "자금구분, 또는 일자·항목명·입금액·지출액" },
  // 예전 인트라넷(2025~2026.3) 완료보고서 목록. 예전 프로그램이 PC 수집\예전인트라넷\old_projects_연도.csv 로 저장해 둔 것.
  upload_old_projects: { label: "예전 인트라넷 프로젝트(CSV)", short: "예전 인트라넷 프로젝트", need: "내부번호·행사명·사전견적·실행가·수익율" },
};

export class UploadError extends Error {}

export interface Parsed { kind: UploadKind; rows: Record<string, unknown>[] }

const HEAD_ROWS = 20;
const squash = (v: unknown) => String(v ?? "").replace(/\s+/g, "");
const cell = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : v ?? "");
const blank = (v: unknown) => squash(v) === "";

// 머리글 줄(공백 뺀 칸 이름들)이 어떤 자료인가. 먼저 맞는 것을 쓴다.
const RULES: [UploadKind, (h: string[]) => boolean][] = [
  ["upload_old_projects", (h) => has(h, "내부번호", "행사명", "사전견적", "견적금액", "실행가") && (h.includes("수익율") || h.includes("수익률"))],
  ["upload_sales_purchase", (h) => has(h, "구분", "전표일자", "공급가액", "부가세", "매입/매출유형")],
  ["upload_tax_invoice", (h) => has(h, "일자", "공급가액", "부가세", "차변계정", "대변계정")],
  ["upload_journal", (h) => has(h, "전표번호", "계정과목", "차변", "대변")],
  ["upload_fundplan", (h) => h[0] === "자금구분" || has(h, "일자", "항목명", "입금액", "지출액")],
];
const has = (h: string[], ...names: string[]) => names.every((n) => h.includes(n));
const kindOfRow = (row: unknown[]) => RULES.find(([, ok]) => ok(row.map(squash)))?.[0] ?? null;

const TOTAL = /^(합계|소계|총계|월계|누계|일계|분기누계|반기누계)/;
const TOTAL_EXACT = /^(합계|소계|총계|월계|누계|일계|분기누계|반기누계|거래처별소계)$/;
const PAGE_HEAD = /^(회사명|기간:|계획기간|단위\(원\)|자금계획서$|분개장$)/;
const DATE_LIKE = /^(\d{4}[-./]\d{1,2}[-./]\d{1,2}|\d{1,2}[-/]\d{1,2})/;

/** 합계·소계 같은 묶음 줄인가. 날짜가 읽히는 줄은 실제 전표로 본다.
 *  이어지는 전표 줄(일자 빈칸)의 적요가 '합계…'로 시작할 수 있으므로, 표시가 있는 줄을 알아보는 데는
 *  앞 두 칸과 '[ 월계 ]'처럼 괄호로 감싼 칸만 본다. */
function isTotal(vals: unknown[], dateVal: unknown): boolean {
  if (dateVal !== undefined && DATE_LIKE.test(squash(dateVal))) return false;
  return vals.some((v, i) => {
    const raw = squash(v);
    const s = raw.replace(/^[[\]()<>【】「」]+/, "");
    if (i > 1 && s === raw && !TOTAL_EXACT.test(s)) return false;   // 셋째 칸부터는 괄호로 감싸거나 낱말 하나뿐인 칸만
    return TOTAL.test(s) || s.includes("거래처별소계");
  });
}

function names(header: unknown[]): string[] {
  const seen: Record<string, number> = {};
  return header.map((h, i) => {
    const base = squash(h) || `칸${i + 1}`;
    seen[base] = (seen[base] ?? 0) + 1;
    return seen[base] === 1 ? base : `${base}_${seen[base]}`;
  });
}

/** 위쪽 글자(제목줄)나 파일 이름에서 매입/매출을 알아본다. 모르면 null. */
function sideOf(text: string): "매입" | "매출" | null {
  const t = text.replace(/매입매출/g, "");
  const buy = t.includes("매입"), sell = t.includes("매출");
  return buy === sell ? null : buy ? "매입" : "매출";
}

function parseGrid(grid: Grid, kind: UploadKind, at: number, fileName: string): Record<string, unknown>[] {
  const top = grid.slice(0, 40).flat().map((v) => String(v ?? "")).join(" ");
  const period = /기\s*간\s*:\s*(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(top);
  const plan = /계획기간\s*:\s*(\d{4})\s*년\s*(\d{1,2})\s*월/.exec(top);
  const extra: Record<string, unknown> = {};
  if (kind === "upload_fundplan" && plan) extra["계획기간"] = `${plan[1]}-${plan[2]!.padStart(2, "0")}`;
  let head = names(grid[at]!);
  if (kind === "upload_tax_invoice" && !head.includes("구분")) {
    const side = sideOf(grid.slice(0, at).flat().map((v) => String(v ?? "")).join(" ")) ?? sideOf(fileName);
    if (side) extra["구분"] = side;
  }
  let section: string | null = null;
  const out: Record<string, unknown>[] = [];
  for (const raw of grid.slice(at + 1)) {
    const vals = raw.map(cell);
    const filled = vals.filter((v) => !blank(v));
    if (!filled.length) continue;
    if (kindOfRow(vals) === kind) { head = names(vals); continue; }          // 쪽마다 되풀이되는 머리글
    if (filled.every((v) => PAGE_HEAD.test(squash(v)))) continue;            // 쪽 머리(회사명·기간)
    const first = squash(vals[0]);
    if (kind === "upload_fundplan" && first.startsWith("▶")) { section = first.slice(1); continue; }
    if (kind === "upload_fundplan" && first === "계") continue;               // 구분 합계
    const dateCol = head.indexOf("전표일자") >= 0 ? head.indexOf("전표일자") : head.indexOf("일자");
    if (isTotal(vals, dateCol >= 0 ? vals[dateCol] : undefined)) continue;
    const row: Record<string, unknown> = { ...extra };
    if (section) row["구분"] = section;
    head.forEach((n, i) => { row[n] = vals[i] ?? ""; });
    // 인쇄 저장 분개장의 'MM/DD' 일자에 기간의 해를 붙인다(시작 월일보다 앞이면 다음 해).
    const md = /^(\d{1,2})\/(\d{1,2})$/.exec(squash(row["일자"]));
    if (kind === "upload_journal" && period && md) {
      const [m, d, sm, sd] = [+md[1]!, +md[2]!, +period[2]!, +period[3]!];
      const y = +period[1]! + (m < sm || (m === sm && d < sd) ? 1 : 0);
      row["일자"] = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    out.push(scrubRow(row));
  }
  return out;
}

/** 시트들 중 머리글을 알아보는 첫 시트를 읽는다. 모르면 UploadError. */
export function parseSheets(sheets: Grid[], fileName: string): Parsed {
  for (const grid of sheets) {
    for (let i = 0; i < Math.min(HEAD_ROWS, grid.length); i++) {
      const kind = kindOfRow(grid[i] ?? []);
      if (kind) return { kind, rows: parseGrid(grid, kind, i, fileName) };
    }
  }
  const want = Object.values(KINDS).map((k) => `${k.short}: ${k.need}`).join(" / ");
  throw new UploadError(`${fileName}: 어떤 자료인지 알 수 없습니다. 위쪽 ${cnt(HEAD_ROWS)}행 안에 이런 머리글이 있어야 합니다 — ${want}`);
}

/** 읽은 파일 하나를 그 자료의 한 칸(파일 이름)으로 더한다. 같은 이름은 바꾼다. */
export function mergeUpload(prev: Capture | undefined, kind: UploadKind, fileName: string, rows: Record<string, unknown>[], at: string): Capture {
  return { label: KINDS[kind].label, parts: { ...(prev?.parts ?? {}), [fileName]: { at, rows } } };
}
