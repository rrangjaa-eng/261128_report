// 자료 › 엑셀 업로드·백업(#data/upload) 표 한 장(승인 목업 2026-12-27): 엑셀 업로드 여섯 줄 · 백업과 되돌리기 세 줄. 그리기만 한다.
// 올린 분개장을 계산에 쓰는지는 calc/excelJournal.ts(main.ts excelNotes)가, 올려야 하는 파일은 점검(rows 의 _upload)이 정한다. 움직임은 upload/ui.ts.
import { linesOf, say, sayHtml } from "../calc/how";
import type { Captures } from "../localstore";
import type { CompareRow } from "../backup/compare";
import { describePoint, type SavedPoint } from "../backup/saved";
import { CARD_EXCEL } from "../calc/recurring";
import { cnt } from "../calc/money";
import { seoulWhen } from "../calc/util";
import { dataParts, type Part } from "../profile";
import type { Check } from "../report/model";
import { esc } from "../report/format";
import { caret, dTd, nTd, pair, sheetBox, sub, tTd, th } from "../report/sheet";
import { KINDS, type UploadKind } from "./parse";

export const UPLOAD_SHEET = "upload-sheet";
const COLS = 6;

export interface UploadView {
  /** 계산에 들어간 자료 전부(확장 + 올린 것). 위하고에 올려 자동으로 받은 롯데카드를 여기서 읽는다. */
  all: Captures;
  /** 이 화면에서 올린 것. */
  uploads: Captures;
  checks: readonly Check[];
  /** 확장이 자료를 받아 주는지(null = 아직 확인 중). */
  extension: boolean | null;
  /** 클라우드에 올려 둔 자료를 보는 중(읽기 전용): 이 기기에 저장되지 않으므로 올리기·지우기·되돌리기를 막는다. */
  readOnly?: boolean;
  /** 올린 분개장을 계산에 쓴 달·보류한 까닭. held = 다시 올려야 함. */
  note?: string; held?: boolean;
  /** 이 PC에서 백업 파일을 받은 때·되돌린 때. */
  backup?: { save?: string; restore?: string };
  /** 클라우드 기록(읽은 뒤에만). */
  points?: readonly SavedPoint[];
  /** 기록을 읽는 중·못 읽은 까닭. 목록이 뜰 자리에 바로 보인다. */
  pointsNote?: string;
  /** 고른 기록과 지금 값의 다른 곳, 바꾸려고 고른 칸(주소). 있으면 기록 목록 자리에 뜬다. */
  compare?: { point: SavedPoint; rows: readonly CompareRow[]; picked: ReadonlySet<string> };
}

const LINES: { k: UploadKind | "card"; name: string; use: string }[] = [
  { k: "upload_journal", name: "분개장", use: "위하고에서 자동으로 못 받을 때" },
  { k: "upload_sales_purchase", name: "매입매출장", use: "위하고에서 자동으로 못 받아 따로 남겨 둘 때" },
  { k: "upload_tax_invoice", name: "전자세금계산서", use: "위하고에서 자동으로 못 받아 따로 남겨 둘 때" },
  { k: "upload_fundplan", name: "자금계획서", use: "위하고에서 자동으로 못 받아 따로 남겨 둘 때" },
  { k: "card", name: "롯데카드 이용내역", use: "롯데카드는 자동으로 못 받아 매달 한 번" },
  { k: "upload_old_projects", name: "예전 인트라넷 프로젝트", use: "2026년 3월 이전 프로젝트를 처음 넣을 때 한 번" },
];
const OLD_PATH = "PC의 수집\\예전인트라넷\\old_projects_2025.csv 와 old_projects_2026.csv 를 한 번 올리면 3월 이전 프로젝트에 계획 숫자가 붙습니다.";
const rowsOf = (ps: readonly [string, Part][]) => ps.reduce((n, [, p]) => n + p.rows.length, 0);
const act = (html: string) => (html ? `<td class="act" data-l="처리">${html}</td>` : '<td class="act"></td>');
/** 백업 시각 → 「12월 17일 09:30」(서울). 시각이 없으면 파일 이름의 시각. */
export const pointWhen = (p: SavedPoint): string => {
  const w = p.madeAt ? seoulWhen(p.madeAt) : null, m = p.name.match(/(\d{4})-(\d{2})-(\d{2})T(\d{2})-(\d{2})/);
  return w ?? (m ? `${+m[2]!}월 ${+m[3]!}일 ${m[4]}:${m[5]}` : p.name);
};

/** 「고른 N가지를 그때 값으로 바꾸기」(고를 때마다 글만 바꾼다). */
export const swapLabel = (n: number) => (n ? `고른 ${cnt(n)}가지를 그때 값으로 바꾸기` : "바꿀 값을 고르세요");

/** 긴 값은 줄이고 전체는 마우스를 올리면 보인다. */
const clip = (s: string, max = 80) => (s.length > max ? `<span title="${esc(s)}">${esc(s.slice(0, max))}…</span>` : esc(s));
const NOT_HERE = "대표 보고 비교 기록과 4주 예상 잔액 기록은 시스템이 스스로 남기는 것이라 여기서 견주지 않습니다.";
/** 그때 기록과 지금 값의 다른 곳. 지금 비어 있는 것만 미리 골라 둔다(고르기는 ui.ts). */
function compareTable({ point, rows, picked }: NonNullable<UploadView["compare"]>, off: string): string {
  const back = '<button type="button" class="btn sm" data-bk="points">기록 목록으로</button>', blank = rows.filter((r) => r.blank).length;
  if (!rows.length) return `<p>${esc(pointWhen(point))}의 기록에 있는 직접 정한 값이 지금 값과 같습니다.</p><p class="meta">${NOT_HERE}</p><p>${back}</p>`;
  const line = (r: CompareRow) => `<tr><td class="c-pick">${r.stuck ? "" : `<input type="checkbox" class="seen-pick" data-cell="${esc(r.path)}" aria-label="${esc([r.kind, r.name].filter(Boolean).join(" "))} 고르기"${picked.has(r.path) ? " checked" : ""}${off}>`}</td><td>${esc(r.kind)}${r.name ? ` ${sub(r.name)}` : ""}${r.stuck ? sub("예전 번호라 지금 요청과 이을 수 없어 되돌리지 못합니다") : ""}</td><td data-l="지금 값">${clip(r.now || "빈 칸")}</td><td data-l="그때 값">${clip(r.then || "빈 칸")}</td></tr>`;
  return `<p>${say(linesOf(`${pointWhen(point)}의 기록과 다른 곳 ${cnt(rows.length)}가지입니다.`, blank && `지금 비어 있는 ${cnt(blank)}가지는 미리 골라 두었습니다.`))}</p><table class="cmp-t" data-pk="saved-compare"><thead><tr><th></th><th>항목</th><th>지금 값</th><th>그때 값</th></tr></thead><tbody>${rows.map(line).join("")}</tbody></table>
<p><button type="button" class="btn sm" data-bk="swap"${picked.size ? off : " disabled"}>${swapLabel(picked.size)}</button> ${back}</p><p class="meta">${NOT_HERE}</p>`;
}

export function renderUpload(v: UploadView): string {
  const asked = new Set(v.checks.flatMap((c) => c.rows ?? []).map((r) => String(r._upload ?? "")).filter(Boolean));
  const need = LINES.filter((l) => asked.has(l.k) || (l.k === "upload_journal" && v.held));
  const off = v.readOnly ? ' disabled title="읽기 전용 보기라 저장되지 않습니다. 수집 확장이 있는 PC에서 하세요."' : "";
  const kindRow = ({ k, name, use }: (typeof LINES)[number]): string => {
    const ps = (k === "card" ? dataParts(v.all.wehago_card).filter(([, p]) => p.info?.자료 === CARD_EXCEL) : dataParts(v.uploads[k])).sort(([, a], [, b]) => b.at.localeCompare(a.at)), n = ps.length;
    const state = k === "card" ? "위하고에 올리면 자동으로 받습니다. 여기서는 올리지 않습니다."
      : asked.has(k) ? "올리면 3월 이전 프로젝트에 계획 숫자가 붙습니다."
      : !n ? "올린 것 없음"
      : k === "upload_journal" ? v.note || "그 뒤 자동으로 받은 자료를 씁니다."
      : k === "upload_old_projects" ? "쓰는 중. 다시 올리지 않아도 됩니다." : "보관만 합니다. 계산에는 쓰지 않습니다.";
    const btns = k === "card" ? "" : `<button type="button" class="btn sm" data-up-pick="${k}" aria-label="${esc(name)} 올리기"${off}>올리기</button>${n && !v.readOnly ? `<button type="button" class="btn sm" data-up-del="${k}" aria-label="${esc(name)} 지우기">지우기</button>` : ""}`;
    const each = n > 1 && k !== "card" && !v.readOnly;
    const files = n ? `<table><thead><tr><th>${k === "card" ? "받은 때" : "올린 때"}</th><th>파일</th><th class="n">줄 수</th>${each ? "<th></th>" : ""}</tr></thead><tbody>${ps.map(([f, p]) => `<tr><td>${esc(seoulWhen(p.at) ?? p.at)}</td><td>${k === "card" ? "위하고에 올린 엑셀" : esc(f)}</td><td class="n">${cnt(p.rows.length)}</td>${each ? act(`<button type="button" class="btn sm" data-up-del="${k}" data-file="${esc(f)}">이 파일만 지우기</button>`) : ""}</tr>`).join("")}</tbody></table>` : "<p>아직 없습니다.</p>";
    const hint = k === "card" ? "위하고 신용카드에서 엑셀로 올린 롯데카드 이용내역입니다. 「자료 수집」을 누르면 함께 받습니다."
      : `파일 종류는 머리글로 알아봅니다: ${KINDS[k].need}.${k === "upload_old_projects" ? ` ${OLD_PATH}` : "\n같은 이름의 파일을 다시 올리면 새것으로 바뀝니다."}`;
    return pair(k, `<td>${caret(name, k)}</td>${tTd("언제 쓰나", use)}${dTd("마지막", n ? esc(seoulWhen(ps[0]![1].at) ?? "") : "")}${nTd("줄 수", n ? cnt(rowsOf(ps)) : "")}<td class="wy">${say(state)}</td>${act(btns)}`,
      COLS, `${files}<p class="meta">${say(hint)}</p>`, ` data-up="${k}"`, need.some((l) => l.k === k) ? "nd" : "");
  };
  const backRow = (k: string, name: string, use: string, last: string, state: string, btn: string) => `<tr class="kid" data-up="${k}"><td>${name}</td>${tTd("언제 쓰나", use)}${dTd("마지막", last)}${nTd("줄 수", "")}<td class="wy">${state}</td>${act(btn)}</tr>`;
  const at = (iso: string | undefined) => (iso ? esc(seoulWhen(iso) ?? iso) : "한 적 없음"), ps = v.points;
  const points = v.compare ? compareTable(v.compare, off) : v.pointsNote ? `<p>${say(v.pointsNote)}</p>` : ps?.length ? `<table data-pk="saved-points"><thead><tr><th>저장한 때</th><th>그때 직접 정한 값</th><th></th></tr></thead><tbody>${ps.map((p, i) => `<tr><td>${esc(pointWhen(p))}</td><td>${esc(describePoint(p))}</td>${act(`<button type="button" class="btn sm" data-point="${i}">지금 값과 견주기</button>`)}</tr>`).join("")}</tbody></table>`
    : `<p>${ps ? "기록이 없습니다." : "「기록 보기」를 누르면 클라우드에서 읽습니다."}</p>`;
  const saved = pair("saved", `<td>${caret("직접 정한 값 되돌리기", "saved")}</td>${tTd("언제 쓰나", "거래처 잇기, 결산 답, 최소 보유현금을 잘못 고쳤을 때")}${dTd("마지막", ps?.length ? esc(pointWhen(ps[0]!)) : "")}${nTd("줄 수", ps ? `${cnt(ps.length)}곳` : "")}<td class="wy">자료를 받은 때마다 기록이 남고, 값만 고친 날은 그날 마지막 것이 남습니다.</td>${act('<button type="button" class="btn sm" data-bk="look" data-xopen="saved">기록 보기</button>')}`,
    COLS, `${points}<p class="meta">${sayHtml(`고른 값만 그때 값으로 바꿉니다. 그 뒤에 새로 넣은 값과 받은 자료는 바꾸지 않습니다.`)}</p>`, ' data-up="saved"');
  const group = (name: string, n: number) => `<tr class="sum"><td>${name}${sub(`${cnt(n)}가지`)}</td><td colspan="${COLS - 1}"></td></tr>`;
  const html = `<table class="csh csh-t csh-up"><thead><tr>${th("파일")}${th("언제 쓰나", "t")}${th("마지막", "d")}${th("줄 수", "n")}${th("상태", "wy")}${th("", "act")}</tr></thead><tbody>${group("엑셀 업로드", LINES.length)}${LINES.map(kindRow).join("")}${group("백업과 되돌리기", 3)}${
    backRow("save", "백업 파일 받기", "컴퓨터를 바꾸기 전에", at(v.backup?.save), sayHtml(["<b>회사 재무 자료가 들어 있습니다. 이 PC 밖으로 옮기지 마세요.</b>", "업무일지도 들어 있습니다. 거래처 계좌·회사 서류는 들어 있지 않습니다."]), '<button type="button" class="btn sm" data-bk="save">받기</button>')}${
    backRow("restore", "백업에서 되돌리기", "받아 둔 백업 파일로 모두 되돌릴 때", at(v.backup?.restore), sayHtml(["지금 자료가 바뀌므로 먼저 묻습니다.", "업무일지는 지금 것을 두고 없는 것만 채웁니다.", "거래처 계좌·회사 서류는 바뀌지 않습니다."]), `<button type="button" class="btn sm" data-bk="restore"${off}>파일 고르기</button>`)}${saved}</tbody></table>`;
  const drop = "파일을 이 화면 아무 곳에나 끌어다 놓아도 됩니다.";
  const [title, lead] = v.readOnly ? ["읽기 전용 보기라 여기서는 올릴 수 없습니다", "올리거나 되돌리려면 수집 확장이 있는 PC에서 여세요."]
    : need.length ? [`올릴 파일이 ${cnt(need.length)}가지 있습니다`, `${need.map((l) => l.name).join(", ")}입니다.`]
    : v.extension === null ? ["확장 프로그램을 확인하고 있습니다", ""]
    : v.extension ? ["지금 올릴 파일은 없습니다", "롯데카드만 위하고에 올리고, 나머지는 자동으로 받고 있습니다. 자동으로 못 받을 때만 여기서 올립니다."]
    : ["확장 프로그램이 없어 자동으로 받지 못합니다", "급하면 위하고에서 내려받은 엑셀(.xlsx)을 여기서 올리세요."];
  return sheetBox(UPLOAD_SHEET, [{ k: "up", name: "올리기와 백업", title: title!, lead: v.readOnly ? lead! : linesOf(lead, drop), html }], `<button type="button" class="btn pri" data-up-pick=""${off}>파일 고르기</button>`, "");
}
